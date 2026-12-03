import crypto from 'node:crypto';
import {storageUsage} from './large-files.mjs';

const limits={
  free:{projects:3,subdomains:3,ai:10},
  starter:{projects:10,subdomains:10,ai:50},
  pro:{projects:100,subdomains:100,ai:200}
};
export const planLimits=tier=>Object.hasOwn(limits,tier)?limits[tier]:limits.free;
export function aiRateKey(userId,date=new Date()){
  return crypto.createHash('sha256').update('xlpm-ai:'+userId+':'+date.toISOString().slice(0,7)).digest('hex');
}
export const aiCreditKey=(user,date)=>crypto.createHash('sha256').update('xlpm-ai-credits:'+aiRateKey(user,date)).digest('hex');
export async function getAccountUsage(pool,userId){
  const [storage,{rows:[counts]}]=await Promise.all([
    storageUsage(pool,userId),
    pool.query(`SELECT
      (SELECT count(*)::integer FROM xlpm_pages WHERE owner_id=$1 AND project_kind<>'library') AS projects,
      (SELECT count(*)::integer FROM xlpm_platform_subdomains s JOIN xlpm_pages p ON p.id=s.page_id WHERE p.owner_id=$1) AS subdomains,
      COALESCE((SELECT attempts FROM xlpm_login_attempts WHERE key_hash=$3),(SELECT attempts*10 FROM xlpm_login_attempts WHERE key_hash=$2),0)::integer AS ai`,[userId,aiRateKey(userId),aiCreditKey(userId)])
  ]);
  const plan=planLimits(storage.tier);
  return {tier:storage.tier,storage:{used:storage.used,limit:storage.limit},projects:{used:counts.projects,limit:plan.projects},
    subdomains:{used:counts.subdomains,limit:plan.subdomains},ai:{used:counts.ai/10,limit:plan.ai}};
}
