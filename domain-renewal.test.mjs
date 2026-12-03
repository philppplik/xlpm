import test from 'node:test';
import assert from 'node:assert/strict';
import {renewDomains} from './domain-renewal.mjs';

const row={hostname:'shop.customer.de',page_id:'page',challenge:'xlpm-verification='+'a'.repeat(64),alias_id:'daa_test',lease_version:new Date('2026-11-24T09:00:00Z'),dns_records:[{recordType:'CNAME',host:'shop.customer.de',value:'target.wasmer.app'}]};
function mockPool(rows=[row], updated=1) {const queries=[];return {queries,query:async(sql,args)=>{queries.push({sql,args});if(sql.includes('SELECT c.hostname'))return {rows};if(sql.includes('INSERT INTO xlpm_domain_renewal_attempts'))return {rowCount:1};return {rowCount:updated,rows:updated?[{}]:[]};}};}
const args={appId:'da_test',token:'t',ownership:async()=>true,cname:async()=>true,alias:async()=>({state:'VERIFIED',expectedDnsRecords:row.dns_records})};
test('renews only after ownership, Wasmer and CNAME pass',async()=>{const p=mockPool();const r=await renewDomains({...args,pool:p});assert.equal(r.renewed,1);assert.equal(p.queries[2].args[4],true);assert.match(p.queries[2].sql,/c.challenge=\$3/);});
test('missing ownership revokes without Wasmer lookup',async()=>{const p=mockPool();const r=await renewDomains({...args,pool:p,ownership:async()=>false,alias:async()=>{throw Error('unexpected')}});assert.equal(r.revoked,1);assert.equal(p.queries[2].args[4],false);});
test('transient errors and timeouts do not mutate lease but rotate the attempt',async()=>{for(const override of [{ownership:async()=>null},{alias:async()=>{throw Error('unavailable')}},{cname:async()=>null},{ownership:()=>new Promise(()=>{})}]){const p=mockPool();const r=await renewDomains({...args,...override,pool:p,timeoutMs:2});assert.equal(r.unavailable,1);assert.equal(p.queries.length,2);assert.match(p.queries[0].sql,/attempted_at ASC NULLS FIRST/);assert.match(p.queries[1].sql,/INSERT INTO xlpm_domain_renewal_attempts/);}});
test('unverified alias revokes and stale claim update is harmless',async()=>{const p=mockPool([row],0);const r=await renewDomains({...args,pool:p,alias:async()=>({state:'UNVERIFIED'})});assert.equal(r.unchanged,1);assert.equal(p.queries[2].args[4],false);});
test('a stale failed check does not revoke a concurrently renewed lease',async()=>{
  let currentLease=new Date(row.lease_version), revoked=false;
  const pool={query:async(sql,params)=>{
    if(sql.includes('SELECT c.hostname')) return {rows:[{...row,lease_version:currentLease}]};
    if(sql.includes('INSERT INTO xlpm_domain_renewal_attempts')) return {rowCount:1};
    if(sql.includes('UPDATE xlpm_delivery_hosts')) {
      assert.match(sql,/h\.verified_until IS NOT DISTINCT FROM \$6/);
      if(+params[5]!==+currentLease) return {rowCount:0};
      revoked=!params[4];return {rowCount:1};
    }
    throw Error('Unexpected query');
  }};
  const result=await renewDomains({...args,pool,ownership:async()=>{currentLease=new Date('2026-11-25T09:00:00Z');return false;}});
  assert.equal(result.unchanged,1);assert.equal(result.revoked,0);assert.equal(revoked,false);
});
test('invalid configuration rejected before database use',async()=>{const p=mockPool();await assert.rejects(renewDomains({...args,pool:p,limit:1000}));assert.equal(p.queries.length,0);});
test('repeated failures rotate behind untried domains across runs',async()=>{
  const names=['a.customer.de','b.customer.de','c.customer.de'];const attempted=new Map();let clock=0;
  const pool={query:async(sql,params)=>{
    if(sql.includes('SELECT c.hostname')){const ordered=[...names].sort((a,b)=>(attempted.get(a)??-1)-(attempted.get(b)??-1)||a.localeCompare(b));return {rows:ordered.slice(0,params[0]).map(hostname=>({...row,hostname}))};}
    if(sql.includes('INSERT INTO xlpm_domain_renewal_attempts')){attempted.set(params[0],++clock);return {rowCount:1};}
    throw Error('No lease update expected');
  }};
  const visited=[];const failing=async hostname=>{visited.push(hostname);return null;};
  await renewDomains({...args,pool,limit:2,ownership:failing});await renewDomains({...args,pool,limit:2,ownership:failing});
  assert.deepEqual(visited.slice(0,3),names);
});
