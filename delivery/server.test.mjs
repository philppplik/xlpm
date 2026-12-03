import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createHmac} from 'node:crypto';
import {canonicalHost,filePath,createHandler} from './server.mjs';

const secret='s'.repeat(48), now=()=>1700000000000;
const request=(port,path,host,range)=>new Promise((resolve,reject)=>{const req=http.request({hostname:'127.0.0.1',port,path,headers:{host,...(range?{range}:{})}},res=>{let body='';res.setEncoding('utf8');res.on('data',c=>body+=c);res.on('end',()=>resolve({status:res.statusCode,headers:{get:k=>res.headers[k.toLowerCase()]||null},text:async()=>body}));});req.on('error',reject);req.end()});
test('host and path validation rejects traversal, host spoof and encoded slash',()=>{
  for(const host of ['evil.com:443','evil.com@localhost','*.xlpm.de','localhost','evil.com\n','evil..com']) assert.equal(canonicalHost(host),null);
  assert.equal(canonicalHost('a.example.test'),'a.example.test');
  for(const path of ['/../admin','/%2e%2e/admin','/%2fadmin','/a\\b','/.env','/a/%252e%252e']) assert.equal(filePath(path),null);
  assert.equal(filePath('/'),'index.html'); assert.equal(filePath('/a/b.js?x=1'),'a/b.js');
});
test('configuration requires HTTPS and strong secret',()=>{
  assert.throws(()=>createHandler({origin:'http://example.test',secret}));
  assert.throws(()=>createHandler({origin:'https://example.test',secret:'x'}));
  assert.throws(()=>createHandler({origin:'https://example.test/other',secret}));
});
test('only canonical host and path are signed; content headers isolate tenant assets',async()=>{
  let seen;
  const handler=createHandler({origin:'https://admin.example.test',secret,now,fetcher:async(url,opts)=>{
    seen={url:String(url),opts};
    return {ok:true,status:200,json:async()=>({content:'console.log(1)',releaseId:'rel_1'})};
  }});
  const server=http.createServer(handler); await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const port=server.address().port;
    const res=await request(port,'/src/main.js?ignored=1','tenant.example.test');
    assert.equal(res.status,200);assert.equal(await res.text(),'console.log(1)');
    assert.match(res.headers.get('content-type'),/^text\/javascript/);
    assert.match(res.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    assert.equal(res.headers.get('x-content-type-options'),'nosniff');
    assert.equal(res.headers.get('set-cookie'),null);
    const expected=createHmac('sha256',secret).update('1700000000\ntenant.example.test\nsrc/main.js').digest('hex');
    assert.equal(seen.opts.headers['X-Delivery-Signature'],expected);
    assert.equal(new URL(seen.url).searchParams.get('host'),'tenant.example.test');
    assert.equal(new URL(seen.url).searchParams.get('path'),'src/main.js');
  } finally {server.close();}
});
test('unknown hosts and wrong upstream results do not serve content',async()=>{
  for(const result of [{status:404,ok:false},{status:200,ok:true,json:async()=>({content:'x'})}]){
    const handler=createHandler({origin:'https://admin.example.test',secret,fetcher:async()=>result});
    const server=http.createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    try {const r=await request(server.address().port,'/','unknown.example.test');assert.notEqual(r.status,200);}finally{server.close();}
  }
});

test('per-release CSP is scoped and malformed upstream policy fails closed',async()=>{
  for(const [resourceOrigins, expected] of [[{connect:['https://api.example.com']},200],[{connect:['https://*.example.com']},502]]) {
    const handler=createHandler({origin:'https://admin.example.test',secret,fetcher:async()=>({ok:true,status:200,json:async()=>({content:'<h1>Hi</h1>',releaseId:'r1',resourceOrigins})})});
    const server=http.createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    try {const r=await request(server.address().port,'/','tenant.example.test');assert.equal(r.status,expected);if(expected===200)assert.match(r.headers.get('content-security-policy'),/connect-src 'self' https:\/\/api\.example\.com/);}finally{server.close();}
  }
});
test('serves genuine image bytes with safe MIME, blocks spoofed images and raw code',async()=>{
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR6QAAAAASUVORK5CYII=','base64');
 let content='data:image/png;base64,'+png.toString('base64');
 const handler=createHandler({origin:'https://admin.example.test',secret,fetcher:async()=>({ok:true,status:200,json:async()=>({content,releaseId:'r1'})})});
 const server=http.createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const url='http://127.0.0.1:'+server.address().port;
  const good=await new Promise((resolve,reject)=>{http.get(url+'/assets/a.png',{headers:{host:'tenant.example.test'}},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));}).on('error',reject)});assert.equal(good.status,200);assert.equal(good.headers['content-type'],'image/png');assert.deepEqual(good.body,png);assert.equal(good.headers['x-content-type-options'],'nosniff');
  content='data:image/png;base64,'+Buffer.from('<script>').toString('base64');const bad=await request(server.address().port,'/assets/a.png','tenant.example.test');assert.equal(bad.status,502);
  for(const path of ['/secret.py','/src/app.ts','/src/a.tsx']){const r=await request(server.address().port,path,'tenant.example.test');assert.equal(r.status,404)}
 }finally{server.close()}
});

