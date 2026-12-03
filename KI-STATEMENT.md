# KI-Statement – Labor 2: Kollaboratives Kanban-Board

## Eingesetzte KI-Werkzeuge
- **Werkzeug:** Antigravity (Google DeepMind Coding-Assistent)
- **Zeitraum:** Wintersemester 2026/27

## Art und Umfang der Unterstützung
Das KI-Werkzeug wurde im Rahmen der Bearbeitung von Labor 2 unterstützend eingesetzt für:
1. **Analyse & Planung:** Strukturierung der Anforderungen aus der Aufgabenstellung (`W26_Labor_02_Kanban.pdf`) und dem verbindlichen Nachrichtenprotokoll (`PROTOKOLL.md`) in überschaubare Arbeitspakete nach dem KISS-Prinzip.
2. **Code-Erstellung & Kommentierung:** Entwurf und Kommentierung der Server- und Client-Dateien (`src/board.mjs`, `src/storage.mjs`, `server.mjs`, `public/index.html`, `public/css/style.css`, `public/js/app.js`), einschließlich der umgesetzten Erweiterungen (JSON-Persistenz, Inline-Titelbearbeitung per `rename`, WIP-Limit in *In Progress*, HTML5 Drag & Drop sowie Darkmode).
3. **Qualitätssicherung & Tests:** Prüfung gegen das vorgegebene Testskript (`protokoll-test.mjs`) sowie Überprüfung von Fehlerfällen (z. B. XSS-Schutz, Path-Traversal-Schutz, WIP-Limit, Persistenz-Fallback, Auto-Reconnect und responsives Layout).

## Eigenleistung & Prüfung
- Alle Arbeitspakete wurden schrittweise geprüft, nachvollzogen und einzeln getestet.
- Die Vorgaben des Startpakets (`PROTOKOLL.md`, `package.json`, `protokoll-test.mjs`) wurden eingehalten und eigenständig verifiziert.
- Die Verantwortung für die Funktionsfähigkeit, Vollständigkeit und das Verständnis des abgegebenen Codes liegt vollständig bei mir.

---
*Hinweis vor der Abgabe: Bitte ggf. noch Namen, Studiengang und Kürzel in `public/index.html` eintragen und beim Erstellen der Moodle-ZIP die Ordner `node_modules/` und ggf. `data/` (falls ein sauberer Startzustand gewünscht ist) ausschließen.*
