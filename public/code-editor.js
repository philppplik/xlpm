import {chooseTemplate} from './template-picker.js';
import {autoPreviewEnabled} from './account-settings.js';
import {detectPublishSignals} from './legal-pages.js';
import {mountLegalPages} from './legal-pages-panel.js';
import {setupProjectBackend} from './project-backend.js';
import {inspectNodeProject,publicationSources} from './node-project.js';
import {request as api,showError} from './app-errors.js';
import {MAX_UPLOAD,stageFile,discardFile,unpackProjectZip} from './large-uploads.js';
import {validProjectPath,privateProjectPath} from './project-paths.js';
import {isImageFile,imageType,uploadToProject,inlineCssImages,inlineProjectImages} from './editor-assets.js';
import {askAction} from './xlpm-dialog.js';
import {attachFileMenu} from './context-menu.js';
const $=s=>document.querySelector(s);
const unpublishButton=document.createElement('button');
unpublishButton.type='button';unpublishButton.className='secondary';unpublishButton.textContent='Veröffentlichung zurückziehen';
unpublishButton.addEventListener('click',async()=>{
 if(!current?.id){inform('Speichere zuerst dein Projekt.');return}
 if(!confirm('Veröffentlichung zurückziehen? Entwurf und Versionen bleiben erhalten.'))return;
 const pageId=current.id;
 unpublishButton.disabled=true;
 try {
   await api('/api/pages/'+encodeURIComponent(pageId)+'/unpublish',{method:'POST',body:'{}'});
   if(current?.id!==pageId)return;
   current.published_at=null;
   updatePublishActions();
   inform('Veröffentlichung zurückgezogen. Entwurf und Versionen bleiben erhalten.');
   if(!$('#code-history').hidden)await loadCodeHistory();
 } catch(error){showError(error)} finally{unpublishButton.disabled=false}
});
const publishButton=$('#code-publish'),draftButton=$('#code-save'),historyButton=$('#code-history-toggle');
publishButton.classList.remove('secondary','button--secondary');
publishButton.classList.add('primary','button--primary');
const actionGroup=document.createElement('div');
actionGroup.className='publish-actions';
const liveLink=document.createElement('a');
liveLink.className='button button--secondary secondary live-page-link';
liveLink.textContent='Live-Seite öffnen';
liveLink.target='_blank';
liveLink.rel='noopener noreferrer';
const moreActions=$('#project-actions');
const menuItems=moreActions.querySelector('div');
const exportButton=document.createElement('button');
exportButton.type='button';exportButton.className='secondary';exportButton.textContent='Projekt als ZIP herunterladen';
exportButton.addEventListener('click',async()=>{
  if(uploading){inform('Warte, bis der Datei-Upload abgeschlossen ist.');return;}
  exportButton.disabled=true;
  try{
    if(!current?.id||window.xlpmCodeDirty){
      if(!await askAction({title:'Projekt exportieren',message:'Speichere die aktuellen Dateien und lade anschließend das ZIP herunter.',accept:'Speichern und herunterladen'}))return;
      await save();
    }
    if(window.xlpmCodeDirty)throw Error('Die Dateien wurden während des Speicherns geändert. Versuche es erneut.');
    const download=document.createElement('a');
    download.href='/api/pages/'+encodeURIComponent(current.id)+'/export.zip';
    download.download='';
    download.click();
    inform('ZIP-Download gestartet.');
  }catch(error){showError(error,'ZIP-Export fehlgeschlagen');}
  finally{exportButton.disabled=false;}
});
menuItems.append(draftButton,historyButton,exportButton,unpublishButton);
menuItems.addEventListener('click',()=>{moreActions.open=false;if(moreActions.contains(document.activeElement))moreActions.querySelector('summary').focus()});
moreActions.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&moreActions.open){moreActions.open=false;moreActions.querySelector('summary').focus()}
});
document.addEventListener('click',event=>{if(!moreActions.contains(event.target))moreActions.open=false});
menuItems.prepend(liveLink);
publishButton.before(actionGroup);
actionGroup.append(publishButton,moreActions);
const brandingInfo=document.createElement('div');
brandingInfo.className='branding-info';
brandingInfo.innerHTML='<label class="branding-toggle"><input type="checkbox" checked disabled role="switch"><span>xlpm Branding anzeigen</span></label><p>Im kostenlosen Tarif ist das Branding fest aktiviert.</p>';
document.querySelector('#code-editor .code-settings').append(brandingInfo);
let current=null,files=[],active=null,previewTimer,codeMirror=null;
let publicationUrl=null;
function updatePublishActions(){
  const published=Boolean(current?.published_at);
  publishButton.textContent=!current?.id?'Projekt erstellen':published?'Neu veröffentlichen':'Veröffentlichen';
  unpublishButton.hidden=!published||viewer();
  liveLink.hidden=!published||!publicationUrl;
  if(published&&publicationUrl)liveLink.href=publicationUrl;
  else liveLink.removeAttribute('href');
}
updatePublishActions();
let emptyFolders=new Set(),expandedFolders=new Set(),fileRevision=null;
const imageViewer=document.createElement('div');imageViewer.className='editor-image-viewer';imageViewer.hidden=true;$('#source').after(imageViewer);
const assetStyle=document.createElement('link');assetStyle.rel='stylesheet';assetStyle.href='/editor-assets.css';document.head.append(assetStyle);
const uploadProgress=document.createElement('progress');uploadProgress.max=1;uploadProgress.hidden=true;uploadProgress.setAttribute('aria-label','Datei-Upload');$('.workbench-uploads').append(uploadProgress);
const fileStyle=document.createElement('link');fileStyle.rel='stylesheet';fileStyle.href='/file-manager.css';document.head.append(fileStyle);
const previewStyle=document.createElement('link');previewStyle.rel='stylesheet';previewStyle.href='/editor-preview.css';document.head.append(previewStyle);
const publicationStyle=document.createElement('link');publicationStyle.rel='stylesheet';publicationStyle.href='/publication-panel.css';document.head.append(publicationStyle);
// Keep the sandboxed preview at a real device width; scale its frame to fit the panel.
const previewFrame=$('#code-preview'),previewWrap=previewFrame.parentElement;
const layout=$('.code-layout'),previewSelect=$('#preview-page'),paneSwitch=$('.workbench-switch');
const projectDomains=$('#subdomain-heading').closest('section');
projectDomains.before(paneSwitch,layout);
function selectPane(name){
  layout.dataset.activePane=name;
  for(const button of paneSwitch.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.pane===name));
}
paneSwitch.addEventListener('click',event=>{const name=event.target.closest('button')?.dataset.pane;if(name)selectPane(name);});
$('#expand-preview').addEventListener('click',event=>{
  const button=event.currentTarget,expanded=layout.dataset.previewExpanded!=='true';
  layout.dataset.previewExpanded=String(expanded);
  button.setAttribute('aria-pressed',String(expanded));
  button.textContent=expanded?'Verkleinern':'Vergrößern';
  if(expanded)selectPane('preview');
});
for(const button of document.querySelectorAll('[data-open-upload]'))button.addEventListener('click',()=>document.getElementById(button.dataset.openUpload).click());
$('#file-search').addEventListener('input',()=>render());
$('#refresh-preview').addEventListener('click',()=>preview());
$('#copy-source').addEventListener('click',async event=>{
  const button=event.currentTarget,file=files.find(item=>item.path===active);
  if(!file)return;
  try{await navigator.clipboard.writeText(file.content);button.textContent='Kopiert';setTimeout(()=>{button.textContent='Code kopieren';},1400);}
  catch(error){showError(error,'Code konnte nicht kopiert werden');}
});
const runtimeInfo=document.createElement('p');runtimeInfo.className='project-runtime-summary';runtimeInfo.hidden=true;paneSwitch.before(runtimeInfo);
let previewPath='index.html';
previewSelect.addEventListener('change',()=>{previewPath=previewSelect.value;preview();});
function updatePreviewPages(){
  const runtime=inspectNodeProject(files);
  runtimeInfo.hidden=runtime.kind!=='node';
  if(runtime.kind==='node'){
    const deps=Number.isInteger(runtime.dependencyCount)?' · '+runtime.dependencyCount+' npm-Abhängigkeiten':'';
    runtimeInfo.textContent='Node.js-Projekt'+deps+' · '+(runtime.staticReady?'public/ kann veröffentlicht werden.':'Für eine statische Veröffentlichung fehlt public/index.html.')+' Der Server benötigt ein separates Wasmer-Deployment.';
  }
  const pages=files.filter(file=>!file.blobId&&!privateProjectPath(file.path)&&file.path.startsWith(runtime.publicRoot)&&/\.html?$/i.test(file.path));
  if(!pages.some(file=>file.path===previewPath))previewPath=pages.find(file=>file.path===runtime.indexPath)?.path||pages[0]?.path||'';
  previewSelect.replaceChildren();
  for(const {path} of pages)previewSelect.add(new Option(path,path));
  if(!pages.length)previewSelect.add(new Option('Keine Vorschau-Datei',''));
  previewSelect.value=previewPath;
  previewSelect.disabled=!pages.length;
}
function fileKind(icon){
  const badge=document.createElement('span');badge.className='file-kind';badge.textContent=icon;badge.setAttribute('aria-hidden','true');return badge;
}
function showFileMeta(file){
  const footer=$('#code-file-meta');
  const size=file?.size===undefined?null:new Intl.NumberFormat('de-DE',{style:'unit',unit:'megabyte',maximumFractionDigits:2}).format(file.size/1e6);
  footer.textContent=file?[privateProjectPath(file.path)?'Privat':null,size||(!isImageFile(file)?(file.content.split('\n').length+' Zeilen'):null)].filter(Boolean).join(' · '):'Wähle eine Datei aus.';
}
const previewControls=document.createElement('div');previewControls.className='preview-controls';previewControls.setAttribute('role','group');previewControls.setAttribute('aria-label','Vorschaugröße');
const previewStage=document.createElement('div');previewStage.className='preview-stage';previewWrap.insertBefore(previewControls,previewFrame);previewWrap.insertBefore(previewStage,previewFrame);previewStage.append(previewFrame);
const previewSizes=[['Desktop',1440],['Tablet',768],['Mobil',375]];let previewWidth=1440;
function sizePreview(){const available=previewStage.clientWidth,height=previewStage.clientHeight;if(!available||!height)return;const scale=Math.min(1,available/previewWidth);previewFrame.style.width=previewWidth+'px';previewFrame.style.height=(height/scale)+'px';previewFrame.style.transform='scale('+scale+')';previewFrame.style.left=((available-previewWidth*scale)/2)+'px'}
for(const [name,width] of previewSizes){const button=document.createElement('button');button.type='button';button.textContent=name;button.title=width+' Pixel breite Vorschau';button.setAttribute('aria-pressed',String(width===previewWidth));button.addEventListener('click',()=>{previewWidth=width;for(const other of previewControls.children)other.setAttribute('aria-pressed',String(other===button));sizePreview()});previewControls.append(button)}
new ResizeObserver(sizePreview).observe(previewStage);
const startHtml='<!doctype html>\n<html lang="de">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>Meine Landingpage</title>\n<link rel="stylesheet" href="style.css">\n</head>\n<body>\n<main><h1>Hallo Welt.</h1><p>Deine Idee beginnt hier.</p></main>\n</body>\n</html>';
const validPath=validProjectPath;
function inform(s){$('#notice').textContent=s}
let editorGeneration=0;
async function open(page,startingFiles=[]){
  if(uploading){inform('Warte, bis der Datei-Upload abgeschlossen ist.');return}
  if(!$('#code-editor').hidden&&(window.xlpmCodeDirty||resourceDirty)&&!confirm('Ungespeicherte Änderungen verwerfen?'))return;
  const generation=++editorGeneration;
  current=page||null; slugEdited=Boolean(page);
  emptyFolders=new Set();expandedFolders=new Set();fileRevision=null;previewPath='index.html';
  sections.forEach(section=>{section.open=false});settings.open=!page;resources.open=false;
  $('#file-search').value='';selectPane('source');routeInput.value='';pagesPanel.querySelector('[role=status]').textContent='';
  publicationUrl=null;updatePublishActions();moreActions.open=false;
  $('#subdomain-label').value='';$('#subdomain-status').textContent='';
  $('.workspace-head').hidden=true;$('#code-history').hidden=true;$('#code-history-toggle').setAttribute('aria-expanded','false');
  $('#dashboard').hidden=true;$('#editor').hidden=true;$('#code-editor').hidden=false;inform('');
  $('#code-title').value=page?.title||'';$('#code-slug').value=page?.slug||'';$('#code-slug').disabled=Boolean(page);
  $('#code-title-display').textContent=page?.title||'Neues Code-Projekt';window.xlpmCodeDirty=false;
  resetResourcePolicy();files=page?[]:startingFiles;
  active=files[0]?.path||null;render();preview();
  window.dispatchEvent(new CustomEvent('xlpm-editor-project',{detail:current}));
  try{
    if(page){
      const result=await api('/api/pages/'+encodeURIComponent(page.id)+'/files');
      if(generation!==editorGeneration)return;
      files=result.files||[];fileRevision=result.revision;
      active=files.find(file=>file.path===page.filePath)?.path||files.find(file=>file.path===inspectNodeProject(files).indexPath)?.path||files[0]?.path||null;
      render();preview();
    }
    await Promise.all([refreshDomains(),loadResourcePolicy(),refreshPublications()]);
  }catch(error){if(generation===editorGeneration)showError(error)}
}
function pathConflict(path, ignore=new Set()){
 const key=path.toLowerCase();
 return files.some(f=>!ignore.has(f.path)&&(f.path.toLowerCase()===key||f.path.toLowerCase().startsWith(key+'/')||key.startsWith(f.path.toLowerCase()+'/')));
}
async function fileAction(path,folder,action){
 const affected=files.filter(f=>folder?f.path.startsWith(path+'/'):f.path===path);
 if(action==='delete'){
  if(affected.some(f=>f.path===inspectNodeProject(files).indexPath)){inform('index.html wird als Startdatei benötigt und kann nicht entfernt werden.');return}
  if(!await askAction({title:folder?'Ordner entfernen':'Datei entfernen',message:path+(folder?' · '+affected.length+' Dateien':''),accept:'Entfernen'}))return;
  const removed=new Set(affected.map(f=>f.path));files=files.filter(f=>!removed.has(f.path));
  emptyFolders=new Set([...emptyFolders].filter(f=>f!==path&&!f.startsWith(path+'/')));
  if(removed.has(active))active=files[0]?.path||null;
  window.xlpmCodeDirty=true;render();schedulePreview();inform('Entfernt. Speichere den Entwurf, um die Änderung zu übernehmen.');return;
 }
 const next=await askAction({title:action==='rename'?'Umbenennen':'Verschieben',message:path,value:path,accept:'Übernehmen'});
 if(next===null||next===path)return;
 if(!validPath(next)){inform('Ungültiger Pfad. Verwende Buchstaben, Zahlen, _, - und /; maximal 12 Ebenen.');return}
 if(folder&&(next.toLowerCase().startsWith(path.toLowerCase()+'/'))){inform('Ein Ordner kann nicht in sich selbst verschoben werden.');return}
 if(affected.some(f=>f.path===inspectNodeProject(files).indexPath)){inform('index.html muss im Hauptverzeichnis bleiben.');return}
 const ignore=new Set(affected.map(f=>f.path));
 const mapped=affected.map(f=>({file:f,path:folder?next+f.path.slice(path.length):next}));
 if(mapped.some(f=>isImageFile(f.file)&&imageType(f.path)!==imageType(f.file.path))){inform('Die Dateiendung eines Bildes muss zum Bildformat passen.');return}
 if(mapped.some(f=>!validPath(f.path)||pathConflict(f.path,ignore))||(!affected.length&&pathConflict(next,ignore))||[...emptyFolders].some(f=>f!==path&&!f.startsWith(path+'/')&&(f.toLowerCase()===next.toLowerCase()||f.toLowerCase().startsWith(next.toLowerCase()+'/')))){
  inform('Der Zielpfad ist ungültig oder wird bereits verwendet.');return;
 }
 for(const item of mapped){if(active===item.file.path)active=item.path;item.file.path=item.path}
 emptyFolders=new Set([...emptyFolders].map(f=>f===path?next:f.startsWith(path+'/')?next+f.slice(path.length):f));
 const parts=next.split('/');
 const depth=folder?parts.length:parts.length-1;
 for(let i=1;i<=depth;i++)expandedFolders.add(parts.slice(0,i).join('/'));
 window.xlpmCodeDirty=true;render();schedulePreview();inform('Pfad geändert. Aktualisiere bei Bedarf die Links im Code und speichere den Entwurf.');
}
const pagesPanel=document.createElement('section');
pagesPanel.className='project-pages';
pagesPanel.innerHTML='<h3>Seiten im Projekt</h3><div class="project-page-list" role="group" aria-label="Seite bearbeiten"></div><form><label>Pfad der neuen Unterseite<input name="route" placeholder="z. B. angebote/sommer" required maxlength="169" aria-describedby="project-page-url"></label><button class="button secondary" type="submit">Unterseite anlegen</button></form><p id="project-page-url" class="muted"></p><p role="status"></p>';
document.querySelector('#code-editor .code-settings').before(pagesPanel);
const routeInput=pagesPanel.querySelector('input');
const refreshLegalPages=mountLegalPages(pagesPanel,{
 getFiles:()=>files,readOnly:viewer,open:selectPage,update(path,content){
   if(viewer())return;
   const file=files.find(item=>item.path===path);
   if(!file||file.blobId)throw Error('Startdatei nicht bearbeitbar.');
   file.content=content;window.xlpmCodeDirty=true;selectPage(path);inform('Rechtslinks im Entwurf hinzugefügt.');
 },
 create(path,content){
   if(viewer())throw Error('Dieses Projekt ist schreibgeschützt.');
   if(files.length>=50||pathConflict(path))throw Error('Dateilimit erreicht oder Pfad bereits belegt.');
   files.push({path,content});window.xlpmCodeDirty=true;selectPage(path);
   inform('Seite im Entwurf angelegt. Verlinke sie im Projekt und speichere deine Änderungen.');
 }
});

