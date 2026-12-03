import {request as api,showError} from './app-errors.js';
const plans = [
  {id:'free', name:'Free', price:'0 €', summary:'Für deine erste Landingpage.', features:['3 Projekte und 3 xlpm-Subdomains','1 GB Speicher','10 KI-Credits pro Monat','xlpm-Branding auf der Seite','Keine eigene Domain']},
  {id:'starter', name:'Starter', price:'19 €', summary:'Für eine Seite unter deiner eigenen Marke.', features:['10 Projekte und 10 xlpm-Subdomains','15 GB Speicher','50 KI-Credits pro Monat','1 eigene Domain','Optionales xlpm-Branding']},
  {id:'pro', name:'Pro', price:'49 €', summary:'Für mehrere Kampagnen und Marken.', features:['100 Projekte und 100 xlpm-Subdomains','50 GB Speicher','200 KI-Credits pro Monat','Unbegrenzt eigene Domains','Optionales xlpm-Branding']}
];
const crown = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="m3 7 5 4 4-6 4 6 5-4-2 10H5zM5 21h14"/></svg>';

const section = document.querySelector('#billing-overview');
const styles = document.createElement('link');
styles.rel = 'stylesheet';
styles.href = '/billing.css';
document.head.append(styles);
section.innerHTML = `
  <header class="management-head"><div><h2>Abo verwalten</h2></div></header>
  <section class="billing-current billing-receipt" aria-label="Aktueller Tarif"><div><strong>Aktueller Tarif</strong><p>Free</p></div><span>0 €</span><div class="billing-receipt-storage"><span>Speicher</span><strong data-receipt-storage>Wird geladen …</strong><progress max="1" value="0" aria-label="Belegter Speicher"></progress></div></section>
  <h3>Tarife vergleichen</h3>
  <p class="muted billing-status">Starter und Pro sind geplant. Buchung und Abrechnung sind noch nicht verfügbar.</p>
  <div class="billing-plans"></div>
  <dialog class="billing-dialog" aria-labelledby="billing-dialog-title">
    <h3 id="billing-dialog-title"></h3>
    <p class="billing-dialog-price"></p>
    <p>Buchung und Abrechnung sind noch nicht freigeschaltet.</p>
    <form method="dialog"><button class="button secondary" type="submit">Schließen</button></form>
  </dialog>`;

const dialog = section.querySelector('dialog');
const storageLine=document.createElement('p');
storageLine.className='muted';
storageLine.hidden=true;section.querySelector('.billing-current').after(storageLine);
async function loadStorage(){
  if(section.hidden)return;
  try{
    const {used,limit,tier}=await api('/api/storage',{cache:'no-store'});
    const plan=plans.find(plan=>plan.id===tier)||plans[0];
    section.querySelector('.billing-current p').textContent=plan.name;
    section.querySelector('.billing-current>span').textContent=plan.price;
    const format=new Intl.NumberFormat('de-DE',{maximumFractionDigits:2});
    section.querySelector('[data-receipt-storage]').textContent=format.format(used/1e6)+' MB von '+format.format(limit/1e9)+' GB';
    const progress=section.querySelector('.billing-receipt progress');progress.max=limit;progress.value=used;
  }catch(error){showError(error,'Speicherstand konnte nicht geladen werden',storageLine);}
}
new MutationObserver(loadStorage).observe(section,{attributes:true,attributeFilter:['hidden']});
const grid = section.querySelector('.billing-plans');
for (const plan of plans) {
  const paid = plan.id !== 'free';
  const card = document.createElement('article');
  card.className = 'billing-plan';
  card.dataset.plan = plan.id;
  card.innerHTML = `
    <h4>${paid ? crown : ''}${plan.name}</h4>
    <p class="billing-price"><strong>${plan.price}</strong>${paid ? ' / Monat' : ''}</p>
    <p class="muted">${plan.summary}</p>
    <ul>${plan.features.map(feature => '<li>'+feature+'</li>').join('')}</ul>
    ${paid ? '<button type="button" class="button '+(plan.id==='starter'?'primary':'secondary')+'">Upgrade auf '+plan.name+'</button>' : '<span class="muted">Dein Tarif</span>'}`;
  card.querySelector('button')?.addEventListener('click', () => {
    dialog.querySelector('h3').textContent = 'Upgrade auf '+plan.name;
    dialog.querySelector('.billing-dialog-price').textContent = plan.price+' pro Monat · geplant';
    dialog.showModal();
  });
  grid.append(card);
}

export function focusBillingPlan(planId) {
  const cards = [...grid.children];
  for (const card of cards) card.classList.toggle('billing-selected', card.dataset.plan===planId);
  const selected = cards.find(card => card.dataset.plan===planId);
  if (selected) selected.scrollIntoView({block:'nearest'});
}

const editor = document.querySelector('#code-editor');
function decorateBranding() {
  const branding = editor.querySelector('.branding-info');
  if (!branding) return false;
  branding.querySelector('p')?.remove();
  const link = document.createElement('a');
  link.href = '/?view=abo&plan=starter';
  link.className = 'premium-link';
  link.dataset.billingPlan = 'starter';
  link.title = 'Branding ausblenden ist für Starter und Pro geplant';
  link.innerHTML = crown + '<span>Premium · Abo ansehen</span>';
  branding.append(link);
  return true;
}
if (!decorateBranding()) {
  const observer = new MutationObserver(() => { if (decorateBranding()) observer.disconnect(); });
  observer.observe(editor, {childList:true,subtree:true});
}
