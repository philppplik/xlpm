import {randomUUID} from 'node:crypto';
import {validateFunnel} from './ai-provider.mjs';
import {lockStorage,storageUsage} from './large-files.mjs';
import {planLimits} from './plan-usage.mjs';

export function registerFunnelRoutes(app,{pool,wrap,requireUser}){
  app.post('/api/ai/funnel/apply',requireUser,wrap(async(req,res)=>{
    let draft;
    try{draft=validateFunnel(req.body);}catch(error){return res.status(400).json({message:error.message});}
    const owner=req.user.id,id=randomUUID(),db=await pool.connect();
    try{
      await db.query('BEGIN');await lockStorage(db,owner);
      const {rows:[account]}=await db.query('SELECT storage_tier FROM xlpm_users WHERE id=$1 FOR UPDATE',[owner]);
      const {rows:[{total}]}=await db.query("SELECT count(*)::integer AS total FROM xlpm_pages WHERE owner_id=$1 AND project_kind<>'library'",[owner]);
      if(total>=planLimits(account?.storage_tier).projects){await db.query('ROLLBACK');return res.status(429).json({code:'PROJECT_LIMIT',message:'Dein Projektlimit ist erreicht.'});}
      const {rows:[page]}=await db.query("INSERT INTO xlpm_pages(id,owner_id,title,slug,project_kind,files_revision,content) VALUES($1,$2,$3,$4,'code',1,'{}') RETURNING id,title,slug,project_kind",[id,owner,draft.title,draft.slug]);
      for(const file of draft.files)await db.query('INSERT INTO xlpm_code_files(page_id,path,content) VALUES($1,$2,$3)',[id,file.path,file.content]);
      if(draft.collection){
        await db.query("SELECT set_config('xlpm.project_id',$1,true)",[id]);
        await db.query('INSERT INTO xlpm_data_collections(project_id,slug) VALUES($1,$2)',[id,draft.collection]);
      }
      const quota=await storageUsage(db,owner);
      if(quota.used>quota.limit){await db.query('ROLLBACK');return res.status(413).json({code:'STORAGE_LIMIT',message:'Dein Speicherlimit ist erreicht.'});}
      await db.query('COMMIT');return res.status(201).json({page:{...page,role:'owner'}});
    }catch(error){
      await db.query('ROLLBACK').catch(()=>{});
      if(error.code==='23505')return res.status(409).json({message:'Diese Projektadresse ist schon vergeben. Wähle einen anderen Namen.'});
      throw error;
    }finally{db.release();}
  }));
}
