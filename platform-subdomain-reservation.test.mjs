import test from 'node:test';
import assert from 'node:assert/strict';
import {reservePlatformSubdomain} from './platform-subdomain-reservation.mjs';

function mock({owned=true,available=true}={}){
 const calls=[];const client={async query(sql,args){calls.push({sql,args});if(sql.includes('FROM xlpm_pages'))return {rowCount:owned?1:0};if(sql.includes('INSERT INTO xlpm_domain_claims'))return {rowCount:available?1:0};return {rowCount:0};},release(){calls.push({sql:'release'})}};
 return {calls,pool:{connect:async()=>client}};
}
test('rejects reserved platform names before touching the database',async()=>{
 const x=mock();await assert.rejects(reservePlatformSubdomain({pool:x.pool,userId:'u',pageId:'p',label:'admin'}));assert.equal(x.calls.length,0);
});
test('reserves only for owned code projects with a per-host lock',async()=>{
 const x=mock();const r=await reservePlatformSubdomain({pool:x.pool,userId:'u',pageId:'p',label:'mein-projekt'});
 assert.deepEqual(r,{status:201,hostname:'mein-projekt.xlpm.de',state:'reserved'});
 assert.deepEqual(x.calls.find(c=>c.sql.includes('FROM xlpm_pages')).args,['p','u']);
 assert.ok(x.calls.some(c=>c.sql.includes('pg_advisory_xact_lock')));
 const a=x.calls.find(c=>c.sql.includes('INSERT INTO xlpm_domain_claims')).args;
 assert.equal(a[0],'mein-projekt.xlpm.de');assert.match(a[2],/^xlpm-verification=[a-f0-9]{64}$/);
 assert.ok(x.calls.some(c=>c.sql==='COMMIT'));
});
test('unowned and conflicting names roll back and never expose secrets',async()=>{
 for(const options of [{owned:false},{available:false}]){
  const x=mock(options);const r=await reservePlatformSubdomain({pool:x.pool,userId:'u',pageId:'p',label:'mein-projekt'});
  assert.equal(r.status,options.owned===false?404:409);assert.ok(x.calls.some(c=>c.sql==='ROLLBACK'));assert.ok(!x.calls.some(c=>c.sql==='COMMIT'));
 }
});
