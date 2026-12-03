import {request, showError} from './app-errors.js';
import {askAction} from './xlpm-dialog.js';

const form = document.querySelector('#workspace-settings');
const status = document.querySelector('#settings-status');
const retry = document.querySelector('#settings-retry');
const keys=document.querySelector('#workspace-keys'), keyForm=document.querySelector('#workspace-key-form');
const issued=keys.querySelector('#workspace-key-issued'), keyStatus=keys.querySelector('[role=status]');
const keyList=keys.querySelector('ul'), keyPath='/api/workspace-keys';
const defaults = {startView: 'dashboard', projectSort: 'recent', autoPreview:true};
let preferences = defaults;
let generation = 0;

export function resetSettings() {
  generation++;
  preferences = defaults;
  form.elements.options.disabled = true;
  status.textContent = '';
  retry.hidden = true;
  keys.open=false;
  issued.hidden=true;issued.querySelector('input').value='';
  keyList.replaceChildren();keyStatus.textContent='';
}
function apply(settings) {
  preferences = settings;
  form.elements.startView.value = settings.startView;
  form.elements.projectSort.value = settings.projectSort;
  form.elements.autoPreview.checked=settings.autoPreview!==false;
}
export async function loadSettings() {
  resetSettings();
  const current = generation;
  try {
    const settings = await request('/api/account/settings');
    if (generation === current) {
      apply(settings);
      form.elements.options.disabled = false;
    }
  } catch (error) {
    if (generation === current) {
      showError(error, 'Einstellungen konnten nicht geladen werden', status);
      retry.hidden = false;
    }
  }
  return preferences.startView;
}
export function orderProjects(projects) {
  return preferences.projectSort === 'name'
    ? projects.slice().sort((a, b) => a.title.localeCompare(b.title, 'de', {numeric: true, sensitivity: 'base'}))
    : projects;
}
export const autoPreviewEnabled=()=>preferences.autoPreview!==false;
export function projectListTitle() {
  return preferences.projectSort === 'name' ? 'Projekte nach Name' : 'Zuletzt bearbeitet';
}
retry.addEventListener('click', loadSettings);
form.addEventListener('submit', async event => {
  event.preventDefault();
  const current = generation;
  const body = {startView: form.elements.startView.value, projectSort: form.elements.projectSort.value, autoPreview:form.elements.autoPreview.checked};
  form.elements.options.disabled = true;
  status.textContent = 'Wird gespeichert …';
  try {
    const settings = await request('/api/account/settings', {method: 'PUT', body: JSON.stringify(body)});
    if (generation === current) {
      apply(settings);
      status.textContent = 'Einstellungen gespeichert.';
    }
  } catch (error) {
    if (generation === current) showError(error, 'Speichern fehlgeschlagen', status);
  } finally {
    if (generation === current) form.elements.options.disabled = false;
  }
});

async function loadKeys(){
  const current=generation;
  try{
    const data=await request(keyPath);
    if(current!==generation||!keys.open)return;
    keyList.replaceChildren();
    for(const key of data.keys){
      const row=document.createElement('li'),label=document.createElement('span'),button=document.createElement('button');
      label.textContent=key.label+' · '+key.scopes.join(', ');
      button.type='button';button.className='button secondary';button.textContent='Widerrufen';
      button.addEventListener('click',async()=>{
        if(!await askAction({title:'Schlüssel widerrufen',message:key.label,accept:'Widerrufen'})||current!==generation)return;
        try{await request(keyPath+'/'+key.id,{method:'DELETE',body:'{}'});if(current===generation)await loadKeys();}
        catch(error){if(current===generation)showError(error,'Widerrufen fehlgeschlagen',keyStatus);}
      });
      row.append(label,button);keyList.append(row);
    }
  }catch(error){if(current===generation)showError(error,'API-Schlüssel konnten nicht geladen werden',keyStatus);}
}
keys.addEventListener('toggle',()=>{
  if(keys.open)loadKeys();
  else{issued.hidden=true;issued.querySelector('input').value='';}
});
keyForm.addEventListener('submit',async event=>{
  event.preventDefault();
  const current=generation,button=keyForm.querySelector('button'),input=new FormData(keyForm);
  button.disabled=true;
  try{
    const data=await request(keyPath,{method:'POST',body:JSON.stringify({label:input.get('label'),scopes:input.getAll('scope')})});
    if(current!==generation)return;
    keys.open=true;
    issued.querySelector('input').value=data.token;issued.hidden=false;
    issued.querySelector('input').select();
    keyStatus.textContent='Der Schlüssel wird einmal angezeigt.';
    keyForm.reset();await loadKeys();
  }catch(error){if(current===generation)showError(error,'Schlüssel konnte nicht erstellt werden',keyStatus);}
  finally{button.disabled=false;}
});
