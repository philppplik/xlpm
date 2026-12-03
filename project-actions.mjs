import {lockStorage} from './large-files.mjs';

// All mutations are scoped by owner. Domain aliases must be disconnected by a
// dedicated workflow before deleting the only record of their ownership.
export async function renameProject(pool, id, ownerId, title) {
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 120 || /[\u0000-\u001f\u007f]/.test(title)) {
    return {status:400, message:'Bitte einen Projektnamen mit 1 bis 120 Zeichen eingeben.'};
  }
  const result = await pool.query('UPDATE xlpm_pages SET title=$1,updated_at=now() WHERE id=$2 AND owner_id=$3 RETURNING id,title,slug,project_kind,published_at', [title.trim(),id,ownerId]);
  return result.rowCount ? {status:200, page:result.rows[0]} : {status:404, message:'Projekt nicht gefunden.'};
}

export async function unpublishProject(pool, id, ownerId) {
  const result = await pool.query('UPDATE xlpm_pages SET published_code_release=NULL,published_at=NULL,published_title=NULL,published_content=NULL,published_slug=NULL,updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING id,title,slug,project_kind,published_at',[id,ownerId]);
  return result.rowCount ? {status:200,page:result.rows[0]} : {status:404,message:'Projekt nicht gefunden.'};
}

export async function deleteProject(pool, id, ownerId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await lockStorage(client,ownerId);
    const owner = await client.query('SELECT id FROM xlpm_pages WHERE id=$1 AND owner_id=$2 FOR UPDATE',[id,ownerId]);
    if (!owner.rowCount) { await client.query('ROLLBACK'); return {status:404,message:'Projekt nicht gefunden.'}; }
    const domains = await client.query(`SELECT 1 FROM xlpm_domain_claims WHERE page_id=$1
      UNION ALL SELECT 1 FROM xlpm_delivery_hosts WHERE page_id=$1 LIMIT 1`,[id]);
    if (domains.rowCount) { await client.query('ROLLBACK'); return {status:409,message:'Dieses Projekt hat noch eine Domain-Zuordnung. Bitte trenne sie vor dem Löschen.'}; }
    await client.query('UPDATE xlpm_pages SET published_code_release=NULL WHERE id=$1 AND owner_id=$2',[id,ownerId]);
    await client.query('DELETE FROM xlpm_pages WHERE id=$1 AND owner_id=$2',[id,ownerId]);
    await client.query('COMMIT');
    return {status:200,ok:true};
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
