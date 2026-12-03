import {showFunnelPlan} from './ai-funnel-ui.js';
import {streamAi} from './ai-stream.js';
import {updateUsage,useAccountUsage} from './account-usage.js';
import {renderMarkdown} from './ai-markdown.bundle.js';
import {request as api,showError,formatError} from './app-errors.js';
const app = document.querySelector('#app');
const shell = app.querySelector('.app-shell');
const style = document.createElement('link');
style.rel = 'stylesheet'; style.href = '/ai-panel.css'; document.head.append(style);

const toggle = document.createElement('button');
toggle.type = 'button'; toggle.className = 'xlpm-ai-toggle';
toggle.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M10 2l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 13l1 3 3 1-3 1-1 3-1-3-3-1 3-1z"/></svg>';
toggle.setAttribute('aria-label','xlpm AI öffnen'); toggle.title = 'xlpm AI öffnen';
toggle.setAttribute('aria-controls','xlpm-ai-panel'); toggle.setAttribute('aria-expanded','false');

const panel = document.createElement('aside');
panel.id = 'xlpm-ai-panel'; panel.className = 'xlpm-ai-panel';
panel.setAttribute('aria-label','xlpm AI'); panel.hidden = true;
panel.innerHTML = `<div class="xlpm-ai-head"><strong>xlpm AI</strong><div class="xlpm-ai-head-actions"><button type="button" class="xlpm-ai-settings-button" popovertarget="xlpm-ai-settings" aria-label="Chat-Einstellungen" title="Chat-Einstellungen"><svg class="ui-icon" aria-hidden="true"><use href="/iconify-vadivam.svg#settings"></use></svg></button><button type="button" class="xlpm-ai-close" title="Chat einklappen" aria-label="Chat einklappen"><svg class="ui-icon" aria-hidden="true"><use href="/iconify-vadivam.svg#panel-left-close"></use></svg></button></div></div>
  <div id="xlpm-ai-settings" popover class="xlpm-ai-context">
    <label for="xlpm-ai-project">Projektkontext</label><select id="xlpm-ai-project"><option value="">Kein Projekt</option></select>
    <details><summary>Welche Daten werden geteilt?</summary><p>OpenRouter und der Modellanbieter erhalten deine Nachrichten, Anhänge und bei Projektauswahl gespeicherte Textdateien und Bildpfade.</p></details>
    <div class="xlpm-ai-starters" aria-label="Vorschläge"><button type="button" data-prompt="Entwirf eine Landingpage für ">Seite entwerfen</button><button type="button" data-task="funnel" data-prompt="Erstelle einen mehrstufigen Funnel für ">Funnel entwerfen · 3 Credits</button><button type="button" data-prompt="Prüfe den Einstieg meiner Landingpage. Welcher Nutzen wird sofort klar und wie würdest du ihn formulieren?">Hero prüfen</button></div>
    <div class="xlpm-ai-project-error" hidden><p role="status"></p><button type="button" data-ai-retry>Erneut laden</button><button type="button" data-ai-copy>Fehlerdetails kopieren</button><textarea readonly hidden aria-label="Fehlerdetails"></textarea></div>
  </div>
  <div class="xlpm-ai-messages" aria-live="polite" aria-relevant="additions text"><p class="xlpm-ai-empty">Was möchtest du bauen?</p></div>
  <div class="xlpm-ai-proposal" hidden><strong>Änderungsvorschlag</strong><p class="xlpm-ai-proposal-info"></p><ul></ul><button type="button" class="secondary xlpm-ai-apply">Änderungen übernehmen</button></div>
  <form class="xlpm-ai-form"><label class="sr-only" for="xlpm-ai-input">Nachricht</label><textarea id="xlpm-ai-input" rows="3" maxlength="6000" placeholder="Nachricht schreiben" required></textarea><div class="xlpm-ai-actions"><p class="xlpm-ai-status" role="status" aria-live="polite"></p><button class="primary" type="submit">Senden</button></div><div class="xlpm-ai-usage" hidden><span></span><a href="/?view=abo&amp;plan=starter" data-billing-plan="starter" hidden>Upgrade ansehen</a></div></form>`;
