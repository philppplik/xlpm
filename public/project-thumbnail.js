import {inlineCssImages,inlineProjectImages} from './editor-assets.js';
// A sandboxed, non-interactive rendering of the saved draft. No scripts or network.
export async function showThumbnail(container, pageId) {
  try {
    const response = await fetch('/api/pages/' + encodeURIComponent(pageId) + '/files', {credentials:'same-origin'});
    if (!response.ok) return;
    const {files=[]} = await response.json();
    const html = files.find(file => file.path === 'index.html');
    if (!html || !container.isConnected) return;
    const doc = new DOMParser().parseFromString(html.content, 'text/html');
    for (const el of doc.querySelectorAll('script,iframe,frame,object,embed,base,meta[http-equiv]')) el.remove();
    for (const link of doc.querySelectorAll('link')) {
      const file = files.find(item => item.path === (link.getAttribute('href') || '').replace(/^\.\//,''));
      if (link.rel.toLowerCase() === 'stylesheet' && file) {
        const style = doc.createElement('style'); style.textContent = inlineCssImages(file.content,files,file.path); link.replaceWith(style);
      } else link.remove();
    }
    inlineProjectImages(doc,files);
    const csp = doc.createElement('meta'); csp.httpEquiv = 'Content-Security-Policy';
    csp.content = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'; connect-src 'none'";
    doc.head.prepend(csp);
    const frame = document.createElement('iframe'); frame.setAttribute('sandbox',''); frame.tabIndex=-1;
    frame.setAttribute('aria-hidden','true'); frame.title=''; frame.srcdoc='<!doctype html>'+doc.documentElement.outerHTML;
    container.replaceChildren(frame); container.classList.add('has-thumbnail');
  } catch { /* Keep the placeholder if a draft cannot be rendered. */ }
}
