import test from 'node:test';
import assert from 'node:assert/strict';
import {listInvites,issueInvite,redeemInvite} from './invites.mjs';

test('reports five slots without revealing secrets or other users',async()=>{
  const pool={query:async(sql,args)=>{assert.deepEqual(args,['owner']);return {rows:[{slot:2,created_at:'now',redeemed_at:null},{slot:4,redeemed_at:'now'}]}}};
  const slots=await listInvites(pool,'owner');assert.deepEqual(slots.map(x=>x.status),['available','issued','available','redeemed','available']);
  assert.equal(slots.length,5);assert.ok(!JSON.stringify(slots).includes('token'));
});
test('rejects out-of-range slot and malformed secret before accessing database',async()=>{
  const pool={connect(){throw Error('must not connect')}};
  for(const slot of [0,6,1.2,'1']) assert.equal(await issueInvite(pool,'u',slot),null);
  for(const token of ['',null,'x'.repeat(64),'a'.repeat(65)])assert.equal(await redeemInvite(pool,token,()=>{}),false);
});
test('does not create account for unavailable or already redeemed token',async()=>{
  const log=[];const client={query:async(sql)=>{log.push(sql);return {rowCount:0,rows:[]}},release(){}};
  const pool={connect:async()=>client};let created=false;
  assert.equal(await redeemInvite(pool,'a'.repeat(64),()=>{created=true}),false);
  assert.equal(created,false);assert.ok(log.some(q=>q.includes('FOR UPDATE')));assert.equal(log.at(-1),'ROLLBACK');
});
