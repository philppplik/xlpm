const base = `
:root{color-scheme:dark;--paper:#121713;--surface:#202720;--line:#39433a;--ink:#f0f3eb;--muted:#b7c3b8;--accent:#b3f56d;--on:#192516}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.6 system-ui,sans-serif}
main{width:min(69rem,calc(100% - clamp(2rem,9vw,8rem)));margin-inline:auto;padding-bottom:clamp(2rem,6vw,5rem)}
header,footer{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:1.2rem 0;border-bottom:1px solid var(--line)}
header b{font:600 1.35rem/1.2 CalSans,system-ui,sans-serif}
footer{border:0;border-top:1px solid var(--line);margin-top:clamp(3rem,8vw,6rem);color:var(--muted);font-size:.875rem}
nav{display:flex;flex-wrap:wrap;gap:.5rem 1.1rem;color:var(--muted);font-size:.9rem}
h1,h2,h3{font-family:CalSans,system-ui,sans-serif;font-weight:600;line-height:1.13;margin:0 0 .6em}
h1{font-size:clamp(2.55rem,7vw,5.25rem);letter-spacing:-.025em;margin:clamp(2.8rem,9vw,6.25rem) 0 .35em;max-width:19ch;text-wrap:balance}
h2{font-size:clamp(1.55rem,4vw,2.75rem);letter-spacing:-.015em;text-wrap:balance}
h3{font-size:1.35rem}p{max-width:62ch;margin:0 0 1.25rem;color:var(--muted)}
a{color:inherit;text-underline-offset:.23em}a:hover{color:var(--accent)}
:focus-visible{outline:2px solid var(--accent);outline-offset:4px}
.action,button{display:inline-flex;align-items:center;justify-content:center;min-height:2.9rem;background:var(--accent);color:var(--on);font:inherit;font-weight:700;border:1px solid transparent;border-radius:40px;padding:.5em 1.15em;text-decoration:none;cursor:pointer}
.action:hover,button:hover{background:#ccff95;color:var(--on)}
section{margin:clamp(2.5rem,7vw,5rem) 0}article,details,.row{padding:1rem 0;border-top:1px solid var(--line)}
summary{cursor:pointer;font-weight:650;padding:.4rem 0}details p{margin:.7rem 0}small{font-size:.83rem;color:var(--muted)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,215px),1fr));gap:clamp(1rem,3vw,1.75rem)}
.row{display:flex;justify-content:space-between;gap:1rem;align-items:center}
label{display:block;padding:.35em 0}input,select{font:inherit;accent-color:var(--accent)}
input:not([type=radio]),select{padding:.55em .9em;border:1px solid var(--line);border-radius:40px;background:var(--paper);color:var(--ink)}
input[type=search]{width:min(100%,36rem)}
fieldset{border:1px solid var(--line);border-radius:14px;margin:0 0 1rem;padding:.5rem .85rem}
@media(max-width:520px){header{align-items:flex-start}header nav{justify-content:flex-end}.row{align-items:flex-start}}
`;
function page(title, body, script = '') {
  return '<!doctype html>\n<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title><link rel="stylesheet" href="cal-sans.css"><link rel="stylesheet" href="style.css"></head>\n<body><main>'+body+'</main>'+(script?'<script src="'+script+'" defer></script>':'')+'</body></html>';
}
const action=(url,label)=>'<a class="action" href="'+url+'">'+label+'</a>';
const head=(brand,nav)=>'<header><b>'+brand+'</b><nav>'+nav+'</nav></header>';
const end=(brand)=>'<footer><b>'+brand+'</b><a href="#top">Nach oben ↑</a></footer>';
const link=(url,label)=>'<a href="'+url+'">'+label+'</a>';
const detail=(title,body)=>'<details><summary>'+title+'</summary><p>'+body+'</p></details>';
const templates = [];
function add(id,name,kind,description,css,body,extra={}) {
  const files={'index.html':page(name,'<div id="top"></div>'+body,extra['site.js']?'site.js':''),'style.css':base+css,...extra};
  templates.push({id,name,kind,description,files});
}

