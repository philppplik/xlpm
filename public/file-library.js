import {request,showError} from './app-errors.js';
import {askAction} from './xlpm-dialog.js';
import {stageFile,discardFile,MAX_UPLOAD} from './large-uploads.js';
import {validProjectPath} from './project-paths.js';

const buttons=labels=>Object.fromEntries(labels.map(label=>{
  const button=document.createElement('button');button.className='button secondary';button.type='button';button.textContent=label;
  return [label,button];
}));
const endpoint=id=>'/api/pages/'+encodeURIComponent(id)+'/files';
function duplicatePath(path,files){
  const slash=path.lastIndexOf('/'),dot=path.lastIndexOf('.');
  const split=dot>slash+1?dot:path.length,prefix=path.slice(0,split),extension=path.slice(split);
  const used=new Set(files.map(x=>x.path.toLowerCase()));
  for(let i=1;i<=51;i++){
    const candidate=prefix+'-kopie'+(i===1?'':'-'+i)+extension;
    if(validProjectPath(candidate)&&!used.has(candidate.toLowerCase()))return candidate;
  }
  return '';
}
export function fileLibraryActions(file,onChange){
  const group=document.createElement('div');group.className='actions';
  const controls=buttons(['Umbenennen / verschieben','Duplizieren','Löschen']);
  for(const [action,control] of Object.entries(controls)){
    control.addEventListener('click',async()=>{
      control.disabled=true;
      try{
        const {files,revision}=await request(endpoint(file.projectId));
        const original=files.find(item=>item.path===file.path);
        if(!original)throw Error('Diese Datei ist nicht mehr vorhanden. Aktualisiere die Liste.');
        const warning=file.project_kind==='library'?'':' Links und Imports können danach fehlschlagen. Bereits veröffentlichte Versionen behalten ihren bisherigen Dateistand.';
        let next;
        if(action==='Löschen'){
          if(!await askAction({title:'Datei löschen',message:original.path+'.'+warning,accept:'Löschen'}))return;
          next=files.filter(item=>item!==original);
        }else{
          const duplicate=action==='Duplizieren';
          const path=await askAction({title:action,message:duplicate?'Pfad für die Kopie.':'Dateiname oder Ordnerpfad ändern.'+warning,value:duplicate?duplicatePath(original.path,files):original.path,accept:duplicate?'Duplizieren':'Übernehmen'});
          if(!path||(!duplicate&&path===original.path))return;
          if(!validProjectPath(path))throw Error('Der Dateipfad ist ungültig.');
          next=duplicate?[...files,{...original,path}]:files.map(item=>item===original?{...item,path}:item);
        }
        if(file.project_kind==='code'&&!next.some(item=>item.path==='index.html'||item.path==='public/index.html')&&files.some(item=>item.path==='index.html'||item.path==='public/index.html'))throw Error('Dieses Projekt braucht seine Startdatei am bisherigen Ort.');
        await request(endpoint(file.projectId),{method:'PUT',body:JSON.stringify({files:next,revision})});
        window.dispatchEvent(new Event('xlpm-usage-changed'));
        await onChange();
      }catch(error){showError(error,'Datei konnte nicht geändert werden');}
      finally{control.disabled=false;}
    });
    group.append(control);
  }
  const download=document.createElement('a');download.className='button secondary';download.textContent='Herunterladen';download.href=endpoint(file.projectId)+'/download?path='+encodeURIComponent(file.path);download.download='';group.prepend(download);
  return group;
}
export function initFileLibrary(onChange){
  const section=document.querySelector('#files-overview');
  const fileInput=document.createElement('input');fileInput.type='file';fileInput.multiple=true;fileInput.hidden=true;
  const upload=buttons(['Dateien hochladen'])['Dateien hochladen'];
  upload.classList.remove('secondary');upload.classList.add('primary');
  const progress=document.createElement('p');progress.setAttribute('role','status');progress.className='muted';progress.hidden=true;
  section.querySelector('.management-head').append(upload,fileInput);section.querySelector('#account-files-list').before(progress);
  upload.addEventListener('click',()=>fileInput.click());
  fileInput.addEventListener('change',async()=>{
    const entries=[...fileInput.files];fileInput.value='';
    if(!entries.length)return;
    const staged=[];let id;
    upload.disabled=true;progress.hidden=false;
    try{
      ({id}=await request('/api/files/library',{method:'POST',body:'{}'}));
      const {files,revision}=await request(endpoint(id));
      if(files.length+entries.length>50)throw Error('Die Dateibibliothek bietet Platz für bis zu 50 Dateien.');
      const names=new Set(files.map(file=>file.path.toLowerCase()));
      for(const file of entries){
        const key=file.name.toLowerCase();
        if(!validProjectPath(file.name)||[...names].some(name=>name===key||name.startsWith(key+'/')))throw Error('Dieser Dateiname ist ungültig oder schon vorhanden: '+file.name);
        if(file.size>MAX_UPLOAD)throw Error('Die Datei ist größer als 500 MB: '+file.name);
        names.add(key);
      }
      for(const file of entries){
        if(file.size===0){staged.push({path:file.name,content:''});continue;}
        const ref=await stageFile(id,file,(done,total)=>{progress.textContent=file.name+' · '+Math.round(done/total*100)+' %';});
        staged.push({...ref,path:file.name});
      }
      await request(endpoint(id),{method:'PUT',body:JSON.stringify({files:[...files,...staged],revision})});
      window.dispatchEvent(new Event('xlpm-usage-changed'));
      await onChange();
      progress.textContent=entries.length===1?'Datei hochgeladen.':entries.length+' Dateien hochgeladen.';
    }catch(error){
      await Promise.allSettled(staged.filter(file=>file.blobId).map(file=>discardFile(id,file.blobId)));
      progress.hidden=true;showError(error,'Datei-Upload fehlgeschlagen');
    }finally{upload.disabled=false;}
  });
}
