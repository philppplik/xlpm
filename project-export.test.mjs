import assert from 'node:assert/strict';
import test from 'node:test';
import {unzipSync} from 'fflate';
import {projectArchive} from './project-export.mjs';

test('exports original inline bytes, dotfiles and blob parts at their project paths',async()=>{
  const first=Buffer.alloc(1_000_000,97);
  const last=Buffer.from([0,255,4]);
  const parts=[{part:0,bytes:first},{part:1,bytes:last}];
  const client={async query(_sql,params){assert.deepEqual(params,['blob-a',0,2]);return {rows:parts};}};
  const output=projectArchive(client,[
    {path:'.env',content:'EXAMPLE=private'},
    {path:'public/index.html',content:'<!doctype html>'},
    {path:'server/main.js',content:'console.log("example")'},
    {path:'assets/data.bin',blob_id:'blob-a',size:first.length+last.length}
  ]);
  const chunks=[];
  for await(const chunk of output)chunks.push(chunk);
  const entries=unzipSync(Buffer.concat(chunks));
  assert.deepEqual(Object.keys(entries),['.env','public/index.html','server/main.js','assets/data.bin']);
  assert.equal(Buffer.from(entries['.env']).toString(),'EXAMPLE=private');
  assert.deepEqual(Buffer.from(entries['assets/data.bin']),Buffer.concat([first,last]));
});