add('fokus','Fokuswoche','Funnel','Ein kurzer Selbstcheck führt zum passenden Wochenplan.',
'.check{max-width:55rem;background:var(--surface);border:1px solid var(--line);border-radius:24px;padding:clamp(1.2rem,4vw,3rem)}.check label{display:inline-flex;gap:.5rem;margin-right:1rem}output{display:block;color:var(--accent);font-weight:650}output:not(:empty){margin-top:1rem}',
head('Fokuswoche',link('#check','Selbstcheck'))+'<h1>Mehr Raum für gute Arbeit.</h1><p>Wie viel Zeit bleibt dir diese Woche für ein eigenes Projekt? Stell deinen ersten Arbeitsblock zusammen.</p>'+action('#check','Wochenplan finden')+'<section class="check" id="check"><h2>Dein Zeitfenster</h2><form><fieldset><legend>Zeit pro Tag</legend><label><input type="radio" name="zeit" value="10" checked> 10 Minuten</label><label><input type="radio" name="zeit" value="30"> 30 Minuten</label><label><input type="radio" name="zeit" value="60"> 60 Minuten</label></fieldset><p></p><button>Plan anzeigen</button><output aria-live="polite"></output></form></section>'+end('Fokuswoche'),
{'site.js':"document.querySelector('form').onsubmit=event=>{event.preventDefault();const plans={'10':'Mo–Fr: Wähle morgens eine kleine Aufgabe und arbeite zehn Minuten daran.','30':'Mo/Mi/Fr: Plane fünf Minuten, arbeite zwanzig und halte fünf Minuten lang Ergebnisse fest.','60':'Di/Do: Reserviere zwei Fokusblöcke à 25 Minuten mit zehn Minuten Pause.'};document.querySelector('output').textContent=plans[new FormData(event.target).get('zeit')];};"});

const stories=[['ufer','Am anderen Ufer','Ein Spaziergang entlang der alten Werften.','Hinter der letzten Brücke beginnt der Kiesweg. Hier liegen die Ruderboote Kiel an Kiel. Am Morgen tragen die Möwen ihre Stimmen über das Wasser.','Am kleinen Anleger lohnt eine Pause. Von dort führt die alte Bahntrasse in einer Schleife zurück zur Brücke.'],['werkstatt','Die offene Werkstatt','Wo aus Restholz neue Dinge werden.','Jeden Freitag öffnet die Tischlerei ihren Hinterhof. Auf der Werkbank liegen kurze Eichenleisten und ein Stapel alter Schubladen.','Wir haben aus zwei Leisten einen Bilderrahmen gebaut. Die Gehrungen entstanden mit der Handsäge, das Finish mit einem geölten Tuch.']];
add('uferpost','Uferpost','Blog','Ein Lesemagazin mit zwei vollständigen Artikelseiten.',
'main{max-width:55rem}#journal h2>a{text-decoration:none}#journal article{padding:1.4rem 0}#journal article p{margin:0}.story{max-width:42rem;font-size:1.1rem;line-height:1.85}.story p{color:var(--ink)}',
head('UFERPOST',link('#journal','Journal'))+'<h1>Notizen vom Fluss.</h1><p>Ein unabhängiges Journal über Orte und Menschen am Wasser.</p><section id="journal">'+stories.map(([id,t,d])=>'<article><h2>'+link(id+'.html',t)+'</h2><p>'+d+'</p></article>').join('')+'</section>'+end('Uferpost'),
Object.fromEntries(stories.map(([id,t,d,a,b])=>[id+'.html',page(t,head('UFERPOST',link('index.html','Alle Beiträge'))+'<h1>'+t+'</h1><p><i>'+d+'</i></p><article class="story"><p>'+a+'</p><p>'+b+'</p></article>')])));

