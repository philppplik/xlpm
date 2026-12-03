import assert from 'node:assert/strict';
import {once} from 'node:events';
import test from 'node:test';
import express from 'express';
import {normalizeTarget, registerShortLinkRoutes} from './short-links.mjs';

test('normalizes absolute web destinations and rejects unsafe addresses', () => {
  assert.equal(normalizeTarget(' https://BEISPIEL.de/pfad?utm_source=test#formular '), 'https://beispiel.de/pfad?utm_source=test#formular');
  assert.equal(normalizeTarget('http://example.com'), 'http://example.com/');
  for (const value of [
    null, {}, 'javascript:alert(1)', '//example.com', 'https:///example.com',
    'https://username:password@example.com', 'https://example.com/\r\nLocation:https://test.com',
    'https://example.com\\misleading', 'https://example.com/' + 'a'.repeat(4096),
  ]) assert.equal(normalizeTarget(value), null);
});

test('short links require ownership to manage and remain public until deleted', async t => {
  const app = express();
  app.use(express.json());
  const codes = new Set();
  const links = new Map();
  let initializations = 0;
  const pool = {async query(sql, args) {
    const [namespace,slug,owner,hostname,target]=args;
    const key=namespace+'/'+slug;
    if(sql.includes('JOIN xlpm_platform_subdomains'))return {rows:[]};
    if(sql.includes('WITH code AS')){
      if(codes.has(key))return {rows:[]};
      codes.add(key);
      const link={namespace,slug,hostname,clicks:'0',targetUrl:target,createdAt:'2026-11-28T00:00:00.000Z'};
      links.set(key,{owner,link});return {rows:[link]};
    }
    if(sql.includes('WHERE owner_id=$1 ORDER BY'))return {rows:[...links.values()].filter(row=>row.owner===namespace).map(row=>row.link)};
    if(sql.includes('DELETE FROM xlpm_links'))return {rowCount:Number(links.get(key)?.owner===owner&&links.delete(key))};
    if(sql.includes('target_url FROM xlpm_links')||sql.includes('SET clicks=clicks+1')){
      const row=links.get(key);
      if(!row)return {rows:[]};
      if(sql.includes('SET clicks='))row.link.clicks=String(Number(row.link.clicks)+1);
      return {rows:[{target_url:row.link.targetUrl}]};
    }
    throw Error('Unexpected database operation');
  }};
  registerShortLinkRoutes(app, {
    pool,
    requireUser(req, res, next) {
      const id = req.get('X-Test-User');
      if (!id) return res.sendStatus(401);
      req.user = {id};
      next();
    },
    async init() { initializations++; },
    wrap: handler => (req, res, next) => handler(req, res).catch(next),
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const request = (path, {user, method = 'GET', body} = {}) => fetch(origin + path, {
    method, redirect: 'manual',
    headers: {...(user ? {'X-Test-User': user} : {}), ...(body ? {'Content-Type': 'application/json'} : {})},
    body: body && JSON.stringify(body),
  });
  const api = '/api/short-links';
  const targetUrl = 'https://example.com/seite?utm_source=newsletter#form';
  const create = (body, user = 'owner') => request(api, {method: 'POST', user, body});
  const remove = user => request(api + '/kampagne', {method: 'DELETE', user, body: {}});

  assert.equal((await request(api)).status, 401);
  assert.equal((await create({targetUrl}, '')).status, 401);
  assert.equal((await create({targetUrl, slug: '-falsch'})).status, 400);
  assert.equal((await create({targetUrl: 'file:///C:/Windows'})).status, 400);
  const created = await create({targetUrl, slug: ' Kampagne '});
  assert.equal(created.status, 201);
  assert.equal(created.headers.get('cache-control'), 'no-store');
  assert.equal((await created.json()).link.slug, 'kampagne');
  assert.equal((await create({targetUrl, slug: 'kampagne'}, 'visitor')).status, 409);
  assert.match((await (await create({targetUrl})).json()).link.slug, /^[a-f0-9]{12}$/);

  assert.deepEqual(await (await request(api, {user: 'visitor'})).json(), {links: [],domains: []});
  const {links: owned} = await (await request(api, {user: 'owner'})).json();
  assert.equal(owned.length, 2);
  assert.equal((await remove('visitor')).status, 404);
  const redirect = await request('/s/kampagne?tracking=ignored');
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), targetUrl);
  assert.equal(redirect.headers.get('cache-control'), 'no-store');
  assert.equal(redirect.headers.get('referrer-policy'), 'no-referrer');
  assert.equal((await request('/s/kampagne', {method: 'HEAD'})).status, 302);
  assert.equal(initializations, 2);
  const updated=(await (await request(api,{user:'owner'})).json()).links.find(link=>link.slug==='kampagne');assert.equal(updated.clicks,'1');
  const numeric=(await (await create({targetUrl,mode:'numeric'})).json()).link.slug;assert.match(numeric,/^\d{8}$/);
  const custom=await create({targetUrl,mode:'custom',slug:'campaign/summer',utm:{source:'news',campaign:'spring'},hostname:'link.xlpm.de'});
  const link=(await custom.json()).link;assert.equal(link.hostname,'link.xlpm.de');assert.match(link.targetUrl,/utm_source=news&utm_campaign=spring/);
  assert.equal((await remove('owner')).status, 204);
  assert.equal((await request('/s/kampagne')).status, 404);
  assert.equal((await create({targetUrl, slug: 'kampagne'}, 'visitor')).status, 409);
});
