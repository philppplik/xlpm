// Opt-in: uses session-local PostgreSQL tables; does not alter application data.
import assert from 'node:assert/strict';
import pg from 'pg';
import {execFileSync} from 'node:child_process';
import {getSubdomainAvailability} from './subdomain-availability.mjs';

const exe='C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer\\bin\\wasmer.exe';
const env={...process.env,WASMER_DIR:'C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer-config'};
const [db]=JSON.parse(execFileSync(exe,['app','database','list','philipp_l_paulik/xlpm-staging-phpaulik','--format','json','--with-password'],{env,encoding:'utf8'}));
const client=new pg.Client({host:db.host,port:Number(db.port),user:db.username,password:db.password,database:db.name,ssl:{rejectUnauthorized:false},connectionTimeoutMillis:5000});
await client.connect();
try {
  await client.query(`CREATE TEMP TABLE xlpm_pages (id text,owner_id text,project_kind text);
    CREATE TEMP TABLE xlpm_domain_claims (hostname text,claim_until timestamptz,alias_id text,verification_until timestamptz);
    CREATE TEMP TABLE xlpm_delivery_hosts (hostname text);
    INSERT INTO xlpm_pages VALUES ('page','owner','code');`);
  const check=()=>getSubdomainAvailability({pool:client,pageId:'page',userId:'owner',label:'my-project'});
  assert.equal((await check()).available,true);
  await client.query("INSERT INTO xlpm_domain_claims VALUES ('my-project.xlpm.de',now()-interval '1 minute',NULL,NULL)");
  assert.equal((await check()).available,false);
  await client.query("UPDATE xlpm_domain_claims SET verification_until=now()+interval '1 minute'");
  assert.equal((await check()).available,false);
  await client.query("UPDATE xlpm_domain_claims SET verification_until=NULL,alias_id='alias'");
  assert.equal((await check()).available,false);
  await client.query("DELETE FROM xlpm_domain_claims; INSERT INTO xlpm_delivery_hosts VALUES ('my-project.xlpm.de')");
  assert.equal((await check()).available,false);
  assert.equal(await getSubdomainAvailability({pool:client,pageId:'page',userId:'other',label:'my-project'}),null);
  console.log('Subdomain availability: expired, active verification, alias, delivery and ownership checks passed.');
} finally {await client.end();}
