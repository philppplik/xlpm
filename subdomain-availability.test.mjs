import test from 'node:test';
import assert from 'node:assert/strict';
import {platformSubdomain,getSubdomainAvailability} from './subdomain-availability.mjs';

test('permits ordinary labels and excludes reserved and unsafe names',()=>{
  assert.equal(platformSubdomain('mein-projekt'),'mein-projekt.xlpm.de');
  for(const value of ['app','www','api','xn--spoof','a','-abc','abc-','a.b','foo/x','Foo','*.foo','foo bar','a'.repeat(64)]) assert.throws(()=>platformSubdomain(value));
});

test('unowned projects stop before looking up reservations',async()=>{
  const calls=[];
  const pool={query:async(...args)=>{calls.push(args);return {rowCount:0,rows:[]}}};
  assert.equal(await getSubdomainAvailability({pool,pageId:'project',userId:'other',label:'mein-projekt'}),null);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0][1],['project','other']);
});

test('valid check is bound to hostname and never enables provisioning',async()=>{
  for (const occupied of [true,false]) {
    const calls=[]; const pool={query:async(...args)=>{calls.push(args);return calls.length===1?{rowCount:1,rows:[{}]}:{rowCount:1,rows:[{occupied}]}}};
    const result=await getSubdomainAvailability({pool,pageId:'p',userId:'u',label:'shop-123'});
    assert.equal(result.hostname,'shop-123.xlpm.de');
    assert.equal(result.available,!occupied);
    assert.equal(result.provisioningEnabled,false);
    assert.deepEqual(calls[1][1],['shop-123.xlpm.de']);
    assert.match(result.reason,/DNS/);
  }
});
