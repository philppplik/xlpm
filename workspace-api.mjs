import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {applyAiProposal} from './ai-service.mjs';
import {privateProjectPath} from './public/project-paths.js';
import {imageMime} from './source-files.mjs';

export const workspaceApiMigration=`
  CREATE TABLE IF NOT EXISTS xlpm_workspace_keys (
    id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES xlpm_users(id) ON DELETE CASCADE,
    label text NOT NULL, hash text NOT NULL UNIQUE, scopes text[] NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS xlpm_workspace_keys_owner ON xlpm_workspace_keys(owner_id);`;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const hash=value=>createHash('sha256').update(value).digest('hex');
const protocol='2025-11-25';
const versions=new Set([protocol,'2025-06-18','2025-03-26']);
const object=(properties={},required=[])=>({type:'object',properties,required,additionalProperties:false});
const projectId={type:'string',format:'uuid'};
const fileBatch={
  revision:{type:'string',pattern:'^(0|[1-9][0-9]{0,18})$'},
  files:{type:'array',minItems:1,items:object({path:{type:'string'},content:{type:'string'}},['path','content'])}
};
const tools=[
  {name:'project_list',description:'Eigene Projekte auflisten.',scope:'projects:read',inputSchema:object()},
  {name:'project_files',description:'Öffentliche Textdateien und Revision des Entwurfs abrufen.',scope:'files:read',inputSchema:object({projectId},['projectId'])},
  {name:'project_update_files',description:'Textdateien gemeinsam im Entwurf speichern.',scope:'files:write',inputSchema:object({projectId,...fileBatch},['projectId','revision','files'])},
  {name:'project_analytics',description:'Aufrufe und KI-Nutzung der letzten 30 Tage abrufen.',scope:'analytics:read',inputSchema:object({projectId},['projectId'])},
  {name:'short_links_list',description:'Eigene Kurzlinks auflisten.',scope:'links:read',inputSchema:object()}
];
const scopes=tools.map(tool=>tool.scope);
const failure=(status,message)=>({status,message});
const success=data=>({status:200,data});

async function execute(pool,key,name,args={}){
  const tool=tools.find(tool=>tool.name===name);
  if(!tool||!key.scopes.includes(tool.scope))return failure(403,'Dieser Schlüssel hat für diese Aktion keine Berechtigung.');
  const owner=key.owner_id;
  if(name==='project_list'){
    const {rows}=await pool.query("SELECT id,title,slug,project_kind,published_at,updated_at FROM xlpm_pages WHERE owner_id=$1 AND project_kind<>'library' ORDER BY updated_at DESC LIMIT 100",[owner]);
    return success({projects:rows});
  }
  if(name==='short_links_list'){
    const {rows}=await pool.query('SELECT hostname,slug,target_url,clicks,created_at FROM xlpm_links WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 100',[owner]);
    return success({links:rows});
  }
  const id=args?.projectId;
  if(!uuid.test(id||''))return failure(400,'Ungültige Projekt-ID.');
  if(name==='project_update_files'){
    const result=await applyAiProposal({pool,userId:owner,pageId:id,revision:args.revision,files:args.files,requireAiTool:false});
    return result.status===200?success({revision:result.revision}):result;
  }
  if(name==='project_files'){
    const {rows:[draft]}=await pool.query(`SELECT p.files_revision::text AS revision, COALESCE((
      SELECT jsonb_agg(jsonb_build_object('path',f.path,'content',CASE WHEN f.blob_id IS NULL THEN f.content END) ORDER BY f.path)
      FROM xlpm_code_files f WHERE f.page_id=p.id),'[]'::jsonb) AS files
      FROM xlpm_pages p WHERE p.id=$1 AND p.owner_id=$2 AND p.project_kind='code'`,[id,owner]);
    return draft?success({revision:draft.revision,files:draft.files.filter(file=>!privateProjectPath(file.path))
      .map(({path,content})=>typeof content==='string'&&!imageMime(path)?{path,content}:{path})}):failure(404,'Projekt nicht gefunden.');
  }
  const {rows:[summary]}=await pool.query(`SELECT COALESCE(sum(m.views),0)::text AS views,COALESCE(sum(m.ai),0)::text AS ai
    FROM xlpm_pages p LEFT JOIN xlpm_project_metrics m ON m.page_id=p.id
      AND m.day >= (now() AT TIME ZONE 'UTC')::date-29
    WHERE p.id=$1 AND p.owner_id=$2 AND p.project_kind<>'library' GROUP BY p.id`,[id,owner]);
  return summary?success({days:30,...summary}):failure(404,'Projekt nicht gefunden.');
}

function problem(res,{status,message}){
  return res.status(status).type('application/problem+json').json({type:'about:blank',title:message,detail:message,status,message});
}
const rpc=(res,id,result)=>res.json({jsonrpc:'2.0',id,result});
const rpcError=(res,id,code,message,status=200)=>res.status(status).json({jsonrpc:'2.0',id,error:{code,message}});

