import {execFileSync} from 'node:child_process';
import {appendFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const repo='philppplik/xlpm';
const origin='https://github.com/'+repo+'.git';
const api='https://api.github.com/repos/'+repo;
const home=dirname(fileURLToPath(import.meta.url));
const state=join(home,'deployed.json');
const config=JSON.parse(readFileSync(join(home,'config.json'),'utf8'));
const targets=[
  {directory:'.',id:'da_2qMIbt8U31ZO',name:'xlpm-staging-phpaulik'},
  {directory:'delivery',id:'da_KgYIZt9UDEbM',name:'xlpm-delivery-staging'},
  {directory:'marketing',id:'da_K1EIZtMUqbzY',name:'xlpm-marketing-phpaulik'},
];
const log=message=>{console.log(message);appendFileSync(join(home,'deploy.log'),new Date().toISOString()+' '+message+'\n');};
const shaPattern=/^[0-9a-f]{40}$/;
const env={...process.env,GIT_TERMINAL_PROMPT:'0',WASMER_DIR:config.wasmerDir};
delete env.WASMER_TOKEN;
delete env.GH_TOKEN;
delete env.GITHUB_TOKEN;
const gitArgs=['-c','core.hooksPath='+join(home,'disabled-git-hooks'),'-c','core.symlinks=false','-c','credential.helper='];
const git=(args,cwd)=>execFileSync(config.git,[...gitArgs,...args],{cwd,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:60000}).trim();
const read=async path=>{
  const response=await fetch(api+path,{headers:{'Accept':'application/vnd.github+json','User-Agent':'xlpm-wasmer-deploy'},redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error('GitHub HTTP '+response.status);
  return response.json();
};
async function run(){
  const {workflow_runs:runs}=await read('/actions/workflows/wasmer.yml/runs?branch=main&event=push&per_page=1');
  const run=runs?.[0], sha=run?.head_sha;
  if(!shaPattern.test(sha||'')||run.head_branch!=='main'||run.event!=='push'||run.head_repository?.full_name!==repo||run.conclusion!=='success')return;
  try{if(JSON.parse(readFileSync(state,'utf8')).sha===sha)return;}catch(error){if(error.code!=='ENOENT')throw error;}

  const parent=realpathSync(home);
  const temp=realpathSync(mkdtempSync(join(parent,'checkout-')));
  const checkout=join(temp,'source');
  try{
    git(['clone','--no-checkout','--depth','1','--branch','main','--no-tags',origin,checkout],parent);
    if(git(['rev-parse','refs/remotes/origin/main'],checkout)!==sha)return;
    const tree=git(['ls-tree','-r',sha],checkout);
    if(/^(?:120000|160000) /m.test(tree))throw Error('Symlinks oder Submodule im Deploy-Commit.');
    git(['checkout','--detach',sha],checkout);
    for(const target of targets){
      const yaml=readFileSync(join(checkout,target.directory,'app.yaml'),'utf8');
      const field=key=>[...yaml.matchAll(new RegExp('^'+key+': *([^#\\r\\n]+)','gm'))].map(match=>match[1].trim());
      for(const [key,expected] of Object.entries({app_id:target.id,owner:'philipp_l_paulik',name:target.name,package:'.'})){
        const values=field(key);
        if(values.length!==1||values[0]!==expected)throw Error('Unerwartetes Wasmer-Ziel in '+target.directory);
      }
    }
    if((await read('/git/ref/heads/main')).object?.sha!==sha)return;
    for(const target of targets){
      log('Deploy '+target.name+' aus '+sha+' (Actions '+run.id+')');
      try{
        execFileSync(config.wasmer,['deploy','--build-remote','--non-interactive','--no-wait'],{
          cwd:resolve(checkout,target.directory),env,stdio:['ignore','pipe','pipe'],timeout:300000,maxBuffer:16000000,
        });
      }catch(error){throw Error(target.name+' konnte nicht deployt werden (CLI '+(error.status??error.code??'Fehler')+').');}
    }
    for(const url of ['https://app.xlpm.de/api/session','https://api.xlpm.de/v1/health','https://www.xlpm.de/documentation']){
      const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
      if(!r.ok)throw Error('Live-Check '+new URL(url).hostname+' HTTP '+r.status);
      await r.body?.cancel();
    }
    writeFileSync(state,JSON.stringify({sha,runId:run.id,finishedAt:new Date().toISOString()})+'\n');
    log('Live-Checks erfolgreich für '+sha);
  }finally{
    if(dirname(temp)===parent&&relative(parent,temp).startsWith('checkout-'))rmSync(temp,{recursive:true,force:true});
  }
}
try{await run();}catch(error){log(error.message);process.exitCode=1;}
