// Explicitly invoked job core; scheduling remains disabled until deployment prerequisites are verified.
import {checkOwnership, checkCname, refreshAlias, expectedCname} from './domain-service.mjs';

const within = async (promise, timeoutMs) => {
  let timer;
  try { return await Promise.race([promise,new Promise(resolve => {timer=setTimeout(()=>resolve(null),timeoutMs);})]); }
  finally { clearTimeout(timer); }
};

export async function renewDomains({pool, appId, token, limit=25, timeoutMs=5000, ownership=checkOwnership, cname=checkCname, alias=refreshAlias}) {
  if (!pool || !/^da_[A-Za-z0-9]+$/.test(appId || '') || typeof token !== 'string' || !token || !Number.isInteger(limit) || limit<1 || limit>100) throw Error('Renewal configuration is invalid');
  // No external requests are performed inside a transaction or while holding DB locks.
  const result=await pool.query(`SELECT c.hostname,c.page_id,c.challenge,c.alias_id,c.dns_records,h.verified_until::text AS lease_version
    FROM xlpm_domain_claims c JOIN xlpm_delivery_hosts h ON h.hostname=c.hostname AND h.page_id=c.page_id
    LEFT JOIN xlpm_domain_renewal_attempts a ON a.hostname=c.hostname
    WHERE c.alias_id IS NOT NULL AND h.verified_until IS NOT NULL AND h.verified_until <= now() + interval '12 hours'
      AND NOT EXISTS (SELECT 1 FROM xlpm_platform_subdomains s WHERE s.hostname=c.hostname)
    ORDER BY a.attempted_at ASC NULLS FIRST,h.verified_until ASC,c.hostname ASC LIMIT $1`,[limit]);
  const counts={checked:0,renewed:0,revoked:0,unavailable:0,unchanged:0};
  for (const row of result.rows) {
    counts.checked++;
    try {
      // Persist the attempt before making external requests. Even a timeout or
      // process termination rotates this hostname behind untried domains on
      // the next scheduled run, so a failing domain cannot starve the queue.
      await pool.query(`INSERT INTO xlpm_domain_renewal_attempts(hostname,attempted_at) VALUES($1,now())
        ON CONFLICT(hostname) DO UPDATE SET attempted_at=EXCLUDED.attempted_at`,[row.hostname]);
      const proof=await within(ownership(row.hostname,row.challenge),timeoutMs);
      if(proof===null) {counts.unavailable++;continue;}
      let valid=false;
      if(proof) {
        const a=await within(alias({host:row.hostname,aliasId:row.alias_id,appId,token}),timeoutMs);
        if(a===null) {counts.unavailable++;continue;}
        const target=expectedCname(a.expectedDnsRecords?.length ? a.expectedDnsRecords : row.dns_records,row.hostname);
        if(a.state==='VERIFIED' && target) {
          const answer=await within(cname(row.hostname,target),timeoutMs);
          if(answer===null) {counts.unavailable++;continue;}
          valid=answer===true;
        }
      }
      // Compare the observed lease too: a concurrent verification or another
      // renewal can update it without changing the claim or alias. An older
      // failed check must not revoke that newer successful verification.
      const updated=await pool.query(`UPDATE xlpm_delivery_hosts h SET verified_until=CASE WHEN $5 THEN now()+interval '24 hours' ELSE now() END
        WHERE h.hostname=$1 AND h.page_id=$2 AND h.verified_until IS NOT DISTINCT FROM $6 AND EXISTS (SELECT 1 FROM xlpm_domain_claims c WHERE c.hostname=$1 AND c.page_id=$2 AND c.challenge=$3 AND c.alias_id=$4) AND NOT EXISTS (SELECT 1 FROM xlpm_platform_subdomains s WHERE s.hostname=$1) RETURNING h.hostname`,[row.hostname,row.page_id,row.challenge,row.alias_id,valid,row.lease_version]);
      if(!updated.rowCount) counts.unchanged++; else if(valid) counts.renewed++; else counts.revoked++;
    } catch { counts.unavailable++; }
  }
  return counts;
}
