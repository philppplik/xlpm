import {iconButton} from './ui-components.js';
import {request, showError} from './app-errors.js';
import {askAction} from './xlpm-dialog.js';

const form = document.querySelector('#short-link-form');
const list = document.querySelector('#short-link-list');
const status = document.querySelector('#short-link-status');
const submit = form.querySelector('button[type="submit"]');
let session = 0;
let loadId = 0;
const host=form.querySelector('#short-link-host'),mode=form.querySelector('#short-link-mode'),custom=form.querySelector('#short-link-custom');
function updateMode(){
  custom.hidden=mode.value!=='custom';
  custom.querySelector('input').required=!custom.hidden;
}
mode.addEventListener('change',updateMode);

export function resetShortLinks() {
  session++;
  loadId++;
  form.reset();updateMode();
  list.replaceChildren();
  list.removeAttribute('aria-busy');
  status.textContent = '';
  submit.disabled = false;
}

export async function loadShortLinks() {
  const id = ++loadId;
  list.setAttribute('aria-busy', 'true');
  const hadRows = list.childElementCount > 0;
  if (!hadRows) status.textContent = 'Kurzlinks werden geladen …';
  try {
    const {links,domains} = await request('/api/short-links');
    if (id !== loadId) return false;
    const selected=host.value;
    host.replaceChildren(...['l.xlpm.de','link.xlpm.de',...(domains||[]).flatMap(domain=>['l.'+domain,'link.'+domain])].map(value=>new Option(value,value)));
    if([...host.options].some(option=>option.value===selected))host.value=selected;
    const rows = links.map(linkRow);
    if (!rows.length) {
      const empty = document.createElement('li');
      empty.className = 'muted';
      empty.textContent = 'Du hast noch keine Kurzlinks erstellt.';
      rows.push(empty);
    }
    list.replaceChildren(...rows);
    if (!hadRows) status.textContent = '';
    return true;
  } catch (error) {
    if (id === loadId) showError(error, 'Kurzlinks konnten nicht geladen werden', status);
    return false;
  } finally {
    if (id === loadId) list.removeAttribute('aria-busy');
  }
}

function linkRow({slug, targetUrl, hostname, clicks}) {
  const row = document.createElement('li');
  const urls = document.createElement('div');
  const shortUrl = document.createElement('a');
  shortUrl.href = 'https://'+hostname+'/'+slug.split('/').map(encodeURIComponent).join('/');
  shortUrl.target = '_blank';
  shortUrl.rel = 'noopener noreferrer';
  shortUrl.textContent = shortUrl.href;
  const destination = document.createElement('small');
  destination.textContent = targetUrl;
  const visits=document.createElement('span');visits.className='short-link-stat';visits.textContent=new Intl.NumberFormat('de-DE').format(Number(clicks||0))+' Aufrufe';
  urls.append(shortUrl,destination,visits);

  const actions = document.createElement('div');
  actions.className = 'actions';
  const copy = iconButton('copy','Kurzlink kopieren · '+slug);
  copy.addEventListener('click', async () => {
    const account = session;
    try {
      await navigator.clipboard.writeText(shortUrl.href);
      if (account === session) status.textContent = 'Kurzlink kopiert.';
    } catch {
      if (account !== session) return;
      shortUrl.focus();
      status.textContent = 'Kopieren über die Zwischenablage ist nicht verfügbar. Kopiere die Linkadresse über das Kontextmenü.';
    }
  });

  const remove = iconButton('trash','Kurzlink löschen · '+slug);
  remove.addEventListener('click', async () => {
    const account = session;
    const confirmed = await askAction({
      title: 'Kurzlink löschen',
      message: shortUrl.href + ' leitet danach nicht mehr weiter.',
      accept: 'Löschen',
    });
    if (!confirmed || account !== session) return;
    remove.disabled = true;
    try {
      await request('/api/short-links/' + encodeURIComponent(slug)+'?host='+encodeURIComponent(hostname), {method: 'DELETE', body: '{}'});
      if (account !== session) return;
      row.remove();
      if (await loadShortLinks() && account === session) status.textContent = 'Kurzlink gelöscht.';
    } catch (error) {
      if (account === session) showError(error, 'Kurzlink konnte nicht gelöscht werden', status);
    } finally {
      remove.disabled = false;
    }
  });
  actions.append(copy, remove);
  row.append(urls, actions);
  return row;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const account = session;
  const {targetUrl, slug, hostname, mode, source, medium, campaign, content, term} = Object.fromEntries(new FormData(form));
  submit.disabled = true;
  try {
    const result=await request('/api/short-links', {method: 'POST', body: JSON.stringify({targetUrl,slug,hostname,mode,utm:{source,medium,campaign,content,term}})});
    if (account !== session) return;
    if(result.pending){status.textContent=result.message;return;}
    form.reset();updateMode();
    if (await loadShortLinks() && account === session) status.textContent = 'Kurzlink erstellt.';
  } catch (error) {
    if (account === session) showError(error, 'Kurzlink konnte nicht erstellt werden', status);
  } finally {
    if (account === session) submit.disabled = false;
  }
});
