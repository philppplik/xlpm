import {request,showError} from './app-errors.js';
import {askAction} from './xlpm-dialog.js';

export function setupProjectBackend(container,getProject,save){
  const panel=document.createElement('details');
  panel.className='project-backend';
  panel.innerHTML=`
    <summary>Backend</summary>
    <div class="backend-main">
      <div class="backend-heading"><h3>Projektdatenbank</h3><a href="https://xlpm.de/documentation/datenbank" target="_blank" rel="noopener">Dokumentation ↗</a></div>
      <div class="backend-save" hidden><p>Speichere das Projekt, um seine Datenbank einzurichten.</p><button type="button" class="button primary">Projekt speichern</button></div>
      <div class="backend-content" hidden>
        <form class="backend-inline" data-add-collection><label>Neue Sammlung<input name="slug" placeholder="z. B. produkte" required maxlength="48" pattern="[a-z][a-z0-9-]*"></label><button class="button secondary">Anlegen</button></form>
        <div class="backend-grid">
          <nav class="backend-collections" aria-label="Sammlungen"></nav>
          <section data-backend-data hidden>
            <div class="backend-heading"><h4 data-collection-name></h4><button type="button" class="button primary" data-new-record>Datensatz anlegen</button></div>
            <div class="backend-options"><label><input type="checkbox" data-public-read> Öffentlich lesbar</label><button type="button" class="button secondary" data-delete-collection>Sammlung löschen</button></div>
            <div class="backend-endpoint"><code data-endpoint></code><button type="button" class="button secondary" data-copy-endpoint>Adresse kopieren</button></div>
            <ul class="backend-records" aria-label="Datensätze"></ul>
            <div class="backend-pagination"><button class="button secondary" type="button" data-previous>Zurück</button><button class="button secondary" type="button" data-next>Weitere laden</button></div>
          </section>
        </div>
        <details class="backend-keys"><summary>API-Schlüssel</summary>
          <p class="muted">Schlüssel nur serverseitig verwenden. Für öffentliche Lesezugriffe genügt die Freigabe an der Sammlung.</p>
          <form class="backend-inline" data-new-key><label>Name<input name="label" maxlength="60" required placeholder="z. B. Produktkatalog"></label><label>Zugriff<select name="scope"><option value="read">Lesen</option><option value="write">Lesen und schreiben</option></select></label><button class="button secondary">Erstellen</button></form>
          <ul data-key-list></ul>
        </details>
        <details class="backend-keys" data-secrets hidden><summary>Projekt-Secrets</summary>
          <form class="backend-inline" data-secret-form autocomplete="off">
            <label>Name<input name="secretName" required maxlength="64" pattern="[A-Z_][A-Z0-9_]*" placeholder="API_TOKEN"></label>
            <label>Wert<input name="secretValue" type="password" required maxlength="8192" autocomplete="new-password"></label>
            <button class="button secondary">Speichern</button>
          </form>
          <ul data-secret-list></ul>
        </details>
        <details class="backend-keys" data-runtimes hidden><summary>Isolierte Runtimes</summary>
          <p class="muted">Verbinde einen eigenen Wasmer-Dienst und wähle seine Secrets.</p>
          <form class="backend-inline" data-runtime-form autocomplete="off">
            <label>Sprache<select name="language"><option value="typescript">TypeScript</option><option value="python">Python</option></select></label>
            <fieldset data-runtime-options><legend>Secrets freigeben</legend></fieldset>
            <button class="button secondary">Runtime-Schlüssel ausstellen</button>
          </form>
          <label data-runtime-issued hidden>Runtime-Schlüssel jetzt kopieren<input readonly spellcheck="false" autocomplete="off"></label>
          <ul data-runtime-list></ul>
          <a href="https://www.xlpm.de/documentation/runtimes" target="_blank" rel="noopener">Runtime verbinden ↗</a>
        </details>
      </div>
      <p class="muted" role="status"></p>
    </div>`;
  container.before(panel);
  const shortcut=document.createElement('button');shortcut.type='button';shortcut.id='project-backend-action';shortcut.className='button secondary';shortcut.textContent='Backend';
  document.querySelector('#project-actions .publish-menu-items').prepend(shortcut);
  shortcut.addEventListener('click',()=>{panel.open=true;panel.querySelector('summary').focus({preventScroll:true});panel.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});});
  const style=document.createElement('link');style.rel='stylesheet';style.href='/project-backend.css';document.head.append(style);
  const $=selector=>panel.querySelector(selector);
  const status=$('[role=status]'), content=$('.backend-content'), placeholder=$('.backend-save');
  const apiUrl='https://api.xlpm.de/v1';
  const base=id=>'/api/projects/'+encodeURIComponent(id)+'/backend';
  let id=null, current=null, offset=0, nextOffset=null, collections=[], busy=false, generation=0, recordRequest=0;
  function reset(){
    ++generation;++recordRequest;id=getProject();current=null;offset=0;nextOffset=null;collections=[];
    content.hidden=true;placeholder.hidden=Boolean(id);status.textContent='';
    $('[data-backend-data]').hidden=true;$('[data-key-list]').replaceChildren();$('.backend-records').replaceChildren();
    $('.backend-collections').replaceChildren();$('.backend-keys').open=false;
    $('[data-secrets]').hidden=true;$('[data-secrets]').open=false;$('[data-secret-form]').reset();$('[data-secret-list]').replaceChildren();
    runtimePanel.hidden=true;runtimePanel.open=false;runtimeForm.reset();runtimeList.replaceChildren();clearRuntimeKey();
    if(panel.open)run(load);
  }
  window.addEventListener('xlpm-editor-project',reset);
  panel.addEventListener('toggle',()=>{if(panel.open){if(getProject()!==id)reset();else run(load);}});
  async function run(action){
    const started=generation;
    try{await action();}
    catch(error){if(started===generation)showError(error,'Backend-Aktion fehlgeschlagen',status);}
  }
  function makeButton(label,action,accent='secondary'){
    const button=document.createElement('button');button.type='button';button.className='button '+accent;button.textContent=label;button.addEventListener('click',()=>run(action));return button;
  }
  const secrets=$('[data-secrets]'),secretForm=$('[data-secret-form]');
  const runtimePanel=$('[data-runtimes]'),runtimeForm=$('[data-runtime-form]'),runtimeList=$('[data-runtime-list]');
  const runtimeIssued=$('[data-runtime-issued]'),runtimeKey=runtimeIssued.querySelector('input');
  const runtimeLabel={typescript:'TypeScript',python:'Python'};
  let runtimeBindings=[],availableSecrets=[];
  const clearRuntimeKey=()=>{runtimeIssued.hidden=true;runtimeKey.value='';};
  function renderRuntimeOptions(){
    const existing=runtimeBindings.find(item=>item.language===runtimeForm.elements.language.value);
    const group=$('[data-runtime-options]');
    for(const label of group.querySelectorAll('label'))label.remove();
    for(const name of availableSecrets){
      const label=document.createElement('label'),check=document.createElement('input');
      check.type='checkbox';check.name='secrets';check.value=name;check.checked=existing?.secret_names.includes(name)||false;
      label.append(check,document.createTextNode(' '+name));group.append(label);
    }
    runtimeForm.querySelector('button').disabled=!availableSecrets.length;
  }
  async function loadRuntimes(){
    const started=generation,path=base(id)+'/runtimes';
    const {runtimes}=await request(path);
    if(started!==generation)return;
    runtimeBindings=runtimes;
    runtimeList.replaceChildren();
    for(const runtime of runtimeBindings){
      const row=document.createElement('li'),label=document.createElement('span');
      label.textContent=runtimeLabel[runtime.language]+' · '+runtime.secret_names.join(', ');
      row.append(label,makeButton('Widerrufen',async()=>{
        if(!await askAction({title:'Runtime-Schlüssel widerrufen',message:runtimeLabel[runtime.language],accept:'Widerrufen'})||started!==generation)return;
        await request(path+'/'+runtime.language,{method:'DELETE',body:'{}'});
        if(started===generation){clearRuntimeKey();await loadRuntimes();}
      }));
      runtimeList.append(row);
    }
    runtimePanel.hidden=false;
    renderRuntimeOptions();
  }
  runtimePanel.addEventListener('toggle',()=>{if(!runtimePanel.open)clearRuntimeKey();});
  runtimeForm.elements.language.addEventListener('change',()=>{clearRuntimeKey();renderRuntimeOptions();});
  runtimeForm.addEventListener('submit',event=>{
    event.preventDefault();
    const started=generation,selected=new FormData(runtimeForm),language=selected.get('language'),names=selected.getAll('secrets');
    run(async()=>{
      if(runtimeBindings.some(item=>item.language===language)&&
        !await askAction({title:'Runtime-Schlüssel ersetzen',message:'Der bisherige Schlüssel für '+runtimeLabel[language]+' wird sofort widerrufen.',accept:'Ersetzen'}))return;
      if(started!==generation)return;
      clearRuntimeKey();
      const button=runtimeForm.querySelector('button');
      button.disabled=true;
      try{
        const {token}=await request(base(id)+'/runtimes/'+language,{method:'PUT',body:JSON.stringify({secrets:names})});
        if(started!==generation)return;
        runtimeKey.value=token;runtimeIssued.hidden=false;runtimeKey.select();
        await loadRuntimes();
      }finally{if(started===generation)button.disabled=!availableSecrets.length;}
    });
  });
  async function loadSecrets(){
    if(!id)return;
    const started=generation;
    try{
      const data=await request(base(id)+'/secrets');
      if(started!==generation)return;
      secrets.hidden=false;
      const list=$('[data-secret-list]');
      list.replaceChildren();
      for(const secret of data.secrets){
        const row=document.createElement('li'),name=document.createElement('code');
        name.textContent=secret.name;
        row.append(name,makeButton('Ersetzen',()=>{
          secretForm.elements.secretName.value=secret.name;
          secretForm.elements.secretValue.focus();
        }),makeButton('Löschen',async()=>{
          if(!await askAction({title:'Secret löschen',message:secret.name,accept:'Löschen'})||started!==generation)return;
          await request(base(id)+'/secrets/'+encodeURIComponent(secret.name),{method:'DELETE',body:'{}'});
          if(started===generation)await loadSecrets();
        }));
        list.append(row);
      }
      availableSecrets=data.secrets.map(secret=>secret.name);
      await loadRuntimes();
    }catch(error){if(error.status!==404)throw error;}
  }
  secretForm.addEventListener('submit',event=>{
    event.preventDefault();
    const started=generation,button=secretForm.querySelector('button');
    button.disabled=true;
    run(async()=>{
      try{
        const {secretName,secretValue}=secretForm.elements;
        await request(base(id)+'/secrets/'+encodeURIComponent(secretName.value),{method:'PUT',body:JSON.stringify({value:secretValue.value})});
        if(started===generation){secretForm.reset();status.textContent='Secret gespeichert.';await loadSecrets();}
      }finally{button.disabled=false;}
    });
  });
  async function load(select=current){
    if(!id){content.hidden=true;placeholder.hidden=false;return;}
    const thisId=id,activeGeneration=generation;
    status.textContent='Datenbank wird geladen …';
    const data=await request(base(id));
    if(id!==thisId||activeGeneration!==generation)return;
    collections=data.collections||[];
    current=collections.some(row=>row.slug===select)?select:collections[0]?.slug;
    content.hidden=false;placeholder.hidden=true;
    renderKeys(data.keys||[]);renderCollections();
    status.textContent=collections.length?'':'Lege deine erste Sammlung an.';
    await Promise.all([loadRecords(),loadSecrets()]);
  }
  function renderCollections(){
    const nav=$('.backend-collections');nav.replaceChildren();
    for(const row of collections){
      const button=makeButton(row.slug,async()=>{current=row.slug;offset=0;renderCollections();await loadRecords();});
      button.setAttribute('aria-pressed',String(current===row.slug));
      nav.append(button);
    }
  }
  function recordsPath(project=id,collection=current){return base(project)+'/collections/'+encodeURIComponent(collection)+'/records';}
  async function loadRecords(){
    const selected=current,thisIssue=++recordRequest,idAtRequest=id;
    $('[data-backend-data]').hidden=!selected;
    if(!selected)return;
    $('[data-collection-name]').textContent=selected;
    const group=collections.find(row=>row.slug===selected);
    $('[data-public-read]').checked=Boolean(group?.public_read);
    $('[data-endpoint]').textContent=apiUrl+'/projects/'+id+'/collections/'+selected+'/records';
    const list=$('.backend-records');list.replaceChildren();
    const {records,nextOffset:next}=await request(recordsPath()+'?limit=20&offset='+offset);
    if(thisIssue!==recordRequest||idAtRequest!==id)return;
    nextOffset=next;
    $('[data-previous]').hidden=offset===0;$('[data-next]').hidden=nextOffset===null;
    if(!records.length){
      const empty=document.createElement('li');empty.textContent='Noch keine Datensätze.';list.append(empty);
    }
    for(const record of records){
      const row=document.createElement('li'), value=document.createElement('code'),actions=document.createElement('div');
      value.textContent=JSON.stringify(record.data);value.title=record.id;
      const path=recordsPath()+'/'+record.id,expected=generation;
      actions.append(
        makeButton('Bearbeiten',()=>openRecord(record)),
        makeButton('Löschen',async()=>{
          if(!await askAction({title:'Datensatz löschen',message:'Der Datensatz wird dauerhaft entfernt.',accept:'Löschen'})||expected!==generation)return;
          await request(path,{method:'DELETE',body:'{}'});if(expected===generation){offset=0;await loadRecords();}announceUsage();
        })
      );
      row.append(value,actions);list.append(row);
    }
  }
  const recordDialog=document.createElement('dialog');
  recordDialog.className='xlpm-action-dialog backend-record-dialog';
  recordDialog.setAttribute('aria-labelledby','backend-record-title');
  recordDialog.innerHTML=' <form><h2 id="backend-record-title">Datensatz</h2><label>JSON-Daten<textarea required rows="10" maxlength="32000" spellcheck="false"></textarea></label><p role="alert"></p><div class="actions"><button type="button" class="button secondary" data-cancel>Abbrechen</button><button class="button primary">Speichern</button></div></form>';
  document.body.append(recordDialog);
  const textarea=recordDialog.querySelector('textarea'),editorForm=recordDialog.querySelector('form'),editorStatus=recordDialog.querySelector('[role=alert]');
  let activeEdit;
  function openRecord(record){
    activeEdit={path:recordsPath()+(record?'/'+record.id:''),method:record?'PUT':'POST',generation};
    textarea.value=JSON.stringify(record?.data||{},null,2);
    editorStatus.textContent='';recordDialog.showModal();textarea.focus();
  }
  editorForm.querySelector('[data-cancel]').addEventListener('click',()=>recordDialog.close());
  editorForm.addEventListener('submit',async event=>{
    event.preventDefault();
    const submit=editorForm.querySelector('button.button.primary');
    const editing=activeEdit;
    let data;
    try{data=JSON.parse(textarea.value);if(!data||Array.isArray(data)||typeof data!=='object')throw Error();}
    catch{editorStatus.textContent='Gib ein gültiges JSON-Objekt ein, zum Beispiel {"titel":"Hallo"}.';return;}
    submit.disabled=true;
    try{
      await request(editing.path,{method:editing.method,body:JSON.stringify({data})});
      recordDialog.close();announceUsage();
      if(editing.generation===generation){offset=0;await loadRecords();}
    }catch(error){editorStatus.textContent=error.message;showError(error,'Datensatz konnte nicht gespeichert werden');}
    finally{submit.disabled=false;}
  });
  $('[data-new-record]').addEventListener('click',()=>openRecord());
  $('[data-previous]').addEventListener('click',()=>{offset=Math.max(0,offset-20);run(loadRecords);});
  $('[data-next]').addEventListener('click',()=>{if(nextOffset!==null){offset=nextOffset;run(loadRecords);}});
  $('[data-copy-endpoint]').addEventListener('click',()=>run(async()=>{await navigator.clipboard.writeText($('[data-endpoint]').textContent);status.textContent='API-Adresse kopiert.';}));
  $('.backend-save button').addEventListener('click',()=>run(async()=>{await save();if(getProject()!==id)reset();}));
  $('[data-add-collection]').addEventListener('submit',event=>{
    event.preventDefault();const form=event.currentTarget;
    mutate(form,async()=>{
      const before=generation;
      const {collection}=await request(base(id)+'/collections',{method:'POST',body:JSON.stringify({slug:new FormData(form).get('slug')})});
      if(generation!==before)return;form.reset();offset=0;await load(collection.slug);
    });
  });
  $('[data-public-read]').addEventListener('change',event=>{
    const checkbox=event.currentTarget,selected=current,project=id;
    const next=checkbox.checked;checkbox.disabled=true;
    run(async()=>{
      try{
        if(next&&!await askAction({title:'Sammlung öffentlich machen',message:'Alle enthaltenen Datensätze sind danach ohne Anmeldung abrufbar.',accept:'Freigeben'})){checkbox.checked=false;return;}
        if(project!==id||selected!==current)return;
        await request(base(project)+'/collections/'+encodeURIComponent(selected),{method:'PATCH',body:JSON.stringify({publicRead:next})});
        if(project===id)await load(selected);
      }catch(error){if(project===id&&selected===current)checkbox.checked=!next;throw error;}
      finally{checkbox.disabled=false;}
    });
  });
  $('[data-delete-collection]').addEventListener('click',()=>run(async()=>{
    const selected=current,project=id;
    if(!await askAction({title:'Sammlung löschen',message:'Alle Datensätze in „'+selected+'“ werden gelöscht.',accept:'Sammlung löschen'}))return;
    if(project!==id)return;
    await request(base(project)+'/collections/'+encodeURIComponent(selected),{method:'DELETE',body:'{}'});
    if(project===id){offset=0;await load(null);}announceUsage();
  }));
  function mutate(form,fn){
    const button=form.querySelector('button');
    if(busy)return;
    busy=true;button.disabled=true;
    run(async()=>{try{await fn();}finally{busy=false;button.disabled=false;}});
  }
  const keyDialog=document.createElement('dialog');
  keyDialog.className='xlpm-action-dialog backend-token-dialog';
  keyDialog.setAttribute('aria-labelledby','backend-token-title');
  keyDialog.innerHTML='<form method="dialog"><h2 id="backend-token-title">API-Schlüssel kopieren</h2><p>Der vollständige Schlüssel wird nur jetzt angezeigt.</p><textarea readonly rows="3" aria-label="Neuer API-Schlüssel"></textarea><div class="actions"><button type="button" class="button secondary">Kopieren</button><button class="button primary">Schließen</button></div></form>';
  document.body.append(keyDialog);
  const token=keyDialog.querySelector('textarea');
  keyDialog.addEventListener('close',()=>{token.value='';});
  keyDialog.querySelector('button[type=button]').addEventListener('click',async event=>{
    try{await navigator.clipboard.writeText(token.value);keyDialog.querySelector('button[type=button]').textContent='Kopiert';}
    catch{token.focus();token.select();}
  });
  $('[data-new-key]').addEventListener('submit',event=>{
    event.preventDefault();const form=event.currentTarget;
    mutate(form,async()=>{
      const before=generation;
      const data=await request(base(id)+'/keys',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(form)))});
      if(generation!==before)return;
      form.reset();token.value=data.token;keyDialog.querySelector('button[type=button]').textContent='Kopieren';keyDialog.showModal();
      const list=await request(base(id));if(generation===before)renderKeys(list.keys);
    });
  });
  function renderKeys(keys){
    const list=$('[data-key-list]');list.replaceChildren();
    for(const key of keys){
      const row=document.createElement('li'),label=document.createElement('span'),project=id;
      label.textContent=key.label+' · '+(key.scope==='write'?'Lesen und schreiben':'Lesen');
      row.append(label,makeButton('Widerrufen',async()=>{
        if(!await askAction({title:'API-Schlüssel widerrufen',message:'Verbindungen mit diesem Schlüssel verlieren sofort den Zugriff.',accept:'Widerrufen'})||id!==project)return;
        await request(base(project)+'/keys/'+key.id,{method:'DELETE',body:'{}'});
        const data=await request(base(project));if(id===project)renderKeys(data.keys);
      }));
      list.append(row);
    }
  }
  function announceUsage(){window.dispatchEvent(new Event('xlpm-usage-changed'));}
}
