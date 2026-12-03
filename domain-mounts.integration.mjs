// Integration test uses only TEMP tables on one PostgreSQL connection.
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import pg from 'pg';
import {domainMountsMigration,setPublicationMount,listPublications} from './domain-mounts.mjs';

const exe='C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer\\bin\\wasmer.exe';
const env={...process.env,WASMER_DIR:'C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer-config'};
const [config]=JSON.parse(execFileSync(exe,['app','database','list','philipp_l_paulik/xlpm-staging-phpaulik','--format','json','--with-password'],{env,encoding:'utf8'}));
const db=new pg.Client({host:config.host,port:Number(config.port),user:config.username,password:config.password,database:config.name,ssl:{rejectUnauthorized:false},connectionTimeoutMillis:5000});
await db.connect();
try {
  await db.query(`CREATE TEMP TABLE xlpm_pages(id UUID PRIMARY KEY,owner_id UUID NOT NULL,title TEXT NOT NULL,project_kind TEXT NOT NULL);
    CREATE TEMP TABLE xlpm_delivery_hosts(hostname TEXT PRIMARY KEY,page_id UUID NOT NULL REFERENCES xlpm_pages(id) ON DELETE CASCADE,verified_at TIMESTAMPTZ,verified_until TIMESTAMPTZ);
    CREATE TEMP TABLE xlpm_domain_claims(hostname TEXT PRIMARY KEY,page_id UUID NOT NULL,alias_id TEXT);`);
  await db.query(domainMountsMigration.replace('CREATE TABLE IF NOT EXISTS','CREATE TEMP TABLE'));
  const user=randomUUID(),other=randomUUID(),root=randomUUID(),lp1=randomUUID(),lp2=randomUUID(),foreign=randomUUID(),host='test-only.example';
  await db.query(`INSERT INTO xlpm_pages VALUES ($1,$5,'Root','code'),($2,$5,'LP 1','code'),($3,$5,'LP 2','code'),($4,$6,'Andere','code')`,[root,lp1,lp2,foreign,user,other]);
  await db.query("INSERT INTO xlpm_delivery_hosts VALUES($1,$2,now(),now()+interval '1 day')",[host,root]);
  await db.query('INSERT INTO xlpm_domain_claims VALUES($1,$2,$3)',[host,root,'daa_test']);
  const pool={query:db.query.bind(db),connect:async()=>({query:db.query.bind(db),release(){}})};
  const mount=(id,owner,prefix,remove=false)=>setPublicationMount({pool,userId:owner,pageId:id,hostname:host,prefix,remove});
  assert.equal((await mount(foreign,other,'/lp1')).status,404);
  assert.equal((await mount(foreign,user,'/lp1')).status,404);
  assert.equal((await mount(lp1,user,'/lp1')).status,200);
  assert.equal((await mount(lp1,user,'/lp1')).status,200);
  assert.equal((await mount(lp2,user,'/lp1')).status,409);
  assert.equal((await mount(lp2,user,'/lp2')).status,200);
  const listed=await listPublications(pool,lp1,user);assert.equal(listed.domains[0].status,'active');assert.equal(listed.mounts[0].prefix,'/lp1');
  assert.equal(await listPublications(pool,lp1,other),null);
  assert.equal((await mount(lp2,user,'/lp1',true)).status,404);
  assert.equal((await mount(lp1,user,'/lp1',true)).status,200);
  await db.query('DELETE FROM xlpm_pages WHERE id=$1',[root]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM xlpm_domain_mounts')).rows[0].n,0);
  console.log('Domain-Mount PostgreSQL integration passed using TEMP tables.');
}finally{await db.end()}
