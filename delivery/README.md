# XLPM Delivery (Staging)

Ein separater, zustandsloser Wasmer-Dienst für veröffentlichte UTF-8-Dateien. Er hat weder Datenbankzugang noch Session-Cookies. Der Hauptdienst liefert eine Datei ausschließlich für eine aktivierte, verifizierte Host-Zuordnung und einen veröffentlichten Release.

Der Dienst erwartet `DELIVERY_API_ORIGIN` (exakte HTTPS-Origin des Hauptdiensts, ohne Pfad) und `DELIVERY_SECRET` (mindestens 32 Zeichen). Setze denselben zufälligen Schlüssel ausschließlich als Wasmer Secret bei beiden Diensten; nicht in `app.yaml`, Repository, URL oder Logs. `/internal/delivery` nutzt HMAC-SHA256 über Timestamp, Host und relativen Pfad, um Anfragen zu authentifizieren. DNS-Besitz und Wasmer-TLS müssen separat vor Aktivierung der Zuordnung geprüft werden.

Nur GET/HEAD. JavaScript ist in veröffentlichten Seiten erlaubt; derzeit dürfen Skripte, Styles, Bilder und Fetches nur aus der jeweiligen Domain stammen (zusätzlich data:-Bilder/Schrift). Externe APIs und Dienste funktionieren daher noch nicht. Für HTML/CSS/JS/JSON/TXT setzt der Dienst feste Content-Types; andere Dateien werden als Klartext ausgeliefert. Es werden keine Anfragen an vom Nutzer angegebene URLs weitergeleitet. Antworten sind nicht gecacht.

Jeder Kunde braucht eine eigene geprüfte Domain/Origin. Diese App nicht unter app.xlpm.de oder einer gemeinsam von mehreren Kunden genutzten Origin veröffentlichen. Eine Host-Zuordnung ist erst nach Besitzverifikation und Zertifikatsbereitstellung sicher. Wildcard-Fähigkeit von Wasmer ist vorerst ungeprüft.

Lokal testen: `npm test`. Node-Tests beweisen weder Verhalten auf Wasmer noch DNS- und Zertifikatsisolierung. Vor Nutzung dort echte Host-Header, Secret-Injektion, TLS, JavaScript-Ausführung und mehrere Mandanten prüfen.
