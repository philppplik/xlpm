import {planLimits} from './plan-usage.mjs';
import crypto from 'node:crypto';
import {platformSubdomain} from './subdomain-availability.mjs';
import {createAlias,refreshAlias,checkCname,expectedCname} from './domain-service.mjs';
import {readNetcupLegacyZone} from './netcup-legacy-read.mjs';
import {createLegacyCname} from './netcup-legacy-create.mjs';

async function checkDeliveryHttps(hostname) {
  try {
    const response=await fetch('https://'+hostname+'/.well-known/xlpm-ready',{
      method:'HEAD',redirect:'error',signal:AbortSignal.timeout(5000)
    });
    return response.status===204&&response.headers.get('X-XLPM-Delivery')==='ready';
  } catch {
    return false;
  }
}

// Provider mutations are idempotent and resumable. A hostname is reserved
// before the first external side effect and is never recycled automatically.
export async function provisionPlatformSubdomain({pool,userId,pageId,label,env=process.env,services={}}) {
  const hostname=platformSubdomain(label);
  const keys=['WASMER_DELIVERY_APP_ID','WASMER_DOMAIN_TOKEN','NETCUP_CUSTOMER_NUMBER','NETCUP_LEGACY_API_KEY','NETCUP_LEGACY_API_PASSWORD'];
  if(env.PLATFORM_SUBDOMAIN_ENABLED!=='true'||keys.some(k=>!env[k])||!/^da_[A-Za-z0-9]+$/.test(env.WASMER_DELIVERY_APP_ID)) return {status:503,message:'Die automatische Einrichtung ist derzeit nicht verfügbar.'};
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('xlpm-subdomains:'||$1,0))",[userId]);
    const owner=await client.query("SELECT id FROM xlpm_pages WHERE id=$1 AND owner_id=$2 AND project_kind='code' FOR UPDATE",[pageId,userId]);
    if(!owner.rowCount){await client.query('ROLLBACK');return {status:404,message:'Projekt nicht gefunden.'};}
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[hostname]);
    const existing=await client.query(`SELECT c.page_id,s.hostname AS platform FROM xlpm_domain_claims c LEFT JOIN xlpm_platform_subdomains s ON s.hostname=c.hostname AND s.page_id=c.page_id WHERE c.hostname=$1 FOR UPDATE OF c`,[hostname]);
    if(existing.rowCount && (String(existing.rows[0].page_id)!==String(pageId)||!existing.rows[0].platform)){await client.query('ROLLBACK');return {status:409,message:'Dieser Name ist bereits vergeben.'};}
    if(!existing.rowCount){
      const count=await client.query(`SELECT count(*)::integer AS n, count(*) FILTER (WHERE s.page_id=$2)::integer AS project_count,
        (SELECT storage_tier FROM xlpm_users WHERE id=$1) AS tier
        FROM xlpm_platform_subdomains s JOIN xlpm_pages p ON p.id=s.page_id WHERE p.owner_id=$1`,[userId,pageId]);
      if(count.rows[0].project_count>=1){await client.query('ROLLBACK');return {status:409,message:'Dieses Projekt hat bereits eine xlpm-Subdomain.'};}
      if(count.rows[0].n>=planLimits(count.rows[0].tier).subdomains){await client.query('ROLLBACK');return {status:429,code:'SUBDOMAIN_LIMIT',message:'Dein Subdomain-Limit ist erreicht. Löse eine Verbindung oder prüfe die Tarife.'};}
      const r=await client.query(`INSERT INTO xlpm_domain_claims(hostname,page_id,challenge,claim_until) SELECT $1,$2,$3,now()+interval '24 hours' WHERE NOT EXISTS (SELECT 1 FROM xlpm_delivery_hosts WHERE hostname=$1) ON CONFLICT(hostname) DO NOTHING RETURNING hostname`,[hostname,pageId,'xlpm-verification='+crypto.randomBytes(32).toString('hex')]);
      if(!r.rowCount){await client.query('ROLLBACK');return {status:409,message:'Dieser Name ist bereits vergeben.'};}
      await client.query('INSERT INTO xlpm_platform_subdomains(hostname,page_id) VALUES($1,$2)',[hostname,pageId]);
    }
    await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  return reconcilePlatformSubdomain({pool,hostname,pageId,userId,env,services});
}

