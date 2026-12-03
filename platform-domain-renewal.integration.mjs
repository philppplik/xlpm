// Opt-in live PostgreSQL semantics check using session-local temp tables only.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import pg from 'pg';
import {renewPlatformDomains,platformDomainMigration} from './platform-domain-renewal.mjs';
import {renewDomains} from './domain-renewal.mjs';

const exe='C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer\\bin\\wasmer.exe';
const env={...process.env,WASMER_DIR:'C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer-config'};
const [db]=JSON.parse(execFileSync(exe,['app','database','list','philipp_l_paulik/xlpm-staging-phpaulik','--format','json','--with-password'],{env,encoding:'utf8'}));
const client=new pg.Client({host:db.host,port:Number(db.port),user:db.username,password:db.password,database:db.name,ssl:{rejectUnauthorized:false},connectionTimeoutMillis:5000});
await client.connect();
try {
  await client.query(`CREATE TEMP TABLE xlpm_platform_subdomains(hostname text,page_id text);
    CREATE TEMP TABLE xlpm_domain_claims(hostname text,page_id text,alias_id text,dns_records jsonb,challenge text);
    CREATE TEMP TABLE xlpm_delivery_hosts(hostname text,page_id text,verified_until timestamptz);
    CREATE TEMP TABLE xlpm_domain_renewal_attempts(hostname text PRIMARY KEY,attempted_at timestamptz);
    INSERT INTO xlpm_platform_subdomains VALUES ('kunde.xlpm.de','p');
    INSERT INTO xlpm_domain_claims VALUES ('kunde.xlpm.de','p','daa_123','[{"recordType":"CNAME","host":"kunde.xlpm.de","value":"target.wasmer.app"}]','challenge');
    INSERT INTO xlpm_delivery_hosts VALUES ('kunde.xlpm.de','p',now()+interval '1 hour');`);
  const pool={query:client.query.bind(client)};
  const opts={pool,appId:'da_123',token:'test',alias:async()=>({state:'VERIFIED'}),cname:async()=>true};
  await client.query(`INSERT INTO xlpm_domain_claims VALUES ('external.example.com','q','daa_456','[{"recordType":"CNAME","host":"external.example.com","value":"target.wasmer.app"}]','external-proof');
    INSERT INTO xlpm_delivery_hosts VALUES ('external.example.com','q',now()+interval '1 hour')`);
  const checked=[];
  const external=await renewDomains({...opts,ownership:async(host)=>{checked.push(host);return true;}});
  assert.equal(external.renewed,1);
  assert.deepEqual(checked,['external.example.com']);
  assert.equal((await renewPlatformDomains(opts)).renewed,1);
  let {rows}=await client.query("SELECT verified_until>now()+interval '23 hours' AS ok FROM xlpm_delivery_hosts WHERE hostname='kunde.xlpm.de'");
  assert.equal(rows[0].ok,true);
  await client.query("UPDATE xlpm_delivery_hosts SET verified_until=now()+interval '1 hour' WHERE hostname='kunde.xlpm.de'");
  assert.equal((await renewPlatformDomains({...opts,cname:async()=>false})).revoked,1);
  ({rows}=await client.query("SELECT verified_until<=now() AS ok FROM xlpm_delivery_hosts WHERE hostname='kunde.xlpm.de'"));
  assert.equal(rows[0].ok,true);
  await client.query('DELETE FROM xlpm_platform_subdomains');
  assert.equal((await renewPlatformDomains(opts)).checked,0);
  await client.query(`DROP TABLE xlpm_platform_subdomains; DROP TABLE xlpm_domain_claims;
    CREATE TEMP TABLE xlpm_pages(id uuid PRIMARY KEY);
    CREATE TEMP TABLE xlpm_domain_claims(hostname text PRIMARY KEY,page_id uuid REFERENCES xlpm_pages(id) ON DELETE CASCADE)`);
  await client.query(platformDomainMigration.replace('CREATE TABLE IF NOT EXISTS','CREATE TEMP TABLE IF NOT EXISTS'));
  await client.query(`INSERT INTO xlpm_pages VALUES ('00000000-0000-4000-8000-000000000001');
    INSERT INTO xlpm_domain_claims VALUES ('kunde.xlpm.de','00000000-0000-4000-8000-000000000001');
    INSERT INTO xlpm_platform_subdomains(hostname,page_id) VALUES ('kunde.xlpm.de','00000000-0000-4000-8000-000000000001');
    DELETE FROM xlpm_pages WHERE id='00000000-0000-4000-8000-000000000001'`);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM xlpm_platform_subdomains')).rows[0].n,0);
  console.log('Domain renewal: PostgreSQL queue separation, provenance, renewal and revocation verified.');
} finally {await client.end();}
