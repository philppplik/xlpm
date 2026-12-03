export function formatError(error,action){
  const message=error?.message||String(error||'Unbekannter Fehler');
  return [action,message,error?.code,error?.status?'HTTP '+error.status:null,
    error?.path?[error.method,error.path.split('?')[0]].filter(Boolean).join(' '):null,
    error?.reference?'Referenz '+error.reference:null,new Date().toISOString()].filter(Boolean).join('\n');
}
const recovery={
  400:'Prüfe die Eingaben und versuche es erneut.',
  401:'Prüfe deine Zugangsdaten. Wenn du bereits angemeldet warst, melde dich erneut an.',
  403:'Prüfe, ob dein Konto Zugriff auf diese Funktion hat.',
  404:'Aktualisiere die Ansicht und prüfe, ob der Eintrag noch vorhanden ist.',
  409:'Aktualisiere den betroffenen Eintrag, bevor du es erneut versuchst.',
  413:'Prüfe das Datei-, Anfrage- oder Speicherlimit.',
  429:'Warte kurz oder prüfe das Limit deines Tarifs.',
};
export async function request(path,options={}){
  const method=options.method||'GET';
  const headers=new Headers(options.headers);
  if(typeof options.body==='string'&&!headers.has('Content-Type'))headers.set('Content-Type','application/json');
  let response;
  try{response=await fetch(path,{credentials:'same-origin',...options,headers});}
  catch(error){
    if(error.name==='AbortError')throw error;
    throw Object.assign(new Error('Keine Antwort von xlpm. Prüfe deine Verbindung und versuche es erneut.'),{method,path,code:'NETWORK'});
  }
  if(response.status===204)return null;
  let data;
  try{data=await response.json();}
  catch{data=null;}
  if(!response.ok||data===null){
    const message=data?.message||data?.error||(response.ok?'Der Server hat keine lesbare Antwort geliefert.':'Die Anfrage konnte nicht abgeschlossen werden.');
    throw Object.assign(new Error(typeof message==='string'?message:'Die Anfrage konnte nicht abgeschlossen werden.'),{
      method,path,status:response.status,code:typeof data?.code==='string'?data.code:undefined,reference:response.headers.get('X-Request-Id')
    });
  }
  return data;
}
export function showError(error,action='Aktion fehlgeschlagen',target){
  const message=error?.message||String(error||'Unbekannter Fehler');
  if(target)target.textContent=message;
  const region=document.querySelector('#app-error-report');
  if(!region)return;
  region.hidden=false;
  region.querySelector('strong').textContent=action;
  region.querySelector('p').textContent=message;
  const tip=region.querySelector('[data-recovery]');
  tip.textContent=recovery[error?.status]||(error?.status>=500?'Versuche es in Kürze erneut. Falls der Fehler bleibt, sende die Fehlerdetails an den Support.':'');
  tip.hidden=!tip.textContent;
  region.querySelector('[data-upgrade-error]').hidden=!['AI_LIMIT','PROJECT_LIMIT','SUBDOMAIN_LIMIT','STORAGE_LIMIT'].includes(error?.code);
  const dump=region.querySelector('textarea');
  dump.value=formatError(error,action);
  const copy=region.querySelector('[data-copy-error]');
  copy.textContent='Fehlerdetails kopieren';
}
const region=document.querySelector('#app-error-report');
if(region){
  region.querySelector('[data-dismiss-error]').addEventListener('click',()=>{region.hidden=true;region.querySelector('details').open=false;});
  region.querySelector('[data-copy-error]').addEventListener('click',async event=>{
    const button=event.currentTarget,dump=region.querySelector('textarea');
    try{await navigator.clipboard.writeText(dump.value);button.textContent='Kopiert';}
    catch{region.querySelector('details').open=true;dump.focus();dump.select();}
  });
}
