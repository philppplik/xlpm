# xlpm

Quellcode der xlpm-Plattform für Code-Projekte, Landingpages, Veröffentlichungen und Domains.

| Ordner | Dienst |
| --- | --- |
| Repository-Wurzel | xlpm-App auf `app.xlpm.de` |
| `delivery/` | Auslieferung veröffentlichter Projekte, öffentliche API und Kurzlinks |
| `marketing/` | Startseite und Dokumentation |

## Lokal entwickeln

Node.js 24 installieren. Im Repository ausführen:

```sh
npm ci
node --test *.test.mjs delivery/*.test.mjs
npm start
```

Die App startet standardmäßig auf Port 8080. Für Anmeldung, Projekte und Uploads braucht sie eine PostgreSQL-Datenbank. Hinterlege `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USERNAME` und `DB_PASSWORD` in der lokalen Prozessumgebung. Die Marketing-Website startet separat mit `npm start` in `marketing/`. Setze für parallele Starts unterschiedliche `PORT`-Werte.

## Auf Wasmer deployen

GitHub Actions testet Pushes auf `main` und Pull Requests unter **Actions → xlpm CI**. Für den Wasmer-Deploy prüft `ops/wasmer-pull-deploy.mjs` den erfolgreichen Push-Lauf und gleicht dessen SHA mit dem aktuellen `main` ab. Der Deploy verwendet den lokalen Wasmer-Login. Er aktualisiert App, Delivery und Marketing und prüft anschließend deren HTTPS-Endpunkte.

Die Windows-Aufgabe **xlpm Wasmer Pull Deploy** führt eine lokal installierte Kopie des Skripts aus. Der Rechner muss online und der Benutzer angemeldet sein. Für die Installation auf einem anderen Rechner lege das Skript in einen geschützten Ordner außerhalb des Git-Checkouts. Lege daneben eine `config.json` mit den absoluten Pfaden `git`, `wasmer` und `wasmerDir` an und plane das Skript regelmäßig mit Node.js ein. Laufzeit-Secrets und PostgreSQL liegen bei Wasmer.
