import crypto from 'node:crypto';
import {deleteAlias,normalizeHostname} from './domain-service.mjs';

export async function detachDomain({pool,hostname,pageId,userId,token,removeAlias=deleteAlias}){
  try{normalizeHostname(hostname)}catch{return {status:400,message:'Ungültige Domain.'}}
  const nonce=crypto.randomUUID();
  const lease=await pool.query(`UPDATE xlpm_domain_claims c
    SET verification_nonce=$4,verification_until=now()+interval '1 minute'
    WHERE c.hostname=$1 AND c.page_id=$2 AND (c.verification_until IS NULL OR c.verification_until<now())
      AND EXISTS(SELECT 1 FROM xlpm_pages p WHERE p.id=c.page_id AND p.owner_id=$3)
      AND NOT EXISTS(SELECT 1 FROM xlpm_platform_subdomains s WHERE s.hostname=c.hostname AND s.alias_creation_started_at IS NOT NULL AND c.alias_id IS NULL)
    RETURNING c.alias_id`,[hostname,pageId,userId,nonce]);
  if(!lease.rowCount)return {status:409,message:'Die Domain ist nicht zugeordnet oder wird gerade geprüft.'};
  try{
    const alias=lease.rows[0].alias_id;
    if(alias)await removeAlias({id:alias,token});
    const result=await pool.query(`WITH removed AS (
      DELETE FROM xlpm_domain_claims WHERE hostname=$1 AND page_id=$2 AND verification_nonce=$3 AND alias_id IS NOT DISTINCT FROM $4 RETURNING hostname
    ), stopped AS (
      DELETE FROM xlpm_delivery_hosts h USING removed r WHERE h.hostname=r.hostname AND h.page_id=$2 RETURNING h.hostname
    )
    SELECT hostname FROM removed`,[hostname,pageId,nonce,alias]);
    if(!result.rowCount)return {status:409,message:'Die Zuordnung wurde bereits geändert.'};
    return {status:200,message:'Domain getrennt.'};
  }catch{return {status:503,message:'Die Domain konnte nicht getrennt werden. Bitte versuche es erneut.'};}
  finally{
    await pool.query('UPDATE xlpm_domain_claims SET verification_nonce=NULL,verification_until=NULL WHERE hostname=$1 AND page_id=$2 AND verification_nonce=$3',[hostname,pageId,nonce]).catch(()=>{});
  }
}
