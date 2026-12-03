import crypto from 'node:crypto';
import {isBlobId,lockStorage,storageUsage} from './large-files.mjs';

export const projectDatabaseMigration = `
  ALTER TABLE xlpm_pages ADD COLUMN IF NOT EXISTS database_bytes bigint NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS xlpm_data_collections (
    project_id uuid NOT NULL REFERENCES xlpm_pages(id) ON DELETE CASCADE,
    slug text NOT NULL, public_read boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (project_id,slug)
  );
  CREATE TABLE IF NOT EXISTS xlpm_data_records (
    project_id uuid NOT NULL, collection text NOT NULL, id uuid NOT NULL,
    data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (project_id,collection,id),
    FOREIGN KEY (project_id,collection) REFERENCES xlpm_data_collections(project_id,slug) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS xlpm_data_keys (
    project_id uuid NOT NULL REFERENCES xlpm_pages(id) ON DELETE CASCADE,
    id uuid NOT NULL, key_hash text NOT NULL, label text NOT NULL, scope text NOT NULL CHECK(scope IN ('read','write')),
    created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (project_id,id), UNIQUE(project_id,key_hash)
  );
  CREATE INDEX IF NOT EXISTS xlpm_data_records_recent ON xlpm_data_records(project_id,collection,created_at DESC,id DESC);
  ALTER TABLE xlpm_data_collections ENABLE ROW LEVEL SECURITY;
  ALTER TABLE xlpm_data_records ENABLE ROW LEVEL SECURITY;
  ALTER TABLE xlpm_data_keys ENABLE ROW LEVEL SECURITY;
  ALTER TABLE xlpm_data_collections FORCE ROW LEVEL SECURITY;
  ALTER TABLE xlpm_data_records FORCE ROW LEVEL SECURITY;
  ALTER TABLE xlpm_data_keys FORCE ROW LEVEL SECURITY;
  DO $xlpm_project_data$
  DECLARE relation text;
  BEGIN
    FOREACH relation IN ARRAY ARRAY['xlpm_data_collections','xlpm_data_records','xlpm_data_keys'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname=current_schema() AND tablename=relation AND policyname='xlpm_project_data_scope') THEN
        EXECUTE format('CREATE POLICY xlpm_project_data_scope ON %I USING (project_id::text = current_setting(%L, true))',relation,'xlpm.project_id');
      END IF;
    END LOOP;
  END $xlpm_project_data$;
`;

const fields='id,data,created_at,updated_at';
const slugPattern=/^[a-z][a-z0-9-]{0,47}$/;
const keyPattern=/^xlpm_live_[0-9a-f]{64}$/;
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const outcome=(status,message,value)=>({status,message,value});
export function encodeRecord(value) {
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const json=JSON.stringify(value);
  return Buffer.byteLength(json,'utf8')<=32_000 ? json : null;
}
function failure(res,status,message,code){
  return res.status(status).type('application/problem+json').json({
    type:'about:blank',title:message,detail:message,status,message,...(code?{code}:{})
  });
}
function respond(res,result){
  if(result.status>=400)return failure(res,result.status,result.message,result.value);
  if(result.status===204)return res.status(204).end();
  return res.status(result.status).json(result.value);
}
function methodReads(method){return method==='GET'||method==='HEAD';}

