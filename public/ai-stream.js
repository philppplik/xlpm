export async function streamAi(payload,receive){
  const path='/api/ai/chat',method='POST';
  let response;
  try{
    response=await fetch(path,{method,headers:{Accept:'text/event-stream','Content-Type':'application/json'},body:JSON.stringify(payload)});
  }catch{
    throw Object.assign(Error('Keine Verbindung zu xlpm AI. Versuche es erneut.'),{path,method,code:'NETWORK'});
  }
  const reference=response.headers.get('X-Request-Id');
  const fail=(data,status,ref=reference)=>Object.assign(Error(data?.message||'Die KI-Verbindung wurde unterbrochen. Versuche es erneut.'),{path,method,status,reference:ref,code:data?.code});
  if(!response.ok||!response.headers.get('Content-Type')?.includes('text/event-stream')){
    const data=await response.json().catch(()=>null);
    if(response.ok&&data?.reply)return data;
    throw fail(data,response.status);
  }
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let buffer='';
  try{
    while(true){
      const {value,done}=await reader.read();
      if(done)throw fail(null,502);
      buffer+=decoder.decode(value,{stream:true});
      let split;
      while((split=buffer.indexOf('\n\n'))>=0){
        const frame=buffer.slice(0,split);
        buffer=buffer.slice(split+2);
        if(!frame.startsWith('data: '))continue;
        const event=JSON.parse(frame.slice(6));
        if(event.type==='result'){
          if(event.result.status>=400)throw fail(event.result,event.result.status,event.reference||reference);
          return event.result;
        }
        receive(event);
      }
    }
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
