import test from 'node:test';
import assert from 'node:assert/strict';
import {readNetcupLegacyZone} from './netcup-legacy-read.mjs';
const json=x=>({ok:true,headers:new Headers(),text:async()=>JSON.stringify(x)});
const auth={customerNumber:'123',apiKey:'test-key',apiPassword:'test-password'};
test('reads only xlpm.de and logs out without exposing credentials',async()=>{
  const calls=[];
  const fetcher=async(url,options)=>{calls.push({url,...JSON.parse(options.body),redirect:options.redirect});return json({status:'success',responsedata:calls.length===1?{apisessionid:'session'}:calls.length===2?{dnsrecords:[{hostname:'shop',type:'CNAME',destination:'target.wasmer.app'}]}:{done:true}})};
  assert.deepEqual(await readNetcupLegacyZone({...auth,fetcher}),[{host:'shop',type:'CNAME',value:'target.wasmer.app'}]);
  assert.deepEqual(calls.map(c=>c.action),['login','infoDnsRecords','logout']);
  assert.equal(calls[1].param.domainname,'xlpm.de');assert.ok(calls.every(c=>c.redirect==='error'&&c.url==='https://ccp.netcup.net/run/webservice/servers/endpoint.php?JSON'));
});
test('fails closed on provider or data errors, logs out and never leaks credentials',async()=>{
  let n=0;const fetcher=async()=>{n++;return n===1?json({status:'success',responsedata:{apisessionid:'s'}}):n===2?json({status:'error',message:'test-password'}):json({status:'success',responsedata:{done:true}})};
  await assert.rejects(readNetcupLegacyZone({...auth,fetcher}),error=>!error.message.includes('test-password'));assert.equal(n,3);
  await assert.rejects(readNetcupLegacyZone({...auth,apiKey:''}));
});
