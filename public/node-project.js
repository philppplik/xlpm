import {privateProjectPath} from './project-paths.js';

const nodeMarker = /(?:^|\/)(?:package(?:-lock)?\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|server\.[cm]?[jt]s)$/i;
const serverDirectory = /(?:^|\/)(?:server|node_modules)\//i;
const configFile = /(?:^|\/)(?:[^/]+\.config\.[^/]+|tsconfig(?:\.[^/]+)?\.json|app\.ya?ml|wasmer\.toml)$/i;

export function archiveWrapper(paths) {
  const root = paths[0]?.split('/')[0];
  if (!root || !paths.every(path => path.startsWith(root + '/'))) return '';
  const markers = ['package.json', 'index.html', 'public/index.html', 'server/package.json'];
  // public and server are project directories even when archived on their own.
  if (['public', 'server', 'node_modules'].includes(root.toLowerCase())) return '';
  return markers.some(name => paths.includes(root + '/' + name)) ? root + '/' : '';
}

export function inspectNodeProject(files) {
  const paths = files.map(file => file.path);
  const node = paths.some(path => nodeMarker.test(path) || serverDirectory.test(path));
  const publicRoot = node || (!paths.includes('index.html') && paths.includes('public/index.html')) ? 'public/' : '';
  const indexPath = publicRoot + 'index.html';
  const manifest = files.find(file => file.path === 'package.json') || files.find(file => file.path === 'server/package.json');
  let manifestStatus = 'missing';
  let dependencyCount = null;
  let startScript = false;
  let buildScript = false;
  if (manifest) {
    manifestStatus = 'unreadable';
    if (typeof manifest.content === 'string') {
      try {
        const data = JSON.parse(manifest.content);
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error();
        manifestStatus = 'valid';
        dependencyCount = Object.keys({...data.dependencies, ...data.optionalDependencies}).length;
        startScript = typeof data.scripts?.start === 'string' && Boolean(data.scripts.start.trim());
        buildScript = typeof data.scripts?.build === 'string' && Boolean(data.scripts.build.trim());
      } catch { manifestStatus = 'invalid'; }
    }
  }
  return {kind: node ? 'node' : 'static', publicRoot, indexPath, staticReady: paths.includes(indexPath),
    runtimeAvailable: false, manifestStatus, dependencyCount, startScript, buildScript};
}

export function publicationSources(files) {
  const {publicRoot, staticReady} = inspectNodeProject(files);
  if (publicRoot && !staticReady) throw Error('Für die statische Veröffentlichung wird public/index.html benötigt. Der Node.js-Server benötigt eine eigene Laufzeit.');
  return files.filter(file => file.path.startsWith(publicRoot)).map(file => ({...file, path: file.path.slice(publicRoot.length)}))
    .filter(({path}) => !privateProjectPath(path) && !nodeMarker.test(path) && !serverDirectory.test(path) && !configFile.test(path));
}
