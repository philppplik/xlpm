import test from 'node:test';
import assert from 'node:assert/strict';
import {validateFunnel} from './ai-provider.mjs';

test('adds and links a safe second step when the model returns only a landing page',()=>{
 const single={title:'Café <Nord>',slug:'cafe-nord',files:[{path:'index.html',content:'<html><body><h1>Café Nord</h1></body></html>'}],collection:'anfragen'};
 assert.throws(()=>validateFunnel(single),/Folgeseite/);
 const generated=validateFunnel(single,{complete:true});
 assert.equal(generated.files.length,2);
 assert.match(generated.files[0].content,/href=".\/weiter\/index.html"/);
 assert.match(generated.files[1].content,/Café &lt;Nord&gt;/);
 assert.deepEqual(validateFunnel(generated),generated);
});
import {readProviderStream} from './ai-provider.mjs';

test('streams visible text, assembles tool fragments and omits reasoning',async()=>{
  const encoder=new TextEncoder();
  const frame=delta=>'data: '+JSON.stringify({choices:[{delta}]})+'\r\n\r\n';
  const wire=frame({reasoning:'intern'})+frame({content:'Erste '})+frame({content:'Antwort'})+
    frame({tool_calls:[{index:0,function:{name:'propose_files',arguments:'{"files":'}}]})+
    frame({tool_calls:[{index:0,function:{arguments:'[]}'}}]})+'data: [DONE]\r\n\r\n';
  const response=new Response(new ReadableStream({start(controller){
    for(let i=0;i<wire.length;i+=13)controller.enqueue(encoder.encode(wire.slice(i,i+13)));
    controller.close();
  }}));
  const events=[];
  const result=await readProviderStream(response,{onEvent:event=>events.push(event),allowText:true});
  assert.equal(result.content,'Erste Antwort');
  assert.equal(result.tool_calls[0].function.arguments,'{"files":[]}');
  assert.deepEqual(events,[{type:'delta',text:'Erste '},{type:'delta',text:'Antwort'},{type:'activity',stage:'tool'}]);
});
