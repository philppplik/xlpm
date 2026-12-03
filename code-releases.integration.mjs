// Opt-in integration test: creates only session-local PostgreSQL temp tables.
import assert from 'node:assert/strict';
import pg from 'pg';
import {execFileSync} from 'node:child_process';
import {listCodeReleases,restoreCodeRelease} from './code-releases.mjs';
const exe='C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer\\bin\\wasmer.exe';
const env={...process.env,WASMER_DIR:'C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer-config'};
const [db]=JSON.parse(execFileSync(exe,['app','database','list','philipp_l_paulik/xlpm-staging-phpaulik','--format','json','--with-password'],{env,encoding:'utf8'}));
const client=new pg.Client({host:db.host,port:Number(db.port),user:db.username,password:db.password,database:db.name,ssl:{rejectUnauthorized:false},connectionTimeoutMillis:5000});
await client.connect();
try {
  await client.query(`CREATE TEMP TABLE xlpm_pages(id text,owner_id text,project_kind text,published_code_release text,published_at timestamptz,resource_origins jsonb);
    CREATE TEMP TABLE xlpm_code_files(page_id text,path text,content text,blob_id uuid);
    CREATE TEMP TABLE xlpm_file_blobs(id uuid,size bigint);
    CREATE TEMP TABLE xlpm_project_metrics(page_id text,day date DEFAULT CURRENT_DATE,restores bigint DEFAULT 0,PRIMARY KEY(page_id,day));
    CREATE TEMP TABLE xlpm_code_releases(id text,page_id text,files jsonb,source_files jsonb,resource_origins jsonb,created_at timestamptz DEFAULT now());`);
  const files=[{path:'index.html',content:'First'}];
  await client.query(`INSERT INTO xlpm_pages VALUES('page-a','owner-a','code','release-1',now(),'{}');
    INSERT INTO xlpm_code_files VALUES('page-a','index.html','First');
    INSERT INTO xlpm_code_releases(id,page_id,files,resource_origins) VALUES('release-1','page-a','[{"path":"index.html","content":"First"}]','{}'),('release-other','other','[]','{}');`);
  const pool={query:client.query.bind(client),connect:async()=>({query:client.query.bind(client),release(){}})};
  assert.equal((await listCodeReleases(pool,'page-a','owner-a')).draftChanged,false);
  assert.equal(await listCodeReleases(pool,'page-a','other'),null);
  await client.query("UPDATE xlpm_code_files SET content='Changed' WHERE page_id='page-a'");
  assert.equal((await listCodeReleases(pool,'page-a','owner-a')).draftChanged,true);
  assert.equal(await restoreCodeRelease(pool,'page-a','owner-a','release-other'),null);
  assert.equal(await restoreCodeRelease(pool,'page-a','other','release-1'),null);
  assert.ok(await restoreCodeRelease(pool,'page-a','owner-a','release-1'));
  assert.equal((await client.query('SELECT restores::int AS n FROM xlpm_project_metrics')).rows[0].n,1);
  const result=await client.query("SELECT content FROM xlpm_code_files WHERE page_id='page-a'");
  assert.equal(result.rows[0].content,'Changed');
  console.log('PostgreSQL owner isolation, draft change and release restore verified.');
} finally {await client.end();}
