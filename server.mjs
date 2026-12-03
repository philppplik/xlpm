import {registerFunnelRoutes} from './ai-funnel.mjs';
import {legalPageReadiness} from './public/legal-pages.js';
import {projectSharingMigration,registerProjectSharing,projectAccessGuard} from './project-sharing.mjs';
import {privateProjectPath} from './public/project-paths.js';
import {analyticsMigration,recordView,registerProjectAnalytics} from './project-analytics.mjs';
import {projectDatabaseMigration,registerProjectDatabase} from './project-database.mjs';
import {projectSecretsMigration,registerProjectSecrets} from './project-secrets.mjs';
import {projectRuntimeMigration,registerProjectRuntimes} from './project-runtime.mjs';
import {workspaceApiMigration,registerWorkspaceApi} from './workspace-api.mjs';
import {planLimits,getAccountUsage} from './plan-usage.mjs';
import {publicationSources} from './node-project.mjs';
import {registerProjectExport} from './project-export.mjs';
import express from 'express';
import pg from 'pg';
import crypto from 'node:crypto';
import {parseContent, renderPage} from './page-renderer.mjs';
import {projectManifest} from './project-manifest.mjs';
import {validateFiles,importZip} from './source-files.mjs';
import {verifyDeliveryRequest,contentType} from './delivery-contract.mjs';
import {normalizeHostname,checkOwnership,checkCname,createAlias,refreshAlias,expectedCname} from './domain-service.mjs';
import {verifyClaim} from './domain-verify.mjs';
import {detachDomain} from './domain-detach.mjs';
import {validateResourceOrigins} from './delivery/resource-policy.mjs';
import {listCodeReleases,restoreCodeRelease} from './code-releases.mjs';
import {validateFirstName,updateFirstName} from './profile.mjs';
import {getSubdomainAvailability} from './subdomain-availability.mjs';
import {platformDomainMigration} from './platform-domain-renewal.mjs';
import {provisionPlatformSubdomain} from './platform-provision.mjs';
import {renameProject,unpublishProject,deleteProject} from './project-actions.mjs';
import {profileDetailsMigration,registerProfileDetails} from './profile-details.mjs';
import {registerSettings,settingsMigration} from './account-settings.mjs';
import {updateAccountSecurity} from './account-security.mjs';
import {inviteMigration,listInvites,issueInvite,redeemInvite} from './invites.mjs';
import {registerAiRoutes} from './ai-service.mjs';
import {buildTypeScript} from './typescript-build.mjs';
import {resolveDelivery} from './delivery-routing.mjs';
import {validUploadPart,uploadMigration,registerUploads,collectBlobs,lockStorage,storageUsage,PART_BYTES} from './large-files.mjs';
import {domainMountsMigration,registerDomainMountRoutes} from './domain-mounts.mjs';
import {shortLinksMigration,registerShortLinkRoutes} from './short-links.mjs';

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); res.set('Referrer-Policy', 'strict-origin-when-cross-origin'); next(); });
app.use(['/api','/v1'], (req,res,next) => { res.setHeader('X-Request-Id',crypto.randomBytes(12).toString('hex')); next(); });
app.use(express.json({ limit: '2mb' }));
const names = ['DB_HOST','DB_PORT','DB_NAME','DB_USERNAME','DB_PASSWORD'];
const pool = names.every(n => process.env[n]) ? new pg.Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT),database:process.env.DB_NAME,user:process.env.DB_USERNAME,password:process.env.DB_PASSWORD,ssl:{rejectUnauthorized:false},connectionTimeoutMillis:5000,max:5}) : null;
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const token = () => crypto.randomBytes(32).toString('hex');
const passwordHash = (password, salt) => crypto.scryptSync(password, salt, 64).toString('hex');
const secure = process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === 'true';
const cookieName = secure ? '__Host-xlpm_session' : 'xlpm_session';
function setCookie(res, value, maxAge) { res.setHeader('Set-Cookie', `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`); }
const clean = (s, max) => typeof s === 'string' ? s.trim().slice(0, max) : '';
const validSlug = s => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s) && s.length >= 3 && s.length <= 60;
const emailValid = s => s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const escape = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let ready;
async function init() {
  if (!pool) throw new Error('DB_NOT_CONFIGURED');
  if (!ready) ready = pool.query(`
    CREATE TABLE IF NOT EXISTS xlpm_users (id UUID PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_salt TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    ALTER TABLE xlpm_users ADD COLUMN IF NOT EXISTS first_name TEXT;
    ${inviteMigration};
    ${profileDetailsMigration};
    ${settingsMigration};
    ${shortLinksMigration};
    CREATE TABLE IF NOT EXISTS xlpm_sessions (token_hash TEXT PRIMARY KEY, user_id UUID NOT NULL REFERENCES xlpm_users(id) ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL);
    CREATE TABLE IF NOT EXISTS xlpm_pages (id UUID PRIMARY KEY, owner_id UUID NOT NULL REFERENCES xlpm_users(id) ON DELETE CASCADE, title TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, content TEXT NOT NULL DEFAULT '', published_title TEXT, published_content TEXT, published_slug TEXT UNIQUE, published_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
    ${projectSharingMigration};
    ALTER TABLE xlpm_pages ADD COLUMN IF NOT EXISTS published_slug TEXT;
    ALTER TABLE xlpm_pages ADD COLUMN IF NOT EXISTS project_kind TEXT NOT NULL DEFAULT 'visual';
    ALTER TABLE xlpm_pages ADD COLUMN IF NOT EXISTS files_revision BIGINT NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS xlpm_code_files (page_id UUID NOT NULL REFERENCES xlpm_pages(id) ON DELETE CASCADE, path TEXT NOT NULL, content TEXT NOT NULL, PRIMARY KEY(page_id,path));
    CREATE TABLE IF NOT EXISTS xlpm_code_releases (id UUID PRIMARY KEY, page_id UUID NOT NULL REFERENCES xlpm_pages(id) ON DELETE CASCADE, files JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    ALTER TABLE xlpm_code_releases ADD COLUMN IF NOT EXISTS source_files JSONB;
    ${analyticsMigration};
    ${uploadMigration};
    ${projectDatabaseMigration};
    ${projectSecretsMigration}
    ${projectRuntimeMigration}
    ${workspaceApiMigration}
    ALTER TABLE xlpm_code_releases ADD COLUMN IF NOT EXISTS resource_origins JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE xlpm_pages ADD COLUMN IF NOT EXISTS resource_origins JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE xlpm_pages ADD COLUMN IF NOT EXISTS published_code_release UUID REFERENCES xlpm_code_releases(id);
    CREATE TABLE IF NOT EXISTS xlpm_delivery_hosts (hostname TEXT PRIMARY KEY, page_id UUID NOT NULL REFERENCES xlpm_pages(id) ON DELETE CASCADE, verified_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    ALTER TABLE xlpm_delivery_hosts ADD COLUMN IF NOT EXISTS verified_until TIMESTAMPTZ;
    ${domainMountsMigration};
    CREATE TABLE IF NOT EXISTS xlpm_domain_claims (hostname TEXT PRIMARY KEY, page_id UUID NOT NULL REFERENCES xlpm_pages(id) ON DELETE CASCADE, challenge TEXT NOT NULL, alias_id TEXT, dns_records JSONB NOT NULL DEFAULT '[]'::jsonb, claim_until TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    ALTER TABLE xlpm_domain_claims ADD COLUMN IF NOT EXISTS verification_nonce TEXT;
    ALTER TABLE xlpm_domain_claims ADD COLUMN IF NOT EXISTS verification_until TIMESTAMPTZ;
    ${platformDomainMigration};
    UPDATE xlpm_pages SET published_slug=slug WHERE published_at IS NOT NULL AND published_slug IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS xlpm_pages_published_slug_idx ON xlpm_pages(published_slug) WHERE published_slug IS NOT NULL;
    CREATE TABLE IF NOT EXISTS xlpm_releases (id UUID PRIMARY KEY, page_id UUID NOT NULL REFERENCES xlpm_pages(id) ON DELETE CASCADE, title TEXT NOT NULL, content TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS xlpm_login_attempts (key_hash TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0, expires_at TIMESTAMPTZ NOT NULL);
  `).catch(err => { ready = undefined; throw err; });
  return ready;
}
app.use('/api', async (req,res,next) => { res.set('Cache-Control','private, no-store'); try { await init(); next(); } catch(e) { console.error('Database init:',e.message); res.status(503).json({message:'Datenbank momentan nicht verfügbar.'}); } });
// Cross-site browser writes are denied. Requests without Origin are supported for API clients.
app.use('/api', (req,res,next) => {
  const binaryPart=req.method==='PUT'&&validUploadPart(/^\/pages\/[a-f0-9-]+\/uploads\/[a-f0-9-]+\/(\d+)$/.exec(req.path)?.[1])&&req.is('application/octet-stream');
  if (!['GET','HEAD','OPTIONS'].includes(req.method) && !req.is('application/json')&&!binaryPart) return res.status(415).json({message:'JSON-Anfrage erforderlich.'});
  if (!['GET','HEAD','OPTIONS'].includes(req.method) && req.get('origin')) {
    let origin; try { origin = new URL(req.get('origin')); } catch { return res.status(403).json({message:'Ungültige Herkunft.'}); }
    const host = req.get('host');
    if (!host || origin.host.toLowerCase() !== host.toLowerCase() || !['https:','http:'].includes(origin.protocol)) return res.status(403).json({message:'Ungültige Herkunft.'});
  }
  next();
});
async function currentUser(req) {
  const raw = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  if (!raw || !/^[a-f0-9]{64}$/.test(raw)) return null;
  const result = await pool.query('SELECT u.id,u.email,u.first_name AS "firstName" FROM xlpm_sessions s JOIN xlpm_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()', [hash(raw)]);
  return result.rows[0] || null;
}
async function requireUser(req,res,next) { try { if(req.user)return next(); req.user = await currentUser(req); if (!req.user) return res.status(401).json({message:'Bitte melde dich an.'}); next(); } catch(e){next(e);} }
async function createSession(res,user) { const raw = token(); await pool.query("INSERT INTO xlpm_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')",[hash(raw),user.id]); setCookie(res,raw,7*24*60*60); }
const wrap = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
app.use('/api/pages/:id',...projectAccessGuard({pool,requireUser,wrap}));
app.use('/api/projects/:id/backend',...projectAccessGuard({pool,requireUser,wrap,backend:true}));
registerProjectSharing(app,{pool,requireUser,wrap});
registerProjectAnalytics(app,{pool,wrap,requireUser});
registerProjectExport(app,{pool,wrap,requireUser});
registerUploads(app,{pool,wrap,requireUser,raw:express.raw({type:'application/octet-stream',limit:PART_BYTES,inflate:false})});
app.get('/vendor/fflate.js',(req,res)=>res.sendFile('node_modules/fflate/esm/browser.js',{root:process.cwd()}));
registerSettings(app,{pool,requireUser,wrap});
registerProfileDetails(app,{pool,requireUser,wrap});
registerAiRoutes(app,{pool,requireUser,wrap});
registerFunnelRoutes(app,{pool,requireUser,wrap});
registerWorkspaceApi(app,{pool,init,requireUser,wrap});
registerProjectDatabase(app,{pool,requireUser,wrap,init});
registerProjectSecrets(app,{pool,requireUser,wrap});
registerProjectRuntimes(app,{pool,requireUser,wrap});
app.get('/api/usage',requireUser,wrap(async(req,res)=>{res.set('Cache-Control','no-store').json(await getAccountUsage(pool,req.user.id));}));
registerShortLinkRoutes(app,{pool,requireUser,init,wrap});
app.get('/api/invites',requireUser,wrap(async(req,res)=>{res.set('Cache-Control','no-store');res.json({invites:await listInvites(pool,req.user.id)});}));
app.post('/api/invites/:slot',requireUser,wrap(async(req,res)=>{
  const slot=Number(req.params.slot);
  if(!/^[1-5]$/.test(req.params.slot))return res.status(400).json({message:'Ungültiger Einladungsplatz.'});
  const invite=await issueInvite(pool,req.user.id,slot);
  if(!invite)return res.status(409).json({message:'Dieser Einladungsplatz wurde bereits eingelöst.'});
  res.set('Cache-Control','no-store');return res.json({invite});
}));
for (const [route,action] of [['/api/account/password','change-password'],['/api/account/delete','delete-account']]) {
  app.post(route,requireUser,wrap(async(req,res)=>{
    const result=await updateAccountSecurity({pool,userId:req.user.id,password:req.body?.password,newPassword:req.body?.newPassword,action});
    res.set('Cache-Control','no-store'); if(result.status===200)setCookie(res,'',0);
    return res.status(result.status).json(result);
  }));
}
// The delivery service may read only the active published file for an explicitly
// verified hostname. Drafts, identity records and arbitrary database access are never exposed.
app.get('/internal/delivery',wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  const host=req.query.host, path=req.query.path;
  const timestamp=req.get('X-Delivery-Timestamp'), signature=req.get('X-Delivery-Signature');
  if (!verifyDeliveryRequest({secret:process.env.DELIVERY_SECRET,timestamp,signature,host,path})) return res.status(401).json({message:'Nicht autorisiert.'});
  await init();
  const resolved=await resolveDelivery(pool,host,path);
  if (!resolved) return res.status(404).json({message:'Nicht gefunden.'});
  if(resolved.redirectPath) return res.json({redirectPath:resolved.redirectPath});
  const {release,file}=resolved;
  if(req.get('X-Project-View')==='1' && req.query.part===undefined && /\.html?$/i.test(file.path))await recordView(pool,release.page_id,req.query).catch(()=>{});
  if(file.blobId){
    const part=req.query.part;
    if(part===undefined)return res.json({blobId:file.blobId,size:file.size,partBytes:PART_BYTES,resolvedPath:file.path,releaseId:release.id,resourceOrigins:release.resource_origins});
    if(!validUploadPart(part)||req.query.version!==release.id)return res.sendStatus(404);
    const chunk=await pool.query('SELECT bytes FROM xlpm_blob_parts WHERE id=$1 AND part=$2',[file.blobId,Number(part)]);
    if(!chunk.rowCount)return res.sendStatus(404);
    return res.type('application/octet-stream').send(chunk.rows[0].bytes);
  }
  return res.json({content:file.content,contentType:contentType(file.path),resolvedPath:file.path,releaseId:release.id,resourceOrigins:release.resource_origins});
}));
app.post('/api/register',wrap(async(req,res)=>{
  const invite = process.env.REGISTRATION_INVITE;
  if (process.env.REGISTRATION_ENABLED !== 'true') return res.status(403).json({message:'Registrierung ist derzeit geschlossen.'});
  const supplied = typeof req.body?.inviteCode === 'string' && req.body.inviteCode.length <= 512 ? req.body.inviteCode : '';
  const bootstrap = typeof invite==='string' && invite.length>=16 && crypto.timingSafeEqual(Buffer.from(hash(supplied),'hex'), Buffer.from(hash(invite),'hex'));
  const email=clean(req.body?.email,255).toLowerCase(); const password=req.body?.password;
  if(!emailValid(email) || typeof password !== 'string' || password.length < 12 || password.length > 256) return res.status(400).json({message:'Bitte gültige E-Mail und ein Passwort mit mindestens 12 Zeichen eingeben.'});
  let firstName=null; if(req.body?.firstName!==undefined) { try { firstName=validateFirstName(req.body.firstName); } catch(e) { return res.status(400).json({message:e.message}); } }
  const salt=token(); const user={id:crypto.randomUUID(),email,firstName};
  const insert=async client=>{await client.query('INSERT INTO xlpm_users(id,email,password_salt,password_hash,first_name) VALUES($1,$2,$3,$4,$5)',[user.id,email,salt,passwordHash(password,salt),firstName]);return user.id;};
  try { if(bootstrap) await insert(pool); else if(!await redeemInvite(pool,supplied,insert)) return res.status(403).json({message:'Einladungscode ungültig oder bereits eingelöst.'}); } catch(e){ if(e.code==='23505') return res.status(409).json({message:'Registrierung nicht möglich. Melde dich gegebenenfalls an.'}); throw e; }
  await createSession(res,user); res.status(201).json({user});
}));
app.post('/api/login',wrap(async(req,res)=>{
  const email=clean(req.body?.email,255).toLowerCase(), password=req.body?.password;
  if(!emailValid(email)||typeof password!=='string'||password.length>256) return res.status(400).json({message:'Ungültige Zugangsdaten.'});
  const key=hash(email); const attempts=await pool.query(`INSERT INTO xlpm_login_attempts(key_hash,attempts,expires_at) VALUES($1,1,now()+interval '15 minutes') ON CONFLICT(key_hash) DO UPDATE SET attempts=CASE WHEN xlpm_login_attempts.expires_at<now() THEN 1 ELSE xlpm_login_attempts.attempts+1 END, expires_at=CASE WHEN xlpm_login_attempts.expires_at<now() THEN now()+interval '15 minutes' ELSE xlpm_login_attempts.expires_at END RETURNING attempts`,[key]);
  if(attempts.rows[0].attempts>10) return res.status(429).json({message:'Zu viele Versuche. Bitte später erneut versuchen.'});
  const result=await pool.query('SELECT id,email,first_name AS "firstName",password_salt,password_hash FROM xlpm_users WHERE email=$1',[email]); const user=result.rows[0];
  const salt=user?.password_salt || '0000000000000000000000000000000000000000000000000000000000000000'; const actual=Buffer.from(passwordHash(password,salt),'hex'); const expected=Buffer.from(user?.password_hash || '00'.repeat(64),'hex');
  if(!crypto.timingSafeEqual(actual,expected) || !user) return res.status(401).json({message:'Ungültige Zugangsdaten.'});
  await pool.query('DELETE FROM xlpm_login_attempts WHERE key_hash=$1',[key]); await createSession(res,user); res.json({user:{id:user.id,email:user.email,firstName:user.firstName}});
}));
app.get('/api/session',wrap(async(req,res)=>{res.set('Cache-Control','no-store');res.json({user:await currentUser(req)});}));
app.put('/api/profile',requireUser,wrap(async(req,res)=>{
  let user; try { user=await updateFirstName(pool,req.user.id,req.body?.firstName); } catch(error) { if(error.message.startsWith('Bitte einen Vornamen')) return res.status(400).json({message:error.message}); throw error; }
  if(!user) return res.status(404).json({message:'Konto nicht gefunden.'});
  res.set('Cache-Control','no-store');return res.json({user});
}));
app.post('/api/logout',wrap(async(req,res)=>{ const raw=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1); if(raw) await pool.query('DELETE FROM xlpm_sessions WHERE token_hash=$1',[hash(raw)]); setCookie(res,'',0); res.json({ok:true}); }));
app.get('/api/pages',requireUser,wrap(async(req,res)=>{const r=await pool.query("SELECT p.id,p.title,p.slug,p.content,p.published_at,p.updated_at,p.project_kind,CASE WHEN p.owner_id=$1 THEN 'owner' ELSE m.role END AS role FROM xlpm_pages p LEFT JOIN xlpm_project_members m ON m.project_id=p.id AND m.user_id=$1 WHERE (p.owner_id=$1 OR m.user_id=$1) AND p.project_kind<>'library' ORDER BY p.updated_at DESC",[req.user.id]);res.json({pages:r.rows});}));
app.get('/api/files',requireUser,wrap(async(req,res)=>{
  const files=await pool.query(`SELECT f.path,p.id AS "projectId",p.title,p.slug,p.published_at,p.project_kind,COALESCE(b.size,octet_length(f.content)) AS bytes
    FROM xlpm_code_files f JOIN xlpm_pages p ON p.id=f.page_id LEFT JOIN xlpm_file_blobs b ON b.id=f.blob_id
    WHERE p.owner_id=$1 ORDER BY p.title,p.id,f.path`,[req.user.id]);
  res.set('Cache-Control','no-store');res.json({files:files.rows});
}));
app.post('/api/files/library',requireUser,wrap(async(req,res)=>{
  const owner=req.user.id,db=await pool.connect();
  try{
    await db.query('BEGIN');await lockStorage(db,owner);
    let {rows:[library]}=await db.query("SELECT id FROM xlpm_pages WHERE owner_id=$1 AND project_kind='library'",[owner]);
    if(!library){
      const id=crypto.randomUUID();
      ({rows:[library]}=await db.query("INSERT INTO xlpm_pages(id,owner_id,title,slug,project_kind,content) VALUES($1,$2,'Dateibibliothek',$3,'library','{}') RETURNING id",[id,owner,'bibliothek-'+id]));
    }
    await db.query('COMMIT');res.json(library);
  }catch(error){await db.query('ROLLBACK').catch(()=>{});throw error;}
  finally{db.release();}
}));
async function createProject({userId,title,slug,content}){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const {rows:[account]}=await client.query('SELECT storage_tier FROM xlpm_users WHERE id=$1 FOR UPDATE',[userId]);
    const count=await client.query("SELECT count(*)::integer AS n FROM xlpm_pages WHERE owner_id=$1 AND project_kind<>'library'",[userId]);
    if(count.rows[0].n>=planLimits(account?.storage_tier).projects){await client.query('ROLLBACK');return null;}
    const created=await client.query('INSERT INTO xlpm_pages(id,owner_id,title,slug,content) VALUES($1,$2,$3,$4,$5) RETURNING id,title,slug,content,published_at',[crypto.randomUUID(),userId,title,slug,content]);
    await client.query('COMMIT');return created.rows[0];
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
const savePage=wrap(async(req,res)=>{
  const title=clean(req.body?.title,120), slug=clean(req.body?.slug,60).toLowerCase(), content=typeof req.body?.content==='string'?req.body.content:''; const id=req.params.id || req.body?.id;
  if(!title||!validSlug(slug)||content.length>30000) return res.status(400).json({message:'Bitte Titel und gültigen Slug (3–60 Zeichen, Kleinbuchstaben, Zahlen, Bindestriche) eingeben; Inhalt maximal 30.000 Zeichen.'});
  try { parseContent(content); } catch(error) { return res.status(400).json({message:error.message}); }
  if(id && (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id))) return res.status(400).json({message:'Ungültige Seiten-ID.'});
  try {
    if(!id){
      const page=await createProject({userId:req.user.id,title,slug,content});
      if(!page)return res.status(429).json({code:'PROJECT_LIMIT',message:'Dein Projektlimit ist erreicht. Lösche ein Projekt oder prüfe die Tarife.'});
      return res.status(201).json({page});
    }
    const r=await pool.query('UPDATE xlpm_pages SET title=$1,slug=$2,content=$3,updated_at=now() WHERE id=$4 AND owner_id=$5 RETURNING id,title,slug,content,published_at',[title,slug,content,id,req.user.id]);
    if(!r.rows[0])return res.status(404).json({message:'Seite nicht gefunden.'});
    return res.json({page:r.rows[0]});
  }catch(e){if(e.code==='23505')return res.status(409).json({message:'Diese Seitenadresse ist bereits vergeben.'});throw e;}
});
app.post('/api/pages',requireUser,savePage);
app.put('/api/pages/:id',requireUser,savePage);
const validId=id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
registerDomainMountRoutes(app,{pool,requireUser,wrap,validId});
for (const [method,path,action] of [['post','/api/pages/:id/rename','rename'],['post','/api/pages/:id/unpublish','unpublish'],['delete','/api/pages/:id','delete']]) {
  app[method](path,requireUser,wrap(async(req,res)=>{
    if(!validId(req.params.id))return res.status(400).json({message:'Ungültige Seiten-ID.'});
    const args=[pool,req.params.id,req.user.id];
    const result=action==='rename'?await renameProject(...args,req.body?.title):action==='unpublish'?await unpublishProject(...args):await deleteProject(...args);
    return res.status(result.status).json(result);
  }));
}
app.get('/api/pages/:id/subdomain-availability',requireUser,wrap(async(req,res)=>{
  if(!validId(req.params.id)) return res.status(400).json({message:'Ungültige Seiten-ID.'});
  let result;
  try { result=await getSubdomainAvailability({pool,pageId:req.params.id,userId:req.user.id,label:req.query.label}); }
  catch(error) { if(error.message.startsWith('Bitte einen Namen') || error.message.startsWith('Diese Domain')) return res.status(400).json({message:error.message}); throw error; }
  if(!result) return res.status(404).json({message:'Projekt nicht gefunden.'});
  res.set('Cache-Control','no-store');return res.json(result);
}));
app.post('/api/pages/:id/subdomain',requireUser,wrap(async(req,res)=>{
  if(!validId(req.params.id))return res.status(400).json({message:'Ungültige Seiten-ID.'});
  let result;
  try { result=await provisionPlatformSubdomain({pool,pageId:req.params.id,userId:req.user.id,label:req.body?.label}); }
  catch(error) { if(error.message.startsWith('Bitte einen Namen')||error.message.startsWith('Diese Domain'))return res.status(400).json({message:error.message});throw error; }
  res.set('Cache-Control','no-store');return res.status(result.status).json(result);
}));
const domainState = row => ({hostname:row.hostname,status:row.verified_until && new Date(row.verified_until)>new Date()?'active':row.verified_until?'expired':row.alias_id?'pending_dns':'pending_ownership',challengeHost:'_xlpm-challenge.'+row.hostname,challengeValue:row.challenge,expectedDnsRecords:row.dns_records||[]});
app.delete('/api/pages/:id/domains/:hostname',requireUser,wrap(async(req,res)=>{
  if(!validId(req.params.id))return res.status(400).json({message:'Ungültiges Projekt.'});
  const result=await detachDomain({pool,hostname:req.params.hostname,pageId:req.params.id,userId:req.user.id,token:process.env.WASMER_DOMAIN_TOKEN});
  res.set('Cache-Control','no-store');return res.status(result.status).json(result);
}));
// Fail closed until DNS, renewal and scoped Wasmer credentials are verified.
app.use('/api/pages/:id/domains',(req,res,next)=>{
  if(req.method==='POST')return res.status(403).json({message:'Eigene Domains sind für Starter und Pro vorgesehen.'});
  if(process.env.DOMAIN_SELF_SERVICE_ENABLED!=='true') return res.status(503).json({message:'Domain-Self-Service ist noch nicht freigeschaltet.'});
  next();
});
async function ownedCodePage(client,id,userId,lock=false) {
  if(!validId(id)) return false;
  return (await client.query("SELECT 1 FROM xlpm_pages WHERE id=$1 AND owner_id=$2 AND project_kind='code'"+(lock?' FOR UPDATE':''),[id,userId])).rowCount>0;
}
const completeResourceOrigins = policy => ({connect:[],img:[],script:[],style:[],font:[],...validateResourceOrigins(policy)});
app.get('/api/pages/:id/resource-policy',requireUser,wrap(async(req,res)=>{
  if(!validId(req.params.id)) return res.status(400).json({message:'Ungültige Seiten-ID.'});
  const r=await pool.query("SELECT resource_origins FROM xlpm_pages WHERE id=$1 AND owner_id=$2 AND project_kind='code'",[req.params.id,req.user.id]);
  if(!r.rowCount) return res.status(404).json({message:'Projekt nicht gefunden.'});
  res.set('Cache-Control','no-store'); return res.json({resourceOrigins:completeResourceOrigins(r.rows[0].resource_origins)});
}));
app.put('/api/pages/:id/resource-policy',requireUser,wrap(async(req,res)=>{
  if(!validId(req.params.id)) return res.status(400).json({message:'Ungültige Seiten-ID.'});
  let policy; try { if(!req.body?.resourceOrigins) throw Error(); policy=completeResourceOrigins(req.body.resourceOrigins); } catch { return res.status(400).json({message:'Bitte gültige HTTPS-Origins ohne Pfad, Port oder Platzhalter eingeben.'}); }
  const r=await pool.query("UPDATE xlpm_pages SET resource_origins=$1::jsonb,updated_at=now() WHERE id=$2 AND owner_id=$3 AND project_kind='code' RETURNING resource_origins",[JSON.stringify(policy),req.params.id,req.user.id]);
  if(!r.rowCount) return res.status(404).json({message:'Projekt nicht gefunden.'});
  return res.json({resourceOrigins:r.rows[0].resource_origins});
}));
app.get('/api/pages/:id/domains',requireUser,wrap(async(req,res)=>{
  if(!await ownedCodePage(pool,req.params.id,req.user.id)) return res.status(404).json({message:'Projekt nicht gefunden.'});
  const r=await pool.query('SELECT c.*,h.verified_until FROM xlpm_domain_claims c LEFT JOIN xlpm_delivery_hosts h ON h.hostname=c.hostname AND h.page_id=c.page_id WHERE c.page_id=$1 ORDER BY c.created_at',[req.params.id]);
  res.set('Cache-Control','no-store');return res.json({domains:r.rows.map(domainState)});
}));
app.post('/api/pages/:id/domains',requireUser,wrap(async(req,res)=>{
  let hostname; try{hostname=normalizeHostname(req.body?.hostname);}catch(e){return res.status(400).json({message:e.message});}
  const client=await pool.connect();try{await client.query('BEGIN');
    if(!await ownedCodePage(client,req.params.id,req.user.id,true)){await client.query('ROLLBACK');return res.status(404).json({message:'Projekt nicht gefunden.'});}
    const count=await client.query('SELECT count(*)::integer AS n FROM xlpm_domain_claims WHERE page_id=$1',[req.params.id]);
    if(count.rows[0].n>=10){await client.query('ROLLBACK');return res.status(429).json({message:'Maximal zehn Domainanfragen pro Projekt.'});}
    const claim='xlpm-verification='+crypto.randomBytes(32).toString('hex');
    const r=await client.query(`INSERT INTO xlpm_domain_claims(hostname,page_id,challenge,claim_until) SELECT $1,$2,$3,now()+interval '24 hours' WHERE NOT EXISTS (SELECT 1 FROM xlpm_delivery_hosts WHERE hostname=$1) ON CONFLICT(hostname) DO UPDATE SET page_id=EXCLUDED.page_id,challenge=EXCLUDED.challenge,claim_until=EXCLUDED.claim_until,created_at=now() WHERE xlpm_domain_claims.claim_until<now() AND xlpm_domain_claims.alias_id IS NULL AND (xlpm_domain_claims.verification_until IS NULL OR xlpm_domain_claims.verification_until<now()) AND NOT EXISTS (SELECT 1 FROM xlpm_delivery_hosts WHERE hostname=EXCLUDED.hostname) RETURNING *`,[hostname,req.params.id,claim]);
    if(!r.rowCount){await client.query('ROLLBACK');return res.status(409).json({message:'Domain ist bereits reserviert oder verbunden.'});}
    await client.query('COMMIT');return res.status(201).json({domain:domainState(r.rows[0])});
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}));
app.post('/api/pages/:id/domains/:hostname/verify',requireUser,wrap(async(req,res)=>{
  let hostname;try{hostname=normalizeHostname(req.params.hostname);}catch(e){return res.status(400).json({message:e.message});}
  if(!validId(req.params.id)) return res.status(400).json({message:'Ungültige Seiten-ID.'});
  const result=await verifyClaim({pool,hostname,pageId:req.params.id,userId:req.user.id,appId:process.env.WASMER_DELIVERY_APP_ID,token:process.env.WASMER_DOMAIN_TOKEN});
  return result.row ? res.status(result.status).json({domain:domainState(result.row)}) : res.status(result.status).json({message:result.message});
}));
app.get('/api/pages/:id/files',requireUser,wrap(async(req,res)=>{
  if(!validId(req.params.id)) return res.status(400).json({message:'Ungültige Seiten-ID.'});
  const owner=await pool.query(`SELECT p.project_kind,p.files_revision::text AS revision,
    COALESCE((SELECT jsonb_agg(CASE WHEN f.blob_id IS NULL THEN jsonb_build_object('path',f.path,'content',f.content)
      ELSE jsonb_build_object('path',f.path,'blobId',f.blob_id,'size',b.size) END ORDER BY f.path)
    FROM xlpm_code_files f LEFT JOIN xlpm_file_blobs b ON b.id=f.blob_id WHERE f.page_id=p.id),'[]'::jsonb) AS files
    FROM xlpm_pages p WHERE p.id=$1 AND p.owner_id=$2`,[req.params.id,req.user.id]);
  if(!owner.rows[0]) return res.status(404).json({message:'Projekt nicht gefunden.'});
  res.set('Cache-Control','no-store');
  const row=owner.rows[0];
  if(req.projectAccess?.role==='viewer')row.files=row.files.filter(file=>!privateProjectPath(file.path));
  return res.json(row);
}));
async function replaceFiles(req,res,files) {
  if(!validId(req.params.id)) return res.status(400).json({message:'Ungültige Seiten-ID.'});
  const revision=req.body?.revision;
  if(typeof revision!=='string' || !/^(0|[1-9][0-9]{0,18})$/.test(revision)) return res.status(400).json({message:'Dateiversion fehlt oder ist ungültig.'});
  let cleanFiles; try { cleanFiles=validateFiles(files); } catch(error) { return res.status(400).json({message:error.message}); }
  const client=await pool.connect(); try { await client.query('BEGIN');
    await lockStorage(client,req.user.id);
    const owner=await client.query('SELECT id,project_kind,files_revision::text AS revision FROM xlpm_pages WHERE id=$1 AND owner_id=$2 FOR UPDATE',[req.params.id,req.user.id]);
    if(!owner.rows[0]) { await client.query('ROLLBACK'); return res.status(404).json({message:'Projekt nicht gefunden.'}); }
    if(owner.rows[0].revision!==revision) { await client.query('ROLLBACK'); return res.status(409).json({code:'FILES_CONFLICT',message:'Das Projekt wurde zwischenzeitlich geändert. Bitte lade es erneut, bevor du speicherst.'}); }
    for(const file of cleanFiles.filter(file=>file.blobId)){
      const blob=await client.query(`UPDATE xlpm_file_blobs SET attached=true WHERE id=$1 AND page_id=$2 AND size=$3
        AND size=received AND (attached OR expires_at>now()) RETURNING id`,[file.blobId,req.params.id,file.size]);
      if(!blob.rowCount){await client.query('ROLLBACK');return res.status(400).json({message:'Datei fehlt oder der Upload ist nicht vollständig.'});}
    }
    await client.query('DELETE FROM xlpm_code_files WHERE page_id=$1',[req.params.id]);
    for(const file of cleanFiles) await client.query('INSERT INTO xlpm_code_files(page_id,path,content,blob_id) VALUES($1,$2,$3,$4)',[req.params.id,file.path,file.content??'',file.blobId??null]);
    await collectBlobs(client,req.params.id);
    const usage=await storageUsage(client,req.user.id);
    if(usage.used>usage.limit){await client.query('ROLLBACK');return res.status(413).json({code:'STORAGE_LIMIT',message:'Das Speicherkontingent deines Tarifs ist ausgeschöpft.'});}
    const updated=await client.query("UPDATE xlpm_pages SET project_kind=CASE WHEN project_kind='library' THEN 'library' ELSE 'code' END,updated_at=now(),files_revision=files_revision+1 WHERE id=$1 AND owner_id=$2 RETURNING project_kind,files_revision::text AS revision",[req.params.id,req.user.id]);
    await client.query('COMMIT'); res.json({files:cleanFiles,project_kind:updated.rows[0].project_kind,revision:updated.rows[0].revision});
  } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}
app.put('/api/pages/:id/files',requireUser,wrap(async(req,res)=>replaceFiles(req,res,req.body?.files)));
app.post('/api/pages/:id/files/import',requireUser,wrap(async(req,res)=>{
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) return res.status(400).json({message:'Ungültige Seiten-ID.'});
  const owner = await pool.query('SELECT 1 FROM xlpm_pages WHERE id=$1 AND owner_id=$2',[req.params.id,req.user.id]);
  if (!owner.rows[0]) return res.status(404).json({message:'Seite nicht gefunden.'});
  let files; try { files=importZip(req.body?.archive); } catch(error) { return res.status(400).json({message:error.message}); }
  return replaceFiles(req,res,files);
}));
app.post('/api/pages/:id/publish-code',requireUser,wrap(async(req,res)=>{
  if(!validId(req.params.id)) return res.status(400).json({message:'Ungültige Seiten-ID.'});
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    await lockStorage(client,req.user.id);
    const page=await client.query("SELECT id,resource_origins FROM xlpm_pages WHERE id=$1 AND owner_id=$2 AND project_kind='code' FOR UPDATE",[req.params.id,req.user.id]);
    if (!page.rows[0]) { await client.query('ROLLBACK'); return res.status(404).json({message:'Code-Projekt nicht gefunden.'}); }
    const rows=await client.query('SELECT f.path,f.content,f.blob_id AS "blobId",b.size FROM xlpm_code_files f LEFT JOIN xlpm_file_blobs b ON b.id=f.blob_id WHERE f.page_id=$1 ORDER BY f.path',[req.params.id]);
    let files, sourceFiles;
    try { sourceFiles=validateFiles(rows.rows); files=validateFiles(buildTypeScript(publicationSources(sourceFiles))); }
    catch(error) { await client.query('ROLLBACK'); return res.status(400).json({message:error.message}); }
    if(!files.some(f=>f.path==='index.html')) { await client.query('ROLLBACK'); return res.status(400).json({message:'Für die Veröffentlichung wird eine index.html benötigt.'}); }
    const releaseId=crypto.randomUUID();
    const policy=validateResourceOrigins(projectManifest(sourceFiles)?.resources ?? page.rows[0].resource_origins);
    await client.query('INSERT INTO xlpm_code_releases(id,page_id,files,resource_origins,source_files) VALUES($1,$2,$3::jsonb,$4::jsonb,$5::jsonb)',[releaseId,req.params.id,JSON.stringify(files),JSON.stringify(policy),JSON.stringify(sourceFiles)]);
    const usage=await storageUsage(client,req.user.id);
    if(usage.used>usage.limit){await client.query('ROLLBACK');return res.status(413).json({code:'STORAGE_LIMIT',message:'Das Speicherkontingent deines Tarifs ist ausgeschöpft.'});}
    await client.query('UPDATE xlpm_pages SET published_code_release=$1,published_at=now() WHERE id=$2 AND owner_id=$3',[releaseId,req.params.id,req.user.id]);
    const domains=await client.query(`SELECT h.hostname,'/' AS prefix FROM xlpm_delivery_hosts h WHERE h.page_id=$1 AND h.verified_at IS NOT NULL AND (h.verified_until>now() OR (h.verified_until IS NULL AND NOT EXISTS (SELECT 1 FROM xlpm_domain_claims c WHERE c.hostname=h.hostname)))
      UNION ALL SELECT h.hostname,m.prefix||'/' FROM xlpm_domain_mounts m JOIN xlpm_delivery_hosts h ON h.hostname=m.hostname JOIN xlpm_pages root ON root.id=h.page_id WHERE m.page_id=$1 AND root.owner_id=$2 AND h.verified_at IS NOT NULL AND (h.verified_until>now() OR (h.verified_until IS NULL AND NOT EXISTS (SELECT 1 FROM xlpm_domain_claims c WHERE c.hostname=h.hostname))) ORDER BY hostname,prefix`,[req.params.id,req.user.id]);
    await client.query('COMMIT');
    return res.status(201).json({releaseId,legalPages:legalPageReadiness(sourceFiles),domains:domains.rows.map(x=>x.hostname),urls:domains.rows.map(x=>'https://'+x.hostname+x.prefix),message:domains.rows.length?'Veröffentlicht.':'Version gespeichert. Für die öffentliche Auslieferung muss eine verifizierte Domain verbunden werden.'});
  } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}));
