import {renderPage} from './page-renderer.mjs';

export const analyticsMigration = `
  CREATE TABLE IF NOT EXISTS xlpm_project_metrics (
    page_id uuid NOT NULL REFERENCES xlpm_pages(id) ON DELETE CASCADE,
    day date NOT NULL DEFAULT ((now() AT TIME ZONE 'UTC')::date),
    views bigint NOT NULL DEFAULT 0, ai bigint NOT NULL DEFAULT 0,
    restores bigint NOT NULL DEFAULT 0, campaigns jsonb NOT NULL DEFAULT '{}',
    PRIMARY KEY(page_id,day)
  )`;

export function campaignKey(query) {
  const labels=['utm_source','utm_medium','utm_campaign'].map(key=>{
    const value=query[key];
    return typeof value==='string' && /^[a-z0-9][a-z0-9_.-]{0,39}$/i.test(value) ? value.toLowerCase() : '';
  });
  return labels.some(Boolean) ? labels.join('|') : '';
}

export async function recordView(pool,pageId,query) {
  const key=campaignKey(query);
  // At most 100 named combinations per project/day, plus one overflow bucket.
  // The row lock taken by ON CONFLICT serializes the bucket choice and increment.
  const bucket="CASE WHEN m.campaigns ? $2 OR (SELECT count(*) FROM jsonb_object_keys(m.campaigns))<100 THEN $2 ELSE '~' END";
  await pool.query(`INSERT INTO xlpm_project_metrics AS m(page_id,views,campaigns)
    VALUES($1,1,CASE WHEN $2::text='' THEN '{}'::jsonb ELSE jsonb_build_object($2::text,1) END)
    ON CONFLICT(page_id,day) DO UPDATE SET views=m.views+1,campaigns=CASE WHEN $2='' THEN m.campaigns
    ELSE jsonb_set(m.campaigns,ARRAY[${bucket}],to_jsonb(COALESCE((m.campaigns->>(${bucket}))::bigint,0)+1)) END`,[pageId,key]);
}

export function recordAiUsage(pool,pageId) {
  return pool.query('INSERT INTO xlpm_project_metrics AS m(page_id,ai) VALUES($1,1) ON CONFLICT(page_id,day) DO UPDATE SET ai=m.ai+1',[pageId]);
}
export function recordCodeRestore(client,pageId) {
  return client.query('INSERT INTO xlpm_project_metrics AS m(page_id,restores) VALUES($1,1) ON CONFLICT(page_id,day) DO UPDATE SET restores=m.restores+1',[pageId]);
}

export function registerProjectAnalytics(app,{pool,requireUser,wrap}) {
  app.get('/api/pages/:id/analytics',requireUser,wrap(async(req,res)=>{
    res.set('Cache-Control','no-store');
    const days=Number(req.query.days??30);
    if(![7,30,90].includes(days))return res.status(400).json({message:'Ungültiger Zeitraum.'});
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(req.params.id))return res.sendStatus(404);
    const project=(await pool.query(`SELECT p.title,p.project_kind,p.published_title,p.published_content,p.published_at,
      (SELECT f->>'content' FROM jsonb_array_elements(r.files) AS f
       WHERE f->>'path' IN ('index.html','public/index.html') ORDER BY (f->>'path'='index.html') DESC LIMIT 1) AS html
      FROM xlpm_pages p LEFT JOIN xlpm_code_releases r ON r.id=p.published_code_release AND r.page_id=p.id
      WHERE p.id=$1 AND p.owner_id=$2`,[req.params.id,req.user.id])).rows[0];
    if(!project)return res.status(404).json({message:'Projekt nicht gefunden.'});
    const rows=(await pool.query(`WITH bounds AS (SELECT (now() AT TIME ZONE 'UTC')::date AS today),
      dates AS (SELECT today-i AS day FROM bounds CROSS JOIN generate_series(0,$2::int-1) AS i),
      releases AS (SELECT created_at FROM xlpm_code_releases WHERE page_id=$1 AND created_at >= ((SELECT min(day) FROM dates)::timestamp AT TIME ZONE 'UTC')
        UNION ALL SELECT created_at FROM xlpm_releases WHERE page_id=$1 AND created_at >= ((SELECT min(day) FROM dates)::timestamp AT TIME ZONE 'UTC')),
      deployed AS (SELECT (created_at AT TIME ZONE 'UTC')::date AS day,count(*) AS total FROM releases GROUP BY 1)
      SELECT d.day::text,COALESCE(m.views,0)::float8 AS views,COALESCE(m.ai,0)::float8 AS ai,
        (COALESCE(e.total,0)+COALESCE(m.restores,0))::float8 AS deploys,COALESCE(m.campaigns,'{}') AS campaigns
      FROM dates d LEFT JOIN xlpm_project_metrics m ON m.page_id=$1 AND m.day=d.day LEFT JOIN deployed e ON e.day=d.day ORDER BY d.day`,[req.params.id,days])).rows;
    const combined=new Map();
    for(const row of rows){
      for(const [key,value] of Object.entries(row.campaigns))combined.set(key,(combined.get(key)||0)+Number(value));
      delete row.campaigns;
    }
    const campaigns=[...combined].sort((a,b)=>b[1]-a[1]).map(([key,views])=>({labels:key==='~'?['Weitere','','']:key.split('|'),views}));
    const html=project.published_at ? project.project_kind==='visual' && project.published_content ? renderPage(project.published_title,project.published_content) : project.html : null;
    res.json({title:project.title,rows,campaigns,html:html??null});
  }));
}
