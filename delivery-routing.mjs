import {privateProjectPath} from './public/project-paths.js';
import {inspectNodeProject,publicationSources} from './node-project.mjs';

// Resolve a verified host to its longest mounted project path. A mount never
// falls back to the host's root project, even if it is not published.
export async function resolveDelivery(pool,host,path) {
  const result=await pool.query(`SELECT r.id,r.page_id,r.files,r.resource_origins,m.prefix
    FROM xlpm_delivery_hosts h
    JOIN xlpm_pages root ON root.id=h.page_id
    LEFT JOIN LATERAL (
      SELECT dm.prefix,dm.page_id FROM xlpm_domain_mounts dm
      JOIN xlpm_pages mp ON mp.id=dm.page_id AND mp.owner_id=root.owner_id
      WHERE dm.hostname=h.hostname AND ($2=substring(dm.prefix from 2) OR left($2,length(dm.prefix))=substring(dm.prefix from 2)||'/')
      ORDER BY length(dm.prefix) DESC LIMIT 1
    ) m ON true
    JOIN xlpm_pages p ON p.id=COALESCE(m.page_id,h.page_id) AND p.owner_id=root.owner_id
    LEFT JOIN xlpm_code_releases r ON r.id=p.published_code_release AND r.page_id=p.id
    WHERE h.hostname=$1 AND h.verified_at IS NOT NULL AND (h.verified_until>now() OR (h.verified_until IS NULL AND NOT EXISTS (SELECT 1 FROM xlpm_domain_claims c WHERE c.hostname=h.hostname)))`,[host,path]);
  const release=result.rows[0];
  if(!release || !release.id || !Array.isArray(release.files)) return null;
  const prefix=release.prefix?.slice(1);
  if(prefix && path===prefix) return {redirectPath:'/'+path+'/'};
  const local=prefix ? path.slice(prefix.length+1) : path;
  if(privateProjectPath(local))return null;
  // Older releases stored full project trees. Keep existing /public URLs while filtering server sources.
  let deliverable=release.files;
  if(inspectNodeProject(deliverable).kind==='node'){
    try{
      const publicFiles=publicationSources(deliverable);
      deliverable=[...publicFiles,...publicFiles.map(file=>({...file,path:'public/'+file.path}))];
    }catch{return null;}
  }
  const exact=deliverable.find(f=>f.path===local);
  if(exact) return {release,file:exact};
  if(!local.split('/').at(-1).includes('.')) {
    const html=deliverable.find(f=>f.path===local+'.html');
    if(html) return {release,file:html};
    const index=deliverable.find(f=>f.path===local+'/index.html');
    if(index) return {redirectPath:'/'+path+'/'};
  }
  return null;
}
