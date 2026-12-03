import {request as api,showError} from './app-errors.js';
const fragment = new URLSearchParams(location.hash.slice(1));
const incoming = fragment.get('invite');
if (incoming && /^[a-f0-9]{64}$/.test(incoming)) {
  history.replaceState(null, '', location.pathname + location.search);
  const invite = document.querySelector('#invite');
  if (document.querySelector('#invite-wrap').hidden) document.querySelector('#switch-auth').click();
  invite.value = incoming;
}

const account = document.querySelector('#account-overview');
const style = document.createElement('link'); style.rel='stylesheet'; style.href='/invites.css'; document.head.append(style);
const panel = document.createElement('details'); panel.className='invites-panel';
panel.innerHTML='<summary>Einladungen</summary><p class="muted">Jeder Link funktioniert einmal.</p><div class="invites-list"></div><div class="invite-result" hidden><label for="invite-link">Einladungslink</label><input id="invite-link" readonly><button type="button" class="secondary invite-copy">Link kopieren</button></div><p class="muted invite-status" role="status" aria-live="polite"></p>';
account.append(panel);
const list=panel.querySelector('.invites-list'), status=panel.querySelector('.invite-status'), result=panel.querySelector('.invite-result'), link=panel.querySelector('#invite-link');
let generation=0;
async function load(){
  const current=++generation; status.textContent='Einladungen werden geladen …';
  try{
    const data=await api('/api/invites',{credentials:'same-origin',cache:'no-store'});
    if(current!==generation)return;
    list.replaceChildren();
    for(const item of data.invites){
      const row=document.createElement('div');row.className='invite-row';
      const label=document.createElement('span');label.textContent='Einladung '+item.slot;
      const state=document.createElement('span');state.className='muted';state.textContent=item.status==='redeemed'?'Eingelöst':item.status==='issued'?'Link erstellt':'Verfügbar';
      const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=item.status==='issued'?'Link ersetzen':'Link erstellen';button.disabled=item.status==='redeemed';
      button.addEventListener('click',async()=>{
        if(item.status==='issued'&&!confirm('Den bisherigen, noch nicht eingelösten Link ungültig machen und einen neuen erstellen?'))return;
        button.disabled=true;status.textContent='Link wird erstellt …';
        try{const d=await api('/api/invites/'+item.slot,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'});
          link.value='https://app.xlpm.de/#invite='+encodeURIComponent(d.invite);result.hidden=false;await load();link.select();status.textContent='Link erstellt. Teile ihn mit einer Person.';
        }catch(error){showError(error,'Aktion fehlgeschlagen',status);button.disabled=false;}
      });
      row.append(label,state,button);list.append(row);
    }
    status.textContent='';
  }catch(error){if(current===generation)showError(error,'Aktion fehlgeschlagen',status);}
}
panel.querySelector('.invite-copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(link.value);status.textContent='Einladungslink kopiert.';}catch{link.select();status.textContent='Bitte den markierten Link kopieren.';}});
new MutationObserver(()=>{if(account.hidden){generation++;result.hidden=true;link.value='';list.replaceChildren();status.textContent='';}else load();}).observe(account,{attributes:true,attributeFilter:['hidden']});
if(!account.hidden)load();
