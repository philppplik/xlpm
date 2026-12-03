import test from 'node:test';
import assert from 'node:assert/strict';
import {archiveWrapper, inspectNodeProject, publicationSources} from './public/node-project.js';

const files = (...paths) => paths.map(path => ({path, content:''}));

test('static projection preserves source tree and excludes backend files and private assets', () => {
  const input = files('package.json', '.env', 'server/api.js', 'public/index.html', 'public/.env.local',
    'public/server/api.js', 'public/package-lock.json', 'public/node_modules/mod.js', 'public/vite.config.js');
  input[0].content = JSON.stringify({scripts:{start:'node server/api.js'},dependencies:{express:'4'}});
  input.push({path:'public/media/logo.webp',blobId:'blob',size:123});
  const original = structuredClone(input);
  const status = inspectNodeProject(input);
  assert.equal(status.kind,'node');
  assert.equal(status.startScript,true);
  assert.equal(status.dependencyCount,1);
  assert.equal(status.runtimeAvailable,false);
  assert.deepEqual(publicationSources(input),[{path:'index.html',content:''},{path:'media/logo.webp',blobId:'blob',size:123}]);
  assert.deepEqual(input,original);
});

test('server-only projects with a root index cannot accidentally publish their root', () => {
  assert.throws(()=>publicationSources(files('server/app.js','index.html')), /public\/index.html/);
  assert.equal(inspectNodeProject([{path:'package.json',content:'{'}]).manifestStatus,'invalid');
});

test('preserves static projects and supports public directory sites', () => {
  assert.deepEqual(publicationSources(files('index.html','app.js')),files('index.html','app.js'));
  assert.deepEqual(publicationSources(files('public/index.html','README.md')),files('index.html'));
});

test('unwraps precisely one full-stack project folder, preserving public and server directories', () => {
  assert.equal(archiveWrapper(['demo/.env','demo/server/app.js','demo/package.json','demo/public/index.html']),'demo/');
  assert.equal(archiveWrapper(['public/index.html']),'');
  assert.equal(archiveWrapper(['server/package.json']),'');
  assert.equal(archiveWrapper(['demo/package.json','other/.env']),'');
});
