import crypto from 'node:crypto';
import {validatePath} from './source-files.mjs';

export function validDeliveryHost(host) {
  if (typeof host !== 'string' || host.length > 253 || host !== host.toLowerCase() || host.endsWith('.')) return false;
  const labels = host.split('.');
  return labels.length >= 2 && labels.every(label => /^(?!-)[a-z0-9-]{1,63}(?<!-)$/.test(label)) && /[a-z]/.test(labels.at(-1));
}
export function verifyDeliveryRequest({secret, timestamp, signature, host, path, now = Date.now()}) {
  if (typeof secret !== 'string' || secret.length < 32 || !validDeliveryHost(host) || typeof timestamp !== 'string' || !/^[0-9]{10}$/.test(timestamp) || Math.abs(Math.floor(now/1000)-Number(timestamp)) > 60 || typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature)) return false;
  try { validatePath(path); } catch { return false; }
  if (/[?#\r\n]/.test(path)) return false;
  const actual = crypto.createHmac('sha256',secret).update(`${timestamp}\n${host}\n${path}`).digest();
  return crypto.timingSafeEqual(actual, Buffer.from(signature, 'hex'));
}
export function contentType(path) {
  const ext = path.split('.').at(-1).toLowerCase();
  return ({html:'text/html; charset=utf-8',htm:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',json:'application/json; charset=utf-8',txt:'text/plain; charset=utf-8',svg:'image/svg+xml; charset=utf-8',xml:'application/xml; charset=utf-8',webmanifest:'application/manifest+json; charset=utf-8'})[ext] || 'application/octet-stream';
}
