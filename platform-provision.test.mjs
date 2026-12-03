import test from 'node:test';
import assert from 'node:assert/strict';
import {provisionPlatformSubdomain,reconcilePlatformSubdomain} from './platform-provision.mjs';

const env={PLATFORM_SUBDOMAIN_ENABLED:'true',WASMER_DELIVERY_APP_ID:'da_123',WASMER_DOMAIN_TOKEN:'secret',NETCUP_CUSTOMER_NUMBER:'123',NETCUP_LEGACY_API_KEY:'key',NETCUP_LEGACY_API_PASSWORD:'pw'};
const host='kunde.xlpm.de';
const records=[{recordType:'CNAME',host,value:'edge.wasmer.app'}];
function mock({owned=true,conflict=false,lease=true,bound=true}={}){
  const calls=[];
  const client={async query(sql,args){calls.push({sql,args});if(sql.includes('FROM xlpm_pages'))return {rowCount:owned?1:0};if(sql.includes('SELECT c.page_id'))return {rowCount:conflict?1:0,rows:conflict?[{page_id:'other',platform:host}]:[]};if(sql.includes('count(*)'))return {rows:[{n:0}]};if(sql.includes('INSERT INTO xlpm_domain_claims'))return {rowCount:1};return {rowCount:1,rows:[]}},release(){}};
  return {calls,pool:{connect:async()=>client,async query(sql,args){calls.push({sql,args});if(sql.includes('SET verification_nonce=$4'))return {rowCount:lease?1:0,rows:lease?[{hostname:host,page_id:'p',alias_id:null,dns_records:[]}]:[]};if(sql.includes('SET alias_id=$1'))return {rowCount:1,rows:[{alias_id:'daa_1',dns_records:records}]};if(sql.includes('INSERT INTO xlpm_delivery_hosts'))return {rowCount:bound?1:0};return {rowCount:1,rows:[]}}}};
}
function services(state='VERIFIED',cname=true){const calls=[];return {calls,readZone:async()=>{calls.push('read');return []},createAlias:async()=>{calls.push('alias');return {id:'daa_1',expectedDnsRecords:records}},createDns:async()=>{calls.push('dns');return {status:'created'}},refreshAlias:async()=>{calls.push('refresh');return {state}},checkHttps:async()=>true,checkCname:async()=>{calls.push('cname');return cname}};}
test('disabled and unowned requests never contact DNS providers',async()=>{
 const x=mock(),s=services();assert.equal((await provisionPlatformSubdomain({pool:x.pool,userId:'u',pageId:'p',label:'kunde',env:{},services:s})).status,503);assert.equal(x.calls.length,0);
 const y=mock({owned:false});assert.equal((await provisionPlatformSubdomain({pool:y.pool,userId:'u',pageId:'p',label:'kunde',env,services:s})).status,404);assert.deepEqual(s.calls,[]);
});
test('a reservation already owned by another project cannot contact providers',async()=>{
 const x=mock({conflict:true}),s=services();assert.equal((await provisionPlatformSubdomain({pool:x.pool,userId:'u',pageId:'p',label:'kunde',env,services:s})).status,409);assert.deepEqual(s.calls,[]);assert.ok(x.calls.some(c=>c.sql==='ROLLBACK'));
});
test('reserves provenance before alias and binds only after DNS and Wasmer verify',async()=>{
 const x=mock(),s=services();const r=await provisionPlatformSubdomain({pool:x.pool,userId:'u',pageId:'p',label:'kunde',env,services:s});assert.equal(r.state,'active');assert.deepEqual(s.calls,['read','alias','dns','refresh','cname']);assert.ok(x.calls.some(c=>c.sql.includes('INSERT INTO xlpm_platform_subdomains')));assert.ok(x.calls.some(c=>c.sql.includes('INSERT INTO xlpm_delivery_hosts')));
});
test('pending DNS or failed ownership CAS never activate a host',async()=>{
 for(const [state,cname,bound] of [['PENDING',true,true],['VERIFIED',false,true],['VERIFIED',true,false]]){
  const x=mock({bound}),s=services(state,cname);const r=await reconcilePlatformSubdomain({pool:x.pool,hostname:host,pageId:'p',userId:'u',env,services:s});assert.notEqual(r.state,'active');if(state==='PENDING'||!cname)assert.ok(!x.calls.some(c=>c.sql.includes('INSERT INTO xlpm_delivery_hosts')));
 }
});
test('existing DNS records stop before Wasmer alias creation',async()=>{
 const x=mock(),s=services();s.readZone=async()=>[{host:'kunde',type:'A',value:'192.0.2.1'}];const r=await reconcilePlatformSubdomain({pool:x.pool,hostname:host,pageId:'p',userId:'u',env,services:s});assert.equal(r.status,409);assert.deepEqual(s.calls,[]);
});
test('reuses a configured and publicly resolving wildcard without a DNS write',async()=>{
 const x=mock(),s=services();
 const r=await provisionPlatformSubdomain({pool:x.pool,userId:'u',pageId:'p',label:'kunde',env:{...env,PLATFORM_WILDCARD_CNAME:'edge.wasmer.app'},services:s});
 assert.equal(r.state,'active');
 assert.deepEqual(s.calls,['read','alias','cname','refresh','cname']);
});
test('verified DNS still waits for HTTPS delivery before activation',async()=>{
 const x=mock(),s=services();s.checkHttps=async()=>false;
 const r=await provisionPlatformSubdomain({pool:x.pool,userId:'u',pageId:'p',label:'kunde',env,services:s});
 assert.equal(r.status,202);
 assert.ok(!x.calls.some(c=>c.sql.includes('INSERT INTO xlpm_delivery_hosts')));
});
test('does not write a per-host DNS record while the configured wildcard propagates',async()=>{
 const x=mock(),s=services('VERIFIED',false);
 const r=await provisionPlatformSubdomain({pool:x.pool,userId:'u',pageId:'p',label:'kunde',env:{...env,PLATFORM_WILDCARD_CNAME:'edge.wasmer.app'},services:s});
 assert.equal(r.status,202);
 assert.deepEqual(s.calls,['read','alias','cname']);
});
test('an uncertain alias mutation is never blindly repeated after a crash',async()=>{
 const x=mock(),s=services();let started=false;const original=x.pool.query;
 x.pool.query=async(sql,args)=>{
   if(sql.includes('SET alias_creation_started_at=now()')){if(started)return {rowCount:0};started=true;return {rowCount:1};}
   if(sql.includes('SET alias_id=$1'))throw Error('connection lost after provider mutation');
   return original(sql,args);
 };
 const opts={pool:x.pool,hostname:host,pageId:'p',userId:'u',env,services:s};
 assert.equal((await reconcilePlatformSubdomain(opts)).status,503);
 assert.equal((await reconcilePlatformSubdomain(opts)).status,503);
 assert.equal(s.calls.filter(c=>c==='alias').length,1);
 assert.ok(!s.calls.includes('dns'));
});
