import crypto from 'node:crypto';

export const MAX_UPLOAD = 500_000_000;
export const PART_BYTES = 1_000_000;
const quotas = {free:1_000_000_000,starter:15_000_000_000,pro:50_000_000_000};
export const validUploadPart = value => typeof value==='string' && /^(0|[1-9][0-9]{0,2})$/.test(value) && Number(value)<Math.ceil(MAX_UPLOAD/PART_BYTES);
export const isBlobId = value => typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
export const uploadMigration = `
  ALTER TABLE xlpm_users ADD COLUMN IF NOT EXISTS storage_tier TEXT NOT NULL DEFAULT 'free';
  CREATE TABLE IF NOT EXISTS xlpm_file_blobs (
    id UUID PRIMARY KEY, page_id UUID NOT NULL REFERENCES xlpm_pages(id) ON DELETE CASCADE,
    size INTEGER NOT NULL,
    received INTEGER NOT NULL DEFAULT 0, attached BOOLEAN NOT NULL DEFAULT false,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT now()+interval '2 hours'
  );
  DO $xlpm_upload_limit$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='xlpm_file_blobs'::regclass AND conname='xlpm_blob_size_500mb') THEN
      ALTER TABLE xlpm_file_blobs DROP CONSTRAINT IF EXISTS xlpm_file_blobs_size_check;
      ALTER TABLE xlpm_file_blobs ADD CONSTRAINT xlpm_blob_size_500mb CHECK(size BETWEEN 1 AND ${MAX_UPLOAD});
    END IF;
  END $xlpm_upload_limit$;
  CREATE INDEX IF NOT EXISTS xlpm_file_blobs_page ON xlpm_file_blobs(page_id);
  CREATE INDEX IF NOT EXISTS xlpm_pending_blob_expiry ON xlpm_file_blobs(expires_at,id) WHERE NOT attached;
  CREATE TABLE IF NOT EXISTS xlpm_blob_parts (
    id UUID NOT NULL REFERENCES xlpm_file_blobs(id) ON DELETE CASCADE,
    part INTEGER NOT NULL, bytes BYTEA NOT NULL, PRIMARY KEY(id,part)
  );
  ALTER TABLE xlpm_code_files ADD COLUMN IF NOT EXISTS blob_id UUID REFERENCES xlpm_file_blobs(id) ON DELETE CASCADE;
`;

