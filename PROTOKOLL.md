# Labor 2 – Kanban-Board: Nachrichtenprotokoll

Verbindlich für alle Abgaben. Server und Client tauschen **JSON-Text** über **eine** WebSocket-Verbindung aus.
Jede Nachricht ist ein Objekt mit dem Feld `cmd`.

## Verbindung

| | |
|---|---|
| Start | `npm install`, dann `npm start` |
| Port | Umgebungsvariable `PORT`, sonst **3000** |
| Seite | `http://localhost:3000/` – der Node-Server liefert auch HTML, CSS und JS aus |
| WebSocket | `ws://localhost:3000/ws` – gleicher Port, Pfad `/ws` |

## Datenformat einer Aufgabe

```json
{ "id": 3, "title": "Karten verschieben", "column": "todo" }
```

| Feld | Typ | Regeln |
|---|---|---|
| `id` | ganze Zahl | vom Server vergeben, eindeutig |
| `title` | String | 1–100 Zeichen nach `trim()` |
| `column` | String | genau einer der Werte `"todo"`, `"doing"`, `"done"` |

## Client → Server

| `cmd` | weitere Felder | Bedeutung |
|---|---|---|
| `"create"` | `title` | neue Aufgabe, landet in `"todo"` |
| `"move"` | `id`, `column` | Aufgabe in eine andere Spalte verschieben |
| `"delete"` | `id` | Aufgabe löschen |

## Server → Clients

| `cmd` | weitere Felder | an wen | wann |
|---|---|---|---|
| `"init"` | `tasks` (Array), `version` | nur den neuen Client | direkt nach dem Verbinden |
| `"created"` | `task`, `version` | **alle** | nach erfolgreichem `create` |
| `"moved"` | `id`, `column`, `version` | **alle** | nach erfolgreichem `move` |
| `"deleted"` | `id`, `version` | **alle** | nach erfolgreichem `delete` |
| `"online"` | `count` | **alle** | wenn sich ein Client verbindet oder trennt |
| `"error"` | `message` | nur den Absender | bei jeder ungültigen Nachricht |

`version` ist ein Zähler, den der Server bei jeder Änderung um 1 erhöht.
Ein `move` in die Spalte, in der die Aufgabe schon steht, ändert nichts: kein Broadcast, kein Fehler.

## Beispiel

```text
Client A → Server:  {"cmd":"move","id":3,"column":"doing"}
Server → A und B:   {"cmd":"moved","id":3,"column":"doing","version":7}
```

## Ungültige Nachrichten

Der Server antwortet dem Absender mit `{"cmd":"error","message":"…"}` und **läuft weiter**. Ungültig sind u. a.:

- kein gültiges JSON, oder JSON, das kein Objekt ist (`42`, `null`, `[]`)
- unbekanntes `cmd`
- `id` fehlt, ist keine ganze Zahl oder gehört zu keiner Aufgabe
- `column` ist keiner der drei Werte
- `title` fehlt, ist leer oder länger als 100 Zeichen
