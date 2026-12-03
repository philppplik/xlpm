import dns from 'node:dns/promises';
import {createDohResolver} from './doh-resolver.mjs';

// Opt in explicitly where the runtime's native resolver is unavailable.
// This sends queried domain names to Cloudflare's public DNS resolver.
const defaultResolver = process.env.XLPM_DNS_RESOLVER === 'doh' ? createDohResolver() : dns;

const denied = ['wasmer.app','wasmer.io','localhost','local','internal','test','invalid','example'];
// System, future product and trust namespaces must never be handed to tenants.
const reservedXLPM = new Set(['www','app','api','admin','mail','ftp','smtp','imap','pop','pop3','webmail','support','help','status','dashboard','auth','login','accounts','static','assets','cdn','delivery','staging','ns1','ns2','dns','media','files','edge','health','metrics','root','sys','sso','oauth','l','link','links','go','s','short','trk','track','pixel','llms','ai','mcp','docs','blog','dev','sandbox','beta','security','abuse','legal','privacy','datenschutz','impressum','billing','checkout','pay','stripe','paypal','verify']);
export function normalizeHostname(value) {
  if (typeof value !== 'string' || value.length > 253 || value !== value.trim() || value !== value.toLowerCase() || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(value)) throw Error('Bitte einen gültigen Domainnamen in Kleinbuchstaben eingeben.');
  if (value==='xlpm.de') throw Error('Diese Domain kann nicht verbunden werden.');
  if (value.endsWith('.xlpm.de')) {
    const labels=value.slice(0,-'.xlpm.de'.length).split('.');
    if (labels.length!==1 || labels[0].length<3 || labels[0].startsWith('xn--') || reservedXLPM.has(labels[0])) throw Error('Diese Domain kann nicht verbunden werden.');
  }
  if (denied.some(x=>value===x || value.endsWith('.'+x))) throw Error('Diese Domain kann nicht verbunden werden.');
  return value;
}
export async function checkOwnership(hostname, challenge, resolver=defaultResolver) {
  normalizeHostname(hostname);
  if (!/^xlpm-verification=[a-f0-9]{64}$/.test(challenge)) throw Error('Ungültige Domainprüfung.');
  try { const records=await resolver.resolveTxt('_xlpm-challenge.'+hostname); return records.some(parts=>parts.join('')===challenge); } catch (error) { return ['ENOTFOUND','ENODATA','ENONAME'].includes(error?.code) ? false : null; }
}
export async function checkCname(hostname, expected, resolver=defaultResolver) {
  normalizeHostname(hostname);
  if (typeof expected!=='string'|| !/^[a-z0-9.-]+\.?$/i.test(expected)) return false;
  try {const results=await resolver.resolveCname(hostname);return results.some(x=>x.replace(/\.$/,'').toLowerCase()===expected.replace(/\.$/,'').toLowerCase());} catch (error) {return ['ENOTFOUND','ENODATA','ENONAME'].includes(error?.code) ? false : null;}
}
async function graphql(query,variables,{token,fetcher=fetch}) {
  if(typeof token!=='string'||!token) throw Error('Domain-Service ist nicht konfiguriert.');
  const r=await fetcher('https://registry.wasmer.io/graphql',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({query,variables}),redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!r.ok) throw Error('Wasmer-Domainservice ist momentan nicht erreichbar.');
  const data=await r.json();if(data.errors || !data.data) throw Error('Wasmer konnte die Domain nicht bearbeiten.');return data.data;
}
const fields='id hostname state redirectsTo { id } app { id } expectedDnsRecords { recordType host value }';
function ensureAlias(alias,host,appId) {
  if(!alias || alias.hostname!==host || alias.app?.id!==appId || alias.redirectsTo!==null || !/^daa_[A-Za-z0-9]+$/.test(alias.id)) throw Error('Wasmer-Domainzuordnung konnte nicht bestätigt werden.');
  return alias;
}
function providerHostname(host,shortLink){
  if(!shortLink)return normalizeHostname(host);
  if(host==='l.xlpm.de'||host==='link.xlpm.de')return host;
  const parent=/^(?:l|link)\.([a-z0-9-]+\.xlpm\.de)$/.exec(host)?.[1];
  if(!parent)throw Error('Ungültige Kurzlink-Adresse.');
  normalizeHostname(parent);return host;
}
export async function createAlias({host,appId,token,fetcher,shortLink=false}) {
  providerHostname(host,shortLink); if(!/^da_[A-Za-z0-9]+$/.test(appId||'')) throw Error('Domain-Service ist nicht konfiguriert.');
  const d=await graphql(`mutation($input:UpsertAppDomainInput!){upsertAppDomain(input:$input){success domains{${fields}}}}`,{input:{appId,name:host,isDefault:false,wait:false,replaceDnsRecords:false}},{token,fetcher});
  if(!d.upsertAppDomain?.success) throw Error('Wasmer konnte die Domain nicht anlegen.');
  return ensureAlias(d.upsertAppDomain.domains?.find(x=>x.hostname===host),host,appId);
}
export async function deleteAlias({id,token,fetcher}){
  if(!/^daa_[A-Za-z0-9]+$/.test(id||''))throw Error('Ungültige Wasmer-Domain.');
  const result=await graphql('mutation($input:DeleteAppDomainInput!){deleteAppDomain(input:$input){success}}',{input:{id}},{token,fetcher});
  if(result.deleteAppDomain?.success!==true)throw Error('Wasmer konnte die Domain nicht trennen.');
}
export async function refreshAlias({host,aliasId,appId,token,fetcher,shortLink=false}) {
  providerHostname(host,shortLink);if(!/^daa_[A-Za-z0-9]+$/.test(aliasId||'')||!/^da_[A-Za-z0-9]+$/.test(appId||'')) throw Error('Domain-Service ist nicht konfiguriert.');
  await graphql('mutation($input:VerifyAppDomainInput!){verifyAppDomain(input:$input){verified}}',{input:{domainId:aliasId,kind:'DEEP'}},{token,fetcher});
  // Wasmer currently returns null for node(AppAlias id); enumerate the
  // delivery app's domains instead and bind both the app and alias IDs.
  let after=null;
  for(let page=0;page<100;page++) {
    const d=await graphql(`query($after:String){getDeployApp(name:"xlpm-delivery-staging",owner:"philipp_l_paulik"){id domains(first:100,after:$after){edges{node{${fields}}} pageInfo{hasNextPage endCursor}}}}`,{after},{token,fetcher});
    const app=d.getDeployApp, connection=app?.domains;
    if(app?.id!==appId || !Array.isArray(connection?.edges)) throw Error('Wasmer-Domainzuordnung konnte nicht bestätigt werden.');
    const found=connection.edges.map(edge=>edge.node).find(item=>item?.id===aliasId);
    if(found) return ensureAlias(found,host,appId);
    if(!connection.pageInfo?.hasNextPage) break;
    if(!connection.pageInfo.endCursor || connection.pageInfo.endCursor===after) break;
    after=connection.pageInfo.endCursor;
  }
  throw Error('Wasmer-Domainzuordnung konnte nicht bestätigt werden.');
}
export function expectedCname(records,hostname) {
  if(!Array.isArray(records)) return null;
  const record=records.find(r=>r.recordType?.toUpperCase()==='CNAME' && typeof r.value==='string' && ((r.host||'').replace(/\.$/,'').toLowerCase()===hostname || r.host==='@'));
  return record?.value || null;
}
