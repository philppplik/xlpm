import {request as api,showError} from './app-errors.js';
// Account security is separate from profile data and is shown only after sign-in.
const section = document.querySelector('#account-overview');
const style = document.createElement('link');
style.rel = 'stylesheet';
style.href = '/account-security.css';
document.head.append(style);
const panel = document.createElement('section');
panel.className = 'account-security';
panel.setAttribute('aria-labelledby','account-security-title');
panel.innerHTML = `<h3 id="account-security-title">Sicherheit</h3>
  <details><summary>Passwort ändern</summary>
    <form id="account-password-form">
      <label for="account-current-password">Aktuelles Passwort</label>
      <input id="account-current-password" type="password" autocomplete="current-password" maxlength="256" required>
      <label for="account-new-password">Neues Passwort</label>
      <input id="account-new-password" type="password" autocomplete="new-password" minlength="12" maxlength="256" required>
      <label for="account-confirm-password">Neues Passwort wiederholen</label>
      <input id="account-confirm-password" type="password" autocomplete="new-password" minlength="12" maxlength="256" required>
      <p class="muted">Mindestens 12 Zeichen. Nach der Änderung meldest du dich erneut an.</p>
      <button class="secondary" type="submit">Passwort speichern</button>
      <p class="muted" role="status" aria-live="polite"></p>
    </form>
  </details>
  <details><summary>Konto löschen</summary>
    <form id="account-delete-form">
      <p class="muted">Dein Konto und deine Projekte werden dauerhaft gelöscht. Verbundene Domains müssen vorher entfernt werden.</p>
      <label for="account-delete-password">Aktuelles Passwort</label>
      <input id="account-delete-password" type="password" autocomplete="current-password" maxlength="256" required>
      <label for="account-delete-confirm">Zum Bestätigen LÖSCHEN eingeben</label>
      <input id="account-delete-confirm" type="text" autocomplete="off" required>
      <button class="secondary account-delete-button" type="submit">Konto dauerhaft löschen</button>
      <p class="muted" role="status" aria-live="polite"></p>
    </form>
  </details>`;
section.append(panel);
async function submit(form,url,body) {
  const status=form.querySelector('[role=status]'),button=form.querySelector('button[type=submit]');
  button.disabled=true;status.textContent='Wird verarbeitet …';
  try {
    const result=await api(url,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    form.reset();window.location.reload();
  } catch(error) {showError(error,'Aktion fehlgeschlagen',status);button.disabled=false;}
}
const change=panel.querySelector('#account-password-form');
change.addEventListener('submit',event=>{
  event.preventDefault();const password=panel.querySelector('#account-current-password').value;
  const newPassword=panel.querySelector('#account-new-password').value;
  if(newPassword!==panel.querySelector('#account-confirm-password').value){change.querySelector('[role=status]').textContent='Die neuen Passwörter stimmen nicht überein.';return;}
  submit(change,'/api/account/password',{password,newPassword});
});
const remove=panel.querySelector('#account-delete-form');
remove.addEventListener('submit',event=>{
  event.preventDefault();
  if(panel.querySelector('#account-delete-confirm').value!=='LÖSCHEN'){remove.querySelector('[role=status]').textContent='Bitte LÖSCHEN zur Bestätigung eingeben.';return;}
  if(!confirm('Konto und alle Projekte wirklich dauerhaft löschen?'))return;
  submit(remove,'/api/account/delete',{password:panel.querySelector('#account-delete-password').value});
});
