// Names are display data; render them as text, never as HTML.
export function validateFirstName(value) {
  if (typeof value !== 'string') throw new Error('Bitte einen Vornamen eingeben.');
  const name=value.trim();
  if (!name || [...name].length>60 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(name)) throw new Error('Bitte einen Vornamen mit 1 bis 60 Zeichen ohne Steuerzeichen eingeben.');
  return name;
}

export async function updateFirstName(pool,userId,input) {
  const firstName=validateFirstName(input);
  const result=await pool.query('UPDATE xlpm_users SET first_name=$1 WHERE id=$2 RETURNING id,email,first_name AS "firstName"',[firstName,userId]);
  return result.rows[0]||null;
}
