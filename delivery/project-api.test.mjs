import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import {createHandler} from './server.mjs';

test('serves only versioned API paths on the reserved host and forwards no cookies',async t=>{
  const calls=[];
  const handler=createHandler({origin:'https://app.xlpm.de',secret:'s'.repeat(32),fetcher:async (...args)=>{
    calls.push(args);
    return Response.json({ok:true},{status:201,headers:{'Set-Cookie':'private=value','X-Request-Id':'test-id'}});
  }});
  const server=http.createServer(handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const base='http://127.0.0.1:'+server.address().port;
  const send=(path,options,body)=>new Promise((resolve,reject)=>{
    const request=http.request(base+path,options,result=>{result.resume();result.on('end',()=>resolve(result));});
    request.on('error',reject);request.end(body);
  });
  const response=await send('/v1/projects/abc/collections/sample/records',{method:'POST',headers:{
    host:'api.xlpm.de',authorization:'Bearer example','content-type':'application/json',cookie:'private=value'
  }},'{"data":{}}');
  assert.equal(response.statusCode,201);
  assert.equal(response.headers['set-cookie'],undefined);
  assert.equal(response.headers['x-request-id'],'test-id');
  assert.equal(calls.length,1);
  assert.equal(calls[0][0].origin,'https://app.xlpm.de');
  assert.equal(calls[0][1].headers.Authorization,'Bearer example');
  assert.equal(calls[0][1].headers.cookie,undefined);
  assert.equal(calls[0][1].body.toString(),'{"data":{}}');
  assert.equal((await send('/api/session',{headers:{host:'api.xlpm.de'}})).statusCode,404);
  assert.equal(calls.length,1);
});
