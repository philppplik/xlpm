import test from 'node:test';
import assert from 'node:assert/strict';
import {projectManifest} from './project-manifest.mjs';
import {validateFiles} from './source-files.mjs';
import {publicationSources} from './node-project.mjs';
import {aiChat} from './ai-service.mjs';

const manifest = config => ({path:'.xlpm',content:JSON.stringify(config)});
test('manifest is validated at file save and excluded from publication',()=>{
  const file=manifest({version:1,resources:{img:['https://cdn.example.org']},ai:{tools:[],skills:['accessibility']}});
  const index={path:'index.html',content:'Hello'};
  assert.deepEqual(projectManifest([file]),JSON.parse(file.content));
  assert.deepEqual(publicationSources(validateFiles([index,file,{path:'internal.xlpm',content:'private'}])),[index]);
  for(const config of [{version:2},{version:1,resources:{script:['http://example.org']}},{version:1,ai:{skills:['arbitrary']}},{version:1,ai:{tools:['publish']}}]){
    assert.throws(()=>validateFiles([manifest(config)]),/\.xlpm/);
  }
  assert.throws(()=>projectManifest([{path:'.xlpm',blobId:'opaque'}]),/\.xlpm/);
});
test('private config selects built-in guidance and disables proposals',async()=>{
  const file=manifest({version:1,resources:{img:['https://private.example.org']},ai:{skills:['accessibility'],tools:[]}});
  const pool={query:async sql=>({rows:sql.includes('jsonb_agg')?[{files:[file],revision:'1'}]:[{attempts:1}]})};
  let body;
  const fetcher=async(url,opts)=>{
    body=JSON.parse(opts.body);
    return {ok:true,text:async()=>JSON.stringify({choices:[{message:{content:'Antwort',tool_calls:[{function:{name:'propose_files',arguments:'{}'}}]}}]})};
  };
  const result=await aiChat({pool,userId:'owner',pageId:'01234567-89ab-4def-8123-0123456789ab',key:'mock',message:'Hallo',fetcher});
  assert.equal(result.status,200);assert.equal(result.proposal,undefined);
  assert.equal(body.tools,undefined);assert.match(body.messages[0].content,/Tastaturführung/);
  assert.doesNotMatch(JSON.stringify(body),/private\.example\.org|\.xlpm/);
});
