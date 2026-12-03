import test from 'node:test';
import assert from 'node:assert/strict';
import {validateProfileDetails,getProfileDetails,saveProfileDetails,profileDetailsMigration,updateProfileName} from './profile-details.mjs';

test('optional profile data is trimmed, bounded and rejects control characters',()=>{
  const data=validateProfileDetails({lastName:'  Müller  ',city:' Köln '});
  assert.equal(data.lastName,'Müller');assert.equal(data.city,'Köln');assert.equal(data.country,'');
  for(const value of [null,[],42])assert.throws(()=>validateProfileDetails(value));
  for(const value of ['x'.repeat(61),'A\nB',42])assert.throws(()=>validateProfileDetails({lastName:value}));
});
test('details read and write bind only the authenticated owner',async()=>{
  const calls=[];const pool={query:async(sql,args)=>{calls.push({sql,args});return {rows:calls.length===1?[]:[{lastName:'User'}]}}};
  assert.equal((await getProfileDetails(pool,'owner')).lastName,'');
  await saveProfileDetails(pool,'owner',{lastName:'User'});
  assert.deepEqual(calls[0].args,['owner']);assert.equal(calls[1].args[0],'owner');assert.equal(calls[1].args[1],'User');assert.match(calls[1].sql,/ON CONFLICT\(user_id\)/);assert.match(profileDetailsMigration,/ON DELETE CASCADE/);
});
test('invalid data is rejected before any database request',async()=>{
  let calls=0;const pool={query:async()=>{calls++;return {rows:[]}}};
  await assert.rejects(saveProfileDetails(pool,'owner',{city:'A\u0000B'}));assert.equal(calls,0);
});
test('name update is atomic and binds both fields to the authenticated account',async()=>{
 const calls=[];const client={query:async(sql,args)=>{calls.push({sql,args});return sql.startsWith('UPDATE xlpm_users')?{rowCount:1,rows:[{id:'owner',email:'test@example.test',firstName:'Anna'}]}:{rows:[]}},release(){calls.push({sql:'RELEASE'})}};
 const user=await updateProfileName({connect:async()=>client},'owner',{firstName:' Anna ',lastName:' Müller '});
 assert.deepEqual([user.firstName,user.lastName],['Anna','Müller']);
 assert.deepEqual(calls.find(x=>x.sql.startsWith('UPDATE xlpm_users')).args,['Anna','owner']);
 assert.deepEqual(calls.find(x=>x.sql.startsWith('INSERT INTO xlpm_user_details')).args,['owner','Müller']);
 assert.ok(calls.some(x=>x.sql==='COMMIT'));
});
test('address-only update preserves the name',async()=>{
 let call;const pool={query:async(sql,args)=>{call={sql,args};return {rows:[{}]}}};
 await saveProfileDetails(pool,'owner',{city:'Berlin'});
 assert.equal(call.args.at(-1),false);assert.match(call.sql,/ELSE xlpm_user_details\.last_name END/);
});