app.get('/api/pages/:id/code-releases',requireUser,wrap(async(req,res)=>{
  if(!validId(req.params.id)) return res.status(400).json({message:'Ungültige Seiten-ID.'});
  const result=await listCodeReleases(pool,req.params.id,req.user.id);
  if(!result) return res.status(404).json({message:'Code-Projekt nicht gefunden.'});
  res.set('Cache-Control','no-store'); return res.json(result);
}));
app.post('/api/pages/:id/code-releases/:releaseId/restore',requireUser,wrap(async(req,res)=>{
  if(!validId(req.params.id)||!validId(req.params.releaseId)) return res.status(400).json({message:'Ungültige ID.'});
  const result=await restoreCodeRelease(pool,req.params.id,req.user.id,req.params.releaseId);
  if(!result) return res.status(404).json({message:'Version nicht gefunden.'});
  return res.json({...result,message:'Veröffentlichte Version wiederhergestellt. Dein Entwurf bleibt unverändert.'});
}));
app.post('/api/pages/:id/publish',requireUser,wrap(async(req,res)=>{
  if(!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(400).json({message:'Ungültige Seiten-ID.'});
  const client=await pool.connect(); try { await client.query('BEGIN'); const r=await client.query('UPDATE xlpm_pages SET published_title=title,published_content=content,published_slug=slug,published_at=now() WHERE id=$1 AND owner_id=$2 AND project_kind=$3 RETURNING id,title,slug,content,published_at',[req.params.id,req.user.id,'visual']); if(!r.rows[0]){await client.query('ROLLBACK');return res.status(404).json({message:'Seite nicht gefunden.'});} await client.query('INSERT INTO xlpm_releases(id,page_id,title,content) VALUES($1,$2,$3,$4)',[crypto.randomUUID(),r.rows[0].id,r.rows[0].title,r.rows[0].content]); await client.query('COMMIT'); res.json({page:r.rows[0],url:'/p/'+r.rows[0].slug}); } catch(e){await client.query('ROLLBACK');throw e;} finally{client.release();}
}));
app.get('/api/pages/:id/releases',requireUser,wrap(async(req,res)=>{
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) return res.status(400).json({message:'Ungültige Seiten-ID.'});
  const r=await pool.query('SELECT r.id,r.title,r.created_at FROM xlpm_releases r JOIN xlpm_pages p ON p.id=r.page_id WHERE p.id=$1 AND p.owner_id=$2 ORDER BY r.created_at DESC LIMIT 100',[req.params.id,req.user.id]);
  res.json({releases:r.rows});
}));
app.post('/api/pages/:id/releases/:releaseId/restore',requireUser,wrap(async(req,res)=>{
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if(!uuid.test(req.params.id)||!uuid.test(req.params.releaseId)) return res.status(400).json({message:'Ungültige ID.'});
  const client=await pool.connect(); try { await client.query('BEGIN');
    const old=await client.query('SELECT r.title,r.content FROM xlpm_releases r JOIN xlpm_pages p ON p.id=r.page_id WHERE r.id=$1 AND p.id=$2 AND p.owner_id=$3 AND p.published_slug IS NOT NULL FOR UPDATE OF p',[req.params.releaseId,req.params.id,req.user.id]);
    if(!old.rows[0]) { await client.query('ROLLBACK'); return res.status(404).json({message:'Version nicht gefunden.'}); }
    parseContent(old.rows[0].content);
    const p=await client.query('UPDATE xlpm_pages SET published_title=$1,published_content=$2,published_at=now() WHERE id=$3 AND owner_id=$4 RETURNING id,published_slug,published_at',[old.rows[0].title,old.rows[0].content,req.params.id,req.user.id]);
    await client.query('INSERT INTO xlpm_releases(id,page_id,title,content) VALUES($1,$2,$3,$4)',[crypto.randomUUID(),req.params.id,old.rows[0].title,old.rows[0].content]);
    await client.query('COMMIT'); return res.json({page:p.rows[0],url:'/p/'+p.rows[0].published_slug});
  } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}));
