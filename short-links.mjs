import {createHash,createHmac,randomBytes,randomInt,timingSafeEqual} from 'node:crypto';
import {createAlias,expectedCname,refreshAlias} from './domain-service.mjs';
import {createDohResolver} from './doh-resolver.mjs';

export const shortLinksMigration=`
  CREATE TABLE IF NOT EXISTS xlpm_short_link_codes(slug text PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS xlpm_short_links(
    slug text PRIMARY KEY REFERENCES xlpm_short_link_codes(slug),
    owner_id uuid NOT NULL REFERENCES xlpm_users(id) ON DELETE CASCADE,
    target_url text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS xlpm_short_link_hosts(
    hostname text PRIMARY KEY, parent_host text NOT NULL,
    alias_id text, started_at timestamptz NOT NULL DEFAULT now(), ready_at timestamptz
  );
  CREATE TABLE IF NOT EXISTS xlpm_link_paths(
    namespace text NOT NULL, slug text NOT NULL, PRIMARY KEY(namespace,slug)
  );
  CREATE TABLE IF NOT EXISTS xlpm_links(
    namespace text NOT NULL, slug text NOT NULL,
    owner_id uuid NOT NULL REFERENCES xlpm_users(id) ON DELETE CASCADE,
    hostname text NOT NULL, target_url text NOT NULL,
    clicks bigint NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(namespace,slug),
    FOREIGN KEY(namespace,slug) REFERENCES xlpm_link_paths(namespace,slug)
  );
  CREATE INDEX IF NOT EXISTS xlpm_links_owner_idx ON xlpm_links(owner_id,created_at DESC);
  CREATE TABLE IF NOT EXISTS xlpm_short_migrations(version text PRIMARY KEY);
  DO $xlpm_links_v2$
  BEGIN
    IF NOT EXISTS(SELECT 1 FROM xlpm_short_migrations WHERE version='hosts') THEN
      INSERT INTO xlpm_link_paths(namespace,slug) SELECT '',slug FROM xlpm_short_link_codes ON CONFLICT DO NOTHING;
      INSERT INTO xlpm_links(namespace,slug,owner_id,hostname,target_url,created_at)
        SELECT '',slug,owner_id,'l.xlpm.de',target_url,created_at FROM xlpm_short_links ON CONFLICT DO NOTHING;
      INSERT INTO xlpm_short_migrations VALUES('hosts');
    END IF;
  END $xlpm_links_v2$;
`;
const mainHosts=new Set(['l.xlpm.de','link.xlpm.de']);
const nested=/^(?:l|link)\.([a-z0-9]+(?:-[a-z0-9]+)*\.xlpm\.de)$/;
export const validShortPath=slug=>typeof slug==='string'&&slug.length<=120&&slug.split('/').length<=4&&slug.split('/').every(part=>part.length>0&&part.length<=48&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(part));
export const shortNamespace=host=>mainHosts.has(host)?'':nested.exec(host)?.[1]??null;
const fields='namespace,slug,hostname,target_url AS "targetUrl",clicks::text,created_at AS "createdAt"';
const utmNames=['source','medium','campaign','term','content','id'];
export function normalizeTarget(value,utm){
  if(typeof value!=='string'||value.length>4096)return null;
  const input=value.trim();
  if(!/^https?:\/\/[^/]/i.test(input)||/[\u0000-\u0020\u007f\\]/u.test(input))return null;
  try{
    const url=new URL(input);
    if(!url.hostname||url.username||url.password||shortNamespace(url.hostname)!==null)return null;
    for(const key of utmNames){
      const text=utm?.[key];
      if(typeof text==='string'&&text.trim())url.searchParams.set('utm_'+key,text.trim().slice(0,200));
    }
    return url.href.length<=4096?url.href:null;
  }catch{return null;}
}
function generatePath(mode){
  if(mode==='numeric')return String(randomInt(10_000_000,100_000_000));
  if(mode==='hex')return randomBytes(6).toString('hex');
  return createHash('sha256').update(randomBytes(24)).digest().readBigUInt64BE().toString(36).padStart(13,'0').slice(0,11);
}
function readyParentSql(arg){
  return `SELECT h.hostname FROM xlpm_delivery_hosts h JOIN xlpm_platform_subdomains s ON s.hostname=h.hostname AND s.page_id=h.page_id
    JOIN xlpm_pages p ON p.id=h.page_id WHERE `+arg+` AND h.verified_at IS NOT NULL AND (h.verified_until>now() OR h.verified_until IS NULL)`;
}
async function ensureNested(pool,host,parent,owner,env){
  const result=await pool.query(readyParentSql('p.owner_id=$1 AND h.hostname=$2'),[owner,parent]);
  if(!result.rowCount)return {status:403,message:'Wähle eine aktive xlpm-Subdomain aus deinem Konto.'};
  const appId=env.WASMER_DELIVERY_APP_ID,token=env.WASMER_DOMAIN_TOKEN;
  const expected=env.PLATFORM_WILDCARD_CNAME?.toLowerCase().replace(/\.$/,'');
  if(!appId||!token||!expected)return {status:503,message:'Kurzlinks auf Projekt-Subdomains sind momentan nicht verfügbar.'};
  const stored=(await pool.query('SELECT alias_id,ready_at FROM xlpm_short_link_hosts WHERE hostname=$1',[host])).rows[0];
  if(stored?.ready_at)return null;
  const awaiting={status:202,pending:true,message:'Die Kurzlink-Adresse wird eingerichtet. Warte kurz und versuche es mit denselben Angaben erneut.'};
  try{
    const cname=await createDohResolver().resolveCname(host);
    if(!cname.some(value=>value.toLowerCase().replace(/\.$/,'')===expected))return {status:409,message:'Für diese Kurzlink-Adresse fehlt das passende DNS-Ziel.'};
    let alias;
    if(!stored){
      const claim=await pool.query('INSERT INTO xlpm_short_link_hosts(hostname,parent_host) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING hostname',[host,parent]);
      if(!claim.rowCount)return awaiting;
      alias=await createAlias({host,appId,token,shortLink:true});
      await pool.query('UPDATE xlpm_short_link_hosts SET alias_id=$2 WHERE hostname=$1',[host,alias.id]);
    }else if(stored.alias_id){
      alias=await refreshAlias({host,aliasId:stored.alias_id,appId,token,shortLink:true});
    }else return awaiting;
    const suggested=expectedCname(alias.expectedDnsRecords,host)?.toLowerCase().replace(/\.$/,'');
    if(suggested&&suggested!==expected)return {status:409,message:'Das Kurzlink-DNS-Ziel stimmt nicht mit der Plattform überein.'};
    if(alias.state!=='VERIFIED')return awaiting;
    const response=await fetch('https://'+host+'/.well-known/xlpm-short-ready',{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(5000)});
    if(response.status!==204||response.headers.get('X-XLPM-Shortlink')!=='ready')return awaiting;
    await pool.query('UPDATE xlpm_short_link_hosts SET ready_at=now() WHERE hostname=$1',[host]);
    return null;
  }catch{return awaiting;}
}
export function verifyShortSignature(secret,stamp,signature,host,slug){
  if(typeof secret!=='string'||secret.length<32||typeof stamp!=='string'||!/^\d{10}$/.test(stamp)||Math.abs(Math.floor(Date.now()/1000)-Number(stamp))>60||typeof signature!=='string'||!/^[a-f0-9]{64}$/.test(signature))return false;
  const mac=createHmac('sha256',secret).update([stamp,'shortlink',host,slug].join('\n')).digest();
  return timingSafeEqual(mac,Buffer.from(signature,'hex'));
}
export function registerShortLinkRoutes(app,{pool,requireUser,init,wrap,env=process.env}){
  app.use('/api/short-links',(req,res,next)=>{res.set('Cache-Control','no-store');next();});
  app.get('/api/short-links',requireUser,wrap(async(req,res)=>{
    const [{rows:links},{rows:domains}]=await Promise.all([
      pool.query('SELECT '+fields+' FROM xlpm_links WHERE owner_id=$1 ORDER BY created_at DESC,slug',[req.user.id]),
      pool.query(readyParentSql('p.owner_id=$1')+' ORDER BY h.hostname',[req.user.id])
    ]);
    res.json({links,domains:domains.map(row=>row.hostname)});
  }));
  app.post('/api/short-links',requireUser,wrap(async(req,res)=>{
    const target=normalizeTarget(req.body?.targetUrl,req.body?.utm);
    if(!target)return res.status(400).json({message:'Gib eine gültige HTTP- oder HTTPS-Zieladresse ein.'});
    const host=req.body?.hostname??'l.xlpm.de',namespace=shortNamespace(typeof host==='string'?host:'');
    if(namespace===null)return res.status(400).json({message:'Wähle eine verfügbare Kurzlink-Domain.'});
    const given=typeof req.body?.slug==='string'?req.body.slug.trim().toLowerCase():'';
    const mode=req.body?.mode??(given?'custom':'hex');
    if(!['hash','hex','numeric','custom'].includes(mode)||mode==='custom'&&!validShortPath(given))return res.status(400).json({message:'Der Pfad darf Kleinbuchstaben, Ziffern, Bindestriche und bis zu vier Ebenen enthalten.'});
    if(namespace){
      const pending=await ensureNested(pool,host,namespace,req.user.id,env);
      if(pending)return res.status(pending.status).json(pending);
    }
    for(let attempt=0;attempt<5;attempt++){
      const slug=mode==='custom'?given:generatePath(mode);
      const {rows:[link]}=await pool.query(`WITH code AS (
         INSERT INTO xlpm_link_paths(namespace,slug) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING namespace,slug
        ) INSERT INTO xlpm_links(namespace,slug,owner_id,hostname,target_url)
        SELECT namespace,slug,$3,$4,$5 FROM code RETURNING `+fields,[namespace,slug,req.user.id,host,target]);
      if(link)return res.status(201).json({link});
      if(mode==='custom')return res.status(409).json({message:'Dieser Pfad ist auf der Domain bereits vergeben.'});
    }
    res.status(503).json({message:'Kurzlink konnte nicht erstellt werden. Versuche es erneut.'});
  }));
  app.delete('/api/short-links/:slug',requireUser,wrap(async(req,res)=>{
    const slug=req.params.slug,namespace=req.query.host?shortNamespace(req.query.host):'';
    if(namespace===null||!validShortPath(slug))return res.status(404).json({message:'Kurzlink nicht gefunden.'});
    const result=await pool.query('DELETE FROM xlpm_links WHERE namespace=$1 AND slug=$2 AND owner_id=$3',[namespace,slug,req.user.id]);
    if(!result.rowCount)return res.status(404).json({message:'Kurzlink nicht gefunden.'});
    res.status(204).end();
  }));
  async function resolve(host,slug,click){
    const scope=shortNamespace(host);
    if(scope===null||!validShortPath(slug))return null;
    if(scope){
      const ready=await pool.query('SELECT 1 FROM xlpm_short_link_hosts sh JOIN xlpm_delivery_hosts h ON h.hostname=sh.parent_host JOIN xlpm_platform_subdomains s ON s.hostname=h.hostname AND s.page_id=h.page_id WHERE sh.hostname=$1 AND sh.ready_at IS NOT NULL AND h.verified_at IS NOT NULL AND (h.verified_until>now() OR h.verified_until IS NULL)',[host]);
      if(!ready.rowCount)return null;
    }
    const selector=` WHERE namespace=$1 AND slug=$2 AND ($1='' OR EXISTS(
      SELECT 1 FROM xlpm_delivery_hosts h JOIN xlpm_pages p ON p.id=h.page_id WHERE h.hostname=$1 AND p.owner_id=xlpm_links.owner_id))`;
    const {rows:[row]}=await pool.query(click?'UPDATE xlpm_links SET clicks=clicks+1'+selector+' RETURNING target_url':'SELECT target_url FROM xlpm_links'+selector,[scope,slug]);
    return normalizeTarget(row?.target_url);
  }
  app.get('/internal/short-link',wrap(async(req,res)=>{
    res.set('Cache-Control','no-store');
    const {host,slug,click}=req.query;
    if(typeof host!=='string'||typeof slug!=='string'||!verifyShortSignature(env.DELIVERY_SECRET,req.get('X-Delivery-Timestamp'),req.get('X-Delivery-Signature'),host,slug))return res.sendStatus(401);
    await init();
    const target=await resolve(host,slug,click==='1');
    if(!target)return res.sendStatus(404);
    res.json({target});
  }));
  app.get('/s/:slug',wrap(async(req,res)=>{
    res.set('Cache-Control','no-store').set('Referrer-Policy','no-referrer');
    if(!validShortPath(req.params.slug))return res.status(404).type('text').send('Kurzlink nicht gefunden.');
    await init();
    const target=await resolve('l.xlpm.de',req.params.slug,req.method==='GET'&&req.get('DNT')!=='1'&&req.get('Sec-GPC')!=='1');
    if(!target)return res.status(404).type('text').send('Kurzlink nicht gefunden.');
    res.set('Location',target).status(302).end();
  }));
}

