import {validateFiles,imageMime} from './source-files.mjs';
import {privateProjectPath} from './public/project-paths.js';
export const funnelTool={type:'function',function:{name:'propose_funnel',description:'Erstellt einen statischen Funnel-Entwurf mit verlinkten HTML-Seiten und relativen Pfaden.',parameters:{type:'object',additionalProperties:false,properties:{title:{type:'string'},slug:{type:'string'},collection:{type:'string',description:'Optional, falls eine private Datenbank-Sammlung benötigt wird.'},files:{type:'array',items:{type:'object',additionalProperties:false,properties:{path:{type:'string'},content:{type:'string'}},required:['path','content']}}},required:['title','slug','files']}}};
export function validateFunnel(input,{complete=false}={}){
  const title=typeof input?.title==='string'?input.title.trim().slice(0,120):'';
  const slug=typeof input?.slug==='string'?input.slug.trim().toLowerCase():'';
  if(!title||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)||slug.length<3||slug.length>60)throw Error('Projektname oder Adresse ist ungültig.');
  let files=validateFiles(input.files);
  if(!files.some(f=>f.path==='index.html')||files.length>12||files.some(f=>f.blobId||imageMime(f.path)||privateProjectPath(f.path)))throw Error('Der Funnel braucht eine index.html und bis zu zwölf öffentliche Textdateien.');
  const second=files.find(file=>file.path!=='index.html'&&/\.html?$/i.test(file.path));
  if(!second){
    if(!complete||files.length>=12)throw Error('Ein Funnel besteht aus einer Start- und mindestens einer Folgeseite.');
    const nextPath=['weiter/index.html','naechster-schritt/index.html','schritt-2.html'].find(path=>!files.some(file=>file.path.toLowerCase()===path||path.startsWith(file.path.toLowerCase()+'/')));
    if(!nextPath)throw Error('Für die Folgeseite ist kein freier Pfad verfügbar.');
    const label=title.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    const backlink=nextPath.endsWith('/index.html')?'../':'./';
    const next={path:nextPath,content:'<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Weiter · '+label+'</title></head><body><main><h1>'+label+'</h1><p>Hier geht es mit dem nächsten Schritt weiter.</p><a href="'+backlink+'index.html">Zurück zur Startseite</a></main></body></html>'};
    const nav='<nav aria-label="Funnel"><a href="./'+nextPath+'">Zum nächsten Schritt</a></nav>';
    files=validateFiles([...files.map(file=>file.path!=='index.html'?file:{...file,content:/<\/body\s*>/i.test(file.content)?file.content.replace(/<\/body\s*>/i,closing=>nav+closing):file.content+nav}),next]);
  }
  const collection=input.collection;
  if(collection!==undefined&&(typeof collection!=='string'||!/^[a-z][a-z0-9-]{0,47}$/.test(collection)))throw Error('Der Sammlungsname ist ungültig.');
  return {title,slug,files,...(collection?{collection}:{})};
}
export async function readProviderStream(response,{onEvent,allowText}){
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  const calls=new Map();
  let buffer='',content='',received=0,done=false,decision=allowText?null:false;
  try{
    while(!done){
      const part=await reader.read();
      if(part.done)break;
      received+=part.value.byteLength;
      if(received>2_000_000)throw Error('Provider stream too large');
      buffer+=decoder.decode(part.value,{stream:true});
      let end;
      while((end=buffer.indexOf('\n'))!==-1){
        const line=buffer.slice(0,end).trimEnd();
        buffer=buffer.slice(end+1);
        if(!line.startsWith('data:'))continue;
        const value=line.slice(5).trim();
        if(value==='[DONE]'){done=true;break;}
        const event=JSON.parse(value);
        if(event.error)throw Object.assign(Error('Provider stream failed'),{status:Number(event.error.code)||0});
        const choice=event.choices?.[0];
        if(choice?.finish_reason==='error'||choice?.finish_reason==='length')throw Error('Provider response incomplete');
        const delta=choice?.delta;
        if(typeof delta?.content==='string'){
          content+=delta.content;
          if(content.length>550000)throw Error('Provider response too large');
          if(decision===null&&content.trimStart()){
            decision=!/^[{`~]/.test(content.trimStart());
            if(decision)onEvent({type:'delta',text:content});
          }else if(decision)onEvent({type:'delta',text:delta.content});
        }
        for(const segment of delta?.tool_calls||[]){
          if(!Number.isInteger(segment.index)||segment.index<0||segment.index>100)throw Error('Invalid tool call index');
          const call=calls.get(segment.index)||{function:{name:'',arguments:''}};
          const first=!calls.has(segment.index);
          call.function.name+=segment.function?.name||'';
          call.function.arguments+=segment.function?.arguments||'';
          calls.set(segment.index,call);
          if(first&&calls.size===1)onEvent({type:'activity',stage:'tool'});
        }
      }
    }
    if(!done)throw Error('Provider stream interrupted');
    return {content,tool_calls:[...calls.entries()].sort(([a],[b])=>a-b).map(([,call])=>call)};
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}

export async function requestAiProvider({key,models,messages,tools,task,fetcher,onEvent,signal}){
  let output,status=0;
  const routing=[{selection:{models}},{selection:{model:'openrouter/free'}}];
  if(task==='funnel'||tools.length)routing.push({selection:{model:'openrouter/free'},jsonOnly:true});
  for(const {selection,jsonOnly} of routing){
    if(signal?.aborted)break;
    let displayed=false;
    const streamEvent=event=>{if(event.type==='delta')displayed=true;onEvent(event);};
    try{
      const timeout=AbortSignal.timeout(onEvent?55000:jsonOnly?10000:17000);
      const routedMessages=jsonOnly&&task==='funnel'?[...messages,{role:'user',content:'Gib nur ein JSON-Objekt mit title, slug und files (path, content) zurück. Erzeuge mindestens index.html und eine verlinkte Unterseite.'}]:messages;
      const response=await fetcher('https://openrouter.ai/api/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({...selection,messages:routedMessages,max_tokens:task==='funnel'?7000:tools.length?6000:2000,stream:Boolean(onEvent),...(tools.length&&!jsonOnly?{tools,tool_choice:task==='funnel'?{type:'function',function:{name:'propose_funnel'}}:'auto'}:{})}),redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout});
      status=response.status||0;
      if(response.ok&&onEvent&&response.headers?.get('content-type')?.includes('text/event-stream')){
        const message=await readProviderStream(response,{onEvent:streamEvent,allowText:task!=='funnel'});
        if(task==='funnel'?(jsonOnly&&message.content.trim()||message.tool_calls.length):(message.content.trim()||message.tool_calls.length))return {output:message,status,jsonOnly};
        continue;
      }
      const raw=await response.text();
      const data=raw.length<=600000?JSON.parse(raw):null;
      status=Number(data?.error?.code)||status;
      output=response.ok?data?.choices?.[0]?.message:null;
      if(output&&(task==='funnel'?jsonOnly&&output.content?.trim()||output.tool_calls?.length:typeof output.content==='string'&&output.content.trim()||output.tool_calls?.length))return {output,status,jsonOnly};
    }catch(error){
      status=error.status||status;
      if(displayed)break;
    }
    if(status===401||status===403)break;
  }
  return {output:null,status};
}
