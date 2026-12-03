import test from 'node:test';
import assert from 'node:assert/strict';
import {validateFirstName,updateFirstName} from './profile.mjs';

test('accepts trimmed international names and enforces the length limit',()=>{
  assert.equal(validateFirstName('  Élodie-Anne  '),'Élodie-Anne');
  assert.equal(validateFirstName('李 小龍'),'李 小龍');
  assert.equal(validateFirstName('a'.repeat(60)).length,60);
  for(const invalid of ['', '  ', 'a'.repeat(61), 'A\nB', null, 42]) assert.throws(()=>validateFirstName(invalid));
});

test('profile update uses authenticated user id and parameterized data',async()=>{
  const calls=[];
  const pool={query:async(sql,args)=>{calls.push({sql,args});return {rows:[{id:args[1],email:'owner@example.test',firstName:args[0]}]};}};
  const user=await updateFirstName(pool,'owner-id',"  O'Neil  ");
  assert.deepEqual(user,{id:'owner-id',email:'owner@example.test',firstName:"O'Neil"});
  assert.match(calls[0].sql,/WHERE id=\$2/);
  assert.deepEqual(calls[0].args,["O'Neil",'owner-id']);
});

test('invalid names do not reach database and nonexistent users stay missing',async()=>{
  let calls=0; const pool={query:async()=>{calls++;return {rows:[]};}};
  await assert.rejects(updateFirstName(pool,'owner',''));
  assert.equal(calls,0);
  assert.equal(await updateFirstName(pool,'missing','Ada'),null);
});
