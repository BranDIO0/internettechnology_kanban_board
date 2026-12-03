# Labor 2 – Startpaket: Kollaboratives Kanban-Board

| Datei | Inhalt |
|---|---|
| `PROTOKOLL.md` | Verbindliches Nachrichtenprotokoll zwischen Browser und Server |
| `package.json` | Vorlage mit dem Paket `ws` und den Skripten `start`, `dev`, `test:protokoll` |
| `protokoll-test.mjs` | Prüft Ihren laufenden Server gegen das Protokoll – ohne Browser |

## So fangen Sie an

```bash
npm install                 # installiert ws
# server.mjs und public/ selbst anlegen …
npm start                   # Server auf http://localhost:3000
npm run test:protokoll      # in einem zweiten Terminal: Protokolltest
```

Erwartete Ordnerstruktur (Vorschlag):

```text
kanban/
├── package.json
├── server.mjs          HTTP + WebSocket auf einem Port
├── src/                Zustand und Protokoll (optional aufgeteilt)
└── public/             index.html, css/, js/, img/  (vom Server ausgeliefert)
```

Der Protokolltest legt eine Aufgabe an, verschiebt und löscht sie und schickt absichtlich ungültige Nachrichten.
Alle Punkte mit ✓ heißen: Ihr Server hält sich an das Protokoll. Die Oberfläche testen Sie mit zwei Browserfenstern.
# internettechnology_kanban_board
