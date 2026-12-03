import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import yazl from 'yazl';
import {isBlobId, PART_BYTES} from './large-files.mjs';
import {imageMime, validateImage, validatePath} from './source-files.mjs';

async function* blobChunks(client, file) {
  const count=Math.ceil(file.size/PART_BYTES);
  for(let start=0;start<count;start+=4){
    const end=Math.min(start+4,count);
    const {rows}=await client.query(
      'SELECT part,bytes FROM xlpm_blob_parts WHERE id=$1 AND part >= $2 AND part < $3 ORDER BY part',
      [file.blob_id,start,end]
    );
    if(rows.length!==end-start)throw new Error('Exportdatei ist unvollständig.');
    for(const [position,{part,bytes}] of rows.entries()){
      if(part!==start+position||bytes.length!==Math.min(PART_BYTES,file.size-part*PART_BYTES)){
        throw new Error('Exportdatei ist unvollständig.');
      }
      yield bytes;
    }
  }
}
export function projectArchive(client, files) {
  const archive=new yazl.ZipFile();
  for(const file of files){
    const path=validatePath(file.path);
    if(file.blob_id){
      if(!file.size)throw new Error('Exportdatei ist nicht verfügbar.');
      archive.addReadStreamLazy(path,{size:file.size,compress:false},callback=>{
        const input=Readable.from(blobChunks(client,file),{objectMode:false});
        const cancel=()=>input.destroy();
        archive.outputStream.once('close',cancel);
        input.once('close',()=>archive.outputStream.removeListener('close',cancel));
        callback(null,input);
      });
    }else{
      const bytes=imageMime(path)?validateImage(path,file.content):Buffer.from(file.content);
      archive.addBuffer(bytes,path,{compressionLevel:1});
    }
  }
  archive.on('error',error=>archive.outputStream.destroy(error));
  archive.end();
  return archive.outputStream;
}
export function registerProjectExport(app,{pool,wrap,requireUser}){
  app.get('/api/pages/:id/files/download',requireUser,wrap(async(req,res)=>{
    if(!isBlobId(req.params.id))return res.status(400).json({message:'Ungültige Projekt-ID.'});
    let path;try{path=validatePath(req.query.path);}catch(error){return res.status(400).json({message:error.message});}
    const db=await pool.connect();
    try{
      await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const {rows:[file]}=await db.query(`SELECT f.path,f.content,f.blob_id,b.size
        FROM xlpm_code_files f JOIN xlpm_pages p ON p.id=f.page_id LEFT JOIN xlpm_file_blobs b ON b.id=f.blob_id
        WHERE p.id=$1 AND p.owner_id=$2 AND f.path=$3`,[req.params.id,req.user.id,path]);
      if(!file){await db.query('ROLLBACK');return res.status(404).json({message:'Datei nicht gefunden.'});}
      const name=encodeURIComponent(path.split('/').at(-1)).replace(/[!'()*]/g,char=>'%'+char.charCodeAt(0).toString(16));
      const bytes=file.blob_id?null:(imageMime(path)?validateImage(path,file.content):Buffer.from(file.content));
      res.set({'Cache-Control':'private, no-store','Content-Type':'application/octet-stream','Content-Length':String(bytes?.length??file.size),'Content-Disposition':"attachment; filename*=UTF-8''"+name});
      if(req.method==='HEAD')res.end();
      else if(bytes)res.end(bytes);
      else await pipeline(Readable.from(blobChunks(db,file),{objectMode:false}),res);
      await db.query('COMMIT');
    }catch(error){await db.query('ROLLBACK').catch(()=>{});if(!res.destroyed)throw error;}
    finally{db.release();}
  }));

  app.get('/api/pages/:id/export.zip',requireUser,wrap(async(req,res)=>{
    if(!isBlobId(req.params.id))return res.status(400).json({message:'Ungültige Projekt-ID.'});
    if(req.method==='HEAD')return res.sendStatus(405);
    const client=await pool.connect();
    try{
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const {rows:[project]}=await client.query(
        "SELECT slug FROM xlpm_pages WHERE id=$1 AND owner_id=$2 AND project_kind='code'",
        [req.params.id,req.user.id]
      );
      if(!project){
        await client.query('ROLLBACK');
        return res.status(404).json({message:'Code-Projekt nicht gefunden.'});
      }
      const {rows}=await client.query(`SELECT f.path, f.content, f.blob_id, b.size
        FROM xlpm_code_files f LEFT JOIN xlpm_file_blobs b ON b.id=f.blob_id
        WHERE f.page_id=$1 ORDER BY f.path`,[req.params.id]);
      const archive=projectArchive(client,rows);
      const slug=/^[a-z0-9-]+$/.test(project.slug)?project.slug:'projekt';
      res.set({'Cache-Control':'private, no-store','Content-Type':'application/zip','Content-Disposition':`attachment; filename="${slug}.zip"`});
      await pipeline(archive,res);
      await client.query('COMMIT');
    }catch(error){
      await client.query('ROLLBACK').catch(()=>{});
      if(!res.destroyed)throw error;
    }finally{client.release();}
  }));
}