function updateRouteExample(){
 const relative=routeInput.value.trim().replace(/^\/|\/$/g,'')||'angebote/sommer';
 const valid=/^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/.test(relative);
 const example=valid?relative:'angebote/sommer';
 pagesPanel.querySelector('#project-page-url').textContent=publicationUrl
   ? 'Adresse nach Veröffentlichung: '+publicationUrl+example+'/'
   : 'Die Unterseite erscheint unter der Projektadresse, zum Beispiel /'+example+'/.';
}
routeInput.addEventListener('input',updateRouteExample);
function selectPage(path){
 active=path;
 const parts=path.split('/');
 for(let i=1;i<parts.length;i++)expandedFolders.add(parts.slice(0,i).join('/'));
 previewPath=path;render();preview();selectPane('source');$('#code-tab').scrollIntoView({block:'nearest'});
}
function renderPages(){
 refreshLegalPages();
 updateRouteExample();
 const list=pagesPanel.querySelector('.project-page-list');
 list.replaceChildren();
 for(const file of files.filter(f=>/\.html$/i.test(f.path)).sort((a,b)=>a.path==='index.html'?-1:b.path==='index.html'?1:a.path.localeCompare(b.path))){
  const route='/'+file.path.replace(/(^|\/)index\.html$/,'$1');
  const item=document.createElement('button');
  item.type='button';item.textContent=route==='/'?'Startseite · /':route;
  item.title=file.path+' bearbeiten';item.setAttribute('aria-pressed',String(active===file.path));
  item.addEventListener('click',()=>selectPage(file.path));list.append(item);
 }
}
pagesPanel.querySelector('form').addEventListener('submit',event=>{
 event.preventDefault();
 const route=routeInput.value.trim().replace(/^\/|\/$/g,'');
 const path=route+'/index.html';
 const status=pagesPanel.querySelector('[role=status]');
 if(!/^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/.test(route)||!validPath(path)){status.textContent='Verwende kurze Pfade mit Kleinbuchstaben, Ziffern, Bindestrich oder Unterstrich.';return}
 if(files.length>=50){status.textContent='Das Projekt hat bereits 50 Dateien.';return}
 if(pathConflict(path)){status.textContent='Dieser Pfad ist bereits belegt.';return}
 const title=route.split('/').pop().replace(/[-_]/g,' ');
 files.push({path,content:startHtml.replace('Meine Landingpage',title).replace('Hallo Welt.',title).replace('href="style.css"','href="'+'../'.repeat(route.split('/').length)+'style.css"')});
 window.xlpmCodeDirty=true;routeInput.value='';selectPage(path);
 status.textContent='Unterseite angelegt. Mit „Veröffentlichen“ geht sie zusammen mit dem Projekt live.';
});
function render(){
 syncProjectTools();
 renderPages();
 const list=$('#files');list.replaceChildren();
 const tree={dirs:new Map(),files:[]};
 const query=$('#file-search').value.trim().toLowerCase();
 function dirFor(path){let node=tree;for(const part of path.split('/').filter(Boolean)){if(!node.dirs.has(part))node.dirs.set(part,{dirs:new Map(),files:[]});node=node.dirs.get(part)}return node}
 for(const folder of emptyFolders)if(!query||folder.toLowerCase().includes(query))dirFor(folder);
 for(const file of files){if(query&&!file.path.toLowerCase().includes(query))continue;const parts=file.path.split('/');const name=parts.pop();dirFor(parts.join('/')).files.push({name,file})}
 function button(label,title,handler){const b=document.createElement('button');b.type='button';b.className='file-action';b.textContent=label;b.title=title;b.setAttribute('aria-label',title);b.addEventListener('click',handler);return b}
 function draw(node,parent,depth){
  for(const [name,child] of [...node.dirs].sort((a,b)=>a[0].localeCompare(b[0]))){const path=parent?parent+'/'+name:name;const row=document.createElement('div');row.className='file-tree-row';row.style.paddingLeft=(depth*.75)+'rem';const toggle=document.createElement('button');toggle.type='button';toggle.className='file-tree-name';toggle.append(fileKind(query||expandedFolders.has(path)?'▾':'▸'),name);toggle.title=path;toggle.setAttribute('aria-expanded',String(Boolean(query)||expandedFolders.has(path)));toggle.addEventListener('click',()=>{expandedFolders.has(path)?expandedFolders.delete(path):expandedFolders.add(path);render()});const more=button('⋯','Aktionen für '+path,()=>{});row.append(toggle,more);if(!viewer())attachFileMenu(row,more,[['Datei anlegen',()=>createFile(path+'/')],['Umbenennen',()=>fileAction(path,true,'rename')],['Verschieben',()=>fileAction(path,true,'move')],['Ordner entfernen',()=>fileAction(path,true,'delete')]]);list.append(row);if(query||expandedFolders.has(path))draw(child,path,depth+1)}
  for(const {name,file} of node.files.sort((a,b)=>a.name.localeCompare(b.name))){const row=document.createElement('div');row.className='file-tree-row'+(active===file.path?' selected':'');row.style.paddingLeft=(depth*.75)+'rem';const select=document.createElement('button');select.type='button';select.className='file-tree-name';select.append(fileKind(/\.html?$/i.test(name)?'◇':/\.(?:[cm]?js|tsx?|css)$/i.test(name)?'‹›':'·'),name);select.setAttribute('aria-pressed',String(active===file.path));select.title=file.path;select.addEventListener('click',()=>{active=file.path;render();selectPane('source');schedulePreview()});const more=button('⋯','Aktionen für '+file.path,()=>{});row.append(select,more);if(!viewer())attachFileMenu(row,more,[['Umbenennen',()=>fileAction(file.path,false,'rename')],['Verschieben',()=>fileAction(file.path,false,'move')],['Datei entfernen',()=>fileAction(file.path,false,'delete')]]);list.append(row)}
 }
 draw(tree,'',0);
 if(!list.children.length){const empty=document.createElement('p');empty.className='file-tree-empty';empty.textContent=query?'Keine passenden Dateien.':'Noch keine Dateien.';list.append(empty);}
 updatePreviewPages();
 const file=files.find(f=>f.path===active),image=isImageFile(file),binary=Boolean(file?.blobId);$('#code-tab').textContent=file?.path||'Datei wählen';$('#code-tab').title=file?.path||'';$('#copy-source').disabled=!file||image||binary;showFileMeta(file);$('#source').disabled=!file||image||binary;$('#source').value=image?'':file?.content||'';if(codeMirror&&!viewer())codeMirror.set(image?'':file?.content||'',file?.path||'');
 $('#source').readOnly=viewer();$('#codemirror').hidden=image||binary||!codeMirror||viewer();$('#source').hidden=image||binary||(!!codeMirror&&!viewer());imageViewer.hidden=!image&&!binary;imageViewer.replaceChildren();if(binary){const note=document.createElement('p');note.textContent=file.path+' · '+new Intl.NumberFormat('de-DE').format(file.size)+' Bytes';imageViewer.append(note);}if(image){const img=document.createElement('img');img.src=file.content;img.alt='Bildvorschau: '+file.path;const note=document.createElement('p');note.textContent='Bilddatei · '+file.path;imageViewer.append(img,note)}
}
async function createFile(initial=''){
 const path=await askAction({title:'Datei anlegen',message:'Zum Beispiel css/style.css',value:initial,accept:'Anlegen'});if(path===null)return;
 if(!validPath(path)||pathConflict(path)){inform('Ungültiger oder bereits verwendeter Dateipfad.');return}
 if(imageType(path)){inform('Bilddateien bitte über „Dateien hochladen“ hinzufügen.');return}
 if(files.length>=50){inform('Maximal 50 Dateien erlaubt.');return}
 files.push({path,content:''});const parts=path.split('/');parts.pop();for(let i=1;i<=parts.length;i++)expandedFolders.add(parts.slice(0,i).join('/'));active=path;window.xlpmCodeDirty=true;render();schedulePreview();inform('Datei erstellt. Speichere den Entwurf, um sie zu übernehmen.');
}
const folderButton=document.createElement('button');folderButton.type='button';folderButton.className='workbench-button';folderButton.textContent='+ Ordner';folderButton.addEventListener('click',async()=>{const path=await askAction({title:'Ordner anlegen',message:'Zum Beispiel assets/bilder',value:'',accept:'Anlegen'});if(path===null)return;if(!validPath(path)||pathConflict(path)||[...emptyFolders].some(f=>f.toLowerCase()===path.toLowerCase())){inform('Ungültiger oder bereits verwendeter Ordnerpfad.');return}emptyFolders.add(path);const parts=path.split('/');for(let i=1;i<=parts.length;i++)expandedFolders.add(parts.slice(0,i).join('/'));render();inform('Ordner angelegt. Leere Ordner werden erst mit einer Datei gespeichert.');});$('.file-head').append(folderButton);

