const dialog=document.createElement('dialog');
dialog.className='xlpm-action-dialog';
dialog.setAttribute('aria-labelledby','xlpm-action-title');
dialog.innerHTML=`
  <form method="dialog">
    <h2 id="xlpm-action-title"></h2>
    <p class="muted"></p>
    <label hidden>Pfad<input name="path" type="text" maxlength="180" autocomplete="off"></label>
    <div class="actions"><button type="submit" value="cancel" class="button secondary" formnovalidate>Abbrechen</button>
    <button type="submit" value="accept" class="button primary"></button></div>
  </form>`;
document.body.append(dialog);

export function askAction({title,message='',value,accept='Bestätigen'}){
  if(dialog.open)return Promise.resolve(null);
  const label=dialog.querySelector('label'),input=label.querySelector('input');
  dialog.querySelector('h2').textContent=title;
  const description=dialog.querySelector('p');
  description.textContent=message;description.hidden=!message;
  label.hidden=value===undefined;input.value=value??'';input.required=value!==undefined;
  dialog.querySelector('[value=accept]').textContent=accept;
  dialog.returnValue='';
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue==='accept'?(label.hidden?true:input.value.trim()):null),{once:true});
    dialog.showModal();
    if(!label.hidden){input.focus();input.select();}
  });
}
