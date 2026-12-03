import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {sealProjectSecret,openProjectSecret} from './project-secrets.mjs';
import {readRuntimeSecrets} from './project-runtime.mjs';

test('sealed project secrets are authenticated against the project and secret name',()=>{
  const key=randomBytes(32),id=randomUUID();
  const encrypted=sealProjectSecret(key,id,'TEST_TOKEN','Testwert 🔒');
  assert.equal(openProjectSecret(key,id,'TEST_TOKEN',encrypted),'Testwert 🔒');
  assert.throws(()=>openProjectSecret(key,randomUUID(),'TEST_TOKEN',encrypted));
  assert.throws(()=>openProjectSecret(key,id,'OTHER_TOKEN',encrypted));
  assert.throws(()=>openProjectSecret(randomBytes(32),id,'TEST_TOKEN',encrypted));
});

test('runtime credentials are looked up by hash and language and fail closed on bad encryption',async()=>{
  const key=randomBytes(32),id=randomUUID(),token='xlpm_rt_'+randomBytes(32).toString('base64url');
  const env={XLPM_PROJECT_SECRETS_KEY:key.toString('hex')};
  const encoded=sealProjectSecret(key,id,'TOKEN','fixture');
  let attempts=0;
  const database={query:async(sql,args)=>{
    attempts++;
    assert.match(sql,/s.project_id=r.project_id AND s.name=ANY\(r.secret_names\)/);
    assert.deepEqual(args,[createHash('sha256').update(token).digest('hex'),args[1]]);
    return {rows:args[1]==='python'?[{project:id,envelopes:{TOKEN:encoded}}]:[]};
  }};
  assert.deepEqual(await readRuntimeSecrets(database,env,'ruby','Bearer '+token),{status:401});
  assert.deepEqual(await readRuntimeSecrets(database,env,'python','invalid'),{status:401});
  assert.equal(attempts,0);
  assert.deepEqual(await readRuntimeSecrets(database,env,'typescript','Bearer '+token),{status:401});
  assert.deepEqual(await readRuntimeSecrets(database,env,'python','Bearer '+token),{status:200,secrets:{TOKEN:'fixture'}});
  assert.deepEqual(await readRuntimeSecrets(database,{XLPM_PROJECT_SECRETS_KEY:'0'.repeat(64)},'python','Bearer '+token),{status:503});
});