function preview(){const root=inspectNodeProject(files).publicRoot;
  let previewFiles;
  try{previewFiles=publicationSources(files);}catch{previewFiles=[];}
  const html=previewFiles.find(f=>f.path===previewPath.slice(root.length)&&!f.blobId);if(!html){$('#code-preview').srcdoc='<p>Füge eine index.html hinzu, um eine Vorschau zu sehen.</p>';return}const doc=new DOMParser().parseFromString(html.content,'text/html');for(const el of doc.querySelectorAll('script, iframe, frame, object, embed, base, meta[http-equiv]'))el.remove();for(const link of doc.querySelectorAll('link')){const href=link.getAttribute('href')||'';let file;try{const base=new URL(html.path,'https://preview.invalid/');const url=new URL(href,base);if(url.origin===base.origin)file=previewFiles.find(f=>f.path===decodeURIComponent(url.pathname.slice(1)))}catch{}if(link.rel.toLowerCase()==='stylesheet'&&typeof file?.content==='string'){const style=doc.createElement('style');style.textContent=inlineCssImages(file.content,previewFiles,file.path);link.replaceWith(style)}else link.remove()}inlineProjectImages(doc,previewFiles,html.path);for(const el of doc.querySelectorAll('a'))el.removeAttribute('href');const csp=doc.createElement('meta');csp.httpEquiv='Content-Security-Policy';csp.content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'; connect-src 'none'";doc.head.prepend(csp);$('#code-preview').srcdoc='<!doctype html>'+doc.documentElement.outerHTML}
function schedulePreview(){clearTimeout(previewTimer);if(autoPreviewEnabled())previewTimer=setTimeout(preview,350)}
window.addEventListener('xlpm-ai-applied',async event=>{
  const id=event.detail;
  if(current?.id!==id||window.xlpmCodeDirty)return;
  try{
    const result=await api('/api/pages/'+encodeURIComponent(id)+'/files');
    if(current?.id!==id||window.xlpmCodeDirty)return;
    files=result.files||[];fileRevision=result.revision;
    if(!files.some(file=>file.path===active))active=files[0]?.path||null;
    render();schedulePreview();
  }catch(error){showError(error,'Editor konnte nicht aktualisiert werden');}
});
$('#new-code').addEventListener('click',()=>chooseTemplate(files=>open(null,files)));window.addEventListener('xlpm-open-code',e=>open(e.detail));
$('#code-back').addEventListener('click',()=>{if((window.xlpmCodeDirty||resourceDirty)&&!confirm('Ungespeicherte Änderungen verwerfen?'))return;window.xlpmCodeDirty=false;resourceDirty=false;$('#code-editor').hidden=true;$('#dashboard').hidden=false;inform('');window.dispatchEvent(new Event('xlpm-reload-pages'))});
window.addEventListener('beforeunload',e=>{if(window.xlpmCodeDirty||resourceDirty){e.preventDefault();e.returnValue=''}});
for(const id of ['code-title','code-slug'])$('#'+id).addEventListener('input',()=>{window.xlpmCodeDirty=true});
function changeSource(value){if(viewer())return;const file=files.find(f=>f.path===active);if(file&&!file.blobId&&!isImageFile(file)){file.content=value;window.xlpmCodeDirty=true;showFileMeta(file);schedulePreview()}}
$('#source').addEventListener('input',e=>changeSource(e.target.value));
import('/codemirror.bundle.js').then(module=>{codeMirror=module.createEditor($('#codemirror'),changeSource);render()}).catch(()=>{});
$('#add-file').addEventListener('click',()=>createFile());
let uploading=false;
async function transferFiles(entries,replace=false){
    if(uploading)return;
    const originals=files,oldActive=active;
    const maxCount=(replace?0:files.length)+entries.length;
    const names=new Set();
    for(const {path,file} of entries){
      const key=path.toLowerCase();
      if(!validPath(path)||names.has(key)||(!replace&&pathConflict(path)))throw Error('Ungültiger oder belegter Pfad: '+path);
      if(file.size>MAX_UPLOAD)throw Error('Datei ist größer als 500 MB: '+path);
      names.add(key);
    }
    if(maxCount>50)throw Error('Maximal 50 Dateien pro Projekt.');
    for(const key of names){
      const parts=key.split('/');
      for(let i=1;i<parts.length;i++)if(names.has(parts.slice(0,i).join('/')))throw Error('Datei und Ordner haben denselben Pfad.');
    }
    uploading=true;
    const staged=[];
    let pageId=current?.id;
    const publish=$('#code-publish'),saveButton=$('#code-save');
    publish.disabled=true;saveButton.disabled=true;
    try{
      const prepared=[];
      const encoder=new TextEncoder();
      let inlineBytes=replace?0:files.reduce((sum,file)=>{
        if(file.blobId)return sum;
        if(isImageFile(file))return sum+atob(file.content.split(',')[1]).length;
        return sum+encoder.encode(file.content).length;
      },0);
      for(const {path,file} of entries){
        const inline=file.size<=100000||(imageType(path)&&file.size<=1000000);
        if(inline && inlineBytes+file.size<=1250000){
          try{prepared.push({...await uploadToProject(file),path});inlineBytes+=file.size;continue;}
          catch(error){if(imageType(path))throw error;}
        }
        if(!pageId)pageId=(await save()).id;
        uploadProgress.value=0;uploadProgress.hidden=false;
        const ref=await stageFile(pageId,file,(done,total)=>{uploadProgress.value=done/total;inform(path+' · '+Math.round(done/total*100)+' %');});
        staged.push(ref.blobId);
        prepared.push({...ref,path});
      }
      files=replace?prepared:[...files,...prepared];
      active=(replace?prepared.find(file=>file.path===inspectNodeProject(prepared).indexPath)?.path:null)||prepared[0]?.path||active;
      for(const {path} of prepared){const parts=path.split('/');for(let i=1;i<parts.length;i++)expandedFolders.add(parts.slice(0,i).join('/'));}
      window.xlpmCodeDirty=true;
      if(staged.length||replace)await save();
      render();schedulePreview();inform(window.xlpmCodeDirty?'Dateien hinzugefügt. Speichere den Entwurf.':'Dateien gespeichert.');
    }catch(error){
      files=originals;active=oldActive;render();
      if(pageId)await Promise.allSettled(staged.map(id=>discardFile(pageId,id)));
      throw error;
    }finally{uploadProgress.hidden=true;uploading=false;publish.disabled=false;saveButton.disabled=false;}
}
async function uploadSelection(input,folder=false){
 try {
   const entries=Array.from(input.files,file=>({file,path:folder?(file.webkitRelativePath||file.name):file.name}));
   if(entries.length)await transferFiles(entries);
 }catch(error){showError(error,'Datei-Upload fehlgeschlagen');}finally{input.value='';}
}
$('#files-upload').addEventListener('change',e=>uploadSelection(e.target));
const directoryInput=document.createElement('input');directoryInput.type='file';directoryInput.multiple=true;directoryInput.setAttribute('webkitdirectory','');directoryInput.hidden=true;
const directoryButton=document.createElement('button');directoryButton.type='button';directoryButton.className='workbench-button';directoryButton.textContent='Ordner hochladen';directoryButton.addEventListener('click',()=>directoryInput.click());directoryInput.addEventListener('change',()=>uploadSelection(directoryInput,true));$('#files-upload').after(directoryButton,directoryInput);
async function save(){if(viewer())throw Error('Dieses Projekt ist schreibgeschützt.');const title=$('#code-title').value.trim(),slug=$('#code-slug').value.trim();if(!title||!slug){settings.open=true;$('#'+(!title?'code-title':'code-slug')).focus();throw Error('Bitte Projektname und Seitenadresse ausfüllen.')}const snapshot=files.map(f=>({...f}));if(!current){const result=await api('/api/pages',{method:'POST',body:JSON.stringify({title,slug,content:'{}'})});current=result.page;window.dispatchEvent(new CustomEvent('xlpm-editor-project',{detail:current}));$('#code-slug').disabled=true;const state=await api('/api/pages/'+encodeURIComponent(current.id)+'/files');fileRevision=state.revision}else if(title!==current.title){const result=await api('/api/pages/'+encodeURIComponent(current.id),{method:'PUT',body:JSON.stringify({title,slug,content:current.content||'{}'})});current={...current,...result.page}}const saved=await api('/api/pages/'+encodeURIComponent(current.id)+'/files',{method:'PUT',body:JSON.stringify({files:snapshot,revision:fileRevision})});fileRevision=saved.revision;$('#code-title-display').textContent=title;window.xlpmCodeDirty=title!==$('#code-title').value.trim()||JSON.stringify(snapshot)!==JSON.stringify(files);syncProjectTools();updatePublishActions();window.dispatchEvent(new Event('xlpm-usage-changed'));return current}
$('#code-save').addEventListener('click',async()=>{const b=$('#code-save');b.disabled=true;inform('Wird gespeichert …');try{await save();await refreshPublications();inform(window.xlpmCodeDirty?'Gespeichert. Weitere Änderungen sind noch nicht gespeichert.':'Code-Entwurf gespeichert.')}catch(error){showError(error)}finally{b.disabled=false}});
$('#zip-upload').addEventListener('change',async event=>{
 const file=event.target.files[0];event.target.value='';
 if(!file||uploading)return;
 if(!await askAction({title:'ZIP importieren',message:'Dadurch werden die aktuellen Entwurfsdateien ersetzt.',accept:'ZIP importieren'}))return;
 try{
   inform('ZIP wird geprüft …');
   const entries=await unpackProjectZip(file,validPath);
   await transferFiles(entries,true);
 }catch(error){showError(error,'ZIP-Import fehlgeschlagen');}
});
$('#code-publish').addEventListener('click',async()=>{
  const button=$('#code-publish');
  button.disabled=true;
  const creating=!current?.id;
  inform(creating?'Projekt wird erstellt …':'Wird veröffentlicht …');
  try {
    if(!creating){
      const signals=detectPublishSignals(files);
      if(signals.length&&!await askAction({title:'Veröffentlichung prüfen',message:signals.join(' '),accept:'Trotzdem veröffentlichen'})){inform('Veröffentlichung abgebrochen.');return;}
    }
    if(resourceDirty&&!$('#resource-form').hidden) throw Error('Bitte speichere zunächst die geänderten Ressourcenfreigaben.');
    const page=await save();
    if(window.xlpmCodeDirty) throw Error('Während des Speicherns gab es weitere Änderungen. Bitte erneut versuchen.');
    if(creating){updatePublishActions();settings.open=false;inform('Projekt erstellt.');return}
    await api('/api/pages/'+encodeURIComponent(page.id)+'/publish-code',{method:'POST',body:'{}'});
    if(current?.id!==page.id)return;
    current.published_at=new Date().toISOString();
    if(!$('#code-history').hidden) await loadCodeHistory();
    const notice=$('#notice');
    const publications=await refreshPublications();
    const domains=Array.isArray(publications?.domains)?publications.domains:[];
    const urls=domains.filter(domain=>domain.status==='active'&&domain.rootPageId===page.id&&safeHostname(domain.hostname)).map(domain=>({hostname:domain.hostname,prefix:'/'}));
    for(const mount of publications?.mounts||[])if(safeHostname(mount.hostname)&&domains.some(domain=>domain.hostname===mount.hostname&&domain.status==='active'))urls.push({hostname:mount.hostname,prefix:mount.prefix});
    notice.replaceChildren(document.createTextNode(urls.length?'Veröffentlicht unter: ':'Version erstellt. Noch keine aktive Veröffentlichungsadresse zugeordnet.'));
    for(const item of urls){
      const link=document.createElement('a');
      const path=item.prefix==='/'?'/':item.prefix+'/';link.href='https://'+item.hostname+path; link.target='_blank'; link.rel='noopener noreferrer'; link.textContent=item.hostname+path; link.style.marginLeft='0.5em';
      notice.append(link);
    }
  } catch(error) { showError(error,'Veröffentlichung fehlgeschlagen'); }
  finally { button.disabled=false; }
});

// A restored release changes the live snapshot only; local draft remains intact.
async function loadCodeHistory(){
 const list=$('#code-release-list'),status=$('#code-release-status'); list.replaceChildren();
 if(!current?.id){status.textContent='Speichere zuerst dein Projekt.';return}
 const pageId=current.id;status.textContent='Versionen werden geladen …';
 try {const data=await api('/api/pages/'+encodeURIComponent(pageId)+'/code-releases');if(current?.id!==pageId)return;
  const releases=Array.isArray(data.releases)?data.releases:[];
  status.textContent=!releases.length?'Noch keine Version veröffentlicht.':data.draftChanged?'Dein gespeicherter Entwurf unterscheidet sich von der aktiven Version.':'Dein gespeicherter Entwurf entspricht der aktiven Version.';
  for(const release of releases){const row=document.createElement('div');row.className='release-row';const text=document.createElement('span');const date=new Date(release.created_at);text.textContent=(Number.isNaN(date.valueOf())?'Version':date.toLocaleString('de-DE'))+(release.active?' · Aktiv':'');row.append(text);
   if(!release.active){const button=document.createElement('button');button.type='button';button.className='button button--secondary secondary';button.textContent='Wiederherstellen';button.addEventListener('click',async()=>{if(!confirm('Diese Version wiederherstellen? Deine aktuellen Entwurfsdateien bleiben erhalten.'))return;button.disabled=true;try{await api('/api/pages/'+encodeURIComponent(pageId)+'/code-releases/'+encodeURIComponent(release.id)+'/restore',{method:'POST',body:'{}'});if(current?.id!==pageId)return;current.published_at=new Date().toISOString();updatePublishActions();await loadCodeHistory();inform('Version wiederhergestellt. Dein Entwurf bleibt unverändert.')}catch(error){showError(error)}finally{button.disabled=false}});row.append(button)}list.append(row)}
 }catch(error){if(current?.id===pageId)showError(error,'Versionen konnten nicht geladen werden',status)}
}
$('#code-history-toggle').addEventListener('click',()=>{const panel=$('#code-history');panel.hidden=!panel.hidden;$('#code-history-toggle').setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)loadCodeHistory()});

