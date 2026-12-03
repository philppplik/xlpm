import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {updateAccountSecurity} from './account-security.mjs';

function mock({exists=true,domains=false,attempts=1}={}) {
  const queries=[]; const salt='a'.repeat(64);
  const hash=crypto.scryptSync('old-password-123',salt,64).toString('hex');
  return {queries,pool:{connect:async()=>({release(){},query:async(sql,args)=>{queries.push({sql,args});
    if(sql.includes('RETURNING attempts')) return {rows:[{attempts}]};
    if(sql.includes('SELECT password_salt')) return {rows:exists?[{password_salt:salt,password_hash:hash}]:[]};
    if(sql.includes('SELECT EXISTS')) return {rows:[{present:domains}]};
    return {rows:[]};
  }})}};
}
test('wrong password and throttling do not alter user or sessions',async()=>{
  for(const opts of [{password:'wrong'},{password:'old-password-123',attempts:6}]){
    const x=mock({attempts:opts.attempts});
    const result=await updateAccountSecurity({pool:x.pool,userId:'u',password:opts.password,newPassword:'new-password-123',action:'change-password'});
    assert.equal(result.status,opts.attempts?429:403);
    assert.ok(!x.queries.some(q=>/UPDATE xlpm_users|DELETE FROM xlpm_users|DELETE FROM xlpm_sessions/.test(q.sql)));
  }
});
test('password change hashes a new secret and revokes all sessions',async()=>{
  const x=mock();const r=await updateAccountSecurity({pool:x.pool,userId:'u',password:'old-password-123',newPassword:'new-password-123',action:'change-password'});
  assert.equal(r.status,200);const change=x.queries.find(q=>q.sql.startsWith('UPDATE xlpm_users'));
  assert.notEqual(change.args[1],'new-password-123');assert.equal(change.args[2],'u');
  assert.ok(x.queries.some(q=>q.sql==='DELETE FROM xlpm_sessions WHERE user_id=$1'));
  assert.equal(x.queries.at(-1).sql,'COMMIT');
});
test('account deletion refuses connected domains, otherwise cascades user deletion',async()=>{
  for(const domains of [true,false]){
    const x=mock({domains});const r=await updateAccountSecurity({pool:x.pool,userId:'u',password:'old-password-123',action:'delete-account'});
    assert.equal(r.status,domains?409:200);
    assert.equal(x.queries.some(q=>q.sql==='DELETE FROM xlpm_users WHERE id=$1'),!domains);
  }
});
test('invalid input never connects to the database',async()=>{
  const pool={connect:()=>{throw Error('unexpected');}};
  assert.equal((await updateAccountSecurity({pool,userId:'u',password:'a',newPassword:'short',action:'change-password'})).status,400);
});