const rail=document.createElement('div');
rail.className='xlpm-ai-rail';rail.append(toggle,panel);shell.append(rail);

const close = panel.querySelector('.xlpm-ai-close');
const select = panel.querySelector('#xlpm-ai-project');
const messages = panel.querySelector('.xlpm-ai-messages');
const emptyConversation=Array.from(messages.children,element=>element.cloneNode(true));
function resetConversation(){messages.replaceChildren(...emptyConversation.map(element=>element.cloneNode(true)));}
const form = panel.querySelector('.xlpm-ai-form');
const input = panel.querySelector('#xlpm-ai-input');
const status=panel.querySelector('.xlpm-ai-status');
const settings=panel.querySelector('#xlpm-ai-settings'),settingsButton=panel.querySelector('.xlpm-ai-settings-button');
const projectDiagnostic=settings.querySelector('.xlpm-ai-project-error');
function positionSettings(){
  const rect=settingsButton.getBoundingClientRect();
  settings.style.setProperty('--settings-top',Math.round(rect.bottom+8)+'px');
  settings.style.setProperty('--settings-right',Math.max(8,innerWidth-rect.right)+'px');
}
settings.addEventListener('toggle',event=>{if(event.newState==='open'){positionSettings();loadProjects();}});
window.addEventListener('resize',()=>{if(settings.matches(':popover-open'))positionSettings();});
function showProjectDiagnostic(error){
  const report=projectDiagnostic.querySelector('textarea');
  report.value=formatError(error,'Projekte konnten nicht geladen werden');report.hidden=true;
  projectDiagnostic.querySelector('p').textContent=error.message;
  projectDiagnostic.querySelector('[data-ai-copy]').textContent='Fehlerdetails kopieren';
  projectDiagnostic.hidden=false;
}
projectDiagnostic.querySelector('[data-ai-retry]').addEventListener('click',loadProjects);
projectDiagnostic.querySelector('[data-ai-copy]').addEventListener('click',async event=>{
  const button=event.currentTarget,report=projectDiagnostic.querySelector('textarea');
  try{await navigator.clipboard.writeText(report.value);button.textContent='Kopiert';}
  catch{report.hidden=false;report.focus();report.select();}
});
let aiUsage=null;
const usageLine=panel.querySelector('.xlpm-ai-usage');
function updateAiQuota(next=aiUsage){
  aiUsage=next||null;
  const exhausted=Boolean(aiUsage&&aiUsage.used>=aiUsage.limit);
  usageLine.hidden=!aiUsage;
  if(aiUsage)usageLine.querySelector('span').textContent=aiUsage.used+' / '+aiUsage.limit+' Credits diesen Monat';
  usageLine.querySelector('a').hidden=!exhausted;
  if(send)send.disabled=busy||exhausted;
}
function upgradeLink(){
  const link=document.createElement('a');link.href='/?view=abo&plan=starter';link.dataset.billingPlan='starter';link.textContent='Upgrade ansehen';return link;
}
window.addEventListener('xlpm-usage-updated',event=>updateAiQuota(event.detail.ai));
const send = form.querySelector('[type=submit]');
const attach=document.createElement('input');
attach.type='file';attach.multiple=true;attach.id='xlpm-ai-attach';attach.hidden=true;
attach.accept='.txt,.md,.csv,.json,.html,.css,.js,.ts,.tsx,.py,.xml,.yaml,.yml';
const attachLabel=document.createElement('button');
attachLabel.type='button';attachLabel.className='xlpm-ai-attach';attachLabel.setAttribute('aria-label','Dateien anhängen');
attachLabel.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M21 11.5l-8.9 8.9a5 5 0 01-7.1-7.1l9.4-9.4a3.5 3.5 0 115 5l-9.4 9.4a2 2 0 01-2.8-2.8l8.7-8.7"/></svg>';
attachLabel.addEventListener('click',()=>attach.click());
attachLabel.title='Bis zu drei Textdateien, insgesamt 12 KB';
const attachmentList=document.createElement('div');attachmentList.className='xlpm-ai-attachments';
input.after(attach,attachmentList);
panel.querySelector('.xlpm-ai-actions').prepend(attachLabel);
let attachments=[];
function renderAttachments(){
  attachmentList.replaceChildren();
  for(const file of attachments){
    const remove=document.createElement('button');remove.type='button';remove.textContent=file.name+' ×';
    remove.setAttribute('aria-label',file.name+' entfernen');
    remove.addEventListener('click',()=>{attachments=attachments.filter(item=>item!==file);renderAttachments();});
    attachmentList.append(remove);
  }
}
attach.addEventListener('change',async()=>{
  const chosen=[...attach.files];attach.value='';
  if(!chosen.length)return;
  const existingBytes=new TextEncoder().encode(attachments.map(file=>file.content).join('')).length;
  if(attachments.length+chosen.length>3||chosen.reduce((sum,file)=>sum+file.size,existingBytes)>12000){
    status.textContent='Maximal drei Textdateien und insgesamt 12 KB.';return;
  }
  try{
    const files=await Promise.all(chosen.map(async file=>({name:file.name.slice(0,120),content:new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())})));
    if(files.some(file=>file.content.includes('\0')))throw Error('Datei enthält Binärdaten.');
    attachments.push(...files);renderAttachments();status.textContent='';
  }catch{status.textContent='Anhänge müssen UTF-8-Textdateien sein.';}
});
const proposalBox = panel.querySelector('.xlpm-ai-proposal');
const apply = panel.querySelector('.xlpm-ai-apply');
let requestedTask='chat';
let pending = null, busy = false, generation = 0, history = [], panelOpen=false, closeTimer;

