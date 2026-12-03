import {aiRateKey,aiCreditKey,planLimits} from './plan-usage.mjs';
export function aiCharge(task,length,project){
  return task==='funnel'?30:project||length>4000?15:length>500?10:5;
}
export async function reserveAiCredits(pool,userId,units,month=new Date()){
  const legacy=aiRateKey(userId,month),rateKey=aiCreditKey(userId,month);
  const {rows:[attempt]}=await pool.query(`WITH budget AS (
    SELECT storage_tier,CASE storage_tier WHEN 'pro' THEN 2000 WHEN 'starter' THEN 500 ELSE 100 END AS total FROM xlpm_users WHERE id=$2
  ), opening AS (
    SELECT COALESCE((SELECT attempts*10 FROM xlpm_login_attempts WHERE key_hash=$4),0) AS used
  )
  INSERT INTO xlpm_login_attempts(key_hash,attempts,expires_at)
  SELECT $1,opening.used+$3::integer,now()+interval '40 days' FROM budget,opening WHERE opening.used+$3::integer<=budget.total
  ON CONFLICT(key_hash) DO UPDATE SET attempts=xlpm_login_attempts.attempts+$3::integer
  WHERE xlpm_login_attempts.attempts+$3::integer<=(SELECT total FROM budget)
  RETURNING attempts,(SELECT storage_tier FROM budget) AS tier`,[rateKey,userId,units,legacy]);
  const limit=planLimits(attempt?.tier).ai;
  if(!attempt||attempt.attempts>limit*10)return null;
  return {used:attempt.attempts/10,limit,charged:units/10,refund:()=>pool.query('UPDATE xlpm_login_attempts SET attempts=GREATEST(attempts-$2::integer,0) WHERE key_hash=$1',[rateKey,units])};
}