export function registerWorkspaceApi(app,{pool,init,requireUser,wrap}){
  const keys='/api/workspace-keys';
  app.get(keys,requireUser,wrap(async(req,res)=>{
    const {rows}=await pool.query('SELECT id,label,scopes,created_at FROM xlpm_workspace_keys WHERE owner_id=$1 ORDER BY created_at DESC',[req.user.id]);
    res.json({keys:rows});
  }));
  app.post(keys,requireUser,wrap(async(req,res)=>{
    const label=typeof req.body?.label==='string'?req.body.label.trim():'',selected=req.body?.scopes;
    if(!label||label.length>64||!Array.isArray(selected)||!selected.length||selected.length>scopes.length||selected.some(scope=>!scopes.includes(scope)))
      return problem(res,failure(400,'Gib einen Namen und mindestens eine gültige Berechtigung an.'));
    const token='xlpm_live_'+randomBytes(32).toString('base64url');
    const db=await pool.connect();
    try{
      await db.query('BEGIN');
      await db.query('SELECT id FROM xlpm_users WHERE id=$1 FOR UPDATE',[req.user.id]);
      const {rows:[key]}=await db.query(`INSERT INTO xlpm_workspace_keys(id,owner_id,label,hash,scopes)
        SELECT $1,$2,$3,$4,$5 WHERE (SELECT count(*) FROM xlpm_workspace_keys WHERE owner_id=$2)<20
        RETURNING id,label,scopes,created_at`,[randomUUID(),req.user.id,label,hash(token),[...new Set(selected)]]);
      await db.query('COMMIT');
      if(!key)return problem(res,failure(409,'Ein Konto kann bis zu 20 Schlüssel anlegen.'));
      res.status(201).json({key,token});
    }catch(error){await db.query('ROLLBACK').catch(()=>{});throw error;}finally{db.release();}
  }));
  app.delete(keys+'/:id',requireUser,wrap(async(req,res)=>{
    if(!uuid.test(req.params.id))return problem(res,failure(404,'Schlüssel nicht gefunden.'));
    await pool.query('DELETE FROM xlpm_workspace_keys WHERE id=$1 AND owner_id=$2',[req.params.id,req.user.id]);
    res.status(204).end();
  }));

  const auth=wrap(async(req,res,next)=>{
    res.set('Cache-Control','private, no-store');
    if(req.get('origin'))return problem(res,failure(403,'Diese Schnittstelle akzeptiert direkte Server- und CLI-Anfragen.'));
    const token=/^Bearer (xlpm_live_[A-Za-z0-9_-]{43})$/i.exec(req.get('authorization')||'')?.[1];
    if(token){
      await init();
      const {rows:[key]}=await pool.query('SELECT owner_id,scopes FROM xlpm_workspace_keys WHERE hash=$1',[hash(token)]);
      if(key){req.workspaceKey=key;return next();}
    }
    res.set('WWW-Authenticate','Bearer realm="xlpm"');
    return problem(res,failure(401,'Ein gültiger xlpm-API-Schlüssel ist erforderlich.'));
  });
  const rest=(name)=>wrap(async(req,res)=>{
    const result=await execute(pool,req.workspaceKey,name,{...req.body,projectId:req.params.id});
    return result.status===200?res.json(result.data):problem(res,result);
  });
  app.get('/v1/projects',auth,rest('project_list'));
  app.get('/v1/projects/:id/files',auth,rest('project_files'));
  app.patch('/v1/projects/:id/files',auth,rest('project_update_files'));
  app.get('/v1/projects/:id/analytics',auth,rest('project_analytics'));
  app.get('/v1/short-links',auth,rest('short_links_list'));
  app.post('/v1/mcp',auth,wrap(async(req,res)=>{
    const message=req.body, id=message?.id??null, version=req.get('MCP-Protocol-Version');
    const accepted=(req.get('accept')||'').split(',').map(value=>value.split(';')[0].trim());
    if(!accepted.includes('application/json')||!accepted.includes('text/event-stream'))return rpcError(res,id,-32600,'Accept muss application/json und text/event-stream enthalten.',406);
    if(version&&!versions.has(version))return rpcError(res,id,-32600,'MCP-Protokollversion wird nicht unterstützt.',400);
    if(message?.jsonrpc!=='2.0'||typeof message.method!=='string'||(id!==null&&typeof id!=='string'&&typeof id!=='number'))return rpcError(res,null,-32600,'Ungültige Anfrage.',400);
    if(id===null&&message.method.startsWith('notifications/'))return res.status(202).end();
    if(id===null)return rpcError(res,null,-32600,'Anfrage-ID fehlt.',400);
    if(message.method==='initialize'){
      const requested=message.params?.protocolVersion;
      return rpc(res,id,{protocolVersion:versions.has(requested)?requested:protocol,capabilities:{tools:{}},serverInfo:{name:'xlpm',version:'1.0.0'}});
    }
    if(message.method==='ping')return rpc(res,id,{});
    if(message.method==='tools/list'){
      return rpc(res,id,{tools:tools.filter(tool=>req.workspaceKey.scopes.includes(tool.scope)).map(({scope,...tool})=>tool)});
    }
    if(message.method!=='tools/call')return rpcError(res,id,-32601,'Methode nicht gefunden.');
    const result=await execute(pool,req.workspaceKey,message.params?.name,message.params?.arguments);
    return rpc(res,id,{content:[{type:'text',text:JSON.stringify(result.data??result)}],...(result.status===200?{}:{isError:true})});
  }));
  app.all('/v1/mcp',(req,res)=>res.set('Allow','POST').status(405).end());
}
