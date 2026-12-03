import {fileLibraryActions,initFileLibrary} from './file-library.js';
import {openAnalytics} from './project-analytics.js';
import {acceptPendingProjectInvite} from './project-sharing.js';
import './account-usage.js';
import {request as api,showError} from './app-errors.js';
import './context-menu.js';
import './shell-ui.js';
import './profile-details.js';
import './account-security.js';
import {loadSettings,resetSettings,orderProjects,projectListTitle} from './account-settings.js';
import './ai-panel.js';
import {focusBillingPlan} from './billing.js';
import {askAction} from './xlpm-dialog.js';
import {showThumbnail} from './project-thumbnail.js';
import {loadShortLinks,resetShortLinks} from './short-links.js';
const $ = s => document.querySelector(s);
let isRegister=false,pages=[],currentSection='dashboard',currentFilter='all';
const auth=$('#auth'),app=$('#app'),notice=$('#notice');
function closeSidebar(){$('#app-sidebar').classList.remove('is-open');$('#sidebar-toggle').setAttribute('aria-expanded','false');$('#sidebar-toggle').setAttribute('aria-label','Navigation öffnen')}
function authView(){resetSettings();auth.hidden=false;app.hidden=true;$('#editor').hidden=true;$('#code-editor').hidden=true;$('#dashboard').hidden=false;window.xlpmCodeDirty=false;resetShortLinks();closeSidebar()}
async function appView(user){auth.hidden=true;app.hidden=false;window.xlpmSetAccountName(user);$('#profile-first-name').value=user?.firstName||'';$('#profile-last-name').value='';$('#profile-status').textContent='';$('#account-email').textContent=user?.email||'—';try{const result=await api('/api/profile/details');const lastName=result.details?.lastName||'';$('#profile-last-name').value=lastName;window.xlpmSetAccountName({...user,lastName})}catch{}
 const startView=await loadSettings();
 const params=new URLSearchParams(location.search);
 if(params.get('view')==='analytics'&&params.get('id')){
  await switchSection('project-analytics');await openAnalytics(params.get('id'));
 }else if(params.get('view')==='abo'){
  await switchSection('billing-overview','all',false);
  focusBillingPlan(params.get('plan'));
 }else await switchSection(startView,'all',false);
 const joined=await acceptPendingProjectInvite();
 if(joined){await switchSection('dashboard','all',false);const page=pages.find(item=>item.id===joined.project_id);if(page?.project_kind==='code')window.dispatchEvent(new CustomEvent('xlpm-open-code',{detail:page}));}
}
$('#switch-auth').addEventListener('click',()=>{isRegister=!isRegister;$('#auth-heading').textContent=isRegister?'Starte mit deiner Idee.':'Schön, dass du da bist.';$('#auth-sub').textContent=isRegister?'Erstelle dein Konto und gestalte deine erste Seite.':'Melde dich an, um an deinen Seiten weiterzuarbeiten.';$('#auth-submit').textContent=isRegister?'Konto erstellen':'Anmelden';$('#switch-label').textContent=isRegister?'Schon ein Konto?':'Noch kein Konto?';$('#switch-auth').textContent=isRegister?'Anmelden':'Jetzt registrieren';$('#password').autocomplete=isRegister?'new-password':'current-password';$('#auth-error').textContent='';$('#invite-wrap').hidden=!isRegister;$('#invite').required=isRegister});
$('#auth-form').addEventListener('submit',async e=>{e.preventDefault();const b=$('#auth-submit');b.disabled=true;$('#auth-error').textContent='';try{const data=await api(isRegister?'/api/register':'/api/login',{method:'POST',body:JSON.stringify({email:$('#email').value.trim(),password:$('#password').value,...(isRegister?{inviteCode:$('#invite').value}:{})})});$('#password').value='';$('#invite').value='';await appView(data.user)}catch(error){showError(error,'Aktion fehlgeschlagen',$('#auth-error'))}finally{b.disabled=false}});
$('#profile-form').addEventListener('submit',async e=>{e.preventDefault();const save=$('#profile-save'),status=$('#profile-status'),firstName=$('#profile-first-name').value.trim(),lastName=$('#profile-last-name').value.trim();save.disabled=true;status.textContent='Wird gespeichert …';try{const result=await api('/api/profile/name',{method:'PUT',body:JSON.stringify({firstName,lastName})});window.xlpmSetAccountName(result.user);$('#profile-first-name').value=result.user?.firstName||'';$('#profile-last-name').value=result.user?.lastName||'';window.dispatchEvent(new CustomEvent('xlpm-name-saved',{detail:{lastName:result.user?.lastName||''}}));status.textContent='Name gespeichert.'}catch(error){showError(error,'Aktion fehlgeschlagen',status)}finally{save.disabled=false}});
$('#account-logout').addEventListener('click',async()=>{if(window.xlpmCodeDirty&&!confirm('Ungespeicherte Änderungen verwerfen?'))return;try{await api('/api/logout',{method:'POST'});authView()}catch(error){showError(error,'Aktion fehlgeschlagen',notice)}});
async function loadPages(){try{const data=await api('/api/pages');pages=data.pages||[];renderPages()}catch(error){showError(error,'Aktion fehlgeschlagen',notice)}}
function renderPages(){
 const grid=$('#pages'),query=$('#project-search').value.trim().toLocaleLowerCase('de'),filter=$('#project-filter').value;
 const visible=pages.filter(page=>{const matches=(page.title+' '+page.slug).toLocaleLowerCase('de').includes(query);const kind=page.project_kind==='code'?'code':'visual';return matches&&(filter==='all'||filter===kind||(filter==='published'&&!!page.published_at))});
 grid.replaceChildren();$('#page-count').textContent=pages.length+' '+(pages.length===1?'Projekt':'Projekte');$('#empty').hidden=!!pages.length;$('#project-search-empty').hidden=!pages.length||!!visible.length;
 $('#project-list-title').textContent=projectListTitle();
 for(const page of orderProjects(visible)){const isCode=page.project_kind==='code';const card=document.createElement(isCode?'button':'div');card.className='page-card';if(isCode)card.type='button';const art=document.createElement('div');art.className='card-art';art.textContent=isCode?'</>':'Bestehende Seite';const info=document.createElement('div');info.className='card-info';const name=document.createElement('strong');name.textContent=page.title;const meta=document.createElement('small');meta.textContent=(isCode?'Code-Projekt':page.published_at?'Bestehende Seite · Veröffentlicht':'Bestehende Seite · Entwurf')+' · '+(page.role==='viewer'?'Nur ansehen':page.role==='editor'?'Geteilt · Bearbeiten':page.slug);info.append(name,meta);if(isCode){card.addEventListener('click',()=>window.dispatchEvent(new CustomEvent('xlpm-open-code',{detail:page})))}else{const note=document.createElement('small');note.textContent='Der visuelle Editor ist nicht mehr verfügbar. Die gespeicherten Daten bleiben erhalten.';info.append(note);if(page.published_at){const link=document.createElement('a');link.href='/p/'+encodeURIComponent(page.slug);link.target='_blank';link.rel='noopener';link.textContent='Veröffentlichte Seite öffnen';link.className='legacy-link';info.append(link)}}card.append(art,info);const wrapper=document.createElement('div');wrapper.className='project-card-wrap';const actions=document.createElement('button');actions.type='button';actions.className='project-menu-trigger';actions.setAttribute('aria-label','Aktionen für '+page.title);actions.textContent='⋮';wrapper.append(card,actions);window.xlpmAttachProjectMenu(card,page,actions);grid.append(wrapper);if(isCode)showThumbnail(art,page.id)}
}
$('#project-search').addEventListener('input',renderPages);$('#project-filter').addEventListener('change',()=>{currentFilter=$('#project-filter').value;updateNav();renderPages()});
$('#empty-new').addEventListener('click',()=>$('#new-code').click());
function updateNav(){for(const button of document.querySelectorAll('.nav-item')){const active=button.dataset.section===currentSection&&(currentSection!=='dashboard'||(button.dataset.filter||'all')===currentFilter);button.classList.toggle('active',active);if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current')}}
async function switchSection(section,filter='all',confirmLeave=true){
 const editing=!$('#code-editor').hidden;
 if(editing&&confirmLeave&&window.xlpmCodeDirty&&!confirm('Editor verlassen? Ungespeicherte Änderungen gehen verloren.'))return false;
 if(editing){window.xlpmCodeDirty=false;$('#code-editor').hidden=true}
 if(section!=='project-analytics'&&new URLSearchParams(location.search).get('view')==='analytics')history.replaceState(null,'','/');
 currentSection=section;currentFilter=filter;for(const id of ['project-analytics','dashboard','domain-overview','account-overview','billing-overview','files-overview','short-links-overview','settings-overview'])$('#'+id).hidden=id!==section;
 $('.workspace-head').hidden=section!=='dashboard';notice.textContent='';if(section==='dashboard')$('#project-filter').value=filter;updateNav();closeSidebar();
 window.dispatchEvent(new Event('xlpm-usage-changed'));
 if(section==='dashboard')await loadPages();if(section==='domain-overview')await loadDomainOverview();
 if(section==='files-overview')await loadAccountFiles();
 if(section==='short-links-overview')await loadShortLinks();
 return true;
}
for(const button of document.querySelectorAll('.nav-item'))button.addEventListener('click',()=>switchSection(button.dataset.section,button.dataset.filter||'all'));
document.addEventListener('click',async event=>{
 const link=event.target.closest('a[data-billing-plan]');
 if(!link||event.button!==0||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
 event.preventDefault();
 if(await switchSection('billing-overview'))focusBillingPlan(link.dataset.billingPlan);
});

$('#sidebar-toggle').addEventListener('click',()=>{const open=$('#app-sidebar').classList.toggle('is-open');$('#sidebar-toggle').setAttribute('aria-expanded',String(open));$('#sidebar-toggle').setAttribute('aria-label',open?'Navigation schließen':'Navigation öffnen')});
window.addEventListener('xlpm-reload-pages',()=>switchSection('dashboard','all',false));
window.addEventListener('xlpm-open-analytics',async({detail:id})=>{
 if(!id||!await switchSection('project-analytics'))return;
 history.pushState(null,'','/?view=analytics&id='+encodeURIComponent(id));
 await openAnalytics(id);
});
$('#analytics-back').addEventListener('click',()=>switchSection('dashboard'));
window.addEventListener('popstate',async()=>{
 if(app.hidden)return;
 const params=new URLSearchParams(location.search);
 if(params.get('view')==='analytics'&&params.get('id')){
   if(await switchSection('project-analytics'))await openAnalytics(params.get('id'));
 }else if(currentSection==='project-analytics')await switchSection('dashboard');
});
$('#domains-reload').addEventListener('click',loadDomainOverview);
let accountFiles=[];
function renderAccountFiles(){
 const list=$('#account-files-list'),query=$('#account-files-search').value.trim().toLowerCase();
 list.replaceChildren();
 for(const file of accountFiles.filter(item=>(item.title+' '+item.path).toLowerCase().includes(query))){
  const row=document.createElement('li'),name=document.createElement('div'),path=document.createElement('strong'),project=document.createElement('small');
  path.textContent=file.path;project.textContent=file.project_kind==='library'?'Dateibibliothek':file.title;name.append(path,project);
  const open=document.createElement('button');open.type='button';open.className='button secondary';open.textContent='Im Editor öffnen';
  open.addEventListener('click',()=>{
   $('#files-overview').hidden=true;
   window.dispatchEvent(new CustomEvent('xlpm-open-code',{detail:{...file,id:file.projectId,filePath:file.path}}));
  });
  const actions=fileLibraryActions(file,loadAccountFiles);
  if(file.project_kind!=='library')actions.prepend(open);
  row.append(name,actions);list.append(row);
 }
 if(!list.children.length){const empty=document.createElement('li');empty.textContent='Keine Dateien gefunden.';list.append(empty);}
}
$('#account-files-search').addEventListener('input',renderAccountFiles);
initFileLibrary(loadAccountFiles);
async function loadAccountFiles(){
 const list=$('#account-files-list');
 list.textContent='Dateien werden geladen …';
 try{const data=await api('/api/files');accountFiles=data.files||[];if(currentSection==='files-overview')renderAccountFiles();}
 catch(error){if(currentSection==='files-overview')showError(error,'Dateien konnten nicht geladen werden',list);}
}
async function loadDomainOverview(){
 const target=$('#domains-summary');
 target.textContent='Domains werden geladen …';
 try {
  const data=await api('/api/pages');
  const projects=(data.pages||[]).filter(project=>project.project_kind==='code');
  const results=await Promise.all(projects.map(project=>api('/api/pages/'+encodeURIComponent(project.id)+'/publications')));
  if(currentSection!=='domain-overview')return;
  target.replaceChildren();
  const labels={pending:'Einrichtung läuft',active:'Verbunden',expired:'Prüfung erforderlich'};
  for(const [index,project] of projects.entries()){
   const {domains=[],mounts=[]}=results[index];
   const rows=[...domains.filter(item=>item.rootPageId===project.id).map(item=>({...item,prefix:'/'})),...mounts.map(item=>({...item,status:domains.find(domain=>domain.hostname===item.hostname)?.status||'pending'}))];
   for(const domain of rows){
    const row=document.createElement('article');row.className='domain-overview-row';
    const identity=document.createElement('div'),address=document.createElement('strong'),title=document.createElement('small');
    address.textContent=domain.hostname+(domain.prefix==='/'?'':domain.prefix+'/');
    title.textContent=project.title;identity.append(address,title);
    const actions=document.createElement('div');actions.className='actions';
    const status=document.createElement('span');status.className='domain-badge';status.textContent=labels[domain.status]||'Ausstehend';
    const open=document.createElement('button');open.className='button secondary';open.textContent='Projekt öffnen';
    open.addEventListener('click',()=>{$('#domain-overview').hidden=true;window.dispatchEvent(new CustomEvent('xlpm-open-code',{detail:project}));});
    const remove=document.createElement('button');remove.className='button secondary';remove.textContent='Trennen';
    remove.addEventListener('click',async()=>{
     const root=domain.prefix==='/';
     if(!await askAction({title:root?'Domain trennen':'Projektpfad trennen',message:root?domain.hostname+' und alle darunter zugeordneten Pfade gehen offline. Projektdateien bleiben erhalten.':address.textContent+' geht offline.',accept:'Trennen'}))return;
     remove.disabled=true;
     try{
      const endpoint='/api/pages/'+encodeURIComponent(project.id);
      await api(endpoint+(root?'/domains/'+encodeURIComponent(domain.hostname):'/publications'),{method:'DELETE',body:JSON.stringify(root?{}:{hostname:domain.hostname,prefix:domain.prefix})});
      await loadDomainOverview();window.dispatchEvent(new Event('xlpm-usage-changed'));
     }catch(error){showError(error,'Aktion fehlgeschlagen',notice);remove.disabled=false;}
    });
    actions.append(status,open,remove);row.append(identity,actions);target.append(row);
   }
  }
  if(!target.children.length)target.textContent='Noch keine Domains. Richte eine xlpm-Subdomain im Projekt ein.';
 }catch(error){if(currentSection==='domain-overview')showError(error,'Domains konnten nicht geladen werden',target);}
}

try{const data=await api('/api/session');if(data.user)await appView(data.user);else authView()}catch(error){authView();if(error.status!==401)showError(error,'Konto konnte nicht geladen werden')}
