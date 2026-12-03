import {openProjectSharing} from './project-sharing.js';
// Shared project menu. Labels and all dynamic values are inserted as text.
const menu = document.createElement('div');
menu.className = 'project-context-menu';
menu.setAttribute('role', 'menu');
menu.setAttribute('aria-label', 'Projektaktionen');
menu.hidden = true;
document.body.append(menu);

let trigger = null;
let openedAt=0;
function closeMenu(restoreFocus = false) {
  if (menu.hidden) return;
  menu.hidden = true;
  menu.replaceChildren();
  const previous = trigger;
  trigger = null;
  previous?.setAttribute('aria-expanded', 'false');
  if (restoreFocus && previous?.isConnected) previous.focus();
}

function showMessage(message) {
  const notice = document.querySelector('#notice');
  if (notice) notice.textContent = message;
}

async function projectAction(page, action, body) {
  try {
    const response = await fetch('/api/pages/' + encodeURIComponent(page.id) + (action === 'delete' ? '' : '/' + action), {
      method: action === 'delete' ? 'DELETE' : 'POST',
      headers: {'Content-Type':'application/json'},
      credentials:'same-origin', body:JSON.stringify(body || {})
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || 'Die Aktion konnte nicht ausgeführt werden.');
    window.dispatchEvent(new Event('xlpm-reload-pages'));
    showMessage(action === 'rename' ? 'Projektname aktualisiert.' : action === 'unpublish' ? 'Veröffentlichung zurückgenommen. Der Entwurf bleibt erhalten.' : 'Projekt gelöscht.');
  } catch (error) { showMessage(error.message); }
}

function addItem(label, action) {
  const item = document.createElement('button');
  item.type = 'button';
  item.setAttribute('role', 'menuitem');
  item.className = 'project-context-item';
  item.textContent = label;
  item.addEventListener('click', () => { closeMenu(true); action(); });
  menu.append(item);
}

function openMenu(card, page, position, control = card) {
  closeMenu();
  menu.setAttribute('aria-label','Projektaktionen');
  trigger = control;
  control.setAttribute('aria-expanded', 'true');
  const code = page.project_kind === 'code';
  if (code) {
    addItem('Projekt öffnen', () => card.click());
    addItem('Analytics',()=>window.dispatchEvent(new CustomEvent('xlpm-open-analytics',{detail:page.id})));
    if(page.role!=='viewer') addItem('Domainbereich anzeigen', () => {
      card.click();
      const section=document.querySelector('#project-domains');if(section)section.open=true;
      section?.scrollIntoView({behavior: 'smooth', block: 'start'});
    });
  } else if (page.published_at) {
    const link = card.querySelector('a.legacy-link');
    if (link) addItem('Veröffentlichte Seite öffnen', () => window.open(link.href, '_blank', 'noopener,noreferrer'));
  }
  addItem('Projektnamen kopieren', async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(String(page.title || ''));
      showMessage('Projektname kopiert.');
    } catch { showMessage('Projektname konnte nicht kopiert werden.'); }
  });
  if(page.role==='viewer'){positionMenu(position);return;}
  if(!page.role||page.role==='owner')addItem('Freigeben',()=>openProjectSharing(page));
  addItem('Projekt umbenennen', () => {
    const title = prompt('Neuer Projektname:', page.title || '');
    if (title !== null && title.trim() !== page.title) projectAction(page, 'rename', {title});
  });
  if (page.published_at) addItem('Veröffentlichung zurücknehmen', () => {
    if (confirm('Veröffentlichung von „' + page.title + '“ zurücknehmen? Die Seite ist danach nicht mehr öffentlich erreichbar. Entwurf und Versionen bleiben erhalten.')) projectAction(page, 'unpublish');
  });
  if(!page.role||page.role==='owner')addItem('Projekt löschen', () => {
    if (confirm('„' + page.title + '“ endgültig löschen? Dateien und Versionen werden unwiderruflich entfernt.')) projectAction(page, 'delete');
  });
  positionMenu(position);
}
function positionMenu(position){
  openedAt=performance.now();
  menu.hidden = false;
  menu.style.left = '0px';
  menu.style.top = '0px';
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(position.x, window.innerWidth - rect.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(position.y, window.innerHeight - rect.height - 8))}px`;
  menu.querySelector('[role="menuitem"]')?.focus({preventScroll:true});
}
export function attachFileMenu(row,control,items){
  control.setAttribute('aria-haspopup','menu');
  control.setAttribute('aria-expanded','false');
  function open(position){
    closeMenu();
    trigger=control;
    control.setAttribute('aria-expanded','true');
    menu.setAttribute('aria-label','Dateiaktionen');
    for(const [label,run] of items)addItem(label,run);
    positionMenu(position);
  }
  control.addEventListener('click',()=>{
    if(trigger===control&&!menu.hidden){closeMenu(true);return;}
    const rect=control.getBoundingClientRect();
    open({x:rect.left,y:rect.bottom});
  });
  row.addEventListener('contextmenu',event=>{
    event.preventDefault();open({x:event.clientX,y:event.clientY});
  });
  row.addEventListener('keydown',event=>{
    if(event.key!=='ContextMenu'&&!(event.shiftKey&&event.key==='F10'))return;
    event.preventDefault();const rect=row.getBoundingClientRect();open({x:rect.left,y:rect.bottom});
  });
}

// Called each time the dashboard creates a card. Safe to call once per card.
window.xlpmAttachProjectMenu = (card, page, button) => {
  if (!card || !page || card.dataset.projectMenuAttached) return;
  card.dataset.projectMenuAttached = 'true';
  if (card.tagName !== 'BUTTON') card.tabIndex = 0;
  card.setAttribute('aria-haspopup', 'menu');
  card.setAttribute('aria-expanded', 'false');
  if (button) {
    button.setAttribute('aria-haspopup','menu');
    button.setAttribute('aria-expanded','false');
    button.addEventListener('click', () => {
      if (trigger === button && !menu.hidden) { closeMenu(true); return; }
      const rect = button.getBoundingClientRect();
      openMenu(card, page, {x:rect.left, y:rect.bottom+4}, button);
    });
  }
  card.addEventListener('contextmenu', event => {
    event.preventDefault();
    openMenu(card, page, {x: event.clientX, y: event.clientY});
  });
  card.addEventListener('keydown', event => {
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    event.preventDefault();
    const rect = card.getBoundingClientRect();
    openMenu(card, page, {x: rect.left + 12, y: rect.top + 12});
  });
};

menu.addEventListener('keydown', event => {
  if (event.key === 'Escape') { event.preventDefault(); closeMenu(true); return; }
  const items = Array.from(menu.querySelectorAll('[role="menuitem"]'));
  if (!items.length) return;
  const index = Math.max(0, items.indexOf(document.activeElement));
  let next;
  if (event.key === 'ArrowDown') next = (index + 1) % items.length;
  else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = items.length - 1;
  else if (event.key === 'Tab') { closeMenu(); return; }
  else return;
  event.preventDefault();
  items[next].focus();
});
document.addEventListener('pointerdown', event => { if (!menu.hidden && !menu.contains(event.target) && !trigger?.contains(event.target)) closeMenu(); });
window.addEventListener('resize', () => closeMenu());
window.addEventListener('scroll',()=>{if(performance.now()-openedAt>150)closeMenu();},true);
