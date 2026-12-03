// There is currently no payment provider or independently verified entitlement.
// Always fail closed: a client-supplied plan/flag cannot disable branding.
export function isBrandingRequired() { return true; }

// Applied at delivery to HTML responses only; stored user files and non-HTML
// responses are unchanged. Customer scripts run in this same document and can
// remove/hide this markup. This is therefore visible branding, not a tamper-
// proof enforcement mechanism; strict enforcement needs origin isolation.
const badge = "\n<a href=\"https://xlpm.de/\" target=\"_blank\" rel=\"noopener noreferrer\" aria-label=\"Hosted on xlpm\" data-xlpm-branding=\"true\" style=\"all:initial!important;position:fixed!important;right:12px!important;bottom:12px!important;z-index:2147483647!important;display:inline-flex!important;align-items:center!important;gap:6px!important;padding:8px 12px!important;border-radius:8px!important;background:#b3f56d!important;color:#111!important;font:600 12px/1.2 system-ui,sans-serif!important;text-decoration:none!important;visibility:visible!important;opacity:1!important\">hosted on <svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 359 359\" width=\"18\" height=\"18\" aria-hidden=\"true\"><path fill=\"#111\" d=\"M223.305 115.928L287.062 47.1021C288.008 46.0806 289.337 45.5 290.73 45.5H348.183C352.601 45.5 354.848 50.8105 351.772 53.9815L247.537 161.426L323.826 306.169C325.581 309.498 323.167 313.5 319.403 313.5H198.978C197.125 313.5 196.058 312.475 194.558 310.837L152.471 231.23L71.9197 312.03C70.9816 312.971 69.7075 313.5 68.3788 313.5H11.2538C6.77377 313.5 4.55467 308.062 7.75585 304.927L128.86 186.356L58.7653 52.8239C57.0177 49.4946 59.4323 45.5 63.1925 45.5H183.014C184.866 45.5 186.566 46.5238 187.433 48.1608L223.305 115.928Z\"/></svg><strong style=\"all:initial!important;color:#111!important;font:700 12px/1.2 system-ui,sans-serif!important\">xlpm</strong></a>";
export function brandHtml(path,content) {
  if(typeof path!=='string'||typeof content!=='string') throw new Error('Invalid delivery content');
  if(!/\.(?:html?|HTML?)$/i.test(path) || !isBrandingRequired()) return content;
  // Extra markup is appended, leaving the original document byte-for-byte in
  // place; browsers place trailing content into the body of a well-formed HTML
  // document. Malformed unclosed raw-text elements can swallow the badge.
  return content + badge;
}
