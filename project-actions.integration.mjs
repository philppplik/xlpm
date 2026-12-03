// Opt-in integration: all tables are temporary, confined to this connection.
import assert from 'node:assert/strict';
import pg from 'pg';
import {execFileSync} from 'node:child_process';
import {renameProject,unpublishProject,deleteProject} from './project-actions.mjs';
const exe='C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer\\bin\\wasmer.exe';
const env={...process.env,WASMER_DIR:'C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer-config'};
const [db]=JSON.parse(execFileSync(exe,['app','database','list','philipp_l_paulik/xlpm-staging-phpaulik','--format','json','--with-password'],{env,encoding:'utf8'}));
const client=new pg.Client({host:db.host,port:Number(db.port),user:db.username,password:db.password,database:db.name,ssl:{rejectUnauthorized:false},connectionTimeoutMillis:5000});
await client.connect();
try {
  await client.query(`CREATE TEMP TABLE xlpm_pages (id text primary key,owner_id text,title text,slug text,project_kind text,published_at timestamptz,published_code_release text,published_title text,published_content text,published_slug text,updated_at timestamptz);
    CREATE TEMP TABLE xlpm_domain_claims (page_id text references xlpm_pages(id),alias_id text);
    CREATE TEMP TABLE xlpm_delivery_hosts (page_id text references xlpm_pages(id));
    INSERT INTO xlpm_pages VALUES ('p','owner','Alt','slug','code',now(),'release','Titel','Inhalt','slug',now());`);
  const pool={query:client.query.bind(client),connect:async()=>({query:client.query.bind(client),release(){}})};
  assert.equal((await renameProject(pool,'p','other','Fremd')).status,404);
  assert.equal((await renameProject(pool,'p','owner','Neu')).page.title,'Neu');
  assert.equal((await unpublishProject(pool,'p','other')).status,404);
  assert.equal((await unpublishProject(pool,'p','owner')).page.published_at,null);
  await client.query("INSERT INTO xlpm_domain_claims VALUES ('p',NULL)");
  assert.equal((await deleteProject(pool,'p','owner')).status,409);
  await client.query('DELETE FROM xlpm_domain_claims');
  assert.equal((await deleteProject(pool,'p','other')).status,404);
  assert.equal((await deleteProject(pool,'p','owner')).status,200);
  assert.equal((await client.query('SELECT * FROM xlpm_pages')).rowCount,0);
  console.log('Projektaktionen: PostgreSQL Eigentümerprüfung, Rücknahme und Löschschutz erfolgreich.');
} finally {await client.end();}
