import crypto from 'node:crypto';

const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const passwordHash = (password, salt) => crypto.scryptSync(password, salt, 64).toString('hex');
const keyFor = userId => digest('account-security:' + userId);
const validPassword = password => typeof password === 'string' && password.length >= 12 && password.length <= 256;

// All callers must authenticate and enforce same-origin requests before calling.
// All sessions are revoked after a password change or account deletion.
export async function updateAccountSecurity({pool, userId, password, newPassword, action}) {
  if (!['change-password','delete-account'].includes(action)) throw Error('Invalid action');
  if (typeof password !== 'string' || password.length > 256 || (action === 'change-password' && !validPassword(newPassword))) {
    return {status:400, code:'INVALID_INPUT', message:'Bitte prüfe deine Eingaben. Das neue Passwort muss 12 bis 256 Zeichen lang sein.'};
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const key = keyFor(userId);
    const attempts = await client.query(`INSERT INTO xlpm_login_attempts(key_hash,attempts,expires_at) VALUES($1,1,now()+interval '15 minutes')
      ON CONFLICT(key_hash) DO UPDATE SET attempts=CASE WHEN xlpm_login_attempts.expires_at<now() THEN 1 ELSE xlpm_login_attempts.attempts+1 END,
      expires_at=CASE WHEN xlpm_login_attempts.expires_at<now() THEN now()+interval '15 minutes' ELSE xlpm_login_attempts.expires_at END RETURNING attempts`,[key]);
    if (attempts.rows[0].attempts > 5) { await client.query('COMMIT'); return {status:429,code:'RATE_LIMIT',message:'Zu viele Versuche. Bitte versuche es später erneut.'}; }
    const result = await client.query('SELECT password_salt,password_hash FROM xlpm_users WHERE id=$1 FOR UPDATE',[userId]);
    const user = result.rows[0];
    const actual = Buffer.from(passwordHash(password,user?.password_salt || '0'.repeat(64)),'hex');
    const expected = Buffer.from(user?.password_hash || '0'.repeat(128),'hex');
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual,expected) || !user) {
      await client.query('COMMIT'); return {status:403,code:'BAD_PASSWORD',message:'Das aktuelle Passwort ist nicht korrekt.'};
    }
    if (action === 'delete-account') {
      // Registered aliases need a separate Wasmer teardown; never silently orphan one.
      const bound = await client.query(`SELECT EXISTS(SELECT 1 FROM xlpm_pages p JOIN xlpm_domain_claims c ON c.page_id=p.id WHERE p.owner_id=$1
        UNION ALL SELECT 1 FROM xlpm_pages p JOIN xlpm_delivery_hosts h ON h.page_id=p.id WHERE p.owner_id=$1) AS present`,[userId]);
      if (bound.rows[0].present) { await client.query('COMMIT'); return {status:409,code:'DOMAINS_EXIST',message:'Bitte verbundene oder angefragte Domains zuerst entfernen. Die sichere Domain-Entfernung ist noch nicht verfügbar.'}; }
      await client.query('DELETE FROM xlpm_users WHERE id=$1',[userId]);
    } else {
      const salt = crypto.randomBytes(32).toString('hex');
      await client.query('UPDATE xlpm_users SET password_salt=$1,password_hash=$2 WHERE id=$3',[salt,passwordHash(newPassword,salt),userId]);
      await client.query('DELETE FROM xlpm_sessions WHERE user_id=$1',[userId]);
    }
    await client.query('DELETE FROM xlpm_login_attempts WHERE key_hash=$1',[key]);
    await client.query('COMMIT');
    return {status:200,code:'OK'};
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
