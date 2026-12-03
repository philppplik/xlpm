// Legacy CCP DNS adapter, intentionally read-only. For CloudDNS a separate
// REST adapter is required; do not pass CloudDNS keys into this client.
const endpoint = 'https://ccp.netcup.net/run/webservice/servers/endpoint.php?JSON';
export async function readNetcupLegacyZone({customerNumber,apiKey,apiPassword,fetcher=fetch}) {
  if (![customerNumber,apiKey,apiPassword].every(x=>typeof x==='string'&&x.length>0&&x.length<=512)) {
    throw new Error('Netcup Legacy-Zugang ist unvollständig.');
  }
  async function call(action,param) {
    let response,body;
    try {
      response=await fetcher(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,param}),redirect:'error',signal:AbortSignal.timeout(10000)});
      if (!response.ok || Number(response.headers?.get('content-length')||0)>1048576) throw new Error();
      const text=await response.text(); if(text.length>1048576)throw new Error();
      body=JSON.parse(text);
    } catch { throw new Error('Netcup-Abfrage fehlgeschlagen.'); }
    // Do not include provider messages or response data in errors or logs: the
    // remote service might return credential material in an error response.
    if(body?.status!=='success'||!body.responsedata||typeof body.responsedata!=='object') throw new Error('Netcup-Abfrage fehlgeschlagen.');
    return body.responsedata;
  }
  const login=await call('login',{customernumber:customerNumber,apikey:apiKey,apipassword:apiPassword});
  const session=login.apisessionid;
  if(typeof session!=='string'||!session||session.length>512)throw new Error('Netcup-Abfrage fehlgeschlagen.');
  const auth={customernumber:customerNumber,apikey:apiKey,apisessionid:session};
  try {
    const result=await call('infoDnsRecords',{...auth,domainname:'xlpm.de'});
    if(!Array.isArray(result.dnsrecords)||result.dnsrecords.length>10000)throw new Error('Ungültige Netcup-Zonenantwort.');
    return result.dnsrecords.map(record=>{
      if(!record||typeof record.hostname!=='string'||typeof record.type!=='string'||typeof record.destination!=='string') throw new Error('Ungültige Netcup-Zonenantwort.');
      return {host:record.hostname,type:record.type,value:record.destination};
    });
  } finally { await call('logout',auth).catch(()=>{}); }
}