// Domain checks are explicitly server-authoritative; DNS data is displayed as text.
const domainList=$('#domain-list'),domainForm=$('#domain-form'),domainHint=$('#domain-hint');
const domainLabels={pending_ownership:'Besitznachweis ausstehend',pending_dns:'DNS-Verbindung ausstehend',active:'Aktiv',expired:'Erneute Prüfung erforderlich'};
function domainCell(row,text){const cell=document.createElement('td');cell.textContent=String(text??'');row.append(cell)}
function domainTable(records){const wrap=document.createElement('div');wrap.className='dns-records';const table=document.createElement('table');const head=document.createElement('tr');for(const name of ['Typ','Host','Wert']){const th=document.createElement('th');th.scope='col';th.textContent=name;head.append(th)}const thead=document.createElement('thead');thead.append(head);const tbody=document.createElement('tbody');for(const record of records){const row=document.createElement('tr');domainCell(row,record.recordType||record.type);domainCell(row,record.host);domainCell(row,record.value);tbody.append(row)}table.append(thead,tbody);wrap.append(table);return wrap}
function displayDomains(domains){domainList.replaceChildren();if(!domains.length){const p=document.createElement('p');p.className='muted';p.textContent='Noch keine Domain für dieses Projekt verbunden.';domainList.append(p);return}for(const domain of domains){const card=document.createElement('article');card.className='domain-card';const heading=document.createElement('h4');heading.textContent=domain.hostname;const badge=document.createElement('span');badge.className='domain-badge';badge.textContent=domainLabels[domain.status]||'Status unbekannt';card.append(heading,badge);if(domain.status==='pending_ownership'&&domain.challengeHost&&domain.challengeValue){const p=document.createElement('p');p.textContent='Lege zuerst diesen TXT-Eintrag bei deinem DNS-Anbieter an. Damit weist du nach, dass du die Domain kontrollierst.';card.append(p,domainTable([{recordType:'TXT',host:domain.challengeHost,value:domain.challengeValue}]))}if(domain.status==='pending_dns'){const p=document.createElement('p');p.textContent='Lege die folgenden DNS-Einträge bei deinem DNS-Anbieter an und prüfe danach erneut.';card.append(p);if(Array.isArray(domain.expectedDnsRecords)&&domain.expectedDnsRecords.length)card.append(domainTable(domain.expectedDnsRecords));else{const note=document.createElement('p');note.textContent='DNS-Anweisungen sind noch nicht verfügbar. Bitte prüfe den Status erneut.';card.append(note)}}if(domain.message){const p=document.createElement('p');p.className='muted';p.textContent=domain.message;card.append(p)}if(domain.status==='active'&&/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain.hostname)){const a=document.createElement('a');a.href='https://'+domain.hostname+'/';a.target='_blank';a.rel='noopener noreferrer';a.textContent='Domain öffnen';card.append(a)}if(domain.status!=='active'){const actions=document.createElement('div');actions.className='domain-actions';const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='DNS prüfen';button.addEventListener('click',async()=>{button.disabled=true;inform('Domain wird geprüft …');try{await api('/api/pages/'+encodeURIComponent(current.id)+'/domains/'+encodeURIComponent(domain.hostname)+'/verify',{method:'POST',body:'{}'});await refreshDomains();inform('Domainstatus aktualisiert.')}catch(error){showError(error)}finally{button.disabled=false}});actions.append(button);card.append(actions)}domainList.append(card)}}
async function refreshDomains(){if(customDomainPanel.hidden)return true;if(!current?.id){domainHint.hidden=false;domainList.replaceChildren();return}domainHint.hidden=true;const pageId=current.id;try{const result=await api('/api/pages/'+encodeURIComponent(pageId)+'/domains');if(current?.id===pageId)displayDomains(Array.isArray(result.domains)?result.domains:[])}catch(error){if(current?.id===pageId){domainList.replaceChildren();domainHint.hidden=false;showError(error,'Domains konnten nicht geladen werden',domainHint)}return false;}}
$('#domain-refresh').addEventListener('click',async()=>{try{if(await refreshDomains()!==false)inform('Domainstatus aktualisiert.');}catch(error){showError(error)}});
domainForm.addEventListener('submit',async event=>{event.preventDefault();const button=$('#domain-add'),hostname=$('#domain-host').value.trim().toLowerCase();if(!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(hostname)){inform('Bitte gib einen gültigen Domainnamen ohne https:// oder Pfad ein.');return}button.disabled=true;try{const page=await save();if(window.xlpmCodeDirty)throw Error('Während des Speicherns gab es weitere Änderungen. Bitte erneut versuchen.');await api('/api/pages/'+encodeURIComponent(page.id)+'/domains',{method:'POST',body:JSON.stringify({hostname})});$('#domain-host').value='';await refreshDomains();inform('Domain angelegt. Bitte folge den DNS-Anweisungen.')}catch(error){showError(error)}finally{button.disabled=false}});

