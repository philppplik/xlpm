import test from 'node:test';
import assert from 'node:assert/strict';
import {parseContent,renderPage,safeLink} from './page-renderer.mjs';
const content = JSON.stringify({version:2,blocks:[{id:'1',type:'hero',heading:'<script>alert(1)</script>',body:'text',buttonText:'Hier',buttonUrl:'javascript:alert(1)'}]});
test('rejects unsafe URLs',()=>assert.throws(()=>parseContent(content)));
test('escapes text and accepts safe URLs',()=>{const html=renderPage('A',JSON.stringify({version:2,blocks:[{id:'1',type:'hero',heading:'<img src=x>',buttonText:'Go',buttonUrl:'https://example.com/'}]}));assert.match(html,/&lt;img src=x&gt;/);assert.doesNotMatch(html,/<img/);assert.match(html,/https:\/\/example.com\//);});
test('blocks URL bypasses',()=>{for (const v of ['//evil.test','/\\evil.test','javascript:alert(1)','https://user:pass@example.com']) assert.equal(safeLink(v),'');});
test('legacy format renders',()=>assert.match(renderPage('Test',JSON.stringify({headline:'Hallo',description:'Welt'})),/Hallo/));
test('rejects duplicate ids and unknown types',()=>{assert.throws(()=>parseContent(JSON.stringify({version:2,blocks:[{id:'a',type:'hero'},{id:'a',type:'text'}]})));assert.throws(()=>parseContent(JSON.stringify({version:2,blocks:[{id:'a',type:'html'}]})));});
