const methods=['GET','HEAD','POST','PUT','PATCH','DELETE'];
const headers=['content-type','cache-control','access-control-allow-origin','x-request-id','allow','www-authenticate','mcp-protocol-version','retry-after'];
const json=(res,status,message)=>{res.writeHead(status,{'Content-Type':'application/problem+json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify({type:'about:blank',title:message,detail:message,status,message}));};
export async function forwardProjectApi(req,res,origin,fetcher,{mcpOnly=false}={}){
  if(!methods.includes(req.method))return json(res,405,'HTTP-Methode für diesen Endpunkt nicht verfügbar.');
  const mcp=req.url==='/mcp'||req.url==='/v1/mcp';
  if(!mcp&&(mcpOnly||typeof req.url!=='string'||!/^\/v1(?:\/[A-Za-z0-9-]+)*\/?(?:\?[^#]*)?$/.test(req.url)||req.url.length>1800))return json(res,404,'API-Endpunkt nicht gefunden.');
  const endpoint=new URL(mcp?'/v1/mcp':req.url,origin);
  const outgoing={Accept:mcp?(req.headers.accept||''):'application/json'};
  if(req.headers.authorization)outgoing.Authorization=req.headers.authorization;
  for(const name of ['idempotency-key','origin',...(mcp?['mcp-protocol-version','mcp-method','mcp-name']:[])]){
    if(typeof req.headers[name]==='string')outgoing[name]=req.headers[name];
  }
  let body;
  try{
    if(!['GET','HEAD'].includes(req.method)){
      const chunks=[];let size=0;
      for await(const chunk of req){
        size+=chunk.length;
        if(size>512_000)return json(res,413,'Anfrage zu groß.');
        chunks.push(chunk);
      }
      if(chunks.length){
        outgoing['Content-Type']=req.headers['content-type']||'application/json';
        body=Buffer.concat(chunks);
      }
    }
    const result=await fetcher(endpoint,{method:req.method,headers:outgoing,body,redirect:'error',signal:AbortSignal.timeout(15000)});
    const filtered={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
    for(const name of headers){
      const value=result.headers.get(name);
      if(value)filtered[name]=value;
    }
    const data=req.method==='HEAD'||result.status===204?undefined:Buffer.from(await result.arrayBuffer());
    res.writeHead(result.status,filtered);res.end(data);
  }catch{
    if(res.headersSent)return res.destroy();
    return json(res,502,'Die xlpm-API ist vorübergehend nicht erreichbar.');
  }
}
