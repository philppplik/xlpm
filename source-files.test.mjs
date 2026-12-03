import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateRawSync} from 'node:zlib';
import {validateFiles,validatePath,importZip} from './source-files.mjs';
function crc32(b){let c=0xffffffff;for(const v of b){c^=v;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;}return(c^0xffffffff)>>>0;}
function makeZip(name,content){const n=Buffer.from(name),b=Buffer.from(content),d=deflateRawSync(b),l=Buffer.alloc(30),c=Buffer.alloc(46),e=Buffer.alloc(22);l.writeUInt32LE(0x04034b50,0);l.writeUInt16LE(8,8);l.writeUInt32LE(crc32(b),14);l.writeUInt32LE(d.length,18);l.writeUInt32LE(b.length,22);l.writeUInt16LE(n.length,26);c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(8,10);c.writeUInt32LE(crc32(b),16);c.writeUInt32LE(d.length,20);c.writeUInt32LE(b.length,24);c.writeUInt16LE(n.length,28);const offset=l.length+n.length+d.length;e.writeUInt32LE(0x06054b50,0);e.writeUInt16LE(1,8);e.writeUInt16LE(1,10);e.writeUInt32LE(c.length+n.length,12);e.writeUInt32LE(offset,16);return Buffer.concat([l,n,d,c,n,e]).toString('base64');}
function makeMultiZip(entries){const locals=[],centrals=[];let offset=0;for(const [name,content] of entries){const n=Buffer.from(name),b=Buffer.from(content),d=deflateRawSync(b),l=Buffer.alloc(30),c=Buffer.alloc(46);l.writeUInt32LE(0x04034b50);l.writeUInt16LE(8,8);l.writeUInt32LE(crc32(b),14);l.writeUInt32LE(d.length,18);l.writeUInt32LE(b.length,22);l.writeUInt16LE(n.length,26);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(8,10);c.writeUInt32LE(crc32(b),16);c.writeUInt32LE(d.length,20);c.writeUInt32LE(b.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);locals.push(l,n,d);centrals.push(c,n);offset+=l.length+n.length+d.length}const central=Buffer.concat(centrals),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(central.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...locals,central,end]).toString('base64')}
test('accepts bounded UTF-8 source files',()=>assert.deepEqual(validateFiles([{path:'src/index.js',content:'Grüße'}]),[{path:'src/index.js',content:'Grüße'}]));
test('accepts project dotfiles and rejects traversal, repository metadata, Windows paths and duplicates',()=>{
 for(const path of ['.env.local','.github/workflows/ci.yml','Dockerfile','infra/compose.yaml'])assert.equal(validatePath(path),path);
 for(const path of ['../x','/x','foo/../x','nested/.git/config','foo\\bar','x:ads','a/%2e%2e/x'])assert.throws(()=>validatePath(path));
 assert.throws(()=>validateFiles([{path:'A.html',content:''},{path:'a.html',content:''}]));
});
test('rejects oversized and NUL binary content',()=>{assert.throws(()=>validateFiles([{path:'a.txt',content:'a'.repeat(100001)}]));assert.throws(()=>validateFiles([{path:'a.txt',content:'a\0'}]));});
test('rejects a file being used as a directory, independent of case and order',()=>{
  for (const files of [
    [{path:'src',content:''},{path:'src/index.js',content:''}],
    [{path:'SRC/index.js',content:''},{path:'src',content:''}],
    [{path:'a/b',content:''},{path:'a/b/c.txt',content:''}],
  ]) assert.throws(()=>validateFiles(files),/gleichzeitig ein Ordner/);
  assert.equal(validateFiles([{path:'src-a',content:''},{path:'src/index.js',content:''}]).length,2);
});
test('imports valid deflated ZIP',()=>assert.deepEqual(importZip(makeZip('index.html','<h1>Hallo</h1>')),[{path:'index.html',content:'<h1>Hallo</h1>'}]));
test('unwraps a single project folder containing index.html',()=>assert.deepEqual(importZip(makeZip('Meine Seite/index.html','Hallo')),[{path:'index.html',content:'Hallo'}]));
test('preserves paths without a root index.html',()=>assert.deepEqual(importZip(makeZip('src/app.ts','const x=1')),[{path:'src/app.ts',content:'const x=1'}]));
test('unwraps the project root while keeping nested directories',()=>assert.deepEqual(importZip(makeMultiZip([['Mein Projekt/index.html','<img src="assets/a.txt">'],['Mein Projekt/assets/a.txt','data'],['Mein Projekt/js/main.ts','code']])),[{path:'index.html',content:'<img src="assets/a.txt">'},{path:'assets/a.txt',content:'data'},{path:'js/main.ts',content:'code'}]));
test('does not unwrap a ZIP with multiple top-level directories',()=>assert.deepEqual(importZip(makeMultiZip([['one/index.html','a'],['two/file.txt','b']])),[{path:'one/index.html',content:'a'},{path:'two/file.txt',content:'b'}]));
test('rejects traversal ZIP and tampered checksum',()=>{assert.throws(()=>importZip(makeZip('../bad','x')));const raw=Buffer.from(makeZip('a.txt','x'),'base64');raw[14]^=1;raw[raw.indexOf(Buffer.from([0x50,0x4b,0x01,0x02]))+16]^=1;assert.throws(()=>importZip(raw.toString('base64')));});
test('images round-trip through ZIP and reject MIME or signature spoofing',()=>{
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR6QAAAAASUVORK5CYII=','base64');
 const expected={path:'assets/a.png',content:'data:image/png;base64,'+png.toString('base64')};
 assert.deepEqual(importZip(makeZip(expected.path,png)),[expected]);assert.deepEqual(validateFiles([expected]),[expected]);
 assert.throws(()=>validateFiles([{path:'a.png',content:'data:image/png;base64,'+Buffer.from('<script>').toString('base64')}]));
 assert.throws(()=>validateFiles([{path:'a.jpg',content:expected.content}]));
 assert.deepEqual(validateFiles([{path:'app.ts',content:'const x: number = 1'},{path:'main.py',content:'print("ok")'}]).length,2);
});
