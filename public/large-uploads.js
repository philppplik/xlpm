import {archiveWrapper} from './node-project.js';
import {request} from './app-errors.js';
export const MAX_UPLOAD=500_000_000;
export async function stageFile(pageId,file,progress=()=>{}){
  const route='/api/pages/'+encodeURIComponent(pageId)+'/uploads';
  const meta=await request(route,{method:'POST',body:JSON.stringify({size:file.size})});
  let next=0,completed=0,failure;
  const count=Math.ceil(file.size/meta.partBytes);
  async function worker(){
    while(!failure&&next<count){
      const part=next++,offset=part*meta.partBytes;
      const body=file.slice(offset,offset+meta.partBytes);
      const endpoint=route+'/'+encodeURIComponent(meta.blobId)+'/'+part;
      for(let attempt=0;;attempt++){
        try{
          await request(endpoint,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body,signal:AbortSignal.timeout(60000)});
          completed+=body.size;progress(completed,file.size);
          break;
        }catch(error){
          const retryable=error.code==='NETWORK'||[408,425,429,500,502,503,504].includes(error.status);
          if(failure)return;
          if(!retryable||attempt===6){failure=error;return;}
          await new Promise(resolve=>setTimeout(resolve,Math.min(10000,500*2**attempt)));
        }
      }
    }
  }
  try{
    await Promise.all(Array.from({length:Math.min(3,count)},worker));
    if(failure)throw failure;
    return {blobId:meta.blobId,size:file.size};
  }catch(error){await discardFile(pageId,meta.blobId).catch(()=>{});throw error;}
}
export function discardFile(pageId,blobId){
  return fetch('/api/pages/'+encodeURIComponent(pageId)+'/uploads/'+encodeURIComponent(blobId),{method:'DELETE',headers:{'Content-Type':'application/json'},body:'{}'});
}
export async function unpackProjectZip(zip,validPath){
  if(zip.size>MAX_UPLOAD)throw Error('ZIP-Dateien dürfen höchstens 500 MB groß sein.');
  const {unzipSync}=await import('/vendor/fflate.js');
  let unpacked=0;
  const names=new Set();
  const result=unzipSync(new Uint8Array(await zip.arrayBuffer()),{filter(entry){
    if(entry.name.endsWith('/'))return false;
    const key=entry.name.toLowerCase();
    if(!validPath(entry.name)||names.has(key)||names.size>=50)throw Error('ZIP enthält einen ungültigen oder doppelten Pfad oder mehr als 50 Dateien.');
    names.add(key);
    unpacked+=entry.originalSize;
    if(!Number.isSafeInteger(unpacked)||unpacked>MAX_UPLOAD)throw Error('Der ZIP-Inhalt darf entpackt höchstens 500 MB groß sein.');
    return true;
  }});
  let entries=Object.entries(result);
  if(!entries.length)throw Error('ZIP enthält keine Dateien.');
  const wrapper=archiveWrapper(entries.map(([path])=>path));
  if(wrapper) entries=entries.map(([path,bytes])=>[path.slice(wrapper.length),bytes]);
  return entries.map(([path,bytes])=>({path,file:new File([bytes],path.split('/').at(-1))}));
}