// A domain belongs to the account; several of its projects can use distinct
// prefixes. This panel reads saved state on every project open, independent of
// the separately gated external-domain onboarding flow.
const publicationPanel=document.createElement('section');
publicationPanel.className='domain-panel panel publication-panel';
publicationPanel.setAttribute('aria-labelledby','publication-heading');
publicationPanel.innerHTML='<div class="domain-header"><div><h3 id="publication-heading">Veröffentlichungsadressen</h3><p class="muted">Wähle, wo das gesamte Projekt erscheint. Mehrere Projekte können dieselbe Domain mit verschiedenen Startpfaden nutzen.</p></div><button type="button" class="button button--secondary secondary" id="publications-refresh">Aktualisieren</button></div><div id="publications-list" aria-live="polite"></div><form id="publication-form"><label for="publication-host">Domain</label><div class="domain-input-row"><select id="publication-host" required aria-label="Domain für dieses Projekt"></select><input id="publication-prefix" placeholder="/lp1" aria-label="Pfad für dieses Projekt" autocomplete="off" maxlength="120" required><button type="submit" class="button button--secondary secondary">Pfad zuordnen</button></div></form><p id="publication-status" class="muted" role="status"></p><p class="muted publication-help">Beispiel: /lp1/angebote/ wird aus angebote/index.html dieses Projekts geladen. Verwende relative Links und Assets, damit sie unter dem Pfad funktionieren.</p>';
$('#subdomain-heading').closest('section').after(publicationPanel);
const publicationList=$('#publications-list'),publicationForm=$('#publication-form'),publicationHost=$('#publication-host'),publicationPrefix=$('#publication-prefix'),publicationStatus=$('#publication-status');
const connectExisting=document.createElement('details');
connectExisting.className='project-address-options';
connectExisting.hidden=true;
const connectSummary=document.createElement('summary');connectSummary.textContent='Projektpfad auf bestehender Domain';
connectExisting.append(connectSummary,publicationForm);
publicationForm.querySelector('button').textContent='Projektadresse setzen';
pagesPanel.append(connectExisting);
const customDomainPanel=$('#domain-heading').closest('.domain-panel');
customDomainPanel.hidden=true;
const premiumDomain=document.createElement('a');
premiumDomain.className='premium-link';premiumDomain.href='/?view=abo&plan=starter';premiumDomain.dataset.billingPlan='starter';
premiumDomain.textContent='♛ Eigene Domain · Starter und Pro';
$('#subdomain-form').after(premiumDomain);
$('#subdomain-heading').textContent='Domains';
publicationPanel.querySelector('.domain-header p').remove();
publicationPrefix.maxLength=61;
const safeHostname=host=>typeof host==='string'&&/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host);
function addPublicationRow(hostname,prefix,status,removable,pageId){
 if(!safeHostname(hostname)||typeof prefix!=='string'||!/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(prefix))return;
 const row=document.createElement('div');row.className='publication-row';
 const address=document.createElement('div'),link=document.createElement('a');
 link.href='https://'+hostname+(prefix==='/'?'/':prefix+'/');link.target='_blank';link.rel='noopener noreferrer';link.textContent=hostname+(prefix==='/'?'/':prefix+'/');
 const badge=document.createElement('span');badge.className='domain-badge';badge.textContent=status==='active'?'Verbunden':status==='expired'?'Prüfung erforderlich':'Einrichtung läuft';
 address.append(link,badge);row.append(address);
 const remove=document.createElement('button');remove.type='button';remove.className='button secondary';remove.textContent='Trennen';
 remove.addEventListener('click',async()=>{
  const message=removable?hostname+prefix+' geht offline.':hostname+' und alle darunter zugeordneten Pfade gehen offline.';
  if(!await askAction({title:removable?'Projektpfad trennen':'Domain trennen',message,accept:'Trennen'}))return;
  if(current?.id!==pageId)return;
  remove.disabled=true;
  try{
   const endpoint='/api/pages/'+encodeURIComponent(pageId)+(removable?'/publications':'/domains/'+encodeURIComponent(hostname));
   await api(endpoint,{method:'DELETE',body:JSON.stringify(removable?{hostname,prefix}:{})});
   await refreshPublications();publicationStatus.textContent='Zuordnung entfernt.';
  }catch(error){showError(error,'Aktion fehlgeschlagen',publicationStatus);}finally{remove.disabled=false;}
 });
 row.append(remove);
 publicationList.append(row);
}
async function refreshPublications(){
 publicationUrl=null;
 connectExisting.hidden=true;
 updatePublishActions();
 updateRouteExample();
 publicationList.replaceChildren();publicationHost.replaceChildren();publicationPrefix.value='';publicationForm.hidden=true;publicationStatus.textContent='';
 if(!current?.id){publicationStatus.textContent='Speichere zuerst dein Projekt.';return}
 const pageId=current.id;publicationStatus.textContent='Adressen werden geladen …';
 try{
  const data=await api('/api/pages/'+encodeURIComponent(pageId)+'/publications');if(current?.id!==pageId)return;
  const domains=Array.isArray(data.domains)?data.domains:[],mounts=Array.isArray(data.mounts)?data.mounts:[];
  const ownSubdomain=domains.find(domain=>domain.rootPageId===pageId&&safeHostname(domain.hostname)&&domain.hostname.endsWith('.xlpm.de'));
  if(ownSubdomain){$('#subdomain-label').value=ownSubdomain.hostname.slice(0,-'.xlpm.de'.length);$('#subdomain-status').textContent=ownSubdomain.hostname+(ownSubdomain.status==='active'?' ist diesem Projekt zugeordnet.':' ist diesem Projekt zugeordnet und wird eingerichtet.')}
  for(const domain of domains)if(domain.rootPageId===pageId)addPublicationRow(domain.hostname,'/',domain.status,false,pageId);
  for(const mount of mounts){const domain=domains.find(item=>item.hostname===mount.hostname);addPublicationRow(mount.hostname,mount.prefix,domain?.status||'pending',true,pageId)}
  if(!publicationList.childElementCount){const p=document.createElement('p');p.className='muted';p.textContent='Diesem Projekt ist noch keine Veröffentlichungsadresse zugeordnet.';publicationList.append(p)}
  const active=domains.filter(domain=>domain.status==='active'&&safeHostname(domain.hostname));
  connectExisting.hidden=!active.length;
  const rootDomain=active.find(domain=>domain.rootPageId===pageId);
  const mounted=mounts.find(mount=>active.some(domain=>domain.hostname===mount.hostname)&&/^\/[a-z0-9-]+$/.test(mount.prefix));
  if(rootDomain)publicationUrl='https://'+rootDomain.hostname+'/';
  else if(mounted)publicationUrl='https://'+mounted.hostname+mounted.prefix+'/';
  updatePublishActions();
  updateRouteExample();
  for(const domain of active){const option=document.createElement('option');option.value=domain.hostname;option.textContent=domain.hostname;publicationHost.append(option)}
  publicationForm.hidden=!active.length;publicationStatus.textContent=active.length?'':'Sobald eine deiner Domains aktiv ist, kannst du hier weitere Projekte unter eigenen Pfaden zuordnen.';
  return {domains,mounts};
 }catch(error){if(current?.id===pageId)showError(error,'Adressen konnten nicht geladen werden',publicationStatus)}
}
$('#publications-refresh').addEventListener('click',refreshPublications);
publicationForm.addEventListener('submit',async event=>{
 event.preventDefault();if(!current?.id)return;
 const pageId=current.id,hostname=publicationHost.value,prefix=publicationPrefix.value.trim();
 if(!safeHostname(hostname)||!/^\/[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/.test(prefix)){publicationStatus.textContent='Bitte einen Pfad wie /lp1 mit höchstens 60 Kleinbuchstaben, Zahlen und Bindestrichen eingeben. Unterseiten legst du als Ordner im Projekt an.';return}
 const button=publicationForm.querySelector('button');button.disabled=true;publicationStatus.textContent='Zuordnung wird gespeichert …';
 try{await api('/api/pages/'+encodeURIComponent(pageId)+'/publications',{method:'POST',body:JSON.stringify({hostname,prefix})});if(current?.id===pageId){await refreshPublications();publicationStatus.textContent='Pfad zugeordnet. Veröffentliche das Projekt, damit es dort erreichbar ist.'}}catch(error){if(current?.id===pageId)showError(error,'Pfad konnte nicht zugeordnet werden',publicationStatus)}finally{button.disabled=false}
});


const resourceCategories=['connect','img','script','style','font'];
let resourceDirty=false,resourceAvailable=false,resourceBaseline='';
const resourceValues=()=>Object.fromEntries(resourceCategories.map(key=>[key,$('#resource-'+key).value]));
function setResourceEnabled(enabled){for(const key of resourceCategories)$('#resource-'+key).disabled=!enabled;$('#resource-save').disabled=!enabled}
function resetResourcePolicy(){resourceDirty=false;resourceAvailable=!current?.id;for(const key of resourceCategories)$('#resource-'+key).value='';resourceBaseline=JSON.stringify(resourceValues());$('#resource-status').textContent='';setResourceEnabled(resourceAvailable)}
async function loadResourcePolicy(){if(!current?.id)return;const pageId=current.id;try{const data=await api('/api/pages/'+encodeURIComponent(pageId)+'/resource-policy');if(current?.id!==pageId)return;const policy=data.resourceOrigins;if(!policy||resourceCategories.some(key=>!Array.isArray(policy[key])||policy[key].some(v=>typeof v!=='string')))throw Error('Ressourcenfreigaben konnten nicht gelesen werden.');for(const key of resourceCategories)$('#resource-'+key).value=policy[key].join('\n');resourceBaseline=JSON.stringify(resourceValues());resourceDirty=false;resourceAvailable=true;setResourceEnabled(true)}catch(error){if(current?.id===pageId){resourceAvailable=false;setResourceEnabled(false);$('#resource-status').textContent='Freigaben konnten nicht geladen werden.'}throw error}}
for(const key of resourceCategories)$('#resource-'+key).addEventListener('input',()=>{resourceDirty=JSON.stringify(resourceValues())!==resourceBaseline;$('#resource-status').textContent=resourceDirty?'Ungespeicherte Änderungen.':''});
function parseResourceOrigins(){const out={};for(const key of resourceCategories){const lines=$('#resource-'+key).value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);if(lines.length>10)throw Error('Pro Kategorie sind höchstens 10 Origins erlaubt.');const unique=new Set();for(const line of lines){let u;try{u=new URL(line)}catch{throw Error('Ungültige HTTPS-Origin: '+line)}if(u.protocol!=='https:'||u.origin!==line||u.username||u.password||u.port||!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(u.hostname))throw Error('Nur exakte HTTPS-Origins ohne Pfad, Port, Wildcard oder IP-Adresse sind erlaubt: '+line);if(unique.has(line))throw Error('Doppelte Origin: '+line);unique.add(line)}out[key]=lines}return out}
$('#resource-form').addEventListener('submit',async event=>{event.preventDefault();if(!resourceAvailable)return;const button=$('#resource-save');button.disabled=true;$('#resource-status').textContent='Wird gespeichert …';try{const origins=parseResourceOrigins();const snapshot=JSON.stringify(resourceValues());const page=await save();await api('/api/pages/'+encodeURIComponent(page.id)+'/resource-policy',{method:'PUT',body:JSON.stringify({resourceOrigins:origins})});resourceBaseline=snapshot;resourceDirty=JSON.stringify(resourceValues())!==snapshot;$('#resource-status').textContent=resourceDirty?'Gespeichert; weitere Änderungen noch offen.':'Gespeichert. Erstelle eine neue Code-Version, um die Freigaben zu aktivieren.'}catch(error){showError(error,'Freigaben konnten nicht gespeichert werden',$('#resource-status'))}finally{button.disabled=!resourceAvailable}});

