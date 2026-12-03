import {createHash,randomBytes} from 'node:crypto';
import {openProjectSecret,projectSecretsKey,validSecretName} from './project-secrets.mjs';

const languages=new Set(['typescript','python']);
const tokenPattern=/^Bearer (xlpm_rt_[A-Za-z0-9_-]{43})$/;
const hash=token=>createHash('sha256').update(token).digest('hex');
export const projectRuntimeMigration=`
  CREATE TABLE IF NOT EXISTS xlpm_project_runtimes (
    project_id uuid NOT NULL REFERENCES xlpm_pages(id) ON DELETE CASCADE,
    language text NOT NULL CHECK (language IN ('typescript','python')),
    token_hash text NOT NULL UNIQUE,
    secret_names text[] NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(project_id,language)
  );`;

export async function readRuntimeSecrets(pool,env,language,authorization){
  const token=tokenPattern.exec(authorization||'')?.[1];
  if(!languages.has(language)||!token)return {status:401};
  const {rows:[binding]}=await pool.query(`SELECT r.project_id AS project,
    COALESCE((SELECT jsonb_object_agg(s.name,s.envelope) FROM xlpm_project_secrets s
       WHERE s.project_id=r.project_id AND s.name=ANY(r.secret_names)),'{}'::jsonb) AS envelopes
    FROM xlpm_project_runtimes r WHERE r.token_hash=$1 AND r.language=$2`,[hash(token),language]);
  if(!binding)return {status:401};
  const key=projectSecretsKey(env);
  if(!key)return {status:503};
  try{
    return {status:200,secrets:Object.fromEntries(Object.entries(binding.envelopes).map(([name,envelope])=>
      [name,openProjectSecret(key,binding.project,name,envelope)]))};
  }catch{return {status:503};}
}

export function registerProjectRuntimes(app,{pool,requireUser,wrap,env=process.env}){
  const root='/api/projects/:id/backend/runtimes';
  const owner=handler=>wrap(async(req,res)=>{
    if(req.projectAccess?.role!=='owner'||req.projectAccess.project_kind!=='code')return res.status(404).json({message:'Projekt nicht gefunden.'});
    if(req.params.language&&!languages.has(req.params.language))return res.status(400).json({message:'Wähle TypeScript oder Python.'});
    await handler(req,res);
  });
  app.get(root,requireUser,owner(async(req,res)=>{
    const {rows}=await pool.query('SELECT language,secret_names,updated_at FROM xlpm_project_runtimes WHERE project_id=$1 ORDER BY language',[req.params.id]);
    res.json({runtimes:rows});
  }));
  app.put(root+'/:language',requireUser,owner(async(req,res)=>{
    const {id,language}=req.params,names=req.body?.secrets;
    if(!Array.isArray(names)||names.length<1||names.length>50||names.some(name=>!validSecretName(name))||new Set(names).size!==names.length)
      return res.status(400).json({message:'Wähle mindestens ein vorhandenes Projekt-Secret.'});
    const token='xlpm_rt_'+randomBytes(32).toString('base64url');
    const {rows:[runtime]}=await pool.query(`INSERT INTO xlpm_project_runtimes(project_id,language,token_hash,secret_names)
      SELECT p.id,$2,$3,$4 FROM xlpm_pages p WHERE p.id=$1 AND p.owner_id=$5 AND p.project_kind='code'
      AND cardinality($4::text[])=(SELECT count(*) FROM xlpm_project_secrets s WHERE s.project_id=p.id AND s.name=ANY($4))
      ON CONFLICT(project_id,language) DO UPDATE SET token_hash=excluded.token_hash,
        secret_names=excluded.secret_names,updated_at=now()
      RETURNING language,secret_names,updated_at`,[id,language,hash(token),names,req.user.id]);
    if(!runtime)return res.status(409).json({message:'Mindestens ein ausgewähltes Secret wurde entfernt. Lade das Projekt neu.'});
    res.json({runtime,token});
  }));
  app.delete(root+'/:language',requireUser,owner(async(req,res)=>{
    await pool.query(`DELETE FROM xlpm_project_runtimes r USING xlpm_pages p WHERE r.project_id=$1
      AND r.language=$2 AND p.id=r.project_id AND p.owner_id=$3`,[req.params.id,req.params.language,req.user.id]);
    res.status(204).end();
  }));
  app.get('/api/runtime/v1/:language/secrets',wrap(async(req,res)=>{
    res.set({'Cache-Control':'private, no-store, max-age=0','Cross-Origin-Resource-Policy':'same-origin','Vary':'Authorization'});
    if(req.get('origin')||req.get('sec-fetch-site'))return res.status(403).json({message:'Runtime-Secrets können nur vom Server abgerufen werden.'});
    const result=await readRuntimeSecrets(pool,env,req.params.language,req.get('authorization'));
    if(result.status===401){
      res.set('WWW-Authenticate','Bearer realm="xlpm-runtime"');
      return res.status(401).json({message:'Runtime-Schlüssel ungültig.'});
    }
    if(result.status!==200)return res.status(503).json({message:'Projekt-Secrets sind gerade nicht verfügbar.'});
    return res.json({secrets:result.secrets});
  }));
}
