import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyClaim} from './domain-verify.mjs';

function mockDb({stale=false,bound=true}={}) {
  const row={hostname:'a.customer.de',page_id:'page',challenge:'proof',alias_id:null,dns_records:[]};
  const state={connected:false,events:[]};
  const client={async query(sql){state.events.push(sql);if(sql.startsWith('SELECT c.*'))return {rowCount:stale?0:1,rows:stale?[]:[{...row}]};if(sql.includes('INSERT INTO xlpm_delivery_hosts'))return {rowCount:bound?1:0,rows:bound?[{verified_until:new Date('2030-01-01')}]:[]};if(sql.startsWith('UPDATE xlpm_delivery_hosts'))return {rowCount:1,rows:[{verified_until:new Date('2020-01-01')}]};return {rowCount:1,rows:[]};},release(){state.connected=false;}};
  return {state,async query(sql){state.events.push(sql);if(sql.startsWith('UPDATE xlpm_domain_claims c SET verification_nonce'))return {rowCount:1,rows:[{...row}]};return {rowCount:1,rows:[]};},async connect(){state.connected=true;return client;}};
}
const args=pool=>({pool,hostname:'a.customer.de',pageId:'page',userId:'user',appId:'da_123',token:'token'});
function services(pool){return {ownership:async()=>{assert.equal(pool.state.connected,false);return true;},create:async()=>{assert.equal(pool.state.connected,false);return {id:'daa_123',state:'VERIFIED',expectedDnsRecords:[{recordType:'CNAME',host:'a.customer.de',value:'test.wasmer.app'}]};},cname:async()=>{assert.equal(pool.state.connected,false);return true;}};}
test('external checks run without DB connection or transaction; binding is committed',async()=>{const pool=mockDb();const r=await verifyClaim({...args(pool),services:services(pool)});assert.equal(r.status,200);assert.equal(r.row.alias_id,'daa_123');assert.ok(pool.state.events.includes('COMMIT'));assert.equal(pool.state.connected,false);});
test('changed claim is not bound and transaction is rolled back',async()=>{const pool=mockDb({stale:true});const r=await verifyClaim({...args(pool),services:services(pool)});assert.equal(r.status,409);assert.ok(pool.state.events.includes('ROLLBACK'));assert.ok(!pool.state.events.some(s=>s.includes('INSERT INTO xlpm_delivery_hosts')));});
test('ownership failure revokes only after CAS and returns useful status',async()=>{const pool=mockDb();const r=await verifyClaim({...args(pool),services:{ownership:async()=>false}});assert.equal(r.status,409);assert.ok(pool.state.events.some(s=>s.startsWith('UPDATE xlpm_delivery_hosts')));});
test('unavailable DNS does not connect, bind or revoke',async()=>{const pool=mockDb();const r=await verifyClaim({...args(pool),services:{ownership:async()=>null}});assert.equal(r.status,503);assert.ok(!pool.state.events.includes('BEGIN'));});
test('third concurrent check is rejected before DB reservation',async()=>{let release;const wait=new Promise(r=>release=r);const a=mockDb(),b=mockDb(),c=mockDb();const p1=verifyClaim({...args(a),services:{ownership:()=>wait}}),p2=verifyClaim({...args(b),services:{ownership:()=>wait}});await new Promise(r=>setImmediate(r));try{const r=await verifyClaim({...args(c),services:{ownership:async()=>null}});assert.equal(r.status,429);assert.equal(c.state.events.length,0);}finally{release(null);await Promise.all([p1,p2]);}});