// A check is informational; a separate action reserves and provisions the name.
const subdomainDescription=document.querySelector('#subdomain-heading').parentElement.querySelector('p');
subdomainDescription.textContent='Prüfe deinen Wunschnamen und richte ihn für dieses Projekt ein.';
const subdomainCreate=document.createElement('button');
subdomainCreate.type='button';subdomainCreate.className='button button--primary primary';subdomainCreate.textContent='Subdomain einrichten';
$('#subdomain-check').after(subdomainCreate);
$('#subdomain-status').textContent='Speichere das Projekt und wähle deinen Wunschnamen.';
$('#subdomain-form').addEventListener('submit', async event => {
  event.preventDefault();
  const status=$('#subdomain-status'), button=$('#subdomain-check');
  const label=$('#subdomain-label').value.trim().toLowerCase();
  if (!current?.id) { status.textContent='Bitte speichere zuerst das Projekt.'; return; }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(label) || label.length>63) { status.textContent='Bitte Kleinbuchstaben, Zahlen und Bindestriche verwenden.'; return; }
  const pageId=current.id; button.disabled=true; status.textContent='Name wird geprüft …';
  try {
    const result=await api('/api/pages/'+encodeURIComponent(pageId)+'/subdomain-availability?label='+encodeURIComponent(label));
    if (current?.id!==pageId) return;
    status.textContent=result.available ? result.hostname+' ist aktuell frei. Richte die Subdomain ein, um sie zu reservieren.' : result.hostname+' ist nicht verfügbar.';
  } catch(error) { if(current?.id===pageId) showError(error,'Subdomain konnte nicht geprüft werden',status); }
  finally { button.disabled=false; }
});
subdomainCreate.addEventListener('click',async()=>{
  const status=$('#subdomain-status'),label=$('#subdomain-label').value.trim().toLowerCase();
  if(!current?.id){status.textContent='Bitte speichere zuerst das Projekt.';return;}
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(label)||label.length>63){status.textContent='Bitte Kleinbuchstaben, Zahlen und Bindestriche verwenden.';return;}
  const pageId=current.id;subdomainCreate.disabled=true;status.textContent='Subdomain wird eingerichtet …';
  try{
    const result=await api('/api/pages/'+encodeURIComponent(pageId)+'/subdomain',{method:'POST',body:JSON.stringify({label})});
    if(current?.id!==pageId)return;
    const hostname=typeof result.hostname==='string'?result.hostname:label+'.xlpm.de';
    status.textContent=result.message||(result.state==='active'?hostname+' ist eingerichtet. Veröffentliche eine Version, damit deine Seite erreichbar ist.':hostname+' wird eingerichtet. DNS und TLS können etwas Zeit benötigen. Klicke erneut auf „Subdomain einrichten“, um den Status zu prüfen.');
    window.dispatchEvent(new Event('xlpm-usage-changed'));
    await refreshPublications();if(result.state==='active'){try{await refreshDomains()}catch{}}
  }catch(error){if(current?.id===pageId)showError(error,'Subdomain konnte nicht eingerichtet werden',status);}
  finally{subdomainCreate.disabled=false;}
});