function setOpen(open, restoreFocus = false) {
  clearTimeout(closeTimer);panelOpen=open;
  if(open){panel.hidden=false;panel.inert=false;panel.removeAttribute('aria-hidden');shell.classList.add('ai-is-open');}
  else {if(settings.matches(':popover-open'))settings.hidePopover();shell.classList.remove('ai-is-open');panel.inert=true;panel.setAttribute('aria-hidden','true');closeTimer=setTimeout(()=>{if(!panelOpen)panel.hidden=true},240);}
  toggle.setAttribute('aria-expanded',String(open));
  if (open) { updateUsage(); updateAiQuota(useAccountUsage()?.ai); input.focus(); }
  else if (restoreFocus) toggle.focus();
}
toggle.addEventListener('click',()=>setOpen(!panelOpen));
close.addEventListener('click',()=>setOpen(false,true));
document.addEventListener('keydown',event=>{
  if (event.key === 'Escape' && !settings.matches(':popover-open') && !panel.hidden && panel.contains(document.activeElement)) { event.preventDefault(); setOpen(false,true); }
});

const request=(path,body)=>api(path,{method:'POST',body:JSON.stringify(body)});
async function loadProjects() {
  const previous=select.value,started=generation;
  select.disabled=true;
  try {
    const data=await api('/api/pages',{cache:'no-store'});
    if(started!==generation)return;
    projectDiagnostic.hidden=true;
    select.replaceChildren(new Option('Kein Projekt',''));
    for (const page of data.pages || []) if (page.project_kind === 'code' && page.role !== 'viewer') select.add(new Option(page.title,page.id));
    if ([...select.options].some(option=>option.value===previous)) select.value=previous;
    else if(previous){history=[];resetConversation();clearProposal();}
  }catch(error){if(started===generation)showProjectDiagnostic(error);}
  finally{if(started===generation)select.disabled=busy;}
}
settings.addEventListener('click', event=>{
  const starter=event.target.closest('[data-prompt]');
  if(starter){if(starter.dataset.task==='funnel'){select.value='';clearProposal();history=[];resetConversation();}requestedTask=starter.dataset.task||'chat';input.value=starter.dataset.prompt;settings.hidePopover();input.focus();}
});
function appendMessage(role,text) {
  messages.querySelector('.xlpm-ai-starters')?.remove();
  messages.querySelector('.xlpm-ai-empty')?.remove();
  const item=document.createElement('article');item.className='xlpm-ai-message';item.dataset.role=role==='Du'?'user':'assistant';
  const who=document.createElement('strong');who.textContent=role;
  const content=document.createElement('p');content.textContent=text;
  item.append(who,content);messages.append(item);messages.scrollTop=messages.scrollHeight;
  return item;
}
function startActivity(label) {
  const item=appendMessage('xlpm AI',label);
  item.dataset.activity='working';
  return item;
}
function finishActivity(item,text,rich=false) {
  delete item.dataset.activity;
  const content=item.querySelector('p');
  if(!rich){content.textContent=text;return;}
  const formatted=document.createElement('div');
  formatted.className='xlpm-ai-markdown';formatted.innerHTML=renderMarkdown(text);
  content.replaceWith(formatted);
  for(const pre of formatted.querySelectorAll('pre')){
    const button=document.createElement('button');button.type='button';button.className='xlpm-ai-code-copy';button.textContent='Code kopieren';
    button.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(pre.querySelector('code')?.textContent||pre.textContent);button.textContent='Kopiert';}catch{const selection=getSelection();selection.selectAllChildren(pre);}});
    pre.before(button);
  }
  messages.scrollTop=messages.scrollHeight;
}
function showFailure(item,title,error) {
  finishActivity(item,error.message);
  item.dataset.activity='failed';
  item.querySelector('strong').textContent=title;
  if(error.code==='AI_LIMIT'){const link=upgradeLink();item.append(link);updateUsage();}
  if(error.status||error.code){
    const details=document.createElement('details'),summary=document.createElement('summary'),info=document.createElement('p');
    summary.textContent='Technische Details';
    info.textContent=[error.status?'HTTP '+error.status:error.code,error.reference?'Referenz '+error.reference:null].filter(Boolean).join(' · ');
    const copy=document.createElement('button');copy.type='button';copy.textContent='Fehlerdetails kopieren';copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(formatError(error,title));copy.textContent='Kopiert';}catch{showError(error,title);}});
    details.append(summary,info,copy);item.append(details);
  }
}
function clearProposal() {
  pending=null;proposalBox.hidden=true;proposalBox.querySelector('ul').replaceChildren();
}
function showProposal(proposal,projectName) {
  clearProposal();
  if (!proposal || typeof proposal.pageId!=='string' || typeof proposal.revision!=='string' || !Array.isArray(proposal.files)) return;
  pending=proposal;
  const record=appendMessage('Dateivorschlag',proposal.files.length===1?'1 Datei vorbereitet':proposal.files.length+' Dateien vorbereitet');
  record.dataset.activity='proposal';
  const paths=document.createElement('details'),caption=document.createElement('summary'),files=document.createElement('ul');
  caption.textContent='Betroffene Dateien';
  for(const file of proposal.files){const path=document.createElement('li');path.textContent=file.path;files.append(path);}
  paths.append(caption,files);record.append(paths);
  const list=proposalBox.querySelector('ul');
  for(const file of proposal.files) {const item=document.createElement('li'),details=document.createElement('details'),summary=document.createElement('summary'),content=document.createElement('pre');summary.textContent=String(file.path||'');content.textContent=String(file.content||'');details.append(summary,content);item.append(details);list.append(item);}
  proposalBox.querySelector('.xlpm-ai-proposal-info').textContent='Projekt: '+projectName+'. Nur diese Dateien werden im Entwurf gespeichert.';
  proposalBox.hidden=false;
}
select.addEventListener('change',()=>{requestedTask='chat';clearProposal();history=[];resetConversation();status.textContent='Neuer Projektkontext. Der bisherige Chatverlauf wurde entfernt.';});
form.addEventListener('submit',async event=>{
  event.preventDefault();const message=input.value.trim();if(!message||busy)return;
  const sent=attachments.slice();
  clearProposal();appendMessage('Du',message+(sent.length?'\nAnhänge: '+sent.map(file=>file.name).join(', '):''));input.value='';busy=true;send.disabled=true;select.disabled=true;attach.disabled=true;attachLabel.disabled=true;status.textContent='';
  let activity=startActivity('Denkt nach …'),settledLabel='KI-Anfrage gestartet',answer,streamText='';
  const current=generation,projectName=select.selectedOptions[0]?.textContent||'Projekt';
  function settleActivity(){
    if(!activity)return;
    if(settledLabel)activity.querySelector('p').textContent=settledLabel;
    activity.dataset.activity='timeline';
    activity=null;
  }
  try {
    const payload={message,history,attachments:sent,task:requestedTask};if(select.value&&requestedTask==='chat')payload.pageId=select.value;
    const data=await streamAi(payload,event=>{
      if(current!==generation)return;
      if(event.type==='delta'){
        settleActivity();
        answer??=appendMessage('xlpm AI','');
        streamText=(streamText+event.text).slice(0,16000);
        answer.querySelector('p').textContent=streamText;
        messages.scrollTop=messages.scrollHeight;
      }
      if(event.type==='activity'&&event.stage!=='thinking'){
        settleActivity();
        const label=event.stage==='tool'?'Bereitet Dateivorschläge vor …':'Datei vorbereitet · '+event.path;
        activity=startActivity(label);
        settledLabel=event.stage==='tool'?'Dateiwerkzeug aufgerufen':'';
        if(event.stage==='file')settleActivity();
      }
    });
    if(current!==generation)return;
    settleActivity();
    const reply=String(data.reply || 'Keine Antwort erhalten.');finishActivity(answer||appendMessage('xlpm AI',''),reply,true);updateAiQuota(data.usage);updateUsage();showProposal(data.proposal,projectName);if(data.funnel)showFunnelPlan(data.funnel,{append:appendMessage,failed:(title,error)=>showFailure(appendMessage('xlpm AI',''),title,error),refresh:updateUsage});requestedTask='chat';status.textContent=data.proposal?'Dateivorschlag bereit zur Prüfung.':'';
    attachments=attachments.filter(file=>!sent.includes(file));renderAttachments();
    history.push({role:'user',content:message.slice(0,4000)},{role:'assistant',content:reply.slice(0,4000)});
    history=history.slice(-8);while(history.reduce((n,item)=>n+item.content.length,0)>16000)history.shift();
  } catch(error) {if(current===generation){settleActivity();showFailure(appendMessage('xlpm AI',''),'Antwort fehlgeschlagen',error);if(!input.value)input.value=message;}}
  finally {busy=false;updateAiQuota();select.disabled=false;attach.disabled=false;attachLabel.disabled=false;delete status.dataset.working;}
});
apply.addEventListener('click',async()=>{
  if (!pending || busy) return;
  if(window.xlpmCodeDirty){status.textContent='Bitte speichere oder verwirf zuerst deine ungespeicherten Editor-Änderungen.';return;}
  const {askAction}=await import('./xlpm-dialog.js');
  if(!await askAction({title:'Änderungen übernehmen',message:'Die vorgeschlagenen Dateien werden im Projektentwurf gespeichert.',accept:'Übernehmen'})||!pending||busy||window.xlpmCodeDirty)return;
  busy=true;apply.disabled=true;select.disabled=true;send.disabled=true;status.textContent='';
  const projectId=pending.pageId,current=generation,activity=startActivity('Dateien werden im Projektentwurf gespeichert …');
  try {
    await request('/api/ai/apply',pending);
    if(current!==generation)return;
    finishActivity(activity,'Dateien im Projektentwurf gespeichert.');clearProposal();
    status.textContent='Änderungen gespeichert.';
    if(!document.querySelector('#code-editor').hidden && !window.xlpmCodeDirty) window.dispatchEvent(new CustomEvent('xlpm-ai-applied',{detail:projectId}));
    else if(window.xlpmCodeDirty) status.textContent='KI-Entwurf gespeichert. Deine zwischenzeitlichen Editor-Änderungen sind noch offen; kopiere sie vor dem Neuladen separat, da ihr Dateistand nun veraltet ist.';
  } catch(error) {if(current===generation)showFailure(activity,'Speichern fehlgeschlagen',error);}
  finally {busy=false;apply.disabled=false;select.disabled=false;updateAiQuota();}
});
new MutationObserver(()=>{
  if(app.hidden){generation++;requestedTask='chat';aiUsage=null;projectDiagnostic.hidden=true;setOpen(false);resetConversation();clearProposal();history=[];attachments=[];renderAttachments();input.value='';status.textContent='';select.replaceChildren(new Option('Kein Projekt',''));}
}).observe(app,{attributes:true,attributeFilter:['hidden']});
