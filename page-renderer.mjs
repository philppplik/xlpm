const types = new Set(['hero', 'text', 'features', 'cta']);
const limits = { id: 100, heading: 300, body: 5000, buttonText: 120, buttonUrl: 2048 };
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function safeLink(value) {
  if (typeof value !== 'string') return '';
  const v = value.trim();
  if (/^https?:\/\//i.test(v)) {
    try { const u = new URL(v); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : ''; } catch { return ''; }
  }
  // Reject protocol-relative and backslash-based browser URL normalisation tricks.
  if (v.startsWith('/') && !v.startsWith('//') && !v.includes('\\') && !/[\u0000-\u0020]/.test(v)) return v;
  return /^#[a-zA-Z0-9_-]+$/.test(v) ? v : '';
}
function validateString(object, key, limit) {
  if (object[key] !== undefined && (typeof object[key] !== 'string' || object[key].length > limit)) throw new Error('Ungültiges Feld: ' + key);
}
export function parseContent(content) {
  if (typeof content !== 'string' || content.length > 30000) throw new Error('Inhalt zu lang.');
  let data; try { data = JSON.parse(content); } catch { throw new Error('Ungültiges Inhaltsformat.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Ungültiges Inhaltsformat.');
  if (data.version === 2) {
    if (!Array.isArray(data.blocks) || data.blocks.length > 20) throw new Error('Maximal 20 Blöcke erlaubt.');
    const ids = new Set();
    for (const block of data.blocks) {
      if (!block || typeof block !== 'object' || Array.isArray(block) || !types.has(block.type)) throw new Error('Unbekannter Blocktyp.');
      for (const [key,limit] of Object.entries(limits)) validateString(block,key,limit);
      if (!block.id || ids.has(block.id)) throw new Error('Jeder Block braucht eine eindeutige ID.');
      ids.add(block.id);
      if (block.buttonUrl && !safeLink(block.buttonUrl)) throw new Error('Bitte eine gültige http(s)-Adresse, einen Pfad oder Anker eingeben.');
    }
    return data;
  }
  if (data.version !== undefined) throw new Error('Unbekannte Inhaltsversion.');
  for (const [key,limit] of Object.entries({headline:300,description:5000,buttonText:120,buttonUrl:2048})) validateString(data,key,limit);
  if (data.buttonUrl && !safeLink(data.buttonUrl)) throw new Error('Bitte eine gültige http(s)-Adresse, einen Pfad oder Anker eingeben.');
  return {version:2,blocks:[{id:'legacy',type:'hero',heading:data.headline || '',body:data.description || '',buttonText:data.buttonText || '',buttonUrl:data.buttonUrl || ''}]};
}
export function renderPage(title, content) {
  const data = parseContent(content);
  const blocks = data.blocks.map(block => {
    const heading = esc(block.heading || ''); const body = esc(block.body || '');
    const url = safeLink(block.buttonUrl); const button = url && block.buttonText ? `<p><a class="button" href="${esc(url)}">${esc(block.buttonText)}</a></p>` : '';
    if (block.type === 'hero') return `<section class="hero"><div class="inner"><h1>${heading}</h1><p class="body">${body}</p>${button}</div></section>`;
    if (block.type === 'features') { const items=(block.body || '').split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(s=>`<li>${esc(s)}</li>`).join(''); return `<section><div class="inner"><h2>${heading}</h2><ul>${items}</ul></div></section>`; }
    if (block.type === 'cta') return `<section class="cta"><div class="inner"><h2>${heading}</h2><p class="body">${body}</p>${button}</div></section>`;
    return `<section><div class="inner"><h2>${heading}</h2><p class="body">${body}</p></div></section>`;
  }).join('');
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>*{box-sizing:border-box}body{margin:0;background:#fff;color:#172026;font:18px/1.6 system-ui,sans-serif}section{padding:5rem 1.5rem}.inner{max-width:960px;margin:auto}h1,h2{line-height:1.1;overflow-wrap:anywhere}h1{font-size:clamp(2.8rem,7vw,5rem)}h2{font-size:clamp(2rem,5vw,3rem)}.body{white-space:pre-wrap;overflow-wrap:anywhere;max-width:65ch}.hero{background:#132b25;color:#f7fff9;padding:7rem 1.5rem}.cta{background:#e8f5ed}.button{display:inline-block;background:#a5e7ca;color:#10261d;padding:.8rem 1.2rem;border-radius:.5rem;text-decoration:none;font-weight:bold}li{margin:.5rem 0}</style></head><body><main>${blocks}</main></body></html>`;
}