test('clean nested URLs use the resolved project file type and branding',async()=>{
 const seen=[];
 const handler=createHandler({origin:'https://admin.example.test',secret,fetcher:async(url)=>{seen.push(new URL(url).searchParams.get('path'));return {ok:true,status:200,json:async()=>({content:'<h1>Nested</h1>',releaseId:'r1',resolvedPath:'folder/index.html'})}}});
 const server=http.createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{const r=await request(server.address().port,'/lp1/folder','tenant.example.test');assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/^text\/html/);assert.match(await r.text(),/data-xlpm-branding/);assert.deepEqual(seen,['lp1/folder']);}finally{server.close()}
});
test('only canonical relative directory redirects are accepted',async()=>{
 let redirectPath='/lp1/';
 const handler=createHandler({origin:'https://admin.example.test',secret,fetcher:async()=>({ok:true,status:200,json:async()=>({redirectPath})})});
 const server=http.createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{const p=server.address().port;let r=await request(p,'/lp1?utm=1','tenant.example.test');assert.equal(r.status,308);assert.equal(r.headers.get('location'),'/lp1/?utm=1');for(const invalid of ['//evil.example/','/other/','https://evil.example/']){redirectPath=invalid;r=await request(p,'/lp1','tenant.example.test');assert.equal(r.status,502)}}finally{server.close()}
});
test('invalid or executable resolved paths fail closed',async()=>{
 let resolvedPath='../outside.html';
 const handler=createHandler({origin:'https://admin.example.test',secret,fetcher:async()=>({ok:true,status:200,json:async()=>({content:'test',releaseId:'r1',resolvedPath})})});
 const server=http.createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{for(const bad of ['../outside.html','.env','x.py','main.ts','foo%2fbar.html']){resolvedPath=bad;const r=await request(server.address().port,'/lp1/page','tenant.example.test');assert.equal(r.status,502)}}finally{server.close()}
});

test('range reads span binary parts from one published release',async()=>{
 const calls=[];
 const fetcher=async url=>{
   const part=url.searchParams.get('part');
   if(part===null)return {ok:true,json:async()=>({blobId:'blob',size:500000000,partBytes:1000000,releaseId:'r1',resolvedPath:'asset.bin'})};
   calls.push([part,url.searchParams.get('version')]);
   return {ok:true,arrayBuffer:async()=>part==='498'?new Uint8Array(1000000).fill(65).buffer:Uint8Array.from({length:1000000},(_,i)=>i===0?66:67).buffer};
 };
 const handler=createHandler({origin:'https://admin.example.test',secret,fetcher});
 const server=http.createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
   const result=await request(server.address().port,'/asset.bin','tenant.example.test','bytes=498999999-499000001');
   assert.equal(result.status,206);assert.equal(result.headers.get('content-range'),'bytes 498999999-499000001/500000000');
   assert.equal(await result.text(),'ABC');assert.deepEqual(calls,[['498','r1'],['499','r1']]);
 }finally{server.close();}
});

test('streamed HTML applies the release policy and includes the complete branding',async()=>{
 const content=Buffer.from('<!doctype html><title>Start</title>');
 const fetcher=async url=>url.searchParams.has('part')?{ok:true,arrayBuffer:async()=>content}:{
   ok:true,json:async()=>({blobId:'blob',size:content.length,partBytes:1000000,releaseId:'r1',resolvedPath:'index.html',resourceOrigins:{connect:['https://api.example.org']}})
 };
 const server=http.createServer(createHandler({origin:'https://admin.example.test',secret,fetcher}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
   const result=await request(server.address().port,'/','tenant.example.test','bytes=0-1');
   assert.equal(result.status,200);assert.match(result.headers.get('content-type'),/^text\/html/);
   assert.match(result.headers.get('content-security-policy'),/connect-src 'self' https:\/\/api\.example\.org/);
   const body=await result.text();assert.ok(body.startsWith(content.toString()));assert.match(body,/data-xlpm-branding/);
   assert.equal(Number(result.headers.get('content-length')),Buffer.byteLength(body));
 }finally{server.close();}
});