async function withProject(pool,req,external,action) {
  const id=req.params.id?.toLowerCase();
  if(!isBlobId(id))return outcome(400,'Ungültige Projekt-ID.');
  const method=req.method,reading=methodReads(method),bearer=req.get('Authorization');
  const token=bearer?.startsWith('Bearer ')?bearer.slice(7):null;
  if(external&&((bearer&&!keyPattern.test(token||''))||(!reading&&!token)))return outcome(401,'Ein gültiger Projekt-API-Schlüssel ist erforderlich.');
  const db=await pool.connect();
  try{
    await db.query('BEGIN');
    const owner=external?null:req.user.id;
    const args=owner?[id,owner]:[id];
    const where='id=$1'+(owner?' AND owner_id=$2':'');
    let {rows:[project]}=await db.query('SELECT owner_id FROM xlpm_pages WHERE '+where,args);
    let result;
    if(!project)result=outcome(404,'Projekt nicht gefunden.');
    else {
      await db.query("SELECT set_config('xlpm.project_id',$1,true)",[id]);
      let scope=owner?'owner':null;
      if(external&&token&&project){
        const {rows:[key]}=await db.query('SELECT scope FROM xlpm_data_keys WHERE project_id=$1 AND key_hash=$2',[id,hash(token)]);
        scope=key?.scope;
        if(!scope)result=outcome(401,'Projekt-API-Schlüssel unbekannt oder widerrufen.');
        else if(!reading&&scope!=='write')result=outcome(403,'Dieser Projekt-API-Schlüssel darf nur lesen.');
      }
      if(!result&&!reading){
        await lockStorage(db,project.owner_id);
        ({rows:[project]}=await db.query('SELECT owner_id FROM xlpm_pages WHERE '+where+' FOR UPDATE',args));
        if(!project)result=outcome(404,'Projekt nicht gefunden.');
        else if(external&&token){
          const {rows:[key]}=await db.query('SELECT scope FROM xlpm_data_keys WHERE project_id=$1 AND key_hash=$2',[id,hash(token)]);
          if(!key||key.scope!=='write')result=outcome(401,'Projekt-API-Schlüssel unbekannt oder widerrufen.');
        }
      }
      if(!result)result=await action({db,id,project,scope});
    }
    await db.query(result.status>=400?'ROLLBACK':'COMMIT');
    return result;
  }catch(error){await db.query('ROLLBACK').catch(()=>{});throw error;}
  finally{db.release();}
}
async function adjustQuota(db,id,owner,bytes) {
  if(!bytes)return true;
  await db.query('UPDATE xlpm_pages SET database_bytes=database_bytes+$2::bigint WHERE id=$1',[id,bytes]);
  if(bytes<0)return true;
  const storage=await storageUsage(db,owner);
  return storage.used<=storage.limit;
}
async function writeRecord(db,id,collection,recordId,json,merge) {
  if(!recordId){
    return (await db.query(`INSERT INTO xlpm_data_records(project_id,collection,id,data)
      VALUES($1,$2,$3,$4::jsonb) RETURNING `+fields,[id,collection,crypto.randomUUID(),json])).rows[0];
  }
  const expression=merge?'data || $4::jsonb':'$4::jsonb';
  return (await db.query(`UPDATE xlpm_data_records SET data=`+expression+`, updated_at=now()
    WHERE project_id=$1 AND collection=$2 AND id=$3 RETURNING `+fields,[id,collection,recordId,json])).rows[0];
}
export function registerProjectDatabase(app,{pool,wrap,requireUser,init}){
  const own='/api/projects/:id/backend';
  const external='/v1/projects/:id/collections/:collection/records';
  const endpoint=(action,forExternal=false)=>wrap(async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(forExternal)await init();
    const result=await withProject(pool,req,forExternal,ctx=>action(ctx,req,res));
    return respond(res,result);
  });

  app.get('/v1/health',wrap(async(req,res)=>{await init();res.set('Cache-Control','no-store').json({service:'xlpm-api',version:1});}));
  app.get(own,requireUser,endpoint(async({db,id})=>{
    const {rows:collections}=await db.query('SELECT slug,public_read,created_at FROM xlpm_data_collections WHERE project_id=$1 ORDER BY slug',[id]);
    const {rows:keys}=await db.query('SELECT id,label,scope,created_at FROM xlpm_data_keys WHERE project_id=$1 ORDER BY created_at DESC',[id]);
    return outcome(200,null,{collections,keys});
  }));
  app.post(own+'/collections',requireUser,endpoint(async({db,id},req)=>{
    const slug=typeof req.body?.slug==='string'?req.body.slug.trim().toLowerCase():'';
    if(!slugPattern.test(slug))return outcome(400,'Der Name muss mit einem Kleinbuchstaben beginnen und darf Buchstaben, Zahlen und Bindestriche enthalten.');
    const count=await db.query('SELECT count(*)::integer AS n FROM xlpm_data_collections WHERE project_id=$1',[id]);
    if(count.rows[0].n>=50)return outcome(413,'In diesem Projekt sind bereits 50 Sammlungen vorhanden.');
    const {rows:[collection]}=await db.query(`INSERT INTO xlpm_data_collections(project_id,slug) VALUES($1,$2)
      ON CONFLICT DO NOTHING RETURNING slug,public_read,created_at`,[id,slug]);
    return collection?outcome(201,null,{collection}):outcome(409,'Diese Sammlung gibt es bereits.');
  }));
  app.patch(own+'/collections/:collection',requireUser,endpoint(async({db,id},req)=>{
    if(typeof req.body?.publicRead!=='boolean')return outcome(400,'Wähle aus, ob die Sammlung öffentlich gelesen werden darf.');
    const {rows:[collection]}=await db.query(`UPDATE xlpm_data_collections SET public_read=$3
      WHERE project_id=$1 AND slug=$2 RETURNING slug,public_read,created_at`,[id,req.params.collection,req.body.publicRead]);
    return collection?outcome(200,null,{collection}):outcome(404,'Sammlung nicht gefunden.');
  }));
  app.delete(own+'/collections/:collection',requireUser,endpoint(async({db,id,project},req)=>{
    const params=[id,req.params.collection];
    const {rows:[{bytes}]}=await db.query('SELECT COALESCE(sum(octet_length(data::text)),0) AS bytes FROM xlpm_data_records WHERE project_id=$1 AND collection=$2',params);
    const removed=await db.query('DELETE FROM xlpm_data_collections WHERE project_id=$1 AND slug=$2',params);
    if(!removed.rowCount)return outcome(404,'Sammlung nicht gefunden.');
    await adjustQuota(db,id,project.owner_id,-Number(bytes));
    return outcome(204);
  }));
  app.post(own+'/keys',requireUser,endpoint(async({db,id},req)=>{
    const label=typeof req.body?.label==='string'?req.body.label.trim():'';
    const scope=req.body?.scope;
    if(!label||label.length>60||!['read','write'].includes(scope))return outcome(400,'Gib einen Namen und eine passende Berechtigung für den Schlüssel an.');
    const count=await db.query('SELECT count(*)::integer AS n FROM xlpm_data_keys WHERE project_id=$1',[id]);
    if(count.rows[0].n>=20)return outcome(413,'Es können höchstens 20 aktive Schlüssel pro Projekt erstellt werden.');
    const token='xlpm_live_'+crypto.randomBytes(32).toString('hex');
    const {rows:[key]}=await db.query(`INSERT INTO xlpm_data_keys(project_id,id,key_hash,label,scope)
       VALUES($1,$2,$3,$4,$5) RETURNING id,label,scope,created_at`,[id,crypto.randomUUID(),hash(token),label,scope]);
    return outcome(201,null,{key,token});
  }));
  app.delete(own+'/keys/:keyId',requireUser,endpoint(async({db,id},req)=>{
    if(!isBlobId(req.params.keyId))return outcome(404,'Schlüssel nicht gefunden.');
    const removed=await db.query('DELETE FROM xlpm_data_keys WHERE project_id=$1 AND id=$2',[id,req.params.keyId]);
    return removed.rowCount?outcome(204):outcome(404,'Schlüssel nicht gefunden.');
  }));

  async function records({db,id,project,scope},req,res){
    const collection=req.params.collection,recordId=req.params.recordId;
    if(!slugPattern.test(collection)||(recordId&&!isBlobId(recordId)))return outcome(404,'Sammlung oder Datensatz nicht gefunden.');
    const args=[id,collection];
    const {rows:[group]}=await db.query('SELECT public_read FROM xlpm_data_collections WHERE project_id=$1 AND slug=$2',args);
    if(!group||(!scope&&!group.public_read))return outcome(404,'Sammlung nicht gefunden.');
    if(!scope)res.set('Access-Control-Allow-Origin','*');
    if(methodReads(req.method)){
      if(recordId){
        const {rows:[record]}=await db.query('SELECT '+fields+' FROM xlpm_data_records WHERE project_id=$1 AND collection=$2 AND id=$3',[...args,recordId]);
        return record?outcome(200,null,{record}):outcome(404,'Datensatz nicht gefunden.');
      }
      const pageSize=Number(req.query.limit??30),offset=Number(req.query.offset??0);
      if(!Number.isInteger(pageSize)||pageSize<1||pageSize>100||!Number.isInteger(offset)||offset<0||offset>1_000_000)return outcome(400,'Limit oder Offset ist ungültig.');
      const {rows}=await db.query('SELECT '+fields+' FROM xlpm_data_records WHERE project_id=$1 AND collection=$2 ORDER BY created_at DESC,id DESC LIMIT $3 OFFSET $4',[...args,pageSize+1,offset]);
      return outcome(200,null,{records:rows.slice(0,pageSize),nextOffset:rows.length>pageSize?offset+pageSize:null});
    }
    let previous=0;
    if(recordId){
      const {rows:[old]}=await db.query('SELECT octet_length(data::text) AS bytes FROM xlpm_data_records WHERE project_id=$1 AND collection=$2 AND id=$3',[...args,recordId]);
      if(!old)return outcome(404,'Datensatz nicht gefunden.');
      previous=old.bytes;
    }
    if(req.method==='DELETE'){
      await db.query('DELETE FROM xlpm_data_records WHERE project_id=$1 AND collection=$2 AND id=$3',[...args,recordId]);
      await adjustQuota(db,id,project.owner_id,-previous);
      return outcome(204);
    }
    const json=encodeRecord(req.body?.data);
    if(json===null)return outcome(400,'data muss ein JSON-Objekt mit höchstens 32 KB sein.');
    const record=await writeRecord(db,id,collection,recordId,json,req.method==='PATCH');
    const {rows:[{bytes}]}=await db.query('SELECT octet_length(data::text) AS bytes FROM xlpm_data_records WHERE project_id=$1 AND collection=$2 AND id=$3',[...args,record.id]);
    if(bytes>32_000)return outcome(413,'Der Datensatz darf höchstens 32 KB groß sein.');
    if(!await adjustQuota(db,id,project.owner_id,bytes-previous))return outcome(413,'Dein Speicherkontingent ist ausgeschöpft. Lösche Dateien oder Datensätze oder prüfe die verfügbaren Tarife.','STORAGE_LIMIT');
    return outcome(recordId?200:201,null,{record});
  }
  const adminRecords=own+'/collections/:collection/records';
  for(const [method,extra] of [['get',''],['get','/:recordId'],['post',''],['put','/:recordId'],['delete','/:recordId']]){
    app[method](adminRecords+extra,requireUser,endpoint(records));
  }
  for(const [method,extra] of [['get',''],['get','/:recordId'],['post',''],['patch','/:recordId'],['delete','/:recordId']]){
    app[method](external+extra,endpoint(records,true));
  }
  app.use('/v1',(req,res)=>failure(res,404,'API-Endpunkt nicht gefunden.'));
}

