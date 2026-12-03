import {validateFirstName} from './profile.mjs';
// Optional account details are private to the authenticated owner.
export const profileDetailsMigration=`CREATE TABLE IF NOT EXISTS xlpm_user_details (
  user_id UUID PRIMARY KEY REFERENCES xlpm_users(id) ON DELETE CASCADE,
  last_name TEXT NOT NULL DEFAULT '', organization TEXT NOT NULL DEFAULT '',
  street TEXT NOT NULL DEFAULT '', address_extra TEXT NOT NULL DEFAULT '',
  postal_code TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', vat_id TEXT NOT NULL DEFAULT ''
)`;
const fields={lastName:60,organization:120,street:120,addressExtra:120,postalCode:24,city:100,country:100,phone:40,vatId:40};
export function validateProfileDetails(input){
  if(!input || typeof input!=='object' || Array.isArray(input)) throw Error('Ungültige Kontodaten.');
  const result={};
  for(const [key,max] of Object.entries(fields)){
    const value=input[key]??'';
    if(typeof value!=='string' || [...value.trim()].length>max || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(value)) throw Error('Bitte gültige Kontodaten ohne Steuerzeichen eingeben.');
    result[key]=value.trim();
  }
  return result;
}
const columns='last_name AS "lastName",organization,street,address_extra AS "addressExtra",postal_code AS "postalCode",city,country,phone,vat_id AS "vatId"';
export async function getProfileDetails(pool,userId){
  const r=await pool.query(`SELECT ${columns} FROM xlpm_user_details WHERE user_id=$1`,[userId]);
  return r.rows[0]||validateProfileDetails({});
}
export async function saveProfileDetails(pool,userId,input){
  const data=validateProfileDetails(input);
  const r=await pool.query(`INSERT INTO xlpm_user_details(user_id,last_name,organization,street,address_extra,postal_code,city,country,phone,vat_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    ON CONFLICT(user_id) DO UPDATE SET last_name=CASE WHEN $11 THEN EXCLUDED.last_name ELSE xlpm_user_details.last_name END,organization=EXCLUDED.organization,street=EXCLUDED.street,address_extra=EXCLUDED.address_extra,postal_code=EXCLUDED.postal_code,city=EXCLUDED.city,country=EXCLUDED.country,phone=EXCLUDED.phone,vat_id=EXCLUDED.vat_id RETURNING ${columns}`,
    [userId,...Object.keys(fields).map(key=>data[key]),Object.hasOwn(input,'lastName')]);
  return r.rows[0];
}
export async function updateProfileName(pool,userId,input){
  const firstName=validateFirstName(input?.firstName);
  const lastName=validateProfileDetails({lastName:input?.lastName}).lastName;
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const r=await client.query('UPDATE xlpm_users SET first_name=$1 WHERE id=$2 RETURNING id,email,first_name AS "firstName"',[firstName,userId]);
    if(!r.rowCount){await client.query('ROLLBACK');return null;}
    await client.query(`INSERT INTO xlpm_user_details(user_id,last_name) VALUES($1,$2)
      ON CONFLICT(user_id) DO UPDATE SET last_name=EXCLUDED.last_name`,[userId,lastName]);
    await client.query('COMMIT');return {...r.rows[0],lastName};
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
export function registerProfileDetails(app,{pool,requireUser,wrap}){
  app.get('/api/profile/details',requireUser,wrap(async(req,res)=>{res.set('Cache-Control','no-store');res.json({details:await getProfileDetails(pool,req.user.id)});}));
  app.put('/api/profile/details',requireUser,wrap(async(req,res)=>{
    let result;try{result=await saveProfileDetails(pool,req.user.id,req.body);}catch(error){if(error.message.startsWith('Bitte gültige Kontodaten')||error.message==='Ungültige Kontodaten.')return res.status(400).json({message:error.message});throw error;}
    res.set('Cache-Control','no-store');res.json({details:result});
  }));
  app.put('/api/profile/name',requireUser,wrap(async(req,res)=>{
    let user;try{user=await updateProfileName(pool,req.user.id,req.body);}catch(error){if(error.message.startsWith('Bitte einen Vornamen')||error.message.startsWith('Bitte gültige Kontodaten'))return res.status(400).json({message:error.message});throw error;}
    if(!user)return res.status(404).json({message:'Konto nicht gefunden.'});
    res.set('Cache-Control','no-store');res.json({user});
  }));
}
