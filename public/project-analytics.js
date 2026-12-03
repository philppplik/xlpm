import {request} from './app-errors.js';
const byId=id=>document.getElementById('analytics-'+id);
const element=(name,text)=>Object.assign(document.createElement(name),{textContent:text??''});
const number=new Intl.NumberFormat('de-DE');
function addRow(table,values){
  const row=element('tr');
  for(const value of values)row.append(element('td',value));
  table.append(row);
}
function audit(html){
  const list=byId('audit');
  list.replaceChildren();
  if(!html){list.append(element('li','Keine veröffentlichte HTML-Startseite verfügbar.'));return;}
  // Inert template keeps project resources, scripts and custom elements disconnected.
  const template=document.createElement('template');
  template.innerHTML=html;
  const root=template.content;
  const structured=[...root.querySelectorAll('script[type="application/ld+json" i]')].some(script=>{
    try {
      const data=JSON.parse(script.textContent);
      return [data].flat().some(item=>item?.['@type'] || item?.['@graph']?.some?.(node=>node?.['@type']));
    }catch{return false;}
  });
  const checks=[
    ['Seitentitel',!!root.querySelector('title')?.textContent.trim(),'Einen aussagekräftigen Titel im head ergänzen.'],
    ['Meta-Beschreibung',!!root.querySelector('meta[name="description" i]')?.content.trim(),'Das Angebot in einer kurzen Meta-Beschreibung zusammenfassen.'],
    ['Hauptüberschrift',root.querySelectorAll('h1').length===1 && !!root.querySelector('h1')?.textContent.trim(),'Eine eindeutige H1 mit dem Hauptthema setzen.'],
    ['Kanonische URL',!!root.querySelector('link[rel~="canonical" i]')?.getAttribute('href')?.trim(),'Die bevorzugte Seitenadresse mit rel="canonical" angeben.'],
    ['Strukturierte Daten',structured,'Passende Informationen als JSON-LD mit @type hinterlegen.'],
    ['Antwortstruktur',[...root.querySelectorAll('h2,h3')].some(h=>h.textContent.trim() && h.nextElementSibling?.matches('p,ul,ol,dl') && h.nextElementSibling.textContent.trim()),'Eine Zwischenüberschrift mit einem direkt folgenden Antwortabsatz oder einer Liste ergänzen.']
  ];
  for(const [name,passed,tip] of checks)list.append(element('li',name+' · '+(passed?'Vorhanden':tip)));
}
function draw(rows){
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 '+rows.length*10+' 100');svg.setAttribute('preserveAspectRatio','none');
  const peak=Math.max(1,...rows.map(row=>row.views));
  rows.forEach(({views},i)=>{
    const bar=document.createElementNS(ns,'rect'),height=views/peak*100;
    for(const [k,v] of Object.entries({x:i*10,y:100-height,width:8,height}))bar.setAttribute(k,String(v));
    svg.append(bar);
  });
  byId('chart').replaceChildren(svg);
}
const linkForm=byId('linkForm');
for(const name of ['utm_source','utm_medium','utm_campaign']){
  const input=linkForm.elements[name];
  input.maxLength=40;input.pattern='[a-zA-Z0-9][a-zA-Z0-9_.\\-]{0,39}';
  input.title='Bis zu 40 Zeichen aus Buchstaben, Zahlen, Punkten, Unterstrichen oder Bindestrichen.';
}
linkForm.addEventListener('input',()=>{
  linkForm.elements.target.setCustomValidity('');byId('builtLink').value='';
});
linkForm.addEventListener('submit',event=>{
  event.preventDefault();
  const url=new URL(linkForm.elements.target.value);
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password){
    linkForm.elements.target.setCustomValidity('Bitte eine HTTP- oder HTTPS-Adresse ohne Zugangsdaten eingeben.');linkForm.reportValidity();return;
  }
  for(const name of ['utm_source','utm_medium','utm_campaign']){
    const value=linkForm.elements[name].value.toLowerCase();
    if(value)url.searchParams.set(name,value);else url.searchParams.delete(name);
  }
  byId('builtLink').value=url.href;byId('builtLink').select();
});
let projectId, generation=0;
export function openAnalytics(id){
  projectId=id;
  linkForm.reset();
  byId('title').textContent='Analytics';
  byId('days').value='30';
  return refresh();
}
async function refresh(){
  const version=++generation;
  byId('report').hidden=true;
  byId('status').textContent='Daten werden geladen …';
  try{
    const id=projectId;
    const data=await request('/api/pages/'+encodeURIComponent(id)+'/analytics?days='+byId('days').value);
    if(version!==generation)return;
    byId('title').textContent=data.title;
    byId('metrics').replaceChildren();
    for(const [key,title] of [['views','Seitenaufrufe'],['deploys','Deployments'],['ai','KI-Anfragen']]){
      const div=element('div');div.append(element('dt',title),element('dd',number.format(data.rows.reduce((sum,r)=>sum+r[key],0))));byId('metrics').append(div);
    }
    byId('daily').replaceChildren();
    for(const r of [...data.rows].reverse())addRow(byId('daily'),[r.day,r.views,r.deploys,r.ai]);
    draw(data.rows);
    byId('empty').hidden=!!data.campaigns.length;
    byId('campaignTable').hidden=!data.campaigns.length;
    byId('campaigns').replaceChildren();
    for(const item of data.campaigns)addRow(byId('campaigns'),[...item.labels.map(label=>label||'—'),item.views]);
    audit(data.html);byId('status').textContent='';byId('report').hidden=false;
  }catch(error){if(version===generation)byId('status').textContent=error.message;}
}
byId('days').addEventListener('change',refresh);
