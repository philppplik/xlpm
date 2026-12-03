const assets=new Set(['/style.css','/docs.css','/legal.css','/not-found.css','/xlpm-logo.svg','/CalSans-SemiBold.woff2']);
const legal=new Set(['/impressum','/datenschutz','/agb','/melden']);
const copyHeaders=['content-type','content-security-policy','referrer-policy','x-content-type-options'];

export async function serveDocumentation(req,res,fetcher){
  if(!['GET','HEAD'].includes(req.method)){
    res.writeHead(405,{Allow:'GET, HEAD'});
    return res.end();
  }
  const path=req.url.split('?')[0];
  const target=path==='/'?'/documentation':path;
  if(!assets.has(target)&&!legal.has(target)&&!/^\/documentation(?:\/[a-z0-9-]+)?\/?$/.test(target)){
    res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});
    return res.end(req.method==='HEAD'?undefined:'Seite nicht gefunden.');
  }
  try{
    const upstream=await fetcher(new URL(target,'https://www.xlpm.de'),{method:req.method,redirect:'error',signal:AbortSignal.timeout(8000)});
    const headers={'X-Content-Type-Options':'nosniff'};
    for(const name of copyHeaders){
      const value=upstream.headers.get(name);
      if(value)headers[name]=value;
    }
    const data=req.method==='HEAD'?undefined:Buffer.from(await upstream.arrayBuffer());
    res.writeHead(upstream.status,headers);
    return res.end(data);
  }catch{
    res.writeHead(502,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});
    return res.end(req.method==='HEAD'?undefined:'Die Dokumentation ist vorübergehend nicht erreichbar.');
  }
}