add('mira','Mira FM','Link-in-Bio','Ein mobiles Profil mit Setliste, Terminen und Kontakt.',
'main{max-width:32rem;text-align:center}h1{margin:.4em auto .2em}.disc{margin:clamp(2rem,10vw,5rem) auto 0;width:6.5rem;aspect-ratio:1;border-radius:50%;background:radial-gradient(circle,var(--paper) 6%,var(--accent) 7% 23%,transparent 24%),repeating-radial-gradient(var(--line) 0 2px,var(--surface) 3px 6px);border:1px solid var(--line)}.links{margin-top:2rem}.links a,.links details{display:block;border:1px solid var(--line);border-radius:24px;background:var(--surface);margin:.65rem 0;padding:.65rem 1rem;text-decoration:none}.links a{border-radius:40px;border-color:transparent;background:var(--accent);color:var(--on);font-weight:700}.links a:hover{background:#ccff95}',
'<div class="disc" aria-hidden="true"></div><h1>Mira FM</h1><p>Selectorin zwischen Dub, Disco und langen Nächten.</p><section class="links">'+detail('Setliste · Nachtfahrt','01 · Nebel am Kai / 02 · Hinterhof Dub / 03 · Rosa Licht')+detail('Nächster Auftritt','Freitag, 21 Uhr · Studioabend im Hinterzimmer. Einlass ab 20 Uhr.')+link('mailto:booking@example.com','Booking anfragen ↗')+'</section>');

add('linie','Studio Linie','Portfolio','Zwei Projektstudien mit Material- und Prozessdetails.',
'.work{padding:0;border:0}.work:before{content:"";display:block;aspect-ratio:16/9;border:1px solid var(--line);border-radius:24px;background:repeating-linear-gradient(40deg,var(--surface) 0 1rem,var(--line) 1rem 1.8rem,var(--accent) 1.8rem 2.02rem);margin-bottom:1.1rem}.work:nth-child(2):before{background:repeating-radial-gradient(ellipse at bottom right,var(--surface) 0 1.6rem,var(--line) 1.6rem 2.3rem,var(--accent) 2.3rem 2.45rem)}',
head('LINIE / STUDIO',link('#arbeiten','Arbeiten'))+'<h1>Form trifft Fläche.</h1><p>Ein Designstudio für grafische Systeme und räumliche Identitäten.</p><section class="grid" id="arbeiten"><article class="work"><h2>Kanal</h2>'+detail('Projekt ansehen','Ein modulares Leitsystem für den Hafen. Die schrägen Streifen greifen die Geometrie der Kaikante auf.')+'</article><article class="work"><h2>Orbit</h2>'+detail('Projekt ansehen','Eine Plakatserie für Kammermusik. Die Bögen übersetzen den Nachhall der Instrumente in konzentrische Flächen.')+'</article></section>'+end('Studio Linie'));

add('tavola','Tavola','Restaurant','Eine saisonale Speisekarte mit Kategorien und Preisen.',
'main{max-width:48rem}h1{text-align:center;max-width:none}main>nav{justify-content:center}.menu{border-block:1px solid var(--line);padding-block:1.45rem}.row span{white-space:nowrap;color:var(--accent);font-variant-numeric:tabular-nums}',
head('TAVOLA',link('#zeiten','Öffnungszeiten'))+'<h1>À la carte.</h1><nav>'+link('#klein','Zum Anfang')+link('#gross','Aus der Küche')+'</nav><section class="menu" id="klein"><h2>Zum Anfang</h2><div class="row"><b>Fenchel, Orange &amp; Oliven</b><span>9 €</span></div><div class="row"><b>Focaccia mit Rosmarin</b><span>6 €</span></div></section><section id="gross"><h2>Aus der Küche</h2><div class="row"><b>Salbei-Ravioli</b><span>18 €</span></div><div class="row"><b>Risotto mit Pilzen</b><span>19 €</span></div></section><section id="zeiten"><h2>Am Abend</h2><p>Dienstag bis Samstag · 18–22 Uhr</p></section>'+end('Tavola'));

