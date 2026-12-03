import test from 'node:test';
import assert from 'node:assert/strict';
import {planNetcupSubdomain} from './netcup-subdomain-plan.mjs';
const target='abc.id.wasmer.app';
test('plans only a specific safe cname and ignores wildcard',()=>{
  assert.deepEqual(planNetcupSubdomain({label:'shop-123',target,records:[{host:'*',type:'A',value:'216.239.32.21'}]}),{status:'add',hostname:'shop-123.xlpm.de',record:{host:'shop-123',type:'CNAME',value:target}});
});
test('is idempotent and refuses existing conflicts, even if mixed case',()=>{
  assert.equal(planNetcupSubdomain({label:'shop-123',target,records:[{host:'SHOP-123.XLPM.DE.',type:'cname',value:'ABC.ID.WASMER.APP.'}]}).status,'unchanged');
  assert.equal(planNetcupSubdomain({label:'shop-123',target,records:[{host:'shop-123',type:'A',value:'192.0.2.1'}]}).status,'conflict');
  assert.equal(planNetcupSubdomain({label:'shop-123',target,records:[{host:'shop-123',type:'CNAME',value:target},{host:'shop-123',type:'TXT',value:'anything'}]}).status,'conflict');
});
test('requires valid non-reserved hostname, safe target and complete valid records',()=>{
  for(const input of [{label:'app',target,records:[]},{label:'shop-123',target:'attacker.example',records:[]},{label:'shop-123',target,records:null},{label:'shop-123',target,records:[{host:'other'}]}]) assert.throws(()=>planNetcupSubdomain(input));
});
