import {forwardProjectApi} from './project-api.mjs';
import {serveDocumentation} from './documentation.mjs';
import {readFileSync} from 'node:fs';
import http from 'node:http';
import {createHmac} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {once} from 'node:events';
import {resourceCsp} from './resource-policy.mjs';
import {brandHtml} from './branding.mjs';

const TYPES = Object.freeze({'.html':'text/html; charset=utf-8','.htm':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.txt':'text/plain; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp'});
function imageBytes(path,content){
 const mime=mediaType(path);if(!mime.startsWith('image/'))return null;
 const prefix=`data:${mime};base64,`;if(!content.startsWith(prefix))throw Error('Invalid image');
 const encoded=content.slice(prefix.length);if(encoded.length>1333336||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))throw Error('Invalid image');
 const b=Buffer.from(encoded,'base64');if(!b.length||b.length>1000000||b.toString('base64')!==encoded)throw Error('Invalid image');
 const ok=mime==='image/png'?b.length>=8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):mime==='image/jpeg'?b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255:mime==='image/gif'?b.length>=6&&['GIF87a','GIF89a'].includes(b.subarray(0,6).toString('ascii')):b.length>=12&&b.subarray(0,4).toString('ascii')==='RIFF'&&b.subarray(8,12).toString('ascii')==='WEBP';
 if(!ok)throw Error('Invalid image');return b;
}
export function canonicalHost(value) {
  if (typeof value !== 'string' || value.length > 253 || value !== value.toLowerCase() || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value)) return null;
  return value;
}
export function filePath(url) {
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) return null;
  const raw=url.split('?')[0];
  if (/%(?:2f|5c)/i.test(raw)) return null;
  let path; try {path=decodeURIComponent(raw.slice(1));} catch {return null;}
  if (!path || path.endsWith('/')) path+='index.html';
  if (path.length>180 || path.includes('\\') || /[\x00-\x1f\x7f:%]/.test(path)) return null;
  const parts=path.split('/');
  if(parts.length>12 || parts.some(p=>!p || p==='.' || p==='..' || p.startsWith('.') || /[. ]$/.test(p))) return null;
  return path;
}
function mediaType(path) {
  const i=path.lastIndexOf('.');
  return TYPES[i<0?'':path.slice(i).toLowerCase()] || 'text/plain; charset=utf-8';
}
const headers = Object.freeze({
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'strict-origin-when-cross-origin',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=()',
  'Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; worker-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'Cache-Control':'no-store'
});
const missingPage=readFileSync(new URL('./missing.html',import.meta.url));
function missing(req,res,host){
  if(!host?.endsWith('.xlpm.de')||!req.headers.accept?.includes('text/html'))return fail(res,404,'Not found');
  res.writeHead(404,{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none';style-src 'unsafe-inline';img-src data:;base-uri 'none';frame-ancestors 'none';form-action 'none'"});
  return res.end(req.method==='HEAD'?undefined:missingPage);
}
function fail(res,code,message){res.writeHead(code,{...headers,'Content-Type':'text/plain; charset=utf-8'});res.end(message);}
const binaryTypes={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.avif':'image/avif','.mp4':'video/mp4','.webm':'video/webm','.mp3':'audio/mpeg','.ogg':'audio/ogg','.woff':'font/woff','.woff2':'font/woff2'};
async function sendBlob(req,res,data,requestPart){
  const size=data.size, partBytes=data.partBytes;
  if(!Number.isInteger(size)||size<1||size>500000000||partBytes!==1000000||typeof data.releaseId!=='string')return fail(res,502,'Service unavailable');
  const ext=data.resolvedPath.match(/\.[a-z0-9]+$/i)?.[0].toLowerCase();
  const type=binaryTypes[ext]||TYPES[ext];
  const branding=brandHtml(data.resolvedPath,'');
  const policy=resourceCsp(data.resourceOrigins);
  let start=0,end=size-1,status=200;
  if(req.headers.range&&!branding){
    const match=/^bytes=(\d{0,12})-(\d{0,12})$/.exec(req.headers.range);
    if(match&&(match[1]||match[2])){
      start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]));
      end=match[1]&&match[2]?Math.min(end,Number(match[2])):end;
    }else start=size;
    if(start>=size||start>end){res.writeHead(416,{...headers,'Content-Range':`bytes */${size}`});return res.end();}
    status=206;
  }
  res.writeHead(status,{...headers,'Content-Type':type||'application/octet-stream','Content-Security-Policy':policy,'Accept-Ranges':branding?'none':'bytes','Content-Length':end-start+1+Buffer.byteLength(branding),
    ...(type?{}:{'Content-Disposition':'attachment'}),
    ...(status===206?{'Content-Range':`bytes ${start}-${end}/${size}`}:{})});
  if(req.method==='HEAD')return res.end();
  const last=Math.floor(end/partBytes);
  async function readPart(index){
    const expected=Math.min(partBytes,size-index*partBytes);
    for(let attempt=0;attempt<3;attempt++){
      try{
        const chunk=await requestPart(index,data.releaseId);
        if(chunk.length===expected)return chunk;
      }catch(error){if(attempt===2)throw error;}
    }
    throw Error('Incomplete file part');
  }
  for(let offset=Math.floor(start/partBytes);offset<=last;offset+=4){
    if(res.destroyed)return;
    const chunks=await Promise.all(Array.from({length:Math.min(4,last-offset+1)},(_,position)=>readPart(offset+position)));
    for(const [position,chunk] of chunks.entries()){
      const i=offset+position;
      const from=Math.max(0,start-i*partBytes),until=Math.min(chunk.length,end-i*partBytes+1);
      if(!res.write(chunk.subarray(from,until)))await once(res,'drain',{signal:AbortSignal.timeout(10000)});
    }
  }
  res.end(branding);
}
const shortHost=/^(?:l|link)\.(?:[a-z0-9]+(?:-[a-z0-9]+)*\.)?xlpm\.de$/;
export function createHandler({origin, secret, fetcher=fetch, now=()=>Date.now()}) {
  let base; try {base=new URL(origin);} catch {throw new Error('DELIVERY_API_ORIGIN must be an HTTPS origin');}
  if(base.protocol!=='https:' || base.username || base.password || base.pathname!=='/' || base.search || base.hash || typeof secret!=='string' || secret.length<32) throw new Error('Invalid delivery service configuration');
  async function serveShortlink(req,res,host){
    if(!['GET','HEAD'].includes(req.method))return fail(res,405,'Method not allowed');
    if(req.method==='HEAD'&&req.url==='/.well-known/xlpm-short-ready'){
      res.writeHead(204,{...headers,'X-XLPM-Shortlink':'ready'});
      return res.end();
    }
    const raw=req.url.split('?')[0];
    if(!/^\/[a-z0-9]+(?:[a-z0-9/-]*[a-z0-9])?$/.test(raw)||raw.length>121)return missing(req,res,host);
    const slug=raw.slice(1);
    const endpoint=new URL('/internal/short-link',base);
    endpoint.searchParams.set('host',host);endpoint.searchParams.set('slug',slug);
    endpoint.searchParams.set('click',req.method==='GET'&&req.headers.dnt!=='1'&&req.headers['sec-gpc']!=='1'?'1':'0');
    const timestamp=String(Math.floor(now()/1000));
    const signature=createHmac('sha256',secret).update([timestamp,'shortlink',host,slug].join('\n')).digest('hex');
    try{
      const response=await fetcher(endpoint,{headers:{'X-Delivery-Timestamp':timestamp,'X-Delivery-Signature':signature},redirect:'error',signal:AbortSignal.timeout(5000)});
      if(response.status===404)return missing(req,res,host);
      if(!response.ok)return fail(res,502,'Service unavailable');
      const data=await response.json(),target=new URL(data.target);
      if(!['https:','http:'].includes(target.protocol)||target.username||target.password)return fail(res,502,'Service unavailable');
      res.writeHead(302,{...headers,Location:target.href,'Referrer-Policy':'no-referrer'});return res.end();
    }catch{return fail(res,502,'Service unavailable');}
  }
  return async (req,res)=>{
    const host=canonicalHost(req.headers.host);
    if(host==='api.xlpm.de')return forwardProjectApi(req,res,base,fetcher);
    if(host==='docs.xlpm.de')return serveDocumentation(req,res,fetcher);
    if(host==='llms.xlpm.de'){
      if(req.url==='/'&&['GET','HEAD'].includes(req.method)){
        res.writeHead(302,{Location:'https://www.xlpm.de/documentation/automatisierung'});
        return res.end();
      }
      return forwardProjectApi(req,res,base,fetcher,{mcpOnly:true});
    }
    if(host&&shortHost.test(host))return serveShortlink(req,res,host);
    if(req.method!=='GET' && req.method!=='HEAD') return fail(res,405,'Method not allowed');
    const path=filePath(req.url);
    if(host?.endsWith('.xlpm.de')&&req.method==='HEAD'&&req.url==='/.well-known/xlpm-ready'){
      res.writeHead(204,{...headers,'X-XLPM-Delivery':'ready'});
      return res.end();
    }
    if(!host || !path || /\.(?:py|pyw|ts|tsx)$/i.test(path)) return missing(req,res,host);
    const endpoint=new URL('/internal/delivery',base); endpoint.searchParams.set('host',host); endpoint.searchParams.set('path',path);
    const countView=req.method==='GET' && req.headers.dnt!=='1' && req.headers['sec-gpc']!=='1';
    if(countView){
      const query=new URLSearchParams(req.url.split('?').slice(1).join('?'));
      for(const key of ['utm_source','utm_medium','utm_campaign']){
        const value=query.get(key);
        if(value && /^[a-z0-9][a-z0-9_.-]{0,39}$/i.test(value))endpoint.searchParams.set(key,value.toLowerCase());
      }
    }
    const get=url=>{
      const timestamp=String(Math.floor(now()/1000));
      const signature=createHmac('sha256',secret).update(`${timestamp}\n${host}\n${path}`).digest('hex');
      return fetcher(url,{method:'GET',headers:{...(countView&&!url.searchParams.has('part')?{'X-Project-View':'1'}:{}),'X-Delivery-Timestamp':timestamp,'X-Delivery-Signature':signature},redirect:'error',signal:AbortSignal.timeout(5000)});
    };
    try {
      const r=await get(endpoint);
      if(r.status===404) return missing(req,res,host);
      if(!r.ok) return fail(res,502,'Service unavailable');
      const data=await r.json();
      // A directory URL without a trailing slash breaks relative assets.
      // Accept only the exact canonical local redirect, never arbitrary URLs.
      if(data?.redirectPath!==undefined) {
        if(path==='index.html' || path.endsWith('/index.html') || data.redirectPath!==`/${path}/`) return fail(res,502,'Service unavailable');
        const queryAt=req.url.indexOf('?'),query=queryAt<0?'':req.url.slice(queryAt);
        if(/[\x00-\x20\x7f]/.test(query)) return fail(res,400,'Bad request');
        const safePath=data.redirectPath.split('/').map(encodeURIComponent).join('/');
        res.writeHead(308,{...headers,Location:safePath+query});return res.end();
      }
      if(!data || typeof data.releaseId!=='string') return fail(res,502,'Service unavailable');
      // New upstreams provide the actual file inside the project. Older
      // upstreams omit this field and retain the original request path.
      const resolvedPath=data.resolvedPath===undefined?path:data.resolvedPath;
      if(typeof resolvedPath!=='string' || filePath('/'+resolvedPath)!==resolvedPath || /\.(?:py|pyw|ts|tsx)$/i.test(resolvedPath)) return fail(res,502,'Service unavailable');
      if(data.blobId){
        return await sendBlob(req,res,{...data,resolvedPath},async(part,version)=>{
          const partUrl=new URL(endpoint);
          partUrl.searchParams.set('part',String(part));partUrl.searchParams.set('version',version);
          const response=await get(partUrl);
          if(!response.ok)throw Error('File part unavailable');
          return Buffer.from(await response.arrayBuffer());
        });
      }
      if(typeof data.content!=='string'||Buffer.byteLength(data.content,'utf8')>1333360)return fail(res,502,'Service unavailable');
      const binary=imageBytes(resolvedPath,data.content);if(!binary&&Buffer.byteLength(data.content,'utf8')>100000)return fail(res,502,'Service unavailable');
      const policy=resourceCsp(data.resourceOrigins);
      res.writeHead(200,{...headers,'Content-Security-Policy':policy,'Content-Type':mediaType(resolvedPath)}); res.end(req.method==='HEAD'?undefined:binary||brandHtml(resolvedPath,data.content));
    } catch(error){if(res.headersSent){console.error('Delivery stream interrupted:',error?.message);return res.destroy();}return fail(res,502,'Service unavailable');}
  };
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const handler=createHandler({origin:process.env.DELIVERY_API_ORIGIN,secret:process.env.DELIVERY_SECRET});
  http.createServer(handler).listen(Number(process.env.PORT||8080),'0.0.0.0',()=>console.log('Delivery service started'));
}