add('signal','Signalnacht','Event','Programm mit herunterladbarem Kalendereintrag.',
'h1{color:var(--accent);font-size:clamp(3.5rem,12vw,8rem)}time{color:var(--accent);font-variant-numeric:tabular-nums}.row{display:grid;grid-template-columns:4rem 1fr;gap:1rem}',
head('SIGNAL / NACHT',link('#programm','Programm'))+'<h1>Signal<br>nacht.</h1><p>19. Juni 2027 · Maschinenhalle · Berlin</p>'+'<a class="action" href="signalnacht.ics" download="signalnacht.ics">Kalendereintrag laden</a>'+'<section id="programm"><h2>Programm</h2>'+[['18:00','Einlass & Installation'],['19:30','Live · Polarfeld'],['21:00','DJ-Set · Mira FM']].map(([t,n])=>'<div class="row"><time>'+t+'</time><b>'+n+'</b></div>').join('')+'</section>'+end('Signalnacht'),
{'signalnacht.ics':['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Signalnacht//DE','BEGIN:VEVENT','UID:signalnacht-20270619@example.com','DTSTAMP:20260101T120000Z','DTSTART:20270619T160000Z','DTEND:20270619T210000Z','SUMMARY:Signalnacht','LOCATION:Maschinenhalle Berlin','END:VEVENT','END:VCALENDAR',''].join('\r\n')});

add('handbuch','Raster Docs','Dokumentation','Suchbares Handbuch mit aufklappbaren Anleitungen.',
'main{max-width:54rem}#leitfaden{margin-top:1.5rem}details{padding:.65rem 1rem;background:var(--surface);border:1px solid var(--line);margin:.5rem 0;border-radius:16px}',
head('RASTER / DOCS',link('#leitfaden','Handbuch'))+'<h1>Handbuch.</h1><label for="suche">Anleitungen durchsuchen</label><input id="suche" type="search" placeholder="Suchbegriff eingeben"><section id="leitfaden">'+detail('Projekt anlegen','Lege einen Ordner an und erstelle darin eine index.html. Diese Datei ist der Einstieg in deine Website.')+detail('Farben bearbeiten','Öffne style.css und ändere die Farbwerte im ersten Regelblock. Speichere die Datei und lade die Vorschau neu.')+detail('Unterseite verlinken','Lege neben index.html eine zweite HTML-Datei an. Verlinke sie mit ihrem Dateinamen in der Navigation.')+'<p id="result" role="status"></p></section>',
{'site.js':"const docs=[...document.querySelectorAll('details')];document.querySelector('#suche').oninput=event=>{const q=event.target.value.toLocaleLowerCase('de').trim();docs.forEach(d=>d.hidden=!d.textContent.toLocaleLowerCase('de').includes(q));document.querySelector('#result').textContent=docs.every(d=>d.hidden)?'Keine Anleitung gefunden.':'';};"});

add('ruehrer','Gute Krume','Rezept','Ein Backrezept mit skalierbaren Zutatenmengen.',
'.recipe{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.35fr);gap:clamp(1rem,4vw,2.5rem)}.recipe aside{background:var(--surface);border:1px solid var(--line);border-radius:24px;padding:1.5rem}.recipe li{padding:.45rem 0}.recipe [data-amount]{color:var(--accent)}@media(max-width:650px){.recipe{grid-template-columns:1fr}}',
head('GUTE KRUME',link('#rezept','Zum Rezept'))+'<h1>Das Sonntagsbrot.</h1><p>Ein einfaches Weizenbrot mit knuspriger Kruste. Ruhezeit rund zwei Stunden.</p><section id="rezept" class="recipe"><aside><h2>Zutaten</h2><label>Anzahl Brote <select id="anzahl"><option>1</option><option>2</option><option>3</option></select></label><ul>'+[[500,'g Weizenmehl'],[340,'ml Wasser'],[10,'g Salz'],[5,'g Trockenhefe']].map(([n,u])=>'<li><b data-amount="'+n+'">'+n+'</b> '+u+'</li>').join('')+'</ul></aside><div><h2>Zubereitung</h2><ol><li>Alle Zutaten acht Minuten verkneten.</li><li>Abgedeckt 90 Minuten gehen lassen.</li><li>Laib formen und 30 Minuten ruhen lassen.</li><li>Bei 220 °C etwa 35 Minuten backen.</li></ol></div></section>'+end('Gute Krume'),
{'site.js':"document.querySelector('select').onchange=e=>document.querySelectorAll('[data-amount]').forEach(el=>el.textContent=Number(el.dataset.amount)*Number(e.target.value));"});

