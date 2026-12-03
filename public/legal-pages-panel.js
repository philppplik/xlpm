import {askAction} from './xlpm-dialog.js';
import {legalPageDraft,legalPageReadiness,addLegalPageLinks} from './legal-pages.js';

export function mountLegalPages(host,{getFiles,readOnly,create,open,update}) {
  const panel=document.createElement('details');
  panel.className='project-disclosure panel';
  panel.innerHTML='<summary>Impressum und Datenschutz</summary><p>Erkannte Dateipfade im Veröffentlichungsordner. Prüfe den Inhalt und ergänze bei Bedarf Links auf deiner Startseite.</p><div></div>';
  host.after(panel);
  const list=panel.querySelector('div');
  const link=document.createElement('button');link.className='button secondary';link.type='button';link.textContent='Rechtslinks einfügen';link.hidden=true;
  list.after(link);
  link.addEventListener('click',async()=>{
    if(readOnly()||!await askAction({title:'Rechtslinks einfügen',message:'xlpm ergänzt Links zu beiden Rechtstexten in der Startdatei deines Entwurfs.',accept:'Einfügen'}))return;
    try{
      const file=addLegalPageLinks(getFiles());
      if(file)update(file.path,file.content);else link.textContent='Rechtslinks vorhanden';
    }catch(error){link.title=error.message;link.textContent='Startseite prüfen';}
  });
  function draft(item) {
    const dialog=document.createElement('dialog');
    dialog.setAttribute('aria-label',item.title+' als Entwurf anlegen');
    dialog.innerHTML='<form><h3></h3><label>Öffentlicher Seitentext<textarea rows="8" maxlength="24000" required></textarea></label><p>Verwende nur Angaben, die du auf deiner Website veröffentlichen möchtest.</p><button type="submit" class="button secondary">Vorschau anzeigen</button> <button type="button" class="button secondary">Abbrechen</button></form>';
    document.body.append(dialog);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    const form=dialog.querySelector('form'), title=form.querySelector('h3'), input=form.querySelector('textarea'), confirm=form.querySelector('[type=submit]');
    title.textContent=item.title;
    form.querySelector('[type=button]').onclick=()=>dialog.close();
    let reviewed=false;
    form.onsubmit=event=>{
      event.preventDefault();
      if(!input.value.trim()){input.setCustomValidity('Bitte gib einen Seitentext ein.');input.reportValidity();return;}
      if(!reviewed){
        input.readOnly=true;
        title.textContent=item.title+' · Vorschau';
        form.querySelector('p').textContent='Beim nächsten Veröffentlichen wird dieser Text unter '+item.draftPath+' öffentlich. Änderungen sind im Editor möglich.';
        confirm.textContent='Diesen Text in den Entwurf übernehmen';
        reviewed=true;
        return;
      }
      try { create(item.draftPath,legalPageDraft(item.slug,input.value));dialog.close(); }
      catch(error){form.querySelector('p').textContent=error.message;}
    };
    input.oninput=()=>input.setCustomValidity('');
    dialog.showModal();
  }
  return function refresh(){
    list.replaceChildren();
    link.hidden=readOnly()||legalPageReadiness(getFiles()).some(item=>!item.path);
    for(const item of legalPageReadiness(getFiles())){
      const row=document.createElement('p'), button=document.createElement('button');
      row.textContent=item.title+' · '+(item.path||'Kein üblicher Dateipfad gefunden')+' ';
      button.type='button';button.className='button secondary';
      button.textContent=item.path?'Datei öffnen':'Entwurf anlegen';
      button.onclick=()=>item.path?open(item.path):draft(item);
      if(item.path||!readOnly())row.append(button);
      list.append(row);
    }
  };
}