app.get('/p/:slug',wrap(async(req,res)=>{
  await init(); const result=await pool.query('SELECT id,published_title,published_content FROM xlpm_pages WHERE published_slug=$1 AND published_at IS NOT NULL',[req.params.slug]);
  if(!result.rows[0]) return res.status(404).sendFile('404.html',{root:'public'});
  const p=result.rows[0]; res.set('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  if(req.method==='GET' && req.get('DNT')!=='1' && req.get('Sec-GPC')!=='1')await recordView(pool,p.id,req.query).catch(()=>{});
  res.set('Cache-Control','no-store'); res.type('html').send(renderPage(p.published_title,p.published_content));
}));
app.use(express.static('public',{index:'index.html'}));
app.use((req,res,next)=>{
  if (!['GET','HEAD'].includes(req.method) || !req.accepts('html') || /^\/(?:api|internal)(?:\/|$)/.test(req.path)) return next();
  return res.status(404).sendFile('404.html',{root:'public'});
});
app.use((err,req,res,next)=>{console.error('Request failed',res.getHeader('X-Request-Id')||'—',err.message); if(res.headersSent)return next(err);const messages={400:'Die Anfrage enthält ungültiges JSON.',413:'Anfrage zu groß.'};const status=Object.hasOwn(messages,err.status)?err.status:500;const message=messages[status]||'Der Server konnte die Anfrage nicht abschließen.';if(req.path==='/v1'||req.path.startsWith('/v1/'))return res.status(status).type('application/problem+json').json({type:'about:blank',status,title:message,detail:message,message});res.status(status).json({message});});
app.listen(Number(process.env.PORT||8080),'0.0.0.0',()=>console.log('XLPM server started'));