add('pfad','Pfadwerk','Wanderführer','Vergleichbare Routen mit Wegbeschreibung und Höhenprofil.',
'.terrain{height:clamp(6rem,15vw,11rem);background:repeating-radial-gradient(ellipse at 22% 175%,var(--surface) 0 9%,var(--line) 9.2% 10%,var(--surface) 10.1% 16%,var(--accent) 16.2% 16.7%);border:1px solid var(--line);border-radius:24px}.grid article{border-top:2px solid var(--line)}.grid article small{color:var(--accent)}',
head('PFADWERK',link('#routen','Routen'))+'<h1>Raus ins Grün.</h1><div class="terrain" aria-hidden="true"></div><section id="routen"><h2>Zwei Wege ins Wochenende</h2><div class="grid"><article><small>4,2 km · 65 Höhenmeter</small><h3>Die Auwaldrunde</h3>'+detail('Wegbeschreibung','Ab der Dorfbrücke dem Uferweg folgen. Am Wehr links in den Auwald abbiegen und über den Holzsteg zurückkehren.')+'</article><article><small>9,6 km · 340 Höhenmeter</small><h3>Über den Kamm</h3>'+detail('Wegbeschreibung','Vom Markt der roten Markierung bergauf folgen. Am Sattel nach Westen drehen und über den Forstweg ins Dorf absteigen.')+'</article></div></section>'+end('Pfadwerk'));

add('kalk','Werkzeit','Angebotsrechner','Ein interaktiver Rechner für Stunden und Materialkosten.',
'main{max-width:57rem}.calc{background:var(--surface);border:1px solid var(--line);border-radius:24px;padding:clamp(1rem,4vw,3rem)}.calc label{font-weight:650}.calc input{display:block;width:100%;margin-top:.4rem}.calc output{display:block;color:var(--accent);font:600 clamp(1.65rem,6vw,2.6rem)/1.2 CalSans,system-ui,sans-serif;border-top:1px solid var(--line);padding-top:1rem;margin-top:1.5rem}',
head('WERKZEIT',link('#rechner','Rechner'))+'<h1>Was kostet dein Projekt?</h1><p>Schätze Arbeitszeit und Material für ein erstes Nettoangebot.</p><section class="calc" id="rechner"><h2>Angebot kalkulieren</h2><form><div class="grid">'+[['Stunden','8'],['Stundensatz (€)','65'],['Material (€)','80']].map(([t,v])=>'<label>'+t+'<input type="number" min="0" step=".01" required value="'+v+'"></label>').join('')+'</div><output aria-live="polite">600,00 € netto</output></form></section>'+end('Werkzeit'),
{'site.js':"const form=document.querySelector('form');form.oninput=()=>{const [hours,rate,material]=[...form.querySelectorAll('input')].map(el=>el.valueAsNumber);form.querySelector('output').textContent=form.checkValidity()?new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(hours*rate+material)+' netto':'Bitte gültige Werte eingeben.';};form.onsubmit=e=>e.preventDefault();"});

export const projectTemplates=templates;
export async function starterFiles(template) {
  const sources=template?.files??{'index.html':'<!doctype html>\n<html lang="de">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>Mein Projekt</title>\n<link rel="stylesheet" href="style.css">\n</head>\n<body>\n\n</body>\n</html>','style.css':''};
  const files=Object.entries(sources).map(([path,content])=>({path,content}));
  if(!template)return files;
  const [font,license]=await Promise.all([fetch('/CalSans-SemiBold.woff2'),fetch('/CalSans-LICENSE.txt')]);
  if(!font.ok||!license.ok)throw Error('Cal Sans konnte nicht geladen werden. Bitte versuche es erneut.');
  const [buffer,notice]=await Promise.all([font.arrayBuffer(),license.text()]);
  const bytes=new Uint8Array(buffer);
  let binary='';
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  const css='@font-face{font-family:CalSans;src:url("data:font/woff2;base64,'+btoa(binary)+'") format("woff2");font-weight:600;font-display:swap}\n';
  return [...files,{path:'cal-sans.css',content:css},{path:'CalSans-LICENSE.txt',content:notice}];
}
