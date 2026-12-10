import http from 'node:http';
import { readFile } from 'node:fs/promises';
const routes = {'/':['index.html','text/html; charset=utf-8'],'/impressum':['impressum.html','text/html; charset=utf-8'],'/impressum.html':['impressum.html','text/html; charset=utf-8'],'/datenschutz':['datenschutz.html','text/html; charset=utf-8'],'/datenschutz.html':['datenschutz.html','text/html; charset=utf-8'],'/agb':['agb.html','text/html; charset=utf-8'],'/agb.html':['agb.html','text/html; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/not-found.css':['not-found.css','text/css; charset=utf-8'],'/legal.css':['legal.css','text/css; charset=utf-8'],'/xlpm-logo.svg':['xlpm-logo.svg','image/svg+xml'],'/CalSans-SemiBold.woff2':['CalSans-SemiBold.woff2','font/woff2']};
routes['/xlpm-favicon.svg']=['xlpm-favicon.svg','image/svg+xml'];
routes['/melden'] = ['melden.html', 'text/html; charset=utf-8'];
routes['/docs.css'] = ['docs.css', 'text/css; charset=utf-8'];
routes['/documentation'] = ['documentation/index.html', 'text/html; charset=utf-8'];
for (const chapter of ["erste-schritte","dateien","domains","kurzlinks","ki","datenbank","automatisierung","vorlagen","runtimes"]) {
  routes['/documentation/' + chapter] = ['documentation/' + chapter + '.html', 'text/html; charset=utf-8'];
}
http.createServer(async (req,res)=>{
  const requested=new URL(req.url,'http://localhost').pathname.replace(/\/$/,'')||'/';
  const path=req.headers.host==='docs.xlpm.de'&&requested==='/'?'/documentation':requested;
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{Allow:'GET, HEAD'});return res.end();}
  const entry=Object.hasOwn(routes,path)?routes[path]:null;
  const asset=entry||['404.html','text/html; charset=utf-8'];
  try{
    const data=await readFile(new URL('./public/'+asset[0],import.meta.url));
    res.writeHead(entry?200:404,{'Content-Type':asset[1],'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; base-uri 'none'; frame-ancestors 'none'",'Referrer-Policy':'strict-origin-when-cross-origin'});
    res.end(req.method==='HEAD'?undefined:data);
  }catch{res.writeHead(500);res.end('Server error');}
}).listen(Number(process.env.PORT||8080),'0.0.0.0',()=>console.log('XLPM Marketing gestartet'));
