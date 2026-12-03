// A mount belongs to a verified host. Domain ownership is always derived from
// its root project and checked again against the target project on every write.
export const domainMountsMigration = `CREATE TABLE IF NOT EXISTS xlpm_domain_mounts (
  hostname TEXT NOT NULL REFERENCES xlpm_delivery_hosts(hostname) ON DELETE CASCADE,
  prefix TEXT NOT NULL CHECK (prefix ~ '^/[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$'),
  page_id UUID NOT NULL REFERENCES xlpm_pages(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(hostname,prefix)
)`;

export function validateMountPrefix(value) {
  if(typeof value!=='string'||!/^\/[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/.test(value)) throw Error('Bitte einen gültigen Pfad wie /landingpage eingeben (Kleinbuchstaben, Zahlen und Bindestriche).');
  return value;
}

export async function listPublications(pool,pageId,userId) {
  const owned=await pool.query("SELECT 1 FROM xlpm_pages WHERE id=$1 AND owner_id=$2 AND project_kind='code'",[pageId,userId]);
  if(!owned.rowCount)return null;
  const domains=await pool.query(`SELECT c.hostname,c.page_id AS "rootPageId",p.title AS "rootTitle",
      CASE WHEN h.hostname IS NOT NULL AND h.verified_at IS NOT NULL AND h.verified_until>now() THEN 'active'
           WHEN h.hostname IS NOT NULL AND h.verified_until IS NOT NULL AND h.verified_until<=now() THEN 'expired'
           ELSE 'pending' END AS status
    FROM xlpm_domain_claims c JOIN xlpm_pages p ON p.id=c.page_id
    LEFT JOIN xlpm_delivery_hosts h ON h.hostname=c.hostname AND h.page_id=c.page_id
    WHERE p.owner_id=$1
    UNION ALL
    SELECT h.hostname,h.page_id AS "rootPageId",p.title AS "rootTitle",
      CASE WHEN h.verified_at IS NOT NULL AND (h.verified_until IS NULL OR h.verified_until>now()) THEN 'active' ELSE 'expired' END AS status
    FROM xlpm_delivery_hosts h JOIN xlpm_pages p ON p.id=h.page_id
    WHERE p.owner_id=$1 AND NOT EXISTS(SELECT 1 FROM xlpm_domain_claims c WHERE c.hostname=h.hostname)
    ORDER BY hostname`,[userId]);
  const mounts=await pool.query(`SELECT m.hostname,m.prefix,m.page_id AS "pageId",p.title FROM xlpm_domain_mounts m
    JOIN xlpm_pages p ON p.id=m.page_id JOIN xlpm_delivery_hosts h ON h.hostname=m.hostname
    JOIN xlpm_pages root ON root.id=h.page_id
    WHERE p.id=$1 AND p.owner_id=$2 AND root.owner_id=$2 ORDER BY m.hostname,m.prefix`,[pageId,userId]);
  return {domains:domains.rows,mounts:mounts.rows};
}

export async function setPublicationMount({pool,userId,pageId,hostname,prefix,remove=false}) {
  if(typeof hostname!=='string'||hostname.length>253||hostname!==hostname.toLowerCase()||!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]+$/.test(hostname)) return {status:400,message:'Bitte eine gültige Domain wählen.'};
  try{validateMountPrefix(prefix)}catch(error){return {status:400,message:error.message}}
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const owned=await client.query(`SELECT h.hostname FROM xlpm_delivery_hosts h JOIN xlpm_pages root ON root.id=h.page_id
      JOIN xlpm_pages target ON target.id=$2 WHERE h.hostname=$1 AND root.owner_id=$3 AND target.owner_id=$3 AND target.project_kind='code'
      ${remove?'':"AND h.verified_at IS NOT NULL AND (h.verified_until>now() OR (h.verified_until IS NULL AND NOT EXISTS(SELECT 1 FROM xlpm_domain_claims c WHERE c.hostname=h.hostname)))"}
      FOR UPDATE OF h,target`,[hostname,pageId,userId]);
    if(!owned.rowCount){await client.query('ROLLBACK');return {status:404,message:remove?'Domain oder Projekt nicht gefunden.':'Aktive Domain oder Projekt nicht gefunden.'}}
    if(remove) {
      const deleted=await client.query('DELETE FROM xlpm_domain_mounts WHERE hostname=$1 AND prefix=$2 AND page_id=$3 RETURNING hostname',[hostname,prefix,pageId]);
      if(!deleted.rowCount){await client.query('ROLLBACK');return {status:404,message:'Zuordnung nicht gefunden.'}}
    } else {
      const inserted=await client.query(`INSERT INTO xlpm_domain_mounts(hostname,prefix,page_id) VALUES($1,$2,$3)
        ON CONFLICT(hostname,prefix) DO UPDATE SET page_id=xlpm_domain_mounts.page_id WHERE xlpm_domain_mounts.page_id=EXCLUDED.page_id RETURNING hostname`,[hostname,prefix,pageId]);
      if(!inserted.rowCount){await client.query('ROLLBACK');return {status:409,message:'Dieser Pfad ist bereits einem anderen Projekt zugeordnet.'}}
    }
    await client.query('COMMIT');return {status:200,hostname,prefix,pageId};
  }catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}
}

export function registerDomainMountRoutes(app,{pool,requireUser,wrap,validId}) {
  app.get('/api/pages/:id/publications',requireUser,wrap(async(req,res)=>{
    if(!validId(req.params.id))return res.status(400).json({message:'Ungültige Seiten-ID.'});
    const result=await listPublications(pool,req.params.id,req.user.id);
    if(!result)return res.status(404).json({message:'Projekt nicht gefunden.'});
    res.set('Cache-Control','no-store');return res.json(result);
  }));
  for(const method of ['post','delete']) app[method]('/api/pages/:id/publications',requireUser,wrap(async(req,res)=>{
    if(!validId(req.params.id))return res.status(400).json({message:'Ungültige Seiten-ID.'});
    const result=await setPublicationMount({pool,userId:req.user.id,pageId:req.params.id,hostname:req.body?.hostname,prefix:req.body?.prefix,remove:method==='delete'});
    res.set('Cache-Control','no-store');return res.status(result.status).json(result);
  }));
}
