import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';

export const projectSecretsMigration=`
  CREATE TABLE IF NOT EXISTS xlpm_project_secrets(
    project_id uuid NOT NULL REFERENCES xlpm_pages(id) ON DELETE CASCADE,
    name text NOT NULL,
    envelope text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(project_id,name)
  );`;
export const validSecretName=name=>typeof name==='string'&&/^[A-Z_][A-Z0-9_]{0,63}$/.test(name);
export const projectSecretsKey=env=>/^[a-f0-9]{64}$/i.test(env.XLPM_PROJECT_SECRETS_KEY||'')?Buffer.from(env.XLPM_PROJECT_SECRETS_KEY,'hex'):null;

export function sealProjectSecret(key,project,name,value){
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(project.toLowerCase()+'\n'+name));
  const data=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),data.toString('base64url')].join('.');
}

export function openProjectSecret(key,project,name,envelope){
  const [version,iv,tag,data,...extra]=envelope.split('.');
  if(version!=='v1'||iv?.length!==16||tag?.length!==22||!data||extra.length)throw Error('Invalid project secret envelope');
  const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'base64url'));
  decipher.setAAD(Buffer.from(project.toLowerCase()+'\n'+name));
  decipher.setAuthTag(Buffer.from(tag,'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data,'base64url')),decipher.final()]).toString('utf8');
}

export function registerProjectSecrets(app,{pool,requireUser,wrap,env=process.env}){
  const root='/api/projects/:id/backend/secrets';
  const owner=handler=>wrap(async(req,res)=>{
    if(req.projectAccess?.role!=='owner'||req.projectAccess.project_kind!=='code')return res.status(404).json({message:'Projekt nicht gefunden.'});
    await handler(req,res);
  });
  app.get(root,requireUser,owner(async(req,res)=>{
    const {rows}=await pool.query('SELECT name,updated_at FROM xlpm_project_secrets WHERE project_id=$1 ORDER BY name',[req.params.id]);
    res.json({secrets:rows});
  }));
  app.put(root+'/:name',requireUser,owner(async(req,res)=>{
    const {id,name}=req.params,value=req.body?.value;
    if(!validSecretName(name)||typeof value!=='string'||!value.trim()||Buffer.byteLength(value)>8192)return res.status(400).json({message:'Gib einen Variablennamen in Großbuchstaben und einen Wert bis 8 KB ein.'});
    const key=projectSecretsKey(env);
    if(!key)return res.status(503).json({message:'Der Schlüsselspeicher ist gerade nicht verfügbar.'});
    const envelope=sealProjectSecret(key,id,name,value);
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const project=await client.query('SELECT id FROM xlpm_pages WHERE id=$1 AND owner_id=$2 FOR UPDATE',[id,req.user.id]);
      if(!project.rowCount){
        await client.query('ROLLBACK');
        return res.status(404).json({message:'Projekt nicht gefunden.'});
      }
      const result=await client.query(`INSERT INTO xlpm_project_secrets(project_id,name,envelope)
        SELECT $1,$2,$3 WHERE (SELECT count(*) FROM xlpm_project_secrets WHERE project_id=$1)<50
          OR EXISTS(SELECT 1 FROM xlpm_project_secrets WHERE project_id=$1 AND name=$2)
        ON CONFLICT(project_id,name) DO UPDATE SET envelope=excluded.envelope,updated_at=now() RETURNING name,updated_at`,[id,name,envelope]);
      await client.query('COMMIT');
      if(!result.rowCount)return res.status(409).json({message:'Pro Projekt können bis zu 50 Secrets gespeichert werden.'});
      res.json(result.rows[0]);
    }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
  }));
  app.delete(root+'/:name',requireUser,owner(async(req,res)=>{
    if(!validSecretName(req.params.name))return res.status(400).json({message:'Ungültiger Variablenname.'});
    await pool.query('DELETE FROM xlpm_project_secrets WHERE project_id=$1 AND name=$2',[req.params.id,req.params.name]);
    res.status(204).end();
  }));
}
