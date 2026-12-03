// Uses only session-local PostgreSQL temporary tables.
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import pg from 'pg';
import {resolveDelivery} from './delivery-routing.mjs';
const env={...process.env,WASMER_DIR:'C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer-config'};
const [c]=JSON.parse(execFileSync('C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer\\bin\\wasmer.exe',['app','database','list','philipp_l_paulik/xlpm-staging-phpaulik','--format','json','--with-password'],{env,encoding:'utf8'}));
const db=new pg.Client({host:c.host,port:+c.port,user:c.username,password:c.password,database:c.name,ssl:{rejectUnauthorized:false}});
await db.connect();
try {
 await db.query(`CREATE TEMP TABLE xlpm_delivery_hosts(hostname text,page_id text,verified_at timestamptz,verified_until timestamptz);
 CREATE TEMP TABLE xlpm_pages(id text,owner_id text,published_code_release text);
 CREATE TEMP TABLE xlpm_domain_mounts(hostname text,prefix text,page_id text);
 CREATE TEMP TABLE xlpm_code_releases(id text,page_id text,files jsonb,resource_origins jsonb);
 CREATE TEMP TABLE xlpm_domain_claims(hostname text);`);
 await db.query(`INSERT INTO xlpm_delivery_hosts VALUES('kunde.xlpm.de','root',now(),now()+interval '1 hour');
 INSERT INTO xlpm_pages VALUES('root','u1','r0'),('first','u1','r1'),('nested','u1','r2'),('foreign','u2','r3'),('unpublished','u1',NULL);
 INSERT INTO xlpm_code_releases VALUES ('r0','root','[{"path":"index.html","content":"root"}]','{}'),('r1','first','[{"path":"index.html","content":"one"},{"path":"a/index.html","content":"nested page"}]','{}'),('r2','nested','[{"path":"index.html","content":"two"}]','{}'),('r3','foreign','[{"path":"index.html","content":"private"}]','{}');
 INSERT INTO xlpm_domain_mounts VALUES('kunde.xlpm.de','/lp1','first'),('kunde.xlpm.de','/lp1/spezial','nested'),('kunde.xlpm.de','/fremd','foreign'),('kunde.xlpm.de','/offline','unpublished');`);
 assert.equal((await resolveDelivery(db,'kunde.xlpm.de','index.html')).file.content,'root');
 assert.equal((await resolveDelivery(db,'kunde.xlpm.de','lp1/index.html')).file.content,'one');
 assert.equal((await resolveDelivery(db,'kunde.xlpm.de','lp1/a/index.html')).file.content,'nested page');
 assert.equal((await resolveDelivery(db,'kunde.xlpm.de','lp1/spezial/index.html')).file.content,'two');
 assert.equal(await resolveDelivery(db,'kunde.xlpm.de','offline/index.html'),null);
 assert.equal(await resolveDelivery(db,'kunde.xlpm.de','fremd/index.html'),null);
 await db.query("UPDATE xlpm_delivery_hosts SET verified_until=now()-interval '1 second'");
 assert.equal(await resolveDelivery(db,'kunde.xlpm.de','lp1/index.html'),null);
 console.log('Routing-Integration mit temporären Tabellen erfolgreich.');
} finally { await db.end(); }
