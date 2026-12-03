import test from 'node:test';
import assert from 'node:assert/strict';
import {validateResourceOrigins, resourceCsp} from './resource-policy.mjs';

test('default policy stays restricted', () => {
  const csp = resourceCsp();
  assert.match(csp, /connect-src 'self' https:\/\/api\.xlpm\.de;/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /worker-src 'none'/);
  assert.doesNotMatch(csp.replace('https://api.xlpm.de',''), /https:/);
});
test('adds only the explicit HTTPS origins to each directive', () => {
  const csp = resourceCsp({connect:['https://api.example.com'],img:['https://images.example.com'],script:['https://scripts.example.com']});
  assert.match(csp, /connect-src 'self' https:\/\/api\.example\.com https:\/\/api\.xlpm\.de;/);
  assert.match(csp, /img-src 'self' data: https:\/\/images\.example\.com;/);
  assert.match(csp, /script-src 'self' 'unsafe-inline' https:\/\/scripts\.example\.com;/);
  assert.doesNotMatch(csp, /connect-src[^;]*images\.example/);
});
test('rejects invalid, broad, injected and private-address sources', () => {
  for (const value of ['*', 'https:', 'http://api.example.com', 'https://*.example.com', 'https://localhost', 'https://api.local', 'https://127.0.0.1', 'https://[::1]', 'https://user:pass@example.com', 'https://example.com/path', 'https://example.com?x=1', 'https://example.com#x', 'https://example.com:444', 'https://example.com;script-src *', 'https://example.com\n', 'https://EXAMPLE.com']) {
    assert.throws(() => validateResourceOrigins({connect:[value]}), value);
  }
  assert.throws(() => validateResourceOrigins({bogus:[]}));
  assert.throws(() => validateResourceOrigins({connect:['https://a.example','https://a.example']}));
  assert.throws(() => validateResourceOrigins({connect:Array.from({length:11},(_,i)=>`https://a${i}.example`)}));
});