export async function storageUsage(client,owner){
  const {rows:[row]}=await client.query(`SELECT storage_tier,
    (SELECT COALESCE(sum(b.size),0) FROM xlpm_file_blobs b JOIN xlpm_pages p ON p.id=b.page_id WHERE p.owner_id=u.id AND (b.attached OR b.expires_at>now()))
    +(SELECT COALESCE(sum(database_bytes),0) FROM xlpm_pages WHERE owner_id=u.id)
    +(SELECT COALESCE(sum(octet_length(f.content)),0) FROM xlpm_code_files f JOIN xlpm_pages p ON p.id=f.page_id WHERE p.owner_id=u.id)
    +(SELECT COALESCE(sum(octet_length(r.files::text)+COALESCE(octet_length(r.source_files::text),0)),0) FROM xlpm_code_releases r JOIN xlpm_pages p ON p.id=r.page_id WHERE p.owner_id=u.id) AS used
    FROM xlpm_users u WHERE u.id=$1`,[owner]);
  if(!row)throw Error('Konto nicht gefunden.');
  return {used:Number(row.used),limit:quotas[row.storage_tier]||quotas.free,tier:row.storage_tier};
}
export function lockStorage(client,owner){
  return client.query("SELECT pg_advisory_xact_lock(hashtextextended('xlpm-storage:'||$1,0))",[owner]);
}
export function collectBlobs(client,pageId){
  return client.query(`DELETE FROM xlpm_file_blobs b WHERE b.page_id=$1 AND (b.attached OR b.expires_at<=now())
    AND NOT EXISTS(SELECT 1 FROM xlpm_code_files f WHERE f.blob_id=b.id)
    AND NOT EXISTS(SELECT 1 FROM xlpm_code_releases r WHERE r.page_id=b.page_id
      AND (r.files @> jsonb_build_array(jsonb_build_object('blobId',b.id::text))
      OR r.source_files @> jsonb_build_array(jsonb_build_object('blobId',b.id::text))))`,[pageId]);
}
export function collectExpiredUploads(pool){
  // A part upload or attachment locks the blob. Leave busy rows for the next pass.
  return pool.query(`WITH expired AS (
    SELECT id FROM xlpm_file_blobs WHERE NOT attached AND expires_at<=now()
    ORDER BY expires_at,id LIMIT 64 FOR UPDATE SKIP LOCKED
  ) DELETE FROM xlpm_file_blobs b USING expired e
    WHERE b.id=e.id AND NOT b.attached AND b.expires_at<=now()`);
}
export function registerUploads(app,{pool,wrap,requireUser,raw}){
  const root='/api/pages/:id/uploads';
  app.get('/api/storage',requireUser,wrap(async(req,res)=>{
    res.set('Cache-Control','no-store');res.json(await storageUsage(pool,req.user.id));
  }));
  app.post(root,requireUser,wrap(async(req,res)=>{
    const size=req.body?.size;
    if(!isBlobId(req.params.id)||!Number.isInteger(size)||size<1||size>MAX_UPLOAD)return res.status(400).json({message:'Erlaubt sind Dateien bis 500 MB.'});
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      await lockStorage(client,req.user.id);
      await client.query(`DELETE FROM xlpm_file_blobs b USING xlpm_pages p
        WHERE p.id=b.page_id AND p.owner_id=$1 AND NOT b.attached AND b.expires_at<=now()`,[req.user.id]);
      const found=await client.query('SELECT id FROM xlpm_pages WHERE id=$1 AND owner_id=$2 FOR UPDATE',[req.params.id,req.user.id]);
      if(!found.rowCount){await client.query('ROLLBACK');return res.status(404).json({message:'Projekt nicht gefunden.'});}
      await collectBlobs(client,req.params.id);
      const usage=await storageUsage(client,req.user.id);
      if(usage.used+size>usage.limit){await client.query('ROLLBACK');return res.status(413).json({code:'STORAGE_LIMIT',message:'Das Speicherkontingent deines Tarifs ist ausgeschöpft.'});}
      const blobId=crypto.randomUUID();
      await client.query('INSERT INTO xlpm_file_blobs(id,page_id,size) VALUES($1,$2,$3)',[blobId,req.params.id,size]);
      await client.query('COMMIT');return res.status(201).json({blobId,partBytes:PART_BYTES});
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }));
  app.delete(root+'/:blob',requireUser,wrap(async(req,res)=>{
    if(!isBlobId(req.params.id)||!isBlobId(req.params.blob))return res.sendStatus(400);
    await pool.query(`DELETE FROM xlpm_file_blobs b USING xlpm_pages p WHERE b.id=$1 AND b.page_id=$2 AND p.id=b.page_id
      AND p.owner_id=$3 AND NOT b.attached`,[req.params.blob,req.params.id,req.user.id]);
    res.sendStatus(204);
  }));
  app.put(root+'/:blob/:part',requireUser,raw,wrap(async(req,res)=>{
    const {id,blob,part}=req.params;
    if(!isBlobId(id)||!isBlobId(blob)||!validUploadPart(part)||!Buffer.isBuffer(req.body))return res.status(400).json({message:'Ungültiger Dateiteil.'});
    const start=Number(part)*PART_BYTES;
    // Accept parts in any order. The blob row lock and part primary key keep the counter idempotent.
    const saved=await pool.query(`WITH allowed AS (
      SELECT b.id FROM xlpm_file_blobs b
      WHERE b.id=$1 AND b.page_id=$2 AND $4::integer<b.size AND b.expires_at>now() AND NOT b.attached
        AND octet_length($5::bytea)=LEAST($6::integer,b.size-$4::integer)
        AND EXISTS(SELECT 1 FROM xlpm_pages p WHERE p.id=b.page_id AND p.owner_id=$3)
      FOR UPDATE
    ), inserted AS (
      INSERT INTO xlpm_blob_parts(id,part,bytes) SELECT id,$7::integer,$5::bytea FROM allowed
      ON CONFLICT (id,part) DO NOTHING RETURNING id
    )
    UPDATE xlpm_file_blobs b SET received=received+octet_length($5::bytea),expires_at=now()+interval '2 hours'
    FROM inserted WHERE b.id=inserted.id RETURNING b.id`,[blob,id,req.user.id,start,req.body,PART_BYTES,Number(part)]);
    if(!saved.rowCount){
      const duplicate=await pool.query(`SELECT 1 FROM xlpm_blob_parts c JOIN xlpm_file_blobs b ON b.id=c.id JOIN xlpm_pages p ON p.id=b.page_id
        WHERE c.id=$1 AND b.page_id=$2 AND p.owner_id=$3 AND c.part=$4 AND c.bytes=$5::bytea`,[blob,id,req.user.id,Number(part),req.body]);
      if(!duplicate.rowCount)return res.status(409).json({message:'Dateiteil ist nicht in der erwarteten Reihenfolge.'});
    }
    return res.sendStatus(204);
  }));
}
