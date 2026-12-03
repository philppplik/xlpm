const imageTypes={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp'};
export function imageType(path){return imageTypes[String(path||'').split('.').pop().toLowerCase()]||null}
export function isImageFile(file){const type=imageType(file?.path);return !!type && typeof file.content==='string' && file.content.startsWith('data:'+type+';base64,')}
export async function uploadToProject(file){
  const type=imageType(file.name), limit=type?1000000:100000;
  if(file.size>limit)throw Error('Datei zu groß: '+file.name+(type?' (maximal 1 MB)':' (maximal 100 KB)'));
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(!type){let content;try{content=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{throw Error('Datei ist kein unterstütztes UTF-8-Textformat: '+file.name)}if(content.includes('\0'))throw Error('Binärformat wird nicht unterstützt: '+file.name);return {path:file.name,content};}
  let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return {path:file.name,content:'data:'+type+';base64,'+btoa(binary)};
}
// Convert only exact project-local paths. Never fetch URLs or execute scripts.
export function imageDataFor(ref,files,basePath=''){
  if(typeof ref!=='string'||!ref||ref.startsWith('//')||/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(ref)||/[?#\\]/.test(ref))return null;
  const parts=basePath?basePath.split('/').slice(0,-1):[];
  for(const part of ref.split('/')){if(part==='.'||part==='')continue;if(part==='..'){if(!parts.length)return null;parts.pop()}else parts.push(part)}
  const file=files.find(f=>f.path===parts.join('/'));return isImageFile(file)?file.content:null;
}
export function inlineCssImages(css,files,path){
  return css.replace(/url\(\s*(['"]?)([^'"\)]+)\1\s*\)/gi,(match,_quote,ref)=>{const data=imageDataFor(ref.trim(),files,path);return data?'url("'+data+'")':match});
}
export function inlineProjectImages(doc,files,basePath="index.html"){
  for(const image of doc.querySelectorAll('img')){const data=imageDataFor(image.getAttribute('src'),files,basePath);if(data)image.setAttribute('src',data)}
  for(const node of doc.querySelectorAll('img[srcset],source[srcset]')){
    const candidates=(node.getAttribute('srcset')||'').split(',').map(part=>part.trim().split(/\s+/)).map(([ref,...descriptor])=>{const data=imageDataFor(ref,files,basePath);return data&&descriptor.length<=1&&(!descriptor.length||/^(?:\d+w|(?:\d+(?:\.\d+)?)x)$/.test(descriptor[0]))?data+(descriptor.length?' '+descriptor[0]:''):null}).filter(Boolean);
    if(candidates.length)node.setAttribute('srcset',candidates.join(', '));else node.removeAttribute('srcset');
  }
  for(const style of doc.querySelectorAll('style'))style.textContent=inlineCssImages(style.textContent,files,basePath);
  for(const node of doc.querySelectorAll('[style]'))node.setAttribute('style',inlineCssImages(node.getAttribute('style'),files,basePath));
}
