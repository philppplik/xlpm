import test from 'node:test';
import assert from 'node:assert/strict';
import {legalPageDraft,legalPageReadiness} from './public/legal-pages.js';

test('recognizes common legal page filenames only inside the public directory of a Node project',()=>{
  const files=['package.json','impressum.html','public/privacy.html','public/index.html'].map(path=>({path}));
  const [imprint,privacy]=legalPageReadiness(files);
  assert.equal(imprint.path,null);
  assert.equal(imprint.draftPath,'public/impressum/index.html');
  assert.equal(privacy.path,'public/privacy.html');
});

test('keeps manually supplied public text inert and preserves paragraph breaks',()=>{
  const html=legalPageDraft('datenschutz','A < B & C\nMail\n\nZweiter Absatz');
  assert.match(html,/<p>A &lt; B &amp; C<br>Mail<\/p>\n<p>Zweiter Absatz<\/p>/);
  assert.throws(()=>legalPageDraft('impressum','  '));
  assert.throws(()=>legalPageDraft('unknown','Hello'));
});
