import {createHash,randomBytes,randomUUID} from 'node:crypto';

export const projectSharingMigration=`
  CREATE TABLE IF NOT EXISTS xlpm_project_members (
    project_id uuid REFERENCES xlpm_pages(id) ON DELETE CASCADE,
    user_id uuid REFERENCES xlpm_users(id) ON DELETE CASCADE,
    role text NOT NULL CHECK(role IN ('viewer','editor')),
    PRIMARY KEY(project_id,user_id)
  );
  CREATE INDEX IF NOT EXISTS xlpm_project_members_user ON xlpm_project_members(user_id,project_id);
  CREATE TABLE IF NOT EXISTS xlpm_project_invites (
    id uuid PRIMARY KEY,project_id uuid NOT NULL REFERENCES xlpm_pages(id) ON DELETE CASCADE,
    email text NOT NULL,role text NOT NULL CHECK(role IN ('viewer','editor')),token_hash text UNIQUE NOT NULL,
    expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days',
    UNIQUE(project_id,email)
  );
`;
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const tokenPattern=/^[0-9a-f]{64}$/;
const hash=secret=>createHash('sha256').update(secret).digest('hex');
const validRole=role=>role==='editor'||role==='viewer';
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const readerPaths=new Set(['/files','/code-releases','/publications','/resource-policy','/analytics','/releases']);
const fail=(res,status,message)=>res.status(status).json({message});
export async function getProjectAccess(pool,id,actorId){
  if(!uuid.test(id||''))return null;
  const {rows:[access]}=await pool.query(`
    SELECT p.owner_id,p.project_kind,a.role FROM xlpm_pages p
    LEFT JOIN xlpm_project_members m ON m.project_id=p.id AND m.user_id=$2
    CROSS JOIN LATERAL(SELECT CASE WHEN p.owner_id=$2 THEN 'owner' ELSE m.role END AS "role") a
    WHERE p.id=$1 AND a.role IS NOT NULL AND (p.project_kind<>'library' OR p.owner_id=$2)`,[id,actorId]);
  return access||null;
}
export function projectAccessGuard({pool,requireUser,wrap,backend=false}){
  return [requireUser, wrap(async(req,res,next)=>{
    const actor=req.user;
    const access=await getProjectAccess(pool,req.params.id,actor.id);
    if(!access)return fail(res,404,'Projekt nicht gefunden.');
    const method=req.method,path=req.path.replace(/\/$/,'')||'/';
    const reads=method==='GET'||method==='HEAD';
    if(access.role==='viewer'&&(!(reads&&readerPaths.has(path))||backend)){
      return fail(res,403,'Du kannst dieses Projekt ansehen. Für diese Aktion brauchst du Bearbeitungsrechte.');
    }
    if(access.role!=='owner'&&path==='/'&&method==='DELETE')return fail(res,403,'Das Projekt kann nur vom Eigentümer gelöscht werden.');
    req.projectAccess=access;
    req.projectActor=actor;
    req.user={...actor,id:access.owner_id};
    next();
  })];
}
export function registerProjectSharing(app,{pool,requireUser,wrap}){
  const root='/api/project-sharing/:id';
  const owner=(handler)=>wrap(async(req,res)=>{
    const access=await getProjectAccess(pool,req.params.id,req.user.id);
    if(access?.role!=='owner'||access.project_kind==='library')return fail(res,404,'Projekt nicht gefunden.');
    res.set('Cache-Control','no-store');
    await handler(req,res);
  });
  app.get(root,requireUser,owner(async(req,res)=>{
    const id=req.params.id;
    const [{rows:members},{rows:invites}]=await Promise.all([
      pool.query('SELECT m.user_id AS id,u.email,m.role FROM xlpm_project_members m JOIN xlpm_users u ON u.id=m.user_id WHERE m.project_id=$1 ORDER BY u.email',[id]),
      pool.query('SELECT id,email,role,expires_at FROM xlpm_project_invites WHERE project_id=$1 AND expires_at>now() ORDER BY expires_at DESC',[id])
    ]);
    res.json({members,invites});
  }));
  app.post(root+'/invites',requireUser,owner(async(req,res)=>{
    const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
    const role=req.body?.role;
    if(!validRole(role)||email.length>254||!emailPattern.test(email))return fail(res,400,'Gib eine E-Mail-Adresse und eine Rolle an.');
    if(email===req.user.email?.toLowerCase())return fail(res,400,'Dieses Projekt gehört bereits zu deinem Konto.');
    const id=req.params.id,client=await pool.connect();
    try{
      await client.query('BEGIN');
      await client.query('SELECT id FROM xlpm_pages WHERE id=$1 FOR UPDATE',[id]);
      const {rows:[count]}=await client.query(`SELECT
        EXISTS(SELECT 1 FROM xlpm_project_members m JOIN xlpm_users u ON u.id=m.user_id WHERE m.project_id=$1 AND lower(u.email)=$2) AS member,
        (SELECT count(*)::int FROM xlpm_project_invites WHERE project_id=$1 AND expires_at>now() AND email<>$2)
          +(SELECT count(*)::int FROM xlpm_project_members WHERE project_id=$1) AS total`,[id,email]);
      if(count.member||count.total>=50){await client.query('ROLLBACK');return fail(res,409,count.member?'Diese Person hat bereits Zugriff.':'Das Projekt hat bereits 50 Freigaben.');}
      await client.query('DELETE FROM xlpm_project_invites WHERE project_id=$1 AND expires_at<=now()',[id]);
      const token=randomBytes(32).toString('hex');
      const {rows:[invite]}=await client.query(`INSERT INTO xlpm_project_invites(id,project_id,email,role,token_hash) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(project_id,email) DO UPDATE SET role=excluded.role,token_hash=excluded.token_hash,expires_at=excluded.expires_at
        RETURNING id,email,role,expires_at`,[randomUUID(),id,email,role,hash(token)]);
      await client.query('COMMIT');
      res.status(201).json({invite,url:'https://app.xlpm.de/?project-invite='+token});
    }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
    finally{client.release();}
  }));
  app.patch(root+'/members/:memberId',requireUser,owner(async(req,res)=>{
    if(!validRole(req.body?.role)||!uuid.test(req.params.memberId))return fail(res,400,'Ungültige Rolle oder Person.');
    const result=await pool.query('UPDATE xlpm_project_members SET role=$3 WHERE project_id=$1 AND user_id=$2',[req.params.id,req.params.memberId,req.body.role]);
    if(!result.rowCount)return fail(res,404,'Freigabe nicht gefunden.');
    res.json({ok:true});
  }));
  for(const [endpoint,table,column] of [['members','xlpm_project_members','user_id'],['invites','xlpm_project_invites','id']]){
    app.delete(root+'/'+endpoint+'/:entryId',requireUser,owner(async(req,res)=>{
      if(!uuid.test(req.params.entryId))return fail(res,404,'Freigabe nicht gefunden.');
      const result=await pool.query('DELETE FROM '+table+' WHERE project_id=$1 AND '+column+'=$2',[req.params.id,req.params.entryId]);
      if(!result.rowCount)return fail(res,404,'Freigabe nicht gefunden.');
      res.status(204).end();
    }));
  }
  app.post('/api/project-invites/accept',requireUser,wrap(async(req,res)=>{
    const token=req.body?.token;
    res.set('Cache-Control','no-store');
    if(typeof token!=='string'||!tokenPattern.test(token))return fail(res,400,'Einladungslink ist ungültig.');
    const {rows:[accepted]}=await pool.query(`WITH invitation AS (
      DELETE FROM xlpm_project_invites i USING xlpm_pages p
      WHERE i.token_hash=$1 AND i.email=lower($2) AND i.expires_at>now() AND p.id=i.project_id AND p.owner_id<>$3
      RETURNING i.project_id,i.role
    ) INSERT INTO xlpm_project_members(project_id,user_id,role)
    SELECT project_id,$3,role FROM invitation ON CONFLICT(project_id,user_id)
    DO UPDATE SET role=xlpm_project_members.role RETURNING project_id,role`,[hash(token),req.user.email,req.user.id]);
    if(!accepted)return fail(res,404,'Einladung ist abgelaufen oder gehört zu einer anderen E-Mail-Adresse.');
    res.json(accepted);
  }));
}
