import test from 'node:test';
import assert from 'node:assert/strict';
import {campaignKey,registerProjectAnalytics} from './project-analytics.mjs';
import {createHandler} from './delivery/server.mjs';

test('UTM grouping normalizes labels and discards personal or unrelated query fields',()=>{
  assert.equal(campaignKey({utm_source:'News',utm_medium:'EMAIL',utm_campaign:'fall-26',email:'private'}),'news|email|fall-26');
  assert.equal(campaignKey({utm_source:'person@example.com',utm_medium:['a','b'],utm_campaign:'a'.repeat(41)}),'');
});

test('delivery suppresses tracking for opt-outs and strips unrelated query values',async()=>{
  let upstream;
  const handler=createHandler({origin:'https://admin.example.test',secret:'s'.repeat(48),fetcher:async(url,options)=>{
    upstream={params:url.searchParams,headers:options.headers};
    return {ok:true,status:200,json:async()=>({content:'<p>hi</p>',releaseId:'r'})};
  }});
  for(const [method,headers,tracked] of [['GET',{},true],['HEAD',{},false],['GET',{dnt:'1'},false],['GET',{'sec-gpc':'1'},false]]){
    await handler({method,url:'/?utm_source=News&utm_medium=test%40mail.test&email=user',headers:{host:'tenant.example.test',...headers}},{writeHead(){},end(){}});
    assert.equal(upstream.headers['X-Project-View'],tracked?'1':undefined);
    assert.equal(upstream.params.get('utm_source'),tracked?'news':null);
    assert.equal(upstream.params.has('utm_medium'),false);
    assert.equal(upstream.params.has('email'),false);
  }
});

test('project report requires access before issuing the aggregate query',async()=>{
  let endpoint;
  const calls=[];
  registerProjectAnalytics({get(path,auth,fn){endpoint=fn;}},{pool:{async query(sql,params){calls.push(params);return {rows:[]};}},requireUser(){},wrap:fn=>fn});
  let status;
  const id='00000000-0000-0000-0000-000000000001';
  await endpoint({params:{id},query:{days:'7'},user:{id:'account'}},{set(){},status(code){status=code;return this;},json(){}});
  assert.equal(status,404);assert.deepEqual(calls,[[id,'account']]);
});
