// Cloudflare's documented DNS-over-HTTPS JSON endpoint; no caller-controlled URL.
// API: https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/dns-json/
const ENDPOINT='https://cloudflare-dns.com/dns-query';
const MAX_BYTES=65536;
const error = code => Object.assign(new Error('DNS lookup failed'), {code});
const normalized = value => typeof value==='string' ? value.replace(/\.$/,'').toLowerCase() : '';
const valid = value => typeof value==='string' && value.length<=253 && /^(?:_?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}\.?$/i.test(value);

// TXT responses use DNS master-file notation: quoted character strings,
// optionally split into segments, with backslash or decimal escapes.
export function parseTxt(data) {
  if(typeof data!=='string'||data.length>4096) throw error('EAI_AGAIN');
  let i=0, out='', count=0;
  while(i<data.length) {
    while(data[i]===' ') i++;
    if(i===data.length) break;
    if(data[i++]!=='"') throw error('EAI_AGAIN');
    let closed=false;
    while(i<data.length) {
      const c=data[i++];
      if(c==='"'){closed=true;break;}
      if(c==='\\') {
        if(i>=data.length) throw error('EAI_AGAIN');
        if(/^\d{3}/.test(data.slice(i,i+3))) {
          const n=Number(data.slice(i,i+3)); if(n>255) throw error('EAI_AGAIN');
          out+=String.fromCharCode(n); i+=3;
        } else out+=data[i++];
      } else out+=c;
    }
    if(!closed) throw error('EAI_AGAIN');
    count++;
    if(i<data.length && data[i]!==' ') throw error('EAI_AGAIN');
  }
  if(!count) throw error('EAI_AGAIN');
  return out;
}

export function createDohResolver({fetcher=fetch}={}) {
  async function query(name, type) {
    if(!valid(name) || ![5,16].includes(type)) throw error('EINVAL');
    const url=new URL(ENDPOINT);url.searchParams.set('name',name);url.searchParams.set('type',String(type));
    let response, payload;
    try {
      response=await fetcher(url,{method:'GET',headers:{accept:'application/dns-json'},redirect:'error',signal:AbortSignal.timeout(4000)});
      if(!response.ok || Number(response.headers?.get('content-length')||0)>MAX_BYTES) throw error('EAI_AGAIN');
      const raw=await response.text(); if(raw.length>MAX_BYTES) throw error('EAI_AGAIN');
      payload=JSON.parse(raw);
    } catch { throw error('EAI_AGAIN'); }
    if(!payload || payload.TC===true || !Number.isInteger(payload.Status)) throw error('EAI_AGAIN');
    if(!Array.isArray(payload.Question) || payload.Question.length!==1 || normalized(payload.Question[0].name)!==normalized(name) || payload.Question[0].type!==type) throw error('EAI_AGAIN');
    if(payload.Status===3) throw error('ENOTFOUND');
    if(payload.Status!==0) throw error('EAI_AGAIN');
    if(payload.Answer!==undefined && !Array.isArray(payload.Answer)) throw error('EAI_AGAIN');
    const answers=payload.Answer||[]; if(answers.length>100) throw error('EAI_AGAIN');
    let owner=normalized(name); const visited=new Set();
    for(let depth=0;depth<8;depth++) {
      if(visited.has(owner)) throw error('EAI_AGAIN'); visited.add(owner);
      const matches=answers.filter(x=>x && normalized(x.name)===owner && x.type===type);
      if(matches.length) {
        if(matches.some(x=>typeof x.data!=='string')) throw error('EAI_AGAIN');
        return type===16 ? matches.map(x=>[parseTxt(x.data)]) : matches.map(x=>{if(!valid(x.data))throw error('EAI_AGAIN');return normalized(x.data);});
      }
      if(type===5) break;
      const links=answers.filter(x=>x && normalized(x.name)===owner && x.type===5);
      if(!links.length) break;
      if(links.length!==1 || !valid(links[0].data)) throw error('EAI_AGAIN');
      owner=normalized(links[0].data);
    }
    throw error('ENODATA');
  }
  return {resolveTxt:name=>query(name,16),resolveCname:name=>query(name,5)};
}
