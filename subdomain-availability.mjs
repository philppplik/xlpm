import {normalizeHostname} from './domain-service.mjs';

// A check is only a snapshot of XLPM reservations; it is not a reservation,
// a DNS check, or proof that Wasmer accepts wildcard routing or certificates.
export function platformSubdomain(label) {
  if (typeof label !== 'string' || !/^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/.test(label) || label.startsWith('xn--')) {
    throw new Error('Bitte einen Namen mit 3–63 Kleinbuchstaben, Zahlen oder Bindestrichen eingeben.');
  }
  const hostname = `${label}.xlpm.de`;
  normalizeHostname(hostname);
  return hostname;
}

export async function getSubdomainAvailability({pool,pageId,userId,label}) {
  const hostname = platformSubdomain(label);
  const page = await pool.query("SELECT 1 FROM xlpm_pages WHERE id=$1 AND owner_id=$2 AND project_kind='code'",[pageId,userId]);
  if (!page.rowCount) return null;
  // The reservation workflow deliberately retains every claim until external
  // DNS and Wasmer resources have been reconciled and removed safely. An
  // expired database lease alone is not evidence that a hostname is free.
  const inUse = await pool.query(`SELECT EXISTS(
    SELECT 1 FROM xlpm_domain_claims WHERE hostname=$1
    UNION ALL SELECT 1 FROM xlpm_delivery_hosts WHERE hostname=$1
  ) AS occupied`,[hostname]);
  return {hostname,available:!inUse.rows[0].occupied,provisioningEnabled:false,reason:'Nur xlpm-interne Reservierungen geprüft. DNS, Wasmer-Routing und TLS sind noch nicht geprüft; die automatische Vergabe ist noch nicht freigeschaltet.'};
}
