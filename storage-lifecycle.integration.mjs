import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {collectBlobs,collectExpiredUploads,registerUploads,uploadMigration} from './large-files.mjs';
import {deleteProject} from './project-actions.mjs';

// TEST_PGLITE_MODULE can point to an isolated PGlite installation for offline runs.
// With a PostgreSQL test DSN, all relations are connection-local temporary tables.
const embedded=process.env.TEST_PGLITE_MODULE;
if(!embedded&&!process.env.TEST_DATABASE_URL)throw Error('Set TEST_PGLITE_MODULE or TEST_DATABASE_URL.');
const db=embedded?new (await import(embedded)).PGlite():new pg.Client({connectionString:process.env.TEST_DATABASE_URL});
if(!embedded)await db.connect();
const sql=statement=>embedded?db.exec(statement):db.query(statement);
const query=(statement,args)=>db.query(statement,args);
const resultCount=result=>result.rowCount??result.affectedRows;
const session={query:async(statement,args)=>{
  const result=await query(statement,args);
  return {...result,rowCount:result.command==='SELECT'||statement.startsWith('SELECT')?result.rows.length:resultCount(result)};
},release(){}};
try{
  await sql(`CREATE TEMP TABLE xlpm_users(id uuid PRIMARY KEY);
    CREATE TEMP TABLE xlpm_pages(id uuid PRIMARY KEY,owner_id uuid,published_code_release uuid);
    CREATE TEMP TABLE xlpm_code_files(page_id uuid REFERENCES xlpm_pages ON DELETE CASCADE,path text);
    CREATE TEMP TABLE xlpm_code_releases(page_id uuid REFERENCES xlpm_pages ON DELETE CASCADE,files jsonb,source_files jsonb);
    CREATE TEMP TABLE xlpm_domain_claims(page_id uuid);
    CREATE TEMP TABLE xlpm_delivery_hosts(page_id uuid);`);
  await sql(uploadMigration.replaceAll('CREATE TABLE IF NOT EXISTS','CREATE TEMP TABLE IF NOT EXISTS'));
  const owner=randomUUID(),page=randomUUID(),other=randomUUID();
  await query('INSERT INTO xlpm_pages VALUES ($1,$3,NULL),($2,$3,NULL)',[page,other,owner]);
  let writePart;
  registerUploads({get(){},post(){},delete(){},put(...handlers){writePart=handlers.at(-1);}},{
    pool:session,wrap:fn=>fn,requireUser(){},raw(){},init:async()=>{}
  });
  const staged=randomUUID();
  await query("INSERT INTO xlpm_file_blobs(id,page_id,size,expires_at) VALUES($1,$2,1,now()+interval '5 minutes')",[staged,page]);
  const req={params:{id:page,blob:staged,part:'0'},user:{id:owner},body:Buffer.from('a')};
  const res={sendStatus:status=>assert.equal(status,204)};
  await writePart(req,res);
  await writePart(req,res);
  const lease=(await query("SELECT received,expires_at>now()+interval '119 minutes' AS renewed FROM xlpm_file_blobs WHERE id=$1",[staged])).rows[0];
  assert.deepEqual(lease,{received:1,renewed:true});
  await query('DELETE FROM xlpm_file_blobs WHERE id=$1',[staged]);
  const ids={};
  for(const name of ['removed','draft','live','historicalSource','pending','expired','neighbour']){
    const id=ids[name]=randomUUID();
    const attached=!['pending','expired'].includes(name);
    await query(`INSERT INTO xlpm_file_blobs(id,page_id,size,received,attached,expires_at)
      VALUES($1,$2,1,1,$3,now()+$4::interval)`,[id,name==='neighbour'?other:page,attached,name==='pending'?'1 hour':'-1 hour']);
    await query("INSERT INTO xlpm_blob_parts VALUES($1,0,'a')",[id]);
  }
  await query("INSERT INTO xlpm_code_files VALUES ($1,'keep',$2),($1,'remove',$3)",[page,ids.draft,ids.removed]);
  const manifest=id=>JSON.stringify([{path:'asset',blobId:id,size:1}]);
  await query('INSERT INTO xlpm_code_releases VALUES($1,$2,NULL),($1,\'[]\',$3)',[page,manifest(ids.live),manifest(ids.historicalSource)]);
  await query("DELETE FROM xlpm_code_files WHERE page_id=$1 AND path='remove'",[page]);
  await collectBlobs(session,page);
  const remaining=async()=>new Set((await query('SELECT id FROM xlpm_blob_parts')).rows.map(row=>row.id));
  assert.deepEqual(await remaining(),new Set([ids.draft,ids.live,ids.historicalSource,ids.pending,ids.neighbour]));
  await query("UPDATE xlpm_file_blobs SET expires_at=now()-interval '1 second' WHERE id=$1",[ids.pending]);
  await collectExpiredUploads(session);
  assert.deepEqual(await remaining(),new Set([ids.draft,ids.live,ids.historicalSource,ids.neighbour]));
  assert.equal((await deleteProject({connect:async()=>session},page,owner)).status,200);
  assert.deepEqual(await remaining(),new Set([ids.neighbour]));
  assert.equal((await query('SELECT * FROM xlpm_code_releases')).rows.length,0);
  console.log('Passed draft replacement, release retention, expiry, cascades and project isolation.');
}finally{if(embedded)await db.close();else await db.end();}
