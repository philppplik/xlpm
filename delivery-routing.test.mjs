import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveDelivery} from './delivery-routing.mjs';

const files=[{path:'index.html',content:'home'},{path:'a/b/index.html',content:'nested'},{path:'a/b.html',content:'clean'},{path:'assets/a.js',content:'js'}];
const pool=(prefix='/lp1',published=true)=>({query:async(sql,args)=>{assert.match(sql,/mp.owner_id=root.owner_id/);assert.equal(args[0],'kunde.xlpm.de');return {rows:[{id:published?'rel':null,prefix,files,resource_origins:{}}]}}});
test('strips mounted prefix and resolves nested clean paths and static assets',async()=>{
 assert.equal((await resolveDelivery(pool(),'kunde.xlpm.de','lp1/a/b')).file.content,'clean');
 assert.equal((await resolveDelivery(pool(),'kunde.xlpm.de','lp1/a/b/index.html')).file.content,'nested');
 assert.equal((await resolveDelivery(pool(),'kunde.xlpm.de','lp1/assets/a.js')).file.content,'js');
 assert.deepEqual(await resolveDelivery(pool(),'kunde.xlpm.de','lp1'),{redirectPath:'/lp1/'});
});
test('directory and mount roots redirect so relative assets retain their base path',async()=>{
 const db={query:async()=>({rows:[{id:'rel',prefix:'/lp2',files:[{path:'deep/index.html',content:'x'}]}]})};
 assert.deepEqual(await resolveDelivery(db,'kunde.xlpm.de','lp2/deep'),{redirectPath:'/lp2/deep/'});
 assert.equal((await resolveDelivery(db,'kunde.xlpm.de','lp2/deep/index.html')).file.content,'x');
});
test('unpublished mounted projects cannot expose the host root release',async()=>{
 assert.equal(await resolveDelivery(pool('/lp1',false),'kunde.xlpm.de','lp1/index.html'),null);
 assert.equal(await resolveDelivery({query:async()=>({rows:[]})},'unknown.xlpm.de','index.html'),null);
});
