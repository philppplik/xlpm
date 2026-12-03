import test from 'node:test';
import assert from 'node:assert/strict';
import {renameProject,unpublishProject,deleteProject} from './project-actions.mjs';

test('rename validates title and scopes update to owner',async()=>{
  const calls=[]; const pool={query:async(...args)=>{calls.push(args);return {rowCount:1,rows:[{id:'p',title:'Neu'}]}}};
  assert.equal((await renameProject(pool,'p','u',' ')).status,400);
  assert.equal((await renameProject(pool,'p','u','x'.repeat(121))).status,400);
  assert.equal(calls.length,0);
  assert.equal((await renameProject(pool,'p','u',' Neu ')).page.title,'Neu');
  assert.deepEqual(calls[0][1],['Neu','p','u']);
  assert.match(calls[0][0],/owner_id=\$3/);
});
test('unpublish clears both public pointers and retains releases',async()=>{
  let sql,params;const pool={query:async(...args)=>{[sql,params]=args;return {rowCount:1,rows:[{id:'p'}]}}};
  assert.equal((await unpublishProject(pool,'p','u')).status,200);
  assert.match(sql,/published_code_release=NULL/);assert.match(sql,/published_slug=NULL/);
  assert.doesNotMatch(sql,/DELETE/i);assert.deepEqual(params,['p','u']);
});
test('delete rolls back for unowned projects and associated domain records',async()=>{
  for(const mode of ['missing','domain']) {
    const sql=[]; const client={query:async q=>{sql.push(q);if(q.startsWith('SELECT id'))return {rowCount:mode==='missing'?0:1};if(q.includes('xlpm_domain_claims'))return {rowCount:1};return {rowCount:0}},release(){}};
    const result=await deleteProject({connect:async()=>client},'p','u');
    assert.equal(result.status,mode==='missing'?404:409);
    assert.equal(sql.at(-1),'ROLLBACK');assert.equal(sql.some(x=>x.startsWith('DELETE')),false);
  }
});
test('delete clears published reference and commits only owner-scoped deletion',async()=>{
  const calls=[];let released=false;
  const client={query:async(q,p)=>{calls.push([q,p]);return {rowCount:q.startsWith('SELECT id')?1:0}},release(){released=true}};
  assert.equal((await deleteProject({connect:async()=>client},'p','u')).status,200);
  assert.ok(calls.find(([q,p])=>q.startsWith('DELETE FROM xlpm_pages')&&q.includes('owner_id=$2')&&p[1]==='u'));
  assert.equal(calls.at(-1)[0],'COMMIT');assert.equal(released,true);
});
