// Opt-in integration test; only temporary PostgreSQL tables are created.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pg from 'pg';
import {execFileSync} from 'node:child_process';
import {updateAccountSecurity} from './account-security.mjs';

const exe='C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer\\bin\\wasmer.exe';
const env={...process.env,WASMER_DIR:'C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer-config'};
const [db]=JSON.parse(execFileSync(exe,['app','database','list','philipp_l_paulik/xlpm-staging-phpaulik','--format','json','--with-password'],{env,encoding:'utf8'}));
const client=new pg.Client({host:db.host,port:Number(db.port),user:db.username,password:db.password,database:db.name,ssl:{rejectUnauthorized:false},connectionTimeoutMillis:5000});
await client.connect();
try {
  await client.query(`CREATE TEMP TABLE xlpm_users(id text PRIMARY KEY,password_salt text,password_hash text);
    CREATE TEMP TABLE xlpm_sessions(token_hash text,user_id text REFERENCES xlpm_users(id) ON DELETE CASCADE);
    CREATE TEMP TABLE xlpm_pages(id text PRIMARY KEY,owner_id text REFERENCES xlpm_users(id) ON DELETE CASCADE);
    CREATE TEMP TABLE xlpm_code_releases(id text PRIMARY KEY,page_id text REFERENCES xlpm_pages(id) ON DELETE CASCADE);
    ALTER TABLE xlpm_pages ADD COLUMN published_code_release text REFERENCES xlpm_code_releases(id);
    CREATE TEMP TABLE xlpm_domain_claims(page_id text REFERENCES xlpm_pages(id) ON DELETE CASCADE);
    CREATE TEMP TABLE xlpm_delivery_hosts(page_id text REFERENCES xlpm_pages(id) ON DELETE CASCADE);
    CREATE TEMP TABLE xlpm_login_attempts(key_hash text PRIMARY KEY,attempts integer,expires_at timestamptz);`);
  const salt='a'.repeat(64), old='old-password-123', next='new-password-123';
  const hash=crypto.scryptSync(old,salt,64).toString('hex');
  await client.query("INSERT INTO xlpm_users VALUES('u',$1,$2)",[salt,hash]);
  await client.query("INSERT INTO xlpm_sessions VALUES('session','u'); INSERT INTO xlpm_pages(id,owner_id) VALUES('p','u'); INSERT INTO xlpm_code_releases VALUES('release','p'); UPDATE xlpm_pages SET published_code_release='release' WHERE id='p'");
  const pool={connect:async()=>({query:client.query.bind(client),release(){}})};
  const change=await updateAccountSecurity({pool,userId:'u',password:old,newPassword:next,action:'change-password'});
  assert.equal(change.status,200);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM xlpm_sessions')).rows[0].n,0);
  await client.query("INSERT INTO xlpm_domain_claims VALUES('p')");
  assert.equal((await updateAccountSecurity({pool,userId:'u',password:next,action:'delete-account'})).status,409);
  await client.query('DELETE FROM xlpm_domain_claims');
  assert.equal((await updateAccountSecurity({pool,userId:'u',password:next,action:'delete-account'})).status,200);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM xlpm_pages')).rows[0].n,0);
  console.log('PostgreSQL password update, session revocation, domain guard and account cascade verified.');
} finally {await client.end();}
