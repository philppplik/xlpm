import test from 'node:test';
import assert from 'node:assert/strict';
import {validateMountPrefix,setPublicationMount,listPublications} from './domain-mounts.mjs';

test('accepts exactly one safe URL path component',()=>{
  for(const valid of ['/a','/lp1','/hello-world','/'+'a'.repeat(60)])assert.equal(validateMountPrefix(valid),valid);
  for(const bad of ['', '/', '/a/', '/a/b', '/A', '/%2e', '/a..b','/-a','/a-', '/'+ 'a'.repeat(61)])assert.throws(()=>validateMountPrefix(bad));
});
function mock({owned=true,conflict=false,deleteMissing=false}={}) {
  const calls=[]; const client={async query(sql,args){calls.push({sql,args});
    if(sql.includes('SELECT h.hostname'))return {rowCount:owned?1:0};
    if(sql.includes('INSERT INTO xlpm_domain_mounts'))return {rowCount:conflict?0:1};
    if(sql.includes('DELETE FROM xlpm_domain_mounts'))return {rowCount:deleteMissing?0:1};
    return {rowCount:1};},release(){}};
  return {pool:{connect:async()=>client},calls};
}
const args={userId:'user',pageId:'project',hostname:'kunde.xlpm.de',prefix:'/lp1'};
test('rejects invalid names without accessing the database',async()=>{
  const x=mock();assert.equal((await setPublicationMount({...args,prefix:'/a/b',pool:x.pool})).status,400);
  assert.equal((await setPublicationMount({...args,hostname:'OTHER.de',pool:x.pool})).status,400);assert.equal(x.calls.length,0);
});
test('requires ownership of both the target project and the domain root',async()=>{
  const x=mock({owned:false});const r=await setPublicationMount({...args,pool:x.pool});assert.equal(r.status,404);
  const query=x.calls.find(x=>x.sql.includes('SELECT h.hostname'));assert.match(query.sql,/root\.owner_id=\$3 AND target\.owner_id=\$3/);
  assert.ok(!x.calls.some(x=>x.sql.includes('INSERT INTO xlpm_domain_mounts')));
});
test('conflicts cannot replace another project; retries for the same project are idempotent',async()=>{
  const x=mock({conflict:true});assert.equal((await setPublicationMount({...args,pool:x.pool})).status,409);assert.ok(x.calls.some(x=>x.sql==='ROLLBACK'));
  const y=mock();assert.equal((await setPublicationMount({...args,pool:y.pool})).status,200);assert.match(y.calls.find(x=>x.sql.includes('INSERT INTO')).sql,/WHERE xlpm_domain_mounts\.page_id=EXCLUDED\.page_id/);
});
test('removal is scoped to the selected project and works even for an expired host',async()=>{
  const x=mock();assert.equal((await setPublicationMount({...args,pool:x.pool,remove:true})).status,200);
  const q=x.calls.find(x=>x.sql.includes('SELECT h.hostname'));assert.doesNotMatch(q.sql,/verified_until>now/);
  const del=x.calls.find(x=>x.sql.includes('DELETE FROM'));assert.deepEqual(del.args,[args.hostname,args.prefix,args.pageId]);
});
test('an unowned project does not reveal domain information',async()=>{
  let queries=0;const pool={query:async()=>{queries++;return {rowCount:0}}};assert.equal(await listPublications(pool,'project','user'),null);assert.equal(queries,1);
});