setupProjectBackend(projectDomains,()=>viewer()?null:current?.id||null,save);
const editorRoot=$('#code-editor');
function viewer(){return current?.role==='viewer'}
const sections=[];
function section(title, ...nodes){
  const details=document.createElement('details'), summary=document.createElement('summary');
  details.className='project-disclosure panel';
  summary.textContent=title;
  nodes[0].before(details);
  details.append(summary,...nodes);
  sections.push(details);
  return details;
}
const settings=section('Projektname und Adresse',editorRoot.querySelector('.code-settings'));
const pagesSection=section('Unterseiten',pagesPanel);
pagesPanel.querySelector('h3').hidden=true;
const domainSection=section('Domains und Veröffentlichung',projectDomains,publicationPanel);
domainSection.id='project-domains';
projectDomains.querySelector('.domain-header p')?.remove();
publicationPanel.querySelector('.publication-help')?.remove();
const resources=$('#resource-form').closest('details');
const manifestButton=document.createElement('button');
manifestButton.type='button';
manifestButton.className='button button--secondary secondary';
resources.querySelector('summary').textContent='Ressourcen und KI';
resources.querySelector('summary').after(manifestButton);
const manifestNote=document.createElement('p');
manifestNote.className='muted';
manifestNote.textContent='Die private .xlpm-Datei steuert HTTPS-Freigaben und die KI für dieses Projekt.';
manifestButton.before(manifestNote);
const manifestGuide=document.createElement('details');
manifestGuide.className='manifest-guide';
manifestGuide.innerHTML='<summary>Dateiformat</summary><dl><dt>version</dt><dd>1</dd><dt>resources</dt><dd>HTTPS-Adressen für connect, img, script, style und font. Dieser Abschnitt ersetzt die manuellen Freigaben bei der Veröffentlichung.</dd><dt>ai.skills</dt><dd>landing-page für Seitenaufbau, accessibility für Barrierefreiheit.</dd><dt>ai.tools</dt><dd>propose_files erlaubt bestätigungspflichtige Dateivorschläge. Eine leere Liste beschränkt die KI auf Antworten.</dd></dl>';
manifestButton.after(manifestGuide);
manifestButton.addEventListener('click',()=>{
  if(!files.some(file=>file.path==='.xlpm')){
    if(!resourceAvailable){inform('Lade zuerst die Ressourcenfreigaben.');return}
    let resources;
    try{resources=parseResourceOrigins()}catch(error){showError(error);return}
    const manifest={version:1,resources,ai:{skills:['landing-page','accessibility'],tools:['propose_files']}};
    files.push({path:'.xlpm',content:JSON.stringify(manifest,null,2)+'\n'});
    resourceDirty=false;
    window.xlpmCodeDirty=true;
  }
  active='.xlpm';render();selectPane('source');layout.scrollIntoView({block:'start'});
});
const analyticsLink=document.createElement('a');
analyticsLink.className='button button--secondary secondary';analyticsLink.textContent='Analytics';
analyticsLink.addEventListener('click',event=>{
  if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  window.dispatchEvent(new CustomEvent('xlpm-open-analytics',{detail:current?.id}));
});
menuItems.prepend(analyticsLink);
const projectCss=document.createElement('link');
projectCss.rel='stylesheet';projectCss.href='/project-workflow.css';document.head.append(projectCss);
let slugEdited=false;
$('#code-slug').addEventListener('input',()=>{slugEdited=Boolean($('#code-slug').value)});
$('#code-title').addEventListener('input',()=>{
  if(current||slugEdited)return;
  $('#code-slug').value=$('#code-title').value.trim().toLowerCase().replace(/ß/g,'ss').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').slice(0,60).replace(/^-|-$/g,'');
});
function syncProjectTools(){
  const readonly=viewer(),manifest=files.find(file=>file.path==='.xlpm');
  editorRoot.dataset.projectRole=current?.role||'owner';
  $('#code-title').readOnly=readonly;
  analyticsLink.hidden=!current?.id;
  if(current?.id)analyticsLink.href='/?view=analytics&id='+encodeURIComponent(current.id);
  manifestButton.textContent=manifest?'.xlpm öffnen':'.xlpm anlegen';
  let useFile=false;
  if(manifest){try{useFile=JSON.parse(manifest.content)?.resources!==undefined}catch{useFile=true}}
  $('#resource-form').hidden=useFile;
  resources.hidden=readonly;
  domainSection.hidden=readonly;
  const backend=editorRoot.querySelector('.project-backend');
  if(backend)backend.hidden=readonly;
  settings.hidden=readonly;
  pagesSection.querySelector('form').hidden=readonly;
  exportButton.hidden=readonly;
}