export async function reconcilePlatformSubdomain({pool,hostname,pageId,userId,env=process.env,services={}}) {
  const label=hostname.slice(0,-'.xlpm.de'.length);
  if(platformSubdomain(label)!==hostname) throw Error('Ungültige Subdomain.');
  const nonce=crypto.randomBytes(32).toString('hex');
  const acquired=await pool.query(`UPDATE xlpm_domain_claims c SET verification_nonce=$4,verification_until=now()+interval '3 minutes' WHERE c.hostname=$1 AND c.page_id=$2 AND (c.verification_until IS NULL OR c.verification_until<now()) AND EXISTS(SELECT 1 FROM xlpm_platform_subdomains s JOIN xlpm_pages p ON p.id=s.page_id WHERE s.hostname=c.hostname AND s.page_id=c.page_id AND p.owner_id=$3) RETURNING c.*`,[hostname,pageId,userId,nonce]);
  if(!acquired.rowCount)return {status:202,hostname,state:'pending',message:'Die Domain wird bereits eingerichtet.'};
  const credentials={customerNumber:env.NETCUP_CUSTOMER_NUMBER,apiKey:env.NETCUP_LEGACY_API_KEY,apiPassword:env.NETCUP_LEGACY_API_PASSWORD};
  const config={host:hostname,appId:env.WASMER_DELIVERY_APP_ID,token:env.WASMER_DOMAIN_TOKEN};
  try {
    let row=acquired.rows[0],alias;
    if(!row.alias_id){
      const zone=await (services.readZone||readNetcupLegacyZone)(credentials);
      if(zone.some(r=>[label,hostname].includes(r.host.toLowerCase().replace(/\.$/,'')))) return {status:409,hostname,state:'pending',message:'Für diesen Namen bestehen bereits DNS-Einträge. Bitte einen anderen Namen wählen.'};
      // Once the provider mutation begins, a timeout can leave the outcome
      // unknown. Never repeat an upsert blindly: it could transfer an alias.
      // An operator must reconcile the orphaned alias if the response is lost.
      const started=await pool.query(`UPDATE xlpm_platform_subdomains s SET alias_creation_started_at=now() WHERE s.hostname=$1 AND s.page_id=$2 AND s.alias_creation_started_at IS NULL AND EXISTS(SELECT 1 FROM xlpm_domain_claims c WHERE c.hostname=s.hostname AND c.page_id=s.page_id AND c.alias_id IS NULL AND c.verification_nonce=$3 AND c.verification_until>now()) RETURNING s.hostname`,[hostname,pageId,nonce]);
      if(!started.rowCount)return {status:503,hostname,state:'pending',message:'Eine frühere Domainanfrage muss überprüft werden.'};
      alias=await (services.createAlias||createAlias)(config);
      const persisted=await pool.query(`UPDATE xlpm_domain_claims SET alias_id=$1,dns_records=$2::jsonb WHERE hostname=$3 AND page_id=$4 AND verification_nonce=$5 AND verification_until>now() AND alias_id IS NULL RETURNING *`,[alias.id,JSON.stringify(alias.expectedDnsRecords||[]),hostname,pageId,nonce]);
      if(!persisted.rowCount) return {status:409,hostname,state:'pending',message:'Die Zuordnung wurde zwischenzeitlich geändert.'};
      row=persisted.rows[0];
    }
    const target=expectedCname(row.dns_records,hostname);
    if(!target) return {status:503,hostname,state:'pending',message:'Das DNS-Ziel konnte noch nicht ermittelt werden.'};
    const withZoneLock=async fn=>{
      const lock=await pool.connect();let held=false;
      try {const got=await lock.query("SELECT pg_try_advisory_lock(hashtextextended('xlpm-netcup-zone',0)) AS locked");held=got.rows[0].locked;if(!held)throw Error('DNS wird gerade aktualisiert.');return await fn();}
      finally {if(held)await lock.query("SELECT pg_advisory_unlock(hashtextextended('xlpm-netcup-zone',0))").catch(()=>{});lock.release();}
    };
    const resolveCname=services.checkCname||checkCname;
    const canonicalTarget=value=>value.toLowerCase().replace(/\.$/,'');
    const wildcardTarget=env.PLATFORM_WILDCARD_CNAME;
    const reuseWildcard=typeof wildcardTarget==='string' && wildcardTarget &&
      canonicalTarget(wildcardTarget)===canonicalTarget(target);
    if(reuseWildcard && await resolveCname(hostname,target)!==true) {
      return {status:202,hostname,state:'pending',message:'Der Wildcard-DNS-Eintrag wird noch geprüft.'};
    }
    if(!reuseWildcard) {
      const dnsResult=await (services.createDns||createLegacyCname)({...credentials,label,target,withZoneLock,enabled:true});
      if(dnsResult.status==='conflict')return {status:409,hostname,state:'pending',message:'Für diesen Namen bestehen widersprüchliche DNS-Einträge.'};
    }
    alias=await (services.refreshAlias||refreshAlias)({...config,aliasId:row.alias_id});
    const cname=await resolveCname(hostname,target);
    if(alias.state!=='VERIFIED'||cname!==true) return {status:202,hostname,state:'pending',message:'DNS und HTTPS werden eingerichtet. Bitte später erneut prüfen.'};
    if(!await (services.checkHttps||checkDeliveryHttps)(hostname)) {
      return {status:202,hostname,state:'pending',message:'DNS ist eingerichtet. Die HTTPS-Verbindung wird noch geprüft.'};
    }
    const bound=await pool.query(`INSERT INTO xlpm_delivery_hosts(hostname,page_id,verified_at,verified_until) SELECT $1,$2,now(),now()+interval '24 hours' WHERE EXISTS(SELECT 1 FROM xlpm_domain_claims c JOIN xlpm_platform_subdomains s ON s.hostname=c.hostname AND s.page_id=c.page_id JOIN xlpm_pages p ON p.id=c.page_id WHERE c.hostname=$1 AND c.page_id=$2 AND p.owner_id=$3 AND c.alias_id=$4 AND c.verification_nonce=$5 AND c.verification_until>now()) ON CONFLICT(hostname) DO UPDATE SET verified_at=now(),verified_until=now()+interval '24 hours' WHERE xlpm_delivery_hosts.page_id=EXCLUDED.page_id RETURNING hostname`,[hostname,pageId,userId,row.alias_id,nonce]);
    if(!bound.rowCount)return {status:409,hostname,state:'pending',message:'Domainzuordnung wurde zwischenzeitlich geändert.'};
    return {status:200,hostname,state:'active',message:'Subdomain ist verbunden.'};
  }catch{return {status:503,hostname,state:'pending',message:'Einrichtung vorübergehend nicht verfügbar. Bitte erneut prüfen.'};}
  finally {await pool.query('UPDATE xlpm_domain_claims SET verification_nonce=NULL,verification_until=NULL WHERE hostname=$1 AND page_id=$2 AND verification_nonce=$3',[hostname,pageId,nonce]).catch(()=>{});}
}

