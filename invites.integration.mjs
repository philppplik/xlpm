// Opt-in PostgreSQL test using temporary tables only.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pg from 'pg';
import {execFileSync} from 'node:child_process';
import {inviteMigration,listInvites,issueInvite,redeemInvite} from './invites.mjs';
const exe='C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer\\bin\\wasmer.exe';
const env={...process.env,WASMER_DIR:'C:\\Users\\p\\Documents\\Codex\\2026-11-23\\hi\\work\\wasmer-config'};
const [db]=JSON.parse(execFileSync(exe,['app','database','list','philipp_l_paulik/xlpm-staging-phpaulik','--format','json','--with-password'],{env,encoding:'utf8'}));
const client=new pg.Client({host:db.host,port:Number(db.port),user:db.username,password:db.password,database:db.name,ssl:{rejectUnauthorized:false},connectionTimeoutMillis:5000});
await client.connect();
try{
  await client.query('CREATE TEMP TABLE xlpm_users(id UUID PRIMARY KEY, email TEXT UNIQUE NOT NULL)');
  await client.query(inviteMigration.replace('CREATE TABLE IF NOT EXISTS','CREATE TEMP TABLE'));
  const owner=crypto.randomUUID(),other=crypto.randomUUID();
  await client.query('INSERT INTO xlpm_users VALUES($1,$2),($3,$4)',[owner,'owner@example.test',other,'other@example.test']);
  const pool={query:client.query.bind(client),connect:async()=>({query:client.query.bind(client),release(){}})};
  const original=await issueInvite(pool,owner,1), replacement=await issueInvite(pool,owner,1);
  assert.notEqual(original,replacement);
  assert.equal(await redeemInvite(pool,original,()=>{throw Error('replaced invite accepted')}),false);
  const recipient=crypto.randomUUID();
  await assert.rejects(redeemInvite(pool,replacement,async db=>{await db.query('INSERT INTO xlpm_users VALUES($1,$2)',[recipient,'owner@example.test']);return recipient;}));
  assert.equal(await redeemInvite(pool,replacement,async db=>{await db.query('INSERT INTO xlpm_users VALUES($1,$2)',[recipient,'new@example.test']);return recipient;}),true);
  assert.equal(await redeemInvite(pool,replacement,()=>{throw Error('invite reused')}),false);
  assert.equal(await issueInvite(pool,owner,1),null);
  assert.deepEqual((await listInvites(pool,owner)).map(x=>x.status),['redeemed','available','available','available','available']);
  assert.deepEqual((await listInvites(pool,other)).map(x=>x.status),['available','available','available','available','available']);
  console.log('PostgreSQL invitation rotation, atomic redemption, rollback, quota and owner isolation verified.');
}finally{await client.end();}
