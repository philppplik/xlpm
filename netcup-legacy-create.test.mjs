import test from 'node:test';
import assert from 'node:assert/strict';
import {createLegacyCname} from './netcup-legacy-create.mjs';

const base={customerNumber:'123',apiKey:'key',apiPassword:'password',label:'meine-seite',target:'some.id.wasmer.app',enabled:true,withZoneLock:async fn=>fn()};
function mock(initial=[],concurrent=null){
 const actions=[],records=initial.map(r=>({...r}));let reads=0;
 return {actions,records,fetcher:async(_url,options)=>{
   const {action,param}=JSON.parse(options.body);actions.push({action,param});let responsedata={};
   if(action==='login')responsedata={apisessionid:'session'};
   if(action==='infoDnsRecords'){
     reads++;if(reads===2&&concurrent)records.push(concurrent);
     responsedata={dnsrecords:records.map(r=>({...r}))};
   }
   if(action==='updateDnsRecords')records.push(...param.dnsrecordset.dnsrecords.map(r=>({...r})));
   return {ok:true,headers:{get:()=>null},text:async()=>JSON.stringify({status:'success',responsedata})};
 }};
}
test('disabled or invalid input never contacts provider',async()=>{
 let called=false;const fetcher=()=>{called=true;throw Error()};
 await assert.rejects(createLegacyCname({...base,enabled:false,fetcher}));
 await assert.rejects(createLegacyCname({...base,label:'app',fetcher}));assert.equal(called,false);
});
test('creates exactly one CNAME without resending or deleting unrelated records',async()=>{
 const m=mock([{hostname:'@',type:'MX',destination:'mail.xlpm.de',id:'7'}]);
 assert.equal((await createLegacyCname({...base,fetcher:m.fetcher})).status,'created');
 const calls=m.actions.filter(x=>x.action==='updateDnsRecords');assert.equal(calls.length,1);
 const records=calls[0].param.dnsrecordset.dnsrecords;assert.equal(records.length,1);
 assert.deepEqual(records[0],{id:'',hostname:'meine-seite',type:'CNAME',priority:'',destination:'some.id.wasmer.app',deleterecord:false});
 assert.equal(m.records[0].destination,'mail.xlpm.de');assert.equal(m.actions.at(-1).action,'logout');
});
test('existing and newly appearing conflicts cause no write',async()=>{
 for(const [initial,concurrent] of [[[ {hostname:'meine-seite',type:'A',destination:'192.0.2.1'} ],null],[[],{hostname:'meine-seite',type:'A',destination:'192.0.2.1'}]]){
   const m=mock(initial,concurrent);const result=await createLegacyCname({...base,fetcher:m.fetcher});
   assert.equal(result.status,'conflict');assert.equal(m.actions.some(x=>x.action==='updateDnsRecords'),false);
 }
});
test('returns unchanged for already matching name and does not write',async()=>{
 const m=mock([{hostname:'meine-seite',type:'CNAME',destination:'some.id.wasmer.app.'}]);
 assert.equal((await createLegacyCname({...base,fetcher:m.fetcher})).status,'unchanged');
 assert.equal(m.actions.some(x=>x.action==='updateDnsRecords'),false);
});
