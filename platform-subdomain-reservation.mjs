import crypto from 'node:crypto';
import {platformSubdomain} from './subdomain-availability.mjs';

// Only reserves a name. This deliberately does not write DNS, contact Wasmer,
// mark a host verified, create a public binding, or enable the self-service.
export async function reservePlatformSubdomain({pool,userId,pageId,label}) {
  const hostname=platformSubdomain(label);
  if(!pool || typeof userId!=='string' || typeof pageId!=='string') throw Error('Ungültige Reservierung.');
  const challenge='xlpm-verification='+crypto.randomBytes(32).toString('hex');
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const owned=await client.query("SELECT id FROM xlpm_pages WHERE id=$1 AND owner_id=$2 AND project_kind='code' FOR UPDATE",[pageId,userId]);
    if(!owned.rowCount){await client.query('ROLLBACK');return {status:404,message:'Projekt nicht gefunden.'};}
    // Future writers of BOTH claims and delivery hosts must acquire this same
    // hostname lock; old code does not yet do so, so this remains unregistered.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[hostname]);
    // Conflicting claims are atomically rejected. Expired rows remain blocked
    // until provider resources have been reconciled and removed safely.
    const inserted=await client.query(`INSERT INTO xlpm_domain_claims(hostname,page_id,challenge,claim_until)
      SELECT $1,$2,$3,now()+interval '24 hours'
      WHERE NOT EXISTS (SELECT 1 FROM xlpm_delivery_hosts WHERE hostname=$1)
      ON CONFLICT(hostname) DO NOTHING RETURNING hostname`,[hostname,pageId,challenge]);
    if(!inserted.rowCount){await client.query('ROLLBACK');return {status:409,message:'Dieser Name ist nicht verfügbar.'};}
    await client.query('COMMIT');
    return {status:201,hostname,state:'reserved'};
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
