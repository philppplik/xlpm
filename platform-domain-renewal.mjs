import {platformSubdomain} from './subdomain-availability.mjs';
import {checkCname,expectedCname,refreshAlias} from './domain-service.mjs';

// This worker is not scheduled by default. The provenance
// table must be created and populated only by a trusted platform-subdomain
// provisioner; hostname suffix alone must never bypass customer TXT proof.
export const platformDomainMigration = `CREATE TABLE IF NOT EXISTS xlpm_platform_subdomains (
  hostname TEXT PRIMARY KEY REFERENCES xlpm_domain_claims(hostname) ON DELETE CASCADE,
  page_id UUID NOT NULL REFERENCES xlpm_pages(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE xlpm_platform_subdomains ADD COLUMN IF NOT EXISTS alias_creation_started_at TIMESTAMPTZ`;

const timed = async (promise,ms) => {
  let timer;
  try { return await Promise.race([promise,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),ms);})]); }
  finally { clearTimeout(timer); }
};

// Unlike a third-party domain, an xlpm-owned subdomain has no customer TXT.
// Its provenance, alias binding, expected DNS and lease must all match.
export async function renewPlatformDomains({pool,appId,token,limit=10,timeoutMs=5000,alias=refreshAlias,cname=checkCname}) {
  if (!pool || !/^da_[A-Za-z0-9]+$/.test(appId||'') || typeof token!=='string' || !token || !Number.isInteger(limit) || limit<1 || limit>100 || !Number.isInteger(timeoutMs) || timeoutMs<1 || timeoutMs>30000) throw Error('Ungültige Erneuerungskonfiguration.');
  const rows=await pool.query(`SELECT c.hostname,c.page_id,c.alias_id,c.dns_records,h.verified_until::text AS lease_version
    FROM xlpm_platform_subdomains s
    JOIN xlpm_domain_claims c ON c.hostname=s.hostname AND c.page_id=s.page_id
    JOIN xlpm_delivery_hosts h ON h.hostname=s.hostname AND h.page_id=s.page_id
    LEFT JOIN xlpm_domain_renewal_attempts a ON a.hostname=c.hostname
    WHERE c.alias_id IS NOT NULL AND h.verified_until IS NOT NULL AND h.verified_until <= now()+interval '12 hours'
    ORDER BY a.attempted_at ASC NULLS FIRST,h.verified_until,c.hostname LIMIT $1`,[limit]);
  const counts={checked:0,renewed:0,revoked:0,unavailable:0,unchanged:0};
  for(const row of rows.rows) {
    counts.checked++;
    try {
      if(typeof row.hostname!=='string'||!row.hostname.endsWith('.xlpm.de')||platformSubdomain(row.hostname.slice(0,-8))!==row.hostname) {counts.unavailable++;continue;}
      await pool.query(`INSERT INTO xlpm_domain_renewal_attempts(hostname,attempted_at) VALUES($1,now()) ON CONFLICT(hostname) DO UPDATE SET attempted_at=EXCLUDED.attempted_at`,[row.hostname]);
      const a=await timed(alias({host:row.hostname,aliasId:row.alias_id,appId,token}),timeoutMs);
      if(a===null){counts.unavailable++;continue;}
      const target=expectedCname(a.expectedDnsRecords?.length?a.expectedDnsRecords:row.dns_records,row.hostname);
      let valid=false;
      if(a.state==='VERIFIED' && target){
        const answer=await timed(cname(row.hostname,target),timeoutMs);
        if(answer===null){counts.unavailable++;continue;}
        valid=answer===true;
      }
      const updated=await pool.query(`UPDATE xlpm_delivery_hosts h SET verified_until=CASE WHEN $5 THEN now()+interval '24 hours' ELSE now() END
        WHERE h.hostname=$1 AND h.page_id=$2 AND h.verified_until IS NOT DISTINCT FROM $4
        AND EXISTS(SELECT 1 FROM xlpm_platform_subdomains s JOIN xlpm_domain_claims c ON c.hostname=s.hostname AND c.page_id=s.page_id
          WHERE s.hostname=$1 AND s.page_id=$2 AND c.alias_id=$3) RETURNING h.hostname`,[row.hostname,row.page_id,row.alias_id,row.lease_version,valid]);
      if(!updated.rowCount)counts.unchanged++;else if(valid)counts.renewed++;else counts.revoked++;
    }catch{counts.unavailable++;}
  }
  return counts;
}
