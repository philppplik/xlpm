import test from 'node:test';
import assert from 'node:assert/strict';
import {brandHtml,isBrandingRequired} from './branding.mjs';

test('branding cannot be disabled by untrusted plan values',()=>{
  for (const plan of [undefined,null,'premium',{premium:true},{paid:true,verified:true}]) assert.equal(isBrandingRequired(plan),true);
});
test('adds fixed branded link without changing stored document contents',()=>{
  const html='<!doctype html><html><body><script>window.ok=true</script><h1>Hi</h1></body></html>';
  const result=brandHtml('index.html',html);
  assert.ok(result.startsWith(html));assert.match(result,/data-xlpm-branding="true"/);assert.match(result,/href="https:\/\/xlpm\.de\/"/);
  assert.match(result,/rel="noopener noreferrer"/);assert.doesNotMatch(result.slice(html.length),/<script/i);
});
test('never adds markup to non-HTML files',()=>{
  for(const name of ['app.js','app.css','manifest.json','index.html.txt','image.svg']) assert.equal(brandHtml(name,'x'),'x');
  assert.match(brandHtml('nested/page.HTM','x'),/hosted on/);
  assert.throws(()=>brandHtml(null,'x'));assert.throws(()=>brandHtml('index.html',null));
});
