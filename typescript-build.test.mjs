import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTypeScript} from './typescript-build.mjs';

test('transpiles TypeScript to a sibling JavaScript module without running it', () => {
  const output=buildTypeScript([{path:'src/main.ts',content:'const value: number = 3; export { value };'}]);
  assert.match(output.find(file=>file.path==='src/main.js').content,/const value = 3/);
  assert.deepEqual(output.map(file=>file.path),['src/main.js']);
});
test('rejects output conflicts and invalid syntax', () => {
  assert.throws(()=>buildTypeScript([{path:'main.ts',content:'let x=1'}, {path:'MAIN.JS',content:'x'}]),/kollidiert/);
  assert.throws(()=>buildTypeScript([{path:'main.ts',content:'let x: = ;'}]),/TypeScript/);
  assert.throws(()=>buildTypeScript([{path:'main.tsx',content:'const x=<div;'}]),/TypeScript/);
});
test('converts TSX to a JavaScript module with an explicit JSX runtime dependency',()=>{
  const files=buildTypeScript([{path:'index.tsx',content:'export const node = <main>Hallo</main>'}]);
  assert.equal(files[0].path,'index.js');
  assert.match(files[0].content,/React\.createElement\("main", null, "Hallo"\)/);
});
test('project configuration and secrets stay out of the delivery manifest',()=>{
  const paths=['index.html','Dockerfile.prod','infra/compose.yml','.env.local','.github/workflows/build.yml','test/private.key'];
  const release=buildTypeScript(paths.map(path=>({path,content:'sample'})));
  assert.deepEqual(release.map(file=>file.path),['index.html']);
});
