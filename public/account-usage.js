import {request} from './app-errors.js';
const app=document.querySelector('#app');
const side=document.createElement('section');
side.className='sidebar-storage';
side.setAttribute('aria-label','Speicher');
side.hidden=true;
side.innerHTML='<strong>Speicher</strong><progress max="1" value="0" aria-label="Belegter Speicher"></progress><span></span><a href="/?view=abo&plan=starter" data-billing-plan="starter">Upgrade ansehen</a>';
document.querySelector('.sidebar-settings').before(side);
const storageOutput=side.querySelector('span'),progress=side.querySelector('progress');
function limitChip(label,before){
  const chip=document.createElement('div');chip.className='account-limit';chip.hidden=true;
  const text=document.createElement('span'),link=document.createElement('a');
  link.href='/?view=abo&plan=starter';link.dataset.billingPlan='starter';link.textContent='Upgrade ansehen';
  chip.append(text,link);before.before(chip);
  return (usage,tier)=>{
    text.textContent=usage.used+' / '+usage.limit+' '+(tier==='free'?'kostenlose ':'')+label;
    link.hidden=tier!=='free'||usage.used<usage.limit;
    chip.hidden=false;
  };
}
const projects=limitChip('Projekte',document.querySelector('.project-tools'));
const domains=limitChip('xlpm-Subdomains',document.querySelector('#domains-summary'));
const formatter=new Intl.NumberFormat('de-DE',{maximumFractionDigits:1});
let current=null,issue=0;
export function useAccountUsage(){return current;}
function render(data){
  current=data;
  projects(data.projects,data.tier);domains(data.subdomains,data.tier);
  progress.max=data.storage.limit;progress.value=data.storage.used;
  storageOutput.textContent=formatter.format(data.storage.used/1e6)+' MB von '+formatter.format(data.storage.limit/1e6)+' MB belegt';
  side.querySelector('a').hidden=data.tier!=='free';
  side.hidden=false;
  window.dispatchEvent(new CustomEvent('xlpm-usage-updated',{detail:data}));
}
export async function updateUsage(){
  if(app.hidden)return;
  const sequence=++issue;
  try{const data=await request('/api/usage',{cache:'no-store'});if(sequence===issue&&!app.hidden)render(data);}
  catch{/* Keep the previous meter or leave it hidden if usage is unavailable. */}
}
window.addEventListener('xlpm-usage-changed',updateUsage);
new MutationObserver(()=>{
  if(app.hidden){issue++;current=null;side.hidden=true;}
  else updateUsage();
}).observe(app,{attributes:true,attributeFilter:['hidden']});
