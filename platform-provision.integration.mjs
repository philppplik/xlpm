// Opt-in PostgreSQL test using temporary tables; no persistent customer data.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import pg from 'pg';
import {provisionPlatformSubdomain} from './platform-provision.mjs';
const exe='C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer\\bin\\wasmer.exe';
const env={...process.env,WASMER_DIR:'C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer-config'};
const [db]=JSON.parse(execFileSync(exe,['app','database','list','philipp_l_paulik/xlpm-staging-phpaulik','--format','json','--with-password'],{env,encoding:'utf8'}));
const client=new pg.Client({host:db.host,port:Number(db.port),user:db.username,password:db.password,database:db.name,ssl:{rejectUnauthorized:false},connectionTimeoutMillis:5000});
await client.connect();
try {
  await client.query(`CREATE TEMP TABLE xlpm_pages(id uuid primary key,owner_id uuid,project_kind text);
  CREATE TEMP TABLE xlpm_domain_claims(hostname text primary key,page_id uuid,challenge text,claim_until timestamptz,alias_id text,dns_records jsonb default '[]'::jsonb,verification_nonce text,verification_until timestamptz);
  CREATE TEMP TABLE xlpm_platform_subdomains(hostname text primary key,page_id uuid,created_at timestamptz default now(),alias_creation_started_at timestamptz);
  CREATE TEMP TABLE xlpm_delivery_hosts(hostname text primary key,page_id uuid,verified_at timestamptz,verified_until timestamptz);
  INSERT INTO xlpm_pages VALUES('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','code')`);
  const wrapped={query:client.query.bind(client),release(){}};
  const pool={query:client.query.bind(client),connect:async()=>wrapped};
  const hostname='kunden-test.xlpm.de',records=[{recordType:'CNAME',host:hostname,value:'edge.wasmer.app'}];
  const opts={pool,pageId:'11111111-1111-4111-8111-111111111111',userId:'22222222-2222-4222-8222-222222222222',label:'kunden-test',env:{PLATFORM_SUBDOMAIN_ENABLED:'true',WASMER_DELIVERY_APP_ID:'da_123',WASMER_DOMAIN_TOKEN:'test',NETCUP_CUSTOMER_NUMBER:'1',NETCUP_LEGACY_API_KEY:'test',NETCUP_LEGACY_API_PASSWORD:'test'},services:{readZone:async()=>[],createAlias:async()=>({id:'daa_1',expectedDnsRecords:records}),createDns:async()=>({status:'created'}),refreshAlias:async()=>({state:'VERIFIED'}),checkHttps:async()=>true,checkCname:async()=>true}};
  assert.equal((await provisionPlatformSubdomain(opts)).state,'active');
  assert.equal((await provisionPlatformSubdomain(opts)).state,'active');
  const found=await client.query('SELECT hostname FROM xlpm_delivery_hosts WHERE hostname=$1 AND verified_until>now()',[hostname]);assert.equal(found.rowCount,1);
  console.log('Provisionierung mit temporären PostgreSQL-Tabellen bestanden.');
} finally {await client.end();}
