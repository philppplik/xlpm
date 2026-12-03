import {request,showError} from './app-errors.js';
import {askAction} from './xlpm-dialog.js';
const TOKEN=/^[0-9a-f]{64}$/;
const pendingKey='xlpm-project-invitation';
const url=new URL(location.href);
let invitation=url.searchParams.get('project-invite');
if(invitation){
  url.searchParams.delete('project-invite');
  history.replaceState(history.state,'',url.pathname+url.search+url.hash);
  if(TOKEN.test(invitation)){
    try{sessionStorage.setItem(pendingKey,invitation);}catch{}
  }else invitation=null;
}else{
  try{invitation=sessionStorage.getItem(pendingKey);}catch{}
}
export async function acceptPendingProjectInvite(){
  if(!TOKEN.test(invitation||''))return null;
  const token=invitation;
  if(!await askAction({title:'Projektfreigabe annehmen',message:'Der Zugriff wird für das angemeldete Konto eingerichtet.',accept:'Annehmen'})){
    forgetInvite();return null;
  }
  try{
    const result=await request('/api/project-invites/accept',{method:'POST',body:JSON.stringify({token})});
    forgetInvite();return result;
  }catch(error){showError(error,'Einladung konnte nicht angenommen werden');return null;}
}
function forgetInvite(){
  invitation=null;
  try{sessionStorage.removeItem(pendingKey);}catch{}
}
const dialog=document.createElement('dialog');
dialog.className='xlpm-action-dialog project-sharing';
dialog.setAttribute('aria-labelledby','project-sharing-title');
dialog.innerHTML=`
  <header><h2 id="project-sharing-title">Projekt freigeben</h2><form method="dialog"><button type="submit" class="button button--icon-only xlpm-icon-button" aria-label="Schließen" title="Schließen">×</button></form></header>
  <form data-invite-form>
    <label>E-Mail<input name="email" type="email" required maxlength="254" placeholder="name@beispiel.de"></label>
    <label>Rolle<select name="role"><option value="viewer">Ansehen</option><option value="editor">Bearbeiten</option></select></label>
    <button type="submit" class="button primary">Link erstellen</button>
  </form>
  <div class="sharing-link" hidden><label>Einladungslink<input readonly></label><button type="button" class="button secondary">Kopieren</button></div>
  <div class="sharing-lists"><h3>Zugriff</h3><ul data-members></ul><h3>Offene Einladungen</h3><ul data-invites></ul></div>
  <p class="muted" role="status"></p>`;
document.body.append(dialog);
const stylesheet=document.createElement('link');stylesheet.rel='stylesheet';stylesheet.href='/project-sharing.css';document.head.append(stylesheet);
const form=dialog.querySelector('[data-invite-form]'),link=dialog.querySelector('.sharing-link'),status=dialog.querySelector('[role=status]');
let current=null,requestId=0;
const base=id=>'/api/project-sharing/'+encodeURIComponent(id);
function roleLabel(role){return role==='editor'?'Bearbeiten':'Ansehen';}
async function run(action,button){
  if(button)button.disabled=true;
  try{await action();}catch(error){if(dialog.open)showError(error,'Freigabe konnte nicht geändert werden',status);}
  finally{if(button)button.disabled=false;}
}
async function refresh(id){
  const seq=++requestId;
  const {members,invites}=await request(base(id));
  if(!dialog.open||seq!==requestId||current?.id!==id)return;
  showMembers(id,members);showInvites(id,invites);
}
function emptyRow(text){const row=document.createElement('li');row.className='muted';row.textContent=text;return row;}
function revokeButton(id,type,entry){
  const remove=document.createElement('button');
  remove.type='button';remove.className='button secondary';remove.textContent='Entfernen';
  remove.setAttribute('aria-label','Zugriff für '+entry.email+' entfernen');
  remove.addEventListener('click',()=>run(async()=>{
    if(!await askAction({title:type==='members'?'Zugriff entziehen':'Einladung widerrufen',message:entry.email,accept:'Entfernen'}))return;
    await request(base(id)+'/'+type+'/'+entry.id,{method:'DELETE',body:'{}'});
    if(dialog.open&&current?.id===id){link.hidden=true;link.querySelector('input').value='';status.textContent='Zugriff entfernt.';await refresh(id);}
  },remove));
  return remove;
}
function showMembers(id,members){
  const list=dialog.querySelector('[data-members]');
  list.replaceChildren();
  for(const member of members){
    const row=document.createElement('li'),email=document.createElement('span'),role=document.createElement('select');
    email.textContent=member.email;role.setAttribute('aria-label','Rolle für '+member.email);
    role.append(new Option('Ansehen','viewer'),new Option('Bearbeiten','editor'));role.value=member.role;
    role.addEventListener('change',()=>run(async()=>{
      try{await request(base(id)+'/members/'+member.id,{method:'PATCH',body:JSON.stringify({role:role.value})});status.textContent='Rolle aktualisiert.';await refresh(id);}
      catch(error){role.value=member.role;throw error;}
    },role));
    row.append(email,role,revokeButton(id,'members',member));list.append(row);
  }
  if(!members.length)list.append(emptyRow('Nur du hast Zugriff.'));
}
function showInvites(id,invites){
  const list=dialog.querySelector('[data-invites]');list.replaceChildren();
  for(const invite of invites){
    const row=document.createElement('li'),email=document.createElement('span');
    email.textContent=invite.email+' · '+roleLabel(invite.role);
    row.append(email,revokeButton(id,'invites',invite));list.append(row);
  }
  if(!invites.length)list.append(emptyRow('Keine offenen Einladungen.'));
}
form.addEventListener('submit',event=>{
  event.preventDefault();
  const id=current?.id;if(!id)return;
  const button=form.querySelector('button');
  run(async()=>{
    const {url}=await request(base(id)+'/invites',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(form)))});
    if(!dialog.open||id!==current?.id)return;
    link.hidden=false;link.querySelector('input').value=url;link.querySelector('button').textContent='Kopieren';
    form.reset();status.textContent='Der Link ist sieben Tage gültig.';await refresh(id);
  },button);
});
link.querySelector('button').addEventListener('click',async event=>{
  const button=event.currentTarget,input=link.querySelector('input');
  try{await navigator.clipboard.writeText(input.value);button.textContent='Kopiert';}
  catch{input.focus();input.select();}
});
dialog.addEventListener('close',()=>{requestId++;link.querySelector('input').value='';current=null;});
export function openProjectSharing(page){
  if(!page?.id||!['owner',undefined].includes(page.role)||dialog.open)return;
  current=page;form.reset();link.hidden=true;status.textContent='Freigaben werden geladen …';
  dialog.querySelectorAll('ul').forEach(list=>list.replaceChildren());
  dialog.showModal();
  run(async()=>{await refresh(page.id);if(dialog.open&&current?.id===page.id)status.textContent='';});
}
const toolbar=document.querySelector('#project-actions .publish-menu-items');
const trigger=document.createElement('button');
trigger.type='button';trigger.className='button secondary';trigger.textContent='Freigeben';trigger.hidden=true;
toolbar.prepend(trigger);
let activePage;
window.addEventListener('xlpm-editor-project',event=>{
  activePage=event.detail;
  trigger.hidden=!activePage?.id||!['owner',undefined].includes(activePage.role);
});
trigger.addEventListener('click',()=>openProjectSharing(activePage));
