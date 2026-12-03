import {inspectNodeProject} from './node-project.js';

const pages = [
  {slug:'impressum', title:'Impressum', names:['impressum','imprint','legal-notice']},
  {slug:'datenschutz', title:'Datenschutzerklärung', names:['datenschutz','datenschutzerklaerung','privacy','privacy-policy']}
];

export function legalPageReadiness(files) {
  const {publicRoot} = inspectNodeProject(files);
  const paths = new Set(files.map(file => file.path));
  return pages.map(({slug,title,names}) => {
    const path = names.flatMap(name => [publicRoot + name + '/index.html', publicRoot + name + '.html'])
      .find(candidate => paths.has(candidate));
    return {slug,title,path:path || null,draftPath:publicRoot + slug + '/index.html'};
  });
}

export function legalPageDraft(slug, body) {
  const page = pages.find(item => item.slug === slug);
  if (!page || typeof body !== 'string' || !body.trim() || body.length > 24000) throw Error('Bitte gib einen Text mit maximal 24.000 Zeichen ein.');
  const escape = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const paragraphs = body.trim().split(/\r?\n\s*\n/).map(part => '<p>' + escape(part).replace(/\r?\n/g,'<br>') + '</p>');
  return '<!doctype html>\n<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + page.title + '</title></head><body><main><h1>' + page.title + '</h1>\n' + paragraphs.join('\n') + '\n</main></body></html>\n';
}

export function detectPublishSignals(files) {
  const html=files.filter(file=>typeof file.content==='string'&&/\.html?$/i.test(file.path));
  const signals=new Set();
  for(const file of html){
    const markup=file.content.replace(/<!--[\s\S]*?-->/g,'');
    const forms=markup.match(/<form\b[^>]*>[\s\S]*?<\/form\s*>/gi)||[];
    if(forms.some(form=>/^<form\b[^>]*\baction\s*=\s*["']?(?:https?:)?\/\//i.test(form)&&/<input\b[^>]*\btype\s*=\s*["']?password\b/i.test(form))){
      signals.add('Ein Passwortformular sendet Daten an eine externe Adresse. Prüfe Ziel und Berechtigung.');
    }
    if(/<script\b[^>]*\bsrc\s*=\s*["']?(?:https?:)?\/\/(?:www\.)?(?:googletagmanager\.com|google-analytics\.com|connect\.facebook\.net)\//i.test(markup)){
      signals.add('Ein verbreiteter Tracking-Dienst ist direkt eingebunden. Prüfe, ob er vor einer Einwilligung geladen wird.');
    }
  }
  return [...signals];
}
export function addLegalPageLinks(files) {
  const root=inspectNodeProject(files).publicRoot;
  const index=files.find(file=>file.path===root+'index.html');
  const items=legalPageReadiness(files);
  if(!index||typeof index.content!=='string'||items.some(item=>!item.path))throw Error('Die Startseite und beide Rechtstexte müssen als HTML-Dateien im Projekt vorliegen.');
  if(/\bid=["']xlpm-legal-links["']/i.test(index.content))return null;
  const links=items.map(item=>{
    const target='./'+item.path.slice(root.length).replace(/index\.html$/,'');
    return '<a href="'+target+'">'+item.title+'</a>';
  });
  const footer='<nav id="xlpm-legal-links" aria-label="Rechtliche Informationen">'+links.join(' · ')+'</nav>';
  const body=/<\/body\s*>/i;
  return {path:index.path,content:body.test(index.content)?index.content.replace(body,footer+'\n$&'):index.content+'\n'+footer+'\n'};
}
