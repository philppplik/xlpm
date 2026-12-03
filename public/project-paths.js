const repositoryDirectories=new Set(['.git','.hg','.svn']);
const privateNames=/^(?:dockerfile(?:[.-].*)?|containerfile(?:[.-].*)?|(?:docker-)?compose(?:[.-].*)?\.ya?ml|credentials(?:[.-].*)?|secrets?(?:[.-].*)?|id_(?:rsa|ed25519|ecdsa)(?:\.pub)?)$/i;

export function validProjectPath(path){
  if(typeof path!=='string'||!path||path.length>180||/[\\\x00-\x1f\x7f:%?#]/.test(path))return false;
  const parts=path.split('/');
  return parts.length<=12&&parts.every(part=>part&&part!=='.'&&part!=='..'&&!/[. ]$/.test(part)&&!repositoryDirectories.has(part.toLowerCase()));
}

export function privateProjectPath(path){
  return !validProjectPath(path)||path.split('/').some(part=>part.startsWith('.')||
    /\.xlpm$/i.test(part)||privateNames.test(part)||/\.(?:pem|key|p12|pfx|keystore)$/i.test(part));
}
