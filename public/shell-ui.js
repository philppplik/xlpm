const account = document.querySelector('#account');
const button = document.querySelector('#account-shortcut');
const popover = document.querySelector('#account-popover');
const shell = document.querySelector('.app-shell');
const collapseButton = document.querySelector('#sidebar-collapse');
const icon = document.querySelector('#sidebar-collapse use');

// Use stored names only, never derive a name from an email address.
window.xlpmSetAccountName = user => {
  const first = [user?.firstName, user?.first_name, user?.given_name].find(v => typeof v === 'string' && v.trim()) || '';
  const last = typeof user?.lastName === 'string' ? user.lastName : '';
  account.textContent = [first.trim(),last.trim()].filter(Boolean).join(' ').slice(0,120) || 'Konto';
  const initials=[first,last].map(name=>[...name.trim()][0]||'').join('')||[...(user?.email||'')][0]||'K';
  button.textContent=initials.toLocaleUpperCase('de').slice(0,2);
};
function setPopover(open, restoreFocus = false) {
  popover.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  button.setAttribute('aria-label', open ? 'Kontomenü schließen' : 'Kontomenü öffnen');
  if (open) popover.querySelector('button')?.focus();
  else if (restoreFocus) button.focus();
}
button.addEventListener('click', () => setPopover(popover.hidden));
document.addEventListener('click', event => { if (!popover.hidden && !event.target.closest('.account-menu-wrap')) setPopover(false); });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !popover.hidden) { event.preventDefault(); setPopover(false, true); } });
for (const id of ['popover-account', 'popover-settings']) document.querySelector('#'+id).addEventListener('click', () => {setPopover(false); const section=id==='popover-settings'?'settings-overview':'account-overview'; document.querySelector('.nav-item[data-section="'+section+'"]').click();});
document.querySelector('#popover-logout').addEventListener('click', () => {setPopover(false); document.querySelector('#account-logout').click();});
function setCollapsed(collapsed) {
  shell.classList.toggle('sidebar-is-collapsed', collapsed);
  collapseButton.setAttribute('aria-expanded', String(!collapsed));
  collapseButton.setAttribute('aria-label', collapsed ? 'Sidebar erweitern' : 'Sidebar minimieren');
  collapseButton.title = collapsed ? 'Sidebar erweitern' : 'Sidebar minimieren';
  icon.setAttribute('href', '/iconify-vadivam.svg#' + (collapsed ? 'panel-left-open' : 'panel-left-close'));
  try { localStorage.setItem('xlpm-sidebar-collapsed', collapsed ? '1' : '0'); } catch {}
}
let saved=false; try { saved=localStorage.getItem('xlpm-sidebar-collapsed')==='1'; } catch {}
setCollapsed(saved);
collapseButton.addEventListener('click', () => setCollapsed(!shell.classList.contains('sidebar-is-collapsed')));
for (const summary of document.querySelectorAll('#app-sidebar .nav-group > summary')) summary.addEventListener('click', event => {
  if (shell.classList.contains('sidebar-is-collapsed') && matchMedia('(min-width: 761px)').matches) {
    event.preventDefault();
    const group=summary.parentElement;
    if(group.hasAttribute('data-flyout')){group.removeAttribute('data-flyout');return;}
    for(const other of shell.querySelectorAll('.nav-group'))if(other!==group)other.removeAttribute('data-flyout');
    group.setAttribute('data-flyout','');
    group.open=true;
    group.querySelector('.nav-item')?.focus();
  }
});
document.addEventListener('click',event=>{
  if(event.target.closest('.nav-group > summary'))return;
  if(!event.target.closest('.nav-group')||event.target.closest('.nav-item')){
    for(const group of shell.querySelectorAll('[data-flyout]'))group.removeAttribute('data-flyout');
  }
});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  const group=shell.querySelector('[data-flyout]');
  if(group){group.removeAttribute('data-flyout');group.querySelector('summary').focus();}
});

