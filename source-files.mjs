import {projectManifest} from './project-manifest.mjs';
import {archiveWrapper} from './public/node-project.js';
import { inflateRawSync } from 'node:zlib';
import {isBlobId,MAX_UPLOAD} from './large-files.mjs';
import {validProjectPath} from './public/project-paths.js';

export const LIMITS = Object.freeze({ files:50, fileBytes:100000, imageBytes:1000000, totalBytes:1250000, archiveBytes:1000000 });
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', {fatal:true});
const fail = message => { throw new Error(message); };
const imageTypes={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp'};
export function imageMime(path){const ext=String(path).split('.').pop().toLowerCase();return imageTypes[ext]||null;}
export function validateImage(path,content){
 const mime=imageMime(path);if(!mime||typeof content!=='string')fail('Ungültiges Bildformat.');
 const prefix=`data:${mime};base64,`;if(!content.startsWith(prefix))fail('Bild und Dateityp stimmen nicht überein.');
 const payload=content.slice(prefix.length);if(payload.length>Math.ceil(LIMITS.imageBytes/3)*4||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(payload))fail('Ungültiges oder zu großes Bild.');
 const bytes=Buffer.from(payload,'base64');if(!bytes.length||bytes.length>LIMITS.imageBytes||bytes.toString('base64')!==payload)fail('Ungültiges oder zu großes Bild.');
 const ok=mime==='image/png'?bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):mime==='image/jpeg'?bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255:mime==='image/gif'?bytes.length>=6&&['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString('ascii')):bytes.length>=12&&bytes.subarray(0,4).toString('ascii')==='RIFF'&&bytes.subarray(8,12).toString('ascii')==='WEBP';
 if(!ok)fail('Bild und Dateityp stimmen nicht überein.');return bytes;
}
export function validatePath(path) {
  if(!validProjectPath(path))fail('Ungültiger Dateipfad.');
  return path;
}
export function validateFiles(files) {
  if (!Array.isArray(files) || files.length > LIMITS.files) fail('Maximal 50 Dateien erlaubt.');
  const seen=new Set(); let total=0;
  for (const f of files) {
    if (!f || typeof f !== 'object' || Array.isArray(f)) fail('Ungültige Datei.');
    validatePath(f.path); const key=f.path.toLowerCase();
    if (seen.has(key)) fail('Dateipfade müssen eindeutig sein.'); seen.add(key);
    if(f.blobId!=null){
      if(!isBlobId(f.blobId)||!Number.isInteger(f.size)||f.size<1||f.size>MAX_UPLOAD)fail('Ungültige Dateireferenz.');
      continue;
    }
    if (typeof f.content !== 'string' || f.content.includes('\0')) fail('Ungültiger Dateiinhalt.');
    const size=imageMime(f.path)?validateImage(f.path,f.content).length:encoder.encode(f.content).length;
    if (!imageMime(f.path)&&size>LIMITS.fileBytes) fail('Eine Textdatei ist größer als 100 KB.');
    total+=size; if (total>LIMITS.totalBytes) fail('Die Dateien überschreiten 1,25 MB.');
  }
  for (const key of seen) {
    const parts=key.split('/');
    for (let i=1;i<parts.length;i++) if (seen.has(parts.slice(0,i).join('/'))) fail('Eine Datei kann nicht gleichzeitig ein Ordner sein.');
  }
  projectManifest(files);
  return files.map(({path,content,blobId,size})=>blobId?{path,blobId,size}:{path,content});
}
let crcTable;
function crc32(buffer) {
  if (!crcTable) crcTable=Array.from({length:256},(_,i)=>{let n=i; for(let k=0;k<8;k++) n=(n&1)?0xedb88320^(n>>>1):n>>>1; return n>>>0;});
  let crc=0xffffffff; for (const b of buffer) crc=crcTable[(crc^b)&255]^(crc>>>8); return (crc^0xffffffff)>>>0;
}
function within(buf,off,len) { return Number.isSafeInteger(off)&&Number.isSafeInteger(len)&&off>=0&&len>=0&&off+len<=buf.length; }
export function importZip(base64) {
  if (typeof base64 !== 'string' || base64.length > Math.ceil(LIMITS.archiveBytes/3)*4+4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)) fail('Ungültiges oder zu großes ZIP.');
  const buf=Buffer.from(base64,'base64'); if(buf.length>LIMITS.archiveBytes || buf.length<22) fail('Ungültiges oder zu großes ZIP.');
  let end=-1; for(let i=buf.length-22;i>=Math.max(0,buf.length-65557);i--) { if(buf.readUInt32LE(i)===0x06054b50 && i+22+buf.readUInt16LE(i+20)===buf.length){end=i;break;} }
  if(end<0) fail('ZIP-Verzeichnis fehlt.');
  const count=buf.readUInt16LE(end+10), size=buf.readUInt32LE(end+12), offset=buf.readUInt32LE(end+16);
  if(buf.readUInt16LE(end+4)!==0 || buf.readUInt16LE(end+6)!==0 || buf.readUInt16LE(end+8)!==count || count>LIMITS.files*2 || count===0xffff || size===0xffffffff || offset===0xffffffff || !within(buf,offset,size) || offset+size!==end) fail('ZIP-Format wird nicht unterstützt.');
  let pos=offset,total=0; const files=[];
  for(let i=0;i<count;i++) {
    if(!within(buf,pos,46)||buf.readUInt32LE(pos)!==0x02014b50) fail('ZIP-Verzeichnis beschädigt.');
    const flags=buf.readUInt16LE(pos+8), method=buf.readUInt16LE(pos+10), crc=buf.readUInt32LE(pos+16), compressed=buf.readUInt32LE(pos+20), uncompressed=buf.readUInt32LE(pos+24), nameLen=buf.readUInt16LE(pos+28), extra=buf.readUInt16LE(pos+30), comment=buf.readUInt16LE(pos+32), local=buf.readUInt32LE(pos+42);
    if((flags&1)||(flags&0x40)||![0,8].includes(method)||!within(buf,pos+46,nameLen+extra+comment)) fail('Verschlüsseltes oder ungültiges ZIP wird nicht unterstützt.');
    let name; try{name=decoder.decode(buf.subarray(pos+46,pos+46+nameLen));}catch{fail('Dateiname ist kein UTF-8.');} pos+=46+nameLen+extra+comment;
    if(name.endsWith('/')) { validatePath(name.slice(0,-1)); continue; }
    validatePath(name); if(uncompressed>(imageMime(name)?LIMITS.imageBytes:LIMITS.fileBytes) || (total+=uncompressed)>LIMITS.totalBytes || files.length>=LIMITS.files) fail('ZIP überschreitet die Dateigrenzen.');
    if(!within(buf,local,30)||buf.readUInt32LE(local)!==0x04034b50) fail('ZIP-Datei beschädigt.');
    const localFlags=buf.readUInt16LE(local+6), localMethod=buf.readUInt16LE(local+8), nameN=buf.readUInt16LE(local+26), extraN=buf.readUInt16LE(local+28), dataStart=local+30+nameN+extraN;
    if(localFlags!==flags||localMethod!==method||!within(buf,local+30,nameN+extraN)||!within(buf,dataStart,compressed)||dataStart+compressed>offset) fail('ZIP-Datei beschädigt.');
    let localName; try{localName=decoder.decode(buf.subarray(local+30,local+30+nameN));}catch{fail('ZIP-Dateiname beschädigt.');} if(localName!==name) fail('ZIP-Dateiname stimmt nicht überein.');
    let bytes; try{bytes=method===0?buf.subarray(dataStart,dataStart+compressed):inflateRawSync(buf.subarray(dataStart,dataStart+compressed),{maxOutputLength:imageMime(name)?LIMITS.imageBytes:LIMITS.fileBytes});}catch{fail('ZIP-Datei konnte nicht entpackt werden.');}
    if(bytes.length!==uncompressed||crc32(bytes)!==crc) fail('ZIP-Prüfsumme ungültig.');
    let content;if(imageMime(name)){content=`data:${imageMime(name)};base64,${bytes.toString('base64')}`;validateImage(name,content)}else{try{content=decoder.decode(bytes);}catch{fail('Nur UTF-8-Textdateien und unterstützte Bildformate sind erlaubt.');}} files.push({path:name,content});
  }
  if(pos!==end) fail('ZIP-Verzeichnis beschädigt.');
  const wrapper=archiveWrapper(files.map(file=>file.path));
  if(wrapper) for(const file of files) file.path=file.path.slice(wrapper.length);
  return validateFiles(files);
}
