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

GitHub Actions testet Änderungen auf `main` und in Pull Requests. Der vorbereitete Deploy-Job ist nach Freischaltung auf `main` beschränkt und aktualisiert die drei Wasmer-Apps. Ein Lauf lässt sich unter **Actions → Wasmer deploy → Run workflow** erneut starten. Für lokale Deployments auf eigene Test-Apps die jeweilige `app.yaml` anpassen und `wasmer deploy --build-remote` aus dem betreffenden Ordner ausführen.

Produktive Laufzeit-Secrets und PostgreSQL liegen bei Wasmer. Der CLI-Deploy-Job benötigt ein passendes Deploy-Secret `WASMER_TOKEN` in der GitHub-Umgebung `production` und die Repository-Variable `WASMER_CLI_DEPLOY` mit dem Wert `enabled`.
