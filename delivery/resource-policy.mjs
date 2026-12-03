// Only explicit browser origins are accepted. These values are never fetched by
// the server. Keep this validation in the delivery app even if the control
// plane validates the same policy when it is saved.
const directives = Object.freeze(['connect', 'img', 'script', 'style', 'font']);
const MAX_ORIGINS = 10;
export function validateResourceOrigins(policy) {
  if (policy === undefined || policy === null) return {};
  if (typeof policy !== 'object' || Array.isArray(policy)) throw new Error('Invalid resource policy');
  if (Object.keys(policy).some(key => !directives.includes(key))) throw new Error('Unknown resource policy directive');
  const result = {};
  for (const directive of directives) {
    if (policy[directive] === undefined) continue;
    const input = policy[directive];
    if (!Array.isArray(input) || input.length > MAX_ORIGINS) throw new Error('Invalid resource origins');
    const seen = new Set();
    for (const value of input) {
      if (typeof value !== 'string' || value.length > 253 || value !== value.trim() || value !== value.toLowerCase()) throw new Error('Invalid resource origin');
      let url;
      try { url = new URL(value); } catch { throw new Error('Invalid resource origin'); }
      // Hostnames only, no wildcard, IPv4/IPv6 literals, local single-label
      // names, credentials, path, query, fragment or non-default ports.
      const host = url.hostname;
      const validHost = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host);
      if (url.protocol !== 'https:' || url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash || value !== url.origin || !validHost || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) throw new Error('Invalid resource origin');
      if (seen.has(value)) throw new Error('Duplicate resource origin');
      seen.add(value);
    }
    result[directive] = [...seen];
  }
  return result;
}
export function resourceCsp(policy) {
  const values = validateResourceOrigins(policy);
  const suffix = key => values[key]?.length ? ' ' + values[key].join(' ') : '';
  return "default-src 'self'; script-src 'self' 'unsafe-inline'" + suffix('script') +
    "; style-src 'self' 'unsafe-inline'" + suffix('style') +
    "; img-src 'self' data:" + suffix('img') +
    "; font-src 'self' data:" + suffix('font') +
    "; connect-src 'self'" + suffix('connect') + " https://api.xlpm.de" +
    "; object-src 'none'; worker-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
}
