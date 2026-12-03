import crypto from 'node:crypto';

export const inviteMigration=`CREATE TABLE IF NOT EXISTS xlpm_invites (
  inviter_id UUID NOT NULL REFERENCES xlpm_users(id) ON DELETE CASCADE,
  slot SMALLINT NOT NULL CHECK (slot BETWEEN 1 AND 5),
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  redeemed_at TIMESTAMPTZ,
  redeemed_by UUID REFERENCES xlpm_users(id) ON DELETE SET NULL,
  PRIMARY KEY(inviter_id,slot)
)`;
const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
export async function listInvites(pool,userId){
  const {rows}=await pool.query('SELECT slot,created_at,redeemed_at FROM xlpm_invites WHERE inviter_id=$1 ORDER BY slot',[userId]);
  return Array.from({length:5},(_,index)=>{
    const row=rows.find(item=>Number(item.slot)===index+1);
    return {slot:index+1,status:!row?'available':row.redeemed_at?'redeemed':'issued',createdAt:row?.created_at||null,redeemedAt:row?.redeemed_at||null};
  });
}
export async function issueInvite(pool,userId,slot){
  if(!Number.isInteger(slot)||slot<1||slot>5)return null;
  const secret=crypto.randomBytes(32).toString('hex');
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const owner=await client.query('SELECT id FROM xlpm_users WHERE id=$1 FOR UPDATE',[userId]);
    if(!owner.rowCount){await client.query('ROLLBACK');return null;}
    const result=await client.query(`INSERT INTO xlpm_invites(inviter_id,slot,token_hash) VALUES($1,$2,$3)
      ON CONFLICT(inviter_id,slot) DO UPDATE SET token_hash=EXCLUDED.token_hash,created_at=now()
      WHERE xlpm_invites.redeemed_at IS NULL RETURNING slot`,[userId,slot,digest(secret)]);
    if(!result.rowCount){await client.query('ROLLBACK');return null;}
    await client.query('COMMIT');return secret;
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}

// A row lock ensures two simultaneous registrations cannot redeem one invite.
// The supplied callback performs the account insert in the same transaction.
export async function redeemInvite(pool,secret,createUser){
  if(typeof secret!=='string'||! /^[a-f0-9]{64}$/.test(secret))return false;
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const result=await client.query('SELECT inviter_id,slot FROM xlpm_invites WHERE token_hash=$1 AND redeemed_at IS NULL FOR UPDATE',[digest(secret)]);
    if(!result.rowCount){await client.query('ROLLBACK');return false;}
    const userId=await createUser(client);
    await client.query('UPDATE xlpm_invites SET redeemed_at=now(),redeemed_by=$1 WHERE inviter_id=$2 AND slot=$3',[userId,result.rows[0].inviter_id,result.rows[0].slot]);
    await client.query('COMMIT');return true;
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