export async function reconcilePendingPlatformDomains({pool,env=process.env,limit=10,services={}}) {
  if(env.PLATFORM_SUBDOMAIN_ENABLED!=='true')return {checked:0,active:0,pending:0,unavailable:0};
  const rows=await pool.query(`SELECT s.hostname,s.page_id,p.owner_id FROM xlpm_platform_subdomains s JOIN xlpm_pages p ON p.id=s.page_id JOIN xlpm_domain_claims c ON c.hostname=s.hostname AND c.page_id=s.page_id LEFT JOIN xlpm_delivery_hosts h ON h.hostname=s.hostname AND h.page_id=s.page_id LEFT JOIN xlpm_domain_renewal_attempts a ON a.hostname=s.hostname WHERE h.hostname IS NULL ORDER BY a.attempted_at ASC NULLS FIRST,s.created_at LIMIT $1`,[limit]);
  const counts={checked:0,active:0,pending:0,unavailable:0};
  for(const row of rows.rows){
    counts.checked++;
    await pool.query(`INSERT INTO xlpm_domain_renewal_attempts(hostname,attempted_at) VALUES($1,now()) ON CONFLICT(hostname) DO UPDATE SET attempted_at=EXCLUDED.attempted_at`,[row.hostname]);
    const result=await reconcilePlatformSubdomain({pool,hostname:row.hostname,pageId:row.page_id,userId:row.owner_id,env,services});
    if(result.state==='active')counts.active++;else if(result.status===202)counts.pending++;else counts.unavailable++;
  }
  return counts;
}
