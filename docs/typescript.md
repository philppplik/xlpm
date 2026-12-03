TypeScript-Dateien werden beim Veröffentlichen in gleichnamige JavaScript-Dateien übersetzt. Der Quellcode wird dabei nicht ausgeführt. Verweise in HTML und Modulimporten auf die erzeugten `.js`-Dateien, etwa `src/main.js` oder `./helper.js`.

Auch `.tsx` erzeugt eine gleichnamige `.js`-Datei. JSX wird in Aufrufe von `React.createElement` übersetzt. Stelle React im Projekt als Modul oder als Browser-Skript bereit. xlpm installiert dafür keine npm-Abhängigkeiten.

Dateien mit demselben JavaScript-Zielnamen führen zu einem Fehler. Deklarationsdateien `.d.ts` erzeugen keine JavaScript-Dateien. Die Übersetzung prüft die Syntax. Serverausführung und vollständige Typprüfung sind getrennte Aufgaben.
