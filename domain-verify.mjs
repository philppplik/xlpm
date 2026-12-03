import crypto from 'node:crypto';
import {checkOwnership,checkCname,createAlias,refreshAlias,expectedCname} from './domain-service.mjs';

// Per-instance backpressure, plus a database lease for same-host contention.
// No connection or transaction is held while DNS or Wasmer is contacted.
let running = 0;
const timed = async (promise, ms=5000) => {
  let timer;
  try { return await Promise.race([promise,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),ms);})]); }
  finally { clearTimeout(timer); }
};
const unavailable = {status:503,message:'Domainprüfung vorübergehend nicht verfügbar. Bitte erneut versuchen.'};
export async function verifyClaim({pool,hostname,pageId,userId,appId,token,services={}}) {
  if(running>=2) return {status:429,message:'Zu viele Domainprüfungen. Bitte später erneut versuchen.'};
  running++;
  const nonce=crypto.randomBytes(32).toString('hex');
  let reserved=false;
  try {
    const claim=await pool.query(`UPDATE xlpm_domain_claims c SET verification_nonce=$4,verification_until=now()+interval '60 seconds'
      WHERE c.hostname=$1 AND c.page_id=$2 AND (c.verification_until IS NULL OR c.verification_until<now())
      AND (c.claim_until>now() OR c.alias_id IS NOT NULL)
      AND EXISTS (SELECT 1 FROM xlpm_pages p WHERE p.id=c.page_id AND p.owner_id=$3 AND p.project_kind='code') RETURNING c.*`,[hostname,pageId,userId,nonce]);
    if(!claim.rowCount) return {status:409,message:'Domainanfrage fehlt, ist abgelaufen oder wird bereits geprüft.'};
    reserved=true;
    const before=claim.rows[0];
    const ownership=await timed((services.ownership||checkOwnership)(hostname,before.challenge));
    if(ownership===null) return unavailable;
    let alias=null, records=before.dns_records||[], cnameOk=false, problem=null;
    if(ownership) {
      const config={host:hostname,appId,token};
      try { alias=before.alias_id ? await (services.refresh||refreshAlias)({...config,aliasId:before.alias_id}) : await (services.create||createAlias)(config); }
      catch { return unavailable; }
      if(alias.expectedDnsRecords?.length) records=alias.expectedDnsRecords;
      const cname=(services.expectedCname||expectedCname)(records,hostname);
      if(alias.state==='VERIFIED' && cname) {
        const checked=await timed((services.cname||checkCname)(hostname,cname));
        if(checked===null) problem=unavailable; else cnameOk=checked===true;
      }
    }
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      const current=await client.query(`SELECT c.* FROM xlpm_domain_claims c JOIN xlpm_pages p ON p.id=c.page_id
        WHERE c.hostname=$1 AND c.page_id=$2 AND p.owner_id=$3 AND p.project_kind='code' AND c.verification_nonce=$4
        AND c.verification_until>now() AND c.challenge=$5 AND c.alias_id IS NOT DISTINCT FROM $6 FOR UPDATE OF c`,
        [hostname,pageId,userId,nonce,before.challenge,before.alias_id]);
      if(!current.rowCount) {await client.query('ROLLBACK');return {status:409,message:'Domainanfrage wurde zwischenzeitlich geändert. Bitte erneut prüfen.'};}
      const row=current.rows[0];
      if(alias) {
        row.alias_id=alias.id; row.dns_records=records;
        await client.query('UPDATE xlpm_domain_claims SET alias_id=$1,dns_records=$2::jsonb WHERE hostname=$3 AND page_id=$4 AND verification_nonce=$5',[alias.id,JSON.stringify(records),hostname,pageId,nonce]);
      }
      if(!problem) {
        if(ownership && alias?.state==='VERIFIED' && cnameOk) {
          const bound=await client.query(`INSERT INTO xlpm_delivery_hosts(hostname,page_id,verified_at,verified_until) VALUES($1,$2,now(),now()+interval '24 hours') ON CONFLICT(hostname) DO UPDATE SET verified_at=now(),verified_until=now()+interval '24 hours' WHERE xlpm_delivery_hosts.page_id=EXCLUDED.page_id RETURNING verified_until`,[hostname,pageId]);
          if(!bound.rowCount){await client.query('ROLLBACK');return {status:409,message:'Domain ist bereits verbunden.'};}
          row.verified_until=bound.rows[0].verified_until;
        } else {
          const revoked=await client.query('UPDATE xlpm_delivery_hosts SET verified_until=now() WHERE hostname=$1 AND page_id=$2 RETURNING verified_until',[hostname,pageId]);
          if(revoked.rowCount) row.verified_until=revoked.rows[0].verified_until;
        }
      }
      await client.query('COMMIT');
      if(problem) return problem;
      if(!ownership) return {status:409,message:'TXT-Nachweis ist noch nicht öffentlich sichtbar.'};
      return {status:200,row};
    } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  } finally {
    if(reserved) await pool.query('UPDATE xlpm_domain_claims SET verification_nonce=NULL,verification_until=NULL WHERE hostname=$1 AND page_id=$2 AND verification_nonce=$3',[hostname,pageId,nonce]).catch(()=>{});
    running--;
  }
}
