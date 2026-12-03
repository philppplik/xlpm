// Opt-in integration against session-local PostgreSQL tables only.
import assert from 'node:assert/strict';
import pg from 'pg';
import {execFileSync} from 'node:child_process';
import {applyAiProposal,snapshot} from './ai-service.mjs';
const exe='C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer\\bin\\wasmer.exe';
const env={...process.env,WASMER_DIR:'C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer-config'};
const [db]=JSON.parse(execFileSync(exe,['app','database','list','philipp_l_paulik/xlpm-staging-phpaulik','--format','json','--with-password'],{env,encoding:'utf8'}));
const client=new pg.Client({host:db.host,port:Number(db.port),user:db.username,password:db.password,database:db.name,ssl:{rejectUnauthorized:false},connectionTimeoutMillis:5000});
await client.connect();
try{
 await client.query(`CREATE TEMP TABLE xlpm_pages(id uuid,owner_id text,project_kind text,files_revision bigint,updated_at timestamptz);
 CREATE TEMP TABLE xlpm_code_files(page_id uuid,path text,content text);
 INSERT INTO xlpm_pages VALUES('01234567-89ab-4def-8123-0123456789ab','owner','code',0,now());
 INSERT INTO xlpm_code_files VALUES('01234567-89ab-4def-8123-0123456789ab','index.html','before');`);
 const pool={query:client.query.bind(client),connect:async()=>({query:client.query.bind(client),release(){}})};
 const pageId='01234567-89ab-4def-8123-0123456789ab',files=[{path:'index.html',content:'after'}];
 assert.equal(await snapshot(pool,'other',pageId),null);
 assert.equal((await applyAiProposal({pool,userId:'other',pageId,revision:'0',files})).status,404);
 assert.equal((await applyAiProposal({pool,userId:'owner',pageId,revision:'0',files})).status,200);
 assert.equal((await applyAiProposal({pool,userId:'owner',pageId,revision:'0',files})).status,409);
 assert.equal((await snapshot(pool,'owner',pageId)).files[0].content,'after');
 console.log('AI proposal ownership and revision isolation verified with PostgreSQL.');
}finally{await client.end();}
