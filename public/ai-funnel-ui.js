import {detectPublishSignals,legalPageReadiness} from './legal-pages.js';
import {request} from './app-errors.js';
import {askAction} from './xlpm-dialog.js';
function addButton(parent,label,action){
  const button=document.createElement('button');button.type='button';button.className='button secondary';button.textContent=label;
  button.addEventListener('click',async()=>{
    button.disabled=true;
    try{await action(button);}finally{button.disabled=false;}
  });
  parent.append(button);
}
export function showFunnelPlan(funnel,{append,failed,refresh}){
  const record=append('Funnel',funnel.title+' · '+funnel.files.length+' Dateien');
  record.dataset.activity='proposal';
  const actions=document.createElement('div');actions.className='xlpm-ai-funnel-actions';record.append(actions);
  function startStep(title,text){
    const row=append(title,text);
    row.dataset.activity='working';
    return (label,failed=false)=>{
      row.querySelector('p').textContent=label;
      row.dataset.activity=failed?'failed':'timeline';
    };
  }
  addButton(actions,'Entwurf anlegen',async()=>{
    const slug=await askAction({title:'Funnel als Projekt anlegen',message:funnel.title+(funnel.collection?' · Private Sammlung '+funnel.collection:''),value:funnel.slug,accept:'Entwurf anlegen'});
    if(!slug)return;
    const updateDraft=startStep('Funnel','Dateien im Projektentwurf speichern …');
    try{
      const {page}=await request('/api/ai/funnel/apply',{method:'POST',body:JSON.stringify({...funnel,slug})});
      updateDraft(funnel.files.length+' Dateien im Projektentwurf gespeichert.');
      refresh();actions.replaceChildren();
      addButton(actions,'Projekt öffnen',()=>window.dispatchEvent(new CustomEvent('xlpm-open-code',{detail:page})));
      addButton(actions,'Veröffentlichen',async()=>{
        try{
          const root='/api/pages/'+page.id;
          const {files}=await request(root+'/files');
          if(legalPageReadiness(files).some(item=>!item.path)){
            append('Veröffentlichung','Prüfe Impressum und Datenschutz im Projekteditor vor der Veröffentlichung.');
            window.dispatchEvent(new CustomEvent('xlpm-open-code',{detail:page}));
            return;
          }
          const note=detectPublishSignals(files).join(' ');
          if(!await askAction({title:'Funnel veröffentlichen',message:note||page.title,accept:'Veröffentlichen'}))return;
          const release=await request(root+'/publish-code',{method:'POST',body:'{}'});
          append('Veröffentlichung',release.urls?.length?'Live unter '+release.urls.join(', '):release.message);
        }catch(error){failed('Funnel konnte nicht veröffentlicht werden',error);}
      });
      addButton(actions,'Adresse prüfen',async()=>{
        const label=await askAction({title:'xlpm-Adresse prüfen',value:page.slug,accept:'Prüfen'});
        if(!label)return;
        let updateDomain;
        try{
          updateDomain=startStep('Domain','Adresse wird geprüft …');
          const check=await request('/api/pages/'+page.id+'/subdomain-availability?label='+encodeURIComponent(label));
          updateDomain(check.available?'Adresse verfügbar · '+check.hostname:'Diese Adresse ist bereits vergeben.');
          if(!check.available)return;
          if(!await askAction({title:'xlpm-Adresse einrichten',message:check.hostname,accept:'Einrichten'}))return;
          updateDomain=startStep('Domain','Domain wird eingerichtet · '+check.hostname);
          const claimed=await request('/api/pages/'+page.id+'/subdomain',{method:'POST',body:JSON.stringify({label})});
          updateDomain(claimed.message||((claimed.hostname||check.hostname)+(claimed.state==='active'?' ist eingerichtet.':' wird eingerichtet.')));
          refresh();
        }catch(error){updateDomain?.('Adressaktion fehlgeschlagen.',true);failed('Adresse konnte nicht eingerichtet werden',error);}
      });
    }catch(error){updateDraft('Dateien konnten nicht gespeichert werden.',true);failed('Entwurf konnte nicht angelegt werden',error);}
  });
}
