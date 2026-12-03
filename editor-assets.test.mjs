import test from 'node:test';
import assert from 'node:assert/strict';
import {imageType,isImageFile,imageDataFor,inlineCssImages,uploadToProject} from './public/editor-assets.js';

test('recognizes supported raster formats and keeps image bytes intact',async()=>{
 const file=new File([Uint8Array.from([0x89,0x50,0x4e,0x47])],'bild.png');
 const result=await uploadToProject(file);
 assert.equal(result.content,'data:image/png;base64,iVBORw==');
 assert.ok(isImageFile(result));assert.equal(imageType('bild.jpeg'),'image/jpeg');assert.equal(imageType('bad.svg'),null);
});
test('retains TypeScript and Python as text and rejects unsupported binary',async()=>{
 for(const name of ['app.ts','app.py'])assert.equal((await uploadToProject(new File(['print(123)'],name))).content,'print(123)');
 await assert.rejects(uploadToProject(new File([Uint8Array.from([0xff])],'bad.bin')));
});
test('resolves only local project images relative to stylesheet and never remote resources',()=>{
 const content='data:image/webp;base64,UklGRg==',files=[{path:'images/banner.webp',content}];
 assert.equal(imageDataFor('../images/banner.webp',files,'css/site.css'),content);
 assert.equal(imageDataFor('https://example.com/banner.webp',files),null);
 assert.equal(imageDataFor('//evil.test/banner.webp',files),null);
 assert.match(inlineCssImages('body{background:url(../images/banner.webp)}',files,'css/site.css'),/data:image\/webp;base64/);
});
