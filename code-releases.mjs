import {recordCodeRestore} from './project-analytics.mjs';

// Code drafts and published snapshots have separate storage. These helpers
// keep all owner checks inside the database queries, including rollback.
export async function listCodeReleases(pool, pageId, userId) {
  const page = await pool.query(`SELECT p.id,p.published_code_release,p.published_at,
    CASE WHEN p.published_code_release IS NULL THEN true ELSE
      COALESCE((SELECT jsonb_agg(CASE WHEN f.blob_id IS NULL THEN jsonb_build_object('path',f.path,'content',f.content)
        ELSE jsonb_build_object('path',f.path,'blobId',f.blob_id,'size',b.size) END ORDER BY f.path)
        FROM xlpm_code_files f LEFT JOIN xlpm_file_blobs b ON b.id=f.blob_id WHERE f.page_id=p.id),'[]'::jsonb) IS DISTINCT FROM COALESCE(r.source_files,r.files)
      END AS draft_changed, p.resource_origins IS DISTINCT FROM r.resource_origins AS policy_changed,
    (SELECT content FROM xlpm_code_files WHERE page_id=p.id AND path='.xlpm') AS manifest
    FROM xlpm_pages p LEFT JOIN xlpm_code_releases r ON r.id=p.published_code_release AND r.page_id=p.id
    WHERE p.id=$1 AND p.owner_id=$2 AND p.project_kind='code'`,[pageId,userId]);
  if(!page.rowCount) return null;
  const releases = await pool.query(`SELECT r.id,r.created_at,(r.id=p.published_code_release) AS active
    FROM xlpm_code_releases r JOIN xlpm_pages p ON p.id=r.page_id
    WHERE p.id=$1 AND p.owner_id=$2 AND p.project_kind='code'
    ORDER BY r.created_at DESC,r.id DESC LIMIT 100`,[pageId,userId]);
  let manualResources=true;
  if(page.rows[0].manifest) { try {manualResources=JSON.parse(page.rows[0].manifest).resources===undefined;} catch {} }
  return {publishedReleaseId:page.rows[0].published_code_release,publishedAt:page.rows[0].published_at,draftChanged:page.rows[0].draft_changed || Boolean(manualResources && page.rows[0].policy_changed),releases:releases.rows};
}

export async function restoreCodeRelease(pool,pageId,userId,releaseId) {
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const result=await client.query(`UPDATE xlpm_pages p SET published_code_release=r.id,published_at=now()
      FROM xlpm_code_releases r WHERE p.id=$1 AND p.owner_id=$2 AND p.project_kind='code'
      AND r.id=$3 AND r.page_id=p.id RETURNING p.published_code_release,p.published_at`,[pageId,userId,releaseId]);
    if(!result.rowCount) {await client.query('ROLLBACK');return null;}
    await recordCodeRestore(client,pageId);
    await client.query('COMMIT');
    return {publishedReleaseId:result.rows[0].published_code_release,publishedAt:result.rows[0].published_at};
  } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
}
