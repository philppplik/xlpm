import {projectTemplates,starterFiles} from './project-templates.js';

export function chooseTemplate(onSelect) {
  const dialog=document.createElement('dialog');
  dialog.className='project-template-picker';
  dialog.setAttribute('aria-labelledby','template-picker-title');
  dialog.innerHTML='<div class="template-heading"><h2 id="template-picker-title">Vorlage auswählen</h2><button type="button" aria-label="Schließen" autofocus>×</button></div><p class="template-error" role="alert" hidden></p><div class="template-options"></div>';
  const options=dialog.querySelector('.template-options');
  const error=dialog.querySelector('[role=alert]');
  let loading=false;
  for(const item of [null,...projectTemplates]){
    const button=document.createElement('button');
    button.type='button';
    button.dataset.template=item?.id||'blank';
    button.innerHTML='<span class="template-layout" aria-hidden="true"><i></i><i></i><i></i><i></i></span><small></small><strong></strong><span class="template-description"></span>';
    button.querySelector('small').textContent=item?.kind||'HTML und CSS';
    button.querySelector('strong').textContent=item?.name||'Leer starten';
    button.querySelector('.template-description').textContent=item?.description||'Eine leere Seite mit eigenem Stylesheet.';
    button.addEventListener('click',async()=>{
      if(loading)return;
      loading=true;
      button.setAttribute('aria-busy','true');
      error.hidden=true;
      try{
        const files=await starterFiles(item);
        if(!dialog.open)return;
        dialog.close();
        onSelect(files);
      }catch{
        if(dialog.open){
          error.textContent='Die Vorlage konnte nicht geladen werden. Bitte versuche es erneut.';
          error.hidden=false;
        }
      }finally{
        button.removeAttribute('aria-busy');
        loading=false;
      }
    });
    options.append(button);
  }
  dialog.querySelector('.template-heading button').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);
  dialog.showModal();
}
