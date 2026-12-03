import {planNetcupSubdomain} from './netcup-subdomain-plan.mjs';

// Experimental and intentionally not registered with the app. Netcup's
// published legacy API offers no conditional zone update: callers MUST
// serialize all xlpm writers and still cannot exclude independent CCP writes.
// The caller supplies the exact CNAME target already verified from a Wasmer
// alias; this module cannot prove TLS readiness or ownership by itself.
const ENDPOINT='https://ccp.netcup.net/run/webservice/servers/endpoint.php?JSON';
export async function createLegacyCname({customerNumber,apiKey,apiPassword,label,target,withZoneLock,enabled=false,fetcher=fetch}) {
  if(enabled!==true || typeof withZoneLock!=='function') throw Error('Netcup-Schreibzugriff ist nicht freigeschaltet.');
  if(![customerNumber,apiKey,apiPassword].every(x=>typeof x==='string'&&x.length>0&&x.length<=512)) throw Error('Netcup Legacy-Zugang ist unvollständig.');
  planNetcupSubdomain({label,target,records:[]});
  async function call(action,param){
    try {
      const response=await fetcher(ENDPOINT,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,param}),redirect:'error',signal:AbortSignal.timeout(10000)});
      if(!response.ok || Number(response.headers?.get('content-length')||0)>1048576) throw Error();
      const text=await response.text();if(text.length>1048576)throw Error();
      const body=JSON.parse(text);if(body?.status!=='success')throw Error();
      return body.responsedata&&typeof body.responsedata==='object'?body.responsedata:{};
    }catch {throw Error('Netcup-Anfrage fehlgeschlagen; Zustand erneut prüfen.');}
  }
  return withZoneLock(async()=>{
    const login=await call('login',{customernumber:customerNumber,apikey:apiKey,apipassword:apiPassword});
    const session=login.apisessionid;if(typeof session!=='string'||!session||session.length>512)throw Error('Netcup-Anmeldung fehlgeschlagen.');
    const auth={customernumber:customerNumber,apikey:apiKey,apisessionid:session};
    async function read(){
      const result=await call('infoDnsRecords',{...auth,domainname:'xlpm.de'});
      if(!Array.isArray(result.dnsrecords)||result.dnsrecords.length>10000)throw Error('Netcup-Zone ungültig.');
      return result.dnsrecords.map(r=>{
        if(!r||typeof r.hostname!=='string'||typeof r.type!=='string'||typeof r.destination!=='string')throw Error('Netcup-Zone ungültig.');
        return {host:r.hostname,type:r.type,value:r.destination};
      });
    }
    try {
      const first=planNetcupSubdomain({label,target,records:await read()});
      if(first.status!=='add')return first;
      // Re-read immediately before any write; any colliding record means stop.
      const latest=planNetcupSubdomain({label,target,records:await read()});
      if(latest.status!=='add')return latest;
      // A single new record only: never send old IDs, deleterecord or zone data.
      // Official API documents an empty id for a new record and optional deletion.
      await call('updateDnsRecords',{...auth,domainname:'xlpm.de',dnsrecordset:{dnsrecords:[{id:'',hostname:label,type:'CNAME',priority:'',destination:latest.record.value,deleterecord:false}]}});
      const verified=planNetcupSubdomain({label,target,records:await read()});
      if(verified.status!=='unchanged')throw Error('DNS-Zuordnung konnte nicht bestätigt werden.');
      return {status:'created',hostname:latest.hostname};
    } finally {await call('logout',auth).catch(()=>{});}
  });
}
