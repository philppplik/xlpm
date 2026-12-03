// Scheduled job entrypoint. A disabled service exits without connecting; once
// enabled, missing configuration and provider failures remain visible errors.
import pg from 'pg';
import { pathToFileURL } from 'node:url';
import { renewDomains } from './domain-renewal.mjs';
import { renewPlatformDomains, platformDomainMigration } from './platform-domain-renewal.mjs';
import { reconcilePendingPlatformDomains } from './platform-provision.mjs';
import { collectExpiredUploads } from './large-files.mjs';

export async function runRenewalJob({ env = process.env, Pool = pg.Pool, renew = renewDomains, renewPlatform = renewPlatformDomains, reconcilePlatform = reconcilePendingPlatformDomains, log = console.log } = {}) {
  const externalEnabled=env.DOMAIN_SELF_SERVICE_ENABLED==='true';
  const platformEnabled=env.PLATFORM_SUBDOMAIN_ENABLED==='true';
  if (!externalEnabled && !platformEnabled) {
    log(JSON.stringify({job:'domain-renewal',skipped:'disabled'}));
    return {skipped:'disabled'};
  }
  const keys = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USERNAME', 'DB_PASSWORD', 'WASMER_DELIVERY_APP_ID', 'WASMER_DOMAIN_TOKEN'];
  if(platformEnabled) keys.push('NETCUP_CUSTOMER_NUMBER','NETCUP_LEGACY_API_KEY','NETCUP_LEGACY_API_PASSWORD');
  if (keys.some(key => typeof env[key] !== 'string' || !env[key])) throw new Error('Domain renewal is not configured');
  const port = Number(env.DB_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^da_[A-Za-z0-9]+$/.test(env.WASMER_DELIVERY_APP_ID)) throw new Error('Domain renewal configuration is invalid');
  const pool = new Pool({host:env.DB_HOST, port, database:env.DB_NAME, user:env.DB_USERNAME, password:env.DB_PASSWORD, ssl:{rejectUnauthorized:false}, connectionTimeoutMillis:5000, max:2});
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS xlpm_domain_renewal_attempts (hostname TEXT PRIMARY KEY, attempted_at TIMESTAMPTZ NOT NULL)`);
    // Create provenance before either queue runs; failure aborts both queues.
    await pool.query(platformDomainMigration);
    await collectExpiredUploads(pool).then(result=>{
      if(result?.rowCount)log(JSON.stringify({job:'upload-cleanup',removed:result.rowCount}));
    }).catch(error=>console.error('Upload cleanup:',error.message));
    const options={pool, appId:env.WASMER_DELIVERY_APP_ID, token:env.WASMER_DOMAIN_TOKEN, limit:10, timeoutMs:5000};
    const result = externalEnabled ? await renew(options) : {skipped:'disabled'};
    const platform = platformEnabled ? await renewPlatform(options) : {skipped:'disabled'};
    const pending = platformEnabled ? await reconcilePlatform({pool,env,limit:10}) : {skipped:'disabled'};
    log(JSON.stringify({job:'domain-renewal',external:result,platform,pending}));
    // Fail the job so Wasmer can retry and operators can observe intermittent
    // DNS/API failures rather than silently letting leases expire.
    if (result.unavailable || platform.unavailable || pending.unavailable) throw new Error('Domain renewal had unavailable checks');
    return {...result, platform, pending};
  } finally { await pool.end(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runRenewalJob().catch(error => { console.error(error.message); process.exitCode=1; });
}
