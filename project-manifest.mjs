import {validateResourceOrigins} from './delivery/resource-policy.mjs';

const skills = new Set(['landing-page', 'accessibility']);
const tools = new Set(['propose_files']);

function object(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => keys.includes(key));
}

function selection(value, allowed) {
  return Array.isArray(value) && value.length <= allowed.size &&
    value.every(item => allowed.has(item)) && new Set(value).size === value.length;
}

export function projectManifest(files) {
  const file = files.find(item => item.path === '.xlpm');
  if (!file) return null;
  let config;
  try {
    if (file.blobId || typeof file.content !== 'string' || file.content.length > 8192) throw Error();
    config = JSON.parse(file.content);
    if (!object(config, ['version', 'resources', 'ai']) || config.version !== 1) throw Error();
    if (config.resources !== undefined) {
      if (!object(config.resources, ['connect','img','script','style','font'])) throw Error();
      validateResourceOrigins(config.resources);
    }
    if (config.ai !== undefined && (!object(config.ai, ['skills','tools']) ||
        (config.ai.skills !== undefined && !selection(config.ai.skills, skills)) ||
        (config.ai.tools !== undefined && !selection(config.ai.tools, tools)))) throw Error();
  } catch {
    throw Error('Ungültige .xlpm. Prüfe JSON, Version 1, HTTPS-Freigaben und die unterstützten KI-Skills und Tools.');
  }
  return config;
}
