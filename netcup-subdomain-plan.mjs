import {platformSubdomain} from './subdomain-availability.mjs';

// A dry-run planner only. This never contacts Netcup, changes DNS, reserves a
// name, or attests that Wasmer has issued a certificate. Its input must be a
// fresh complete zone snapshot and the target from the matching Wasmer alias.
export function planNetcupSubdomain({label, target, records}) {
  const hostname = platformSubdomain(label);
  if (typeof target !== 'string' || target !== target.trim() || target.length > 253 ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:wasmer\.app|wasmer\.io)\.?$/.test(target)) {
    throw new Error('Wasmer-DNS-Ziel ungültig.');
  }
  if (!Array.isArray(records)) throw new Error('Vollständige DNS-Zone erforderlich.');
  const targetName = target.replace(/\.$/, '');
  const matches = [];
  for (const record of records) {
    if (!record || typeof record.host !== 'string' || typeof record.type !== 'string' || typeof record.value !== 'string') {
      throw new Error('Ungültiger DNS-Zoneneintrag.');
    }
    const host = record.host.toLowerCase().replace(/\.$/, '');
    if (host === label || host === hostname) matches.push(record);
  }
  if (!matches.length) return {status:'add', hostname, record:{host:label,type:'CNAME',value:targetName}};
  if (matches.length === 1 && matches[0].type.toUpperCase() === 'CNAME' && matches[0].value.toLowerCase().replace(/\.$/,'') === targetName) {
    return {status:'unchanged',hostname};
  }
  return {status:'conflict',hostname,reason:'Für diesen Namen bestehen bereits DNS-Einträge. Keine automatische Änderung.'};
}
