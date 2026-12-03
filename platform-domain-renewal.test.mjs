import test from 'node:test';
import assert from 'node:assert/strict';
import {renewPlatformDomains} from './platform-domain-renewal.mjs';

const row={hostname:'kunde.xlpm.de',page_id:'page',alias_id:'daa_123',dns_records:[{recordType:'CNAME',host:'kunde.xlpm.de',value:'target.wasmer.app'}],lease_version:'2026-01-01 00:00:00+00'};
function setup(result=row){const calls=[];return {calls,pool:{query:async(sql,args)=>{calls.push({sql,args});if(sql.startsWith('SELECT'))return {rows:[result]};if(sql.startsWith('UPDATE'))return {rowCount:1};return {rowCount:1}}}}}
const opts={appId:'da_123',token:'test',alias:async()=>({state:'VERIFIED',expectedDnsRecords:row.dns_records}),cname:async()=>true};

test('renews explicitly provisioned hostname after alias and DNS validation',async()=>{
 const {pool,calls}=setup();const result=await renewPlatformDomains({pool,...opts});
 assert.equal(result.renewed,1);assert.match(calls[0].sql,/JOIN xlpm_platform_subdomains|FROM xlpm_platform_subdomains/);
 assert.deepEqual(calls.at(-1).args,[row.hostname,row.page_id,row.alias_id,row.lease_version,true]);
});
test('mismatched DNS revokes the observed lease; transient failures leave it alone',async()=>{
 for(const [answer,revoked,unavailable] of [[false,1,0],[null,0,1]]){
  const {pool,calls}=setup();const result=await renewPlatformDomains({pool,...opts,cname:async()=>answer});
  assert.equal(result.revoked,revoked);assert.equal(result.unavailable,unavailable);
  assert.equal(calls.some(c=>c.sql.startsWith('UPDATE')),answer!==null);
 }
});
test('invalid or reserved platform names never contact providers',async()=>{
 const {pool,calls}=setup({...row,hostname:'app.xlpm.de'});
 const result=await renewPlatformDomains({pool,...opts,alias:()=>{throw Error('unexpected')}});
 assert.equal(result.unavailable,1);assert.equal(calls.length,1);
});
test('does not overwrite a changed or removed lease',async()=>{
 const calls=[];const pool={query:async(sql,args)=>{calls.push({sql,args});return sql.startsWith('SELECT')?{rows:[row]}:sql.startsWith('UPDATE')?{rowCount:0}:{rowCount:1}}};
 const result=await renewPlatformDomains({pool,...opts});assert.equal(result.unchanged,1);assert.match(calls.at(-1).sql,/IS NOT DISTINCT FROM/);
});
