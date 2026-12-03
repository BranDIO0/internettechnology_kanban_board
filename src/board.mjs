/**
 * src/board.mjs – Zustand im Speicher & Protokoll-Logik für das Kanban-Board.
 *
 * Diese Datei enthält bewusst keinen Netzwerkcode (kein HTTP, kein WebSocket).
 * Sie ist allein für den Zustand (Aufgaben + Version) und das Prüfen sowie
 * Ausführen der Protokollbefehle (create, move, delete) zuständig.
 */

// Erlaubte Spaltennamen laut PROTOKOLL.md
export const VALID_COLUMNS = ["todo", "doing", "done"];

// Maximale Länge eines Aufgabentitels nach trim()
const MAX_TITLE_LENGTH = 100;

// WIP-Limit: Höchstens drei Aufgaben gleichzeitig in "In Progress" ("doing")
export const WIP_LIMIT_DOING = 3;

/**
 * Hilfsfunktion für einheitliche Fehler-Antworten an den Absender.
 */
function createError(message) {
  return {
    type: "error",
    payload: { cmd: "error", message },
  };
}

// Beispielaufgaben für den Erststart (mindestens drei laut Teilaufgabe 1)
const DEFAULT_TASKS = [
  { id: 1, title: "Protokoll lesen", column: "done" },
  { id: 2, title: "WebSocket-Server aufsetzen", column: "doing" },
  { id: 3, title: "Karten verschieben", column: "doing" },
  { id: 4, title: "Mit zwei Browsern testen", column: "todo" },
];

/**
 * Erzeugt eine neue Kanban-Board-Instanz im Arbeitsspeicher.
 * Optional kann ein gespeicherter Zustand (aus src/storage.mjs) übergeben werden.
 */
export function createBoard(initialState = null) {
  const tasks = initialState
    ? initialState.tasks.map((task) => ({ ...task }))
    : DEFAULT_TASKS.map((task) => ({ ...task }));

  // Sicherstellen, dass nextId immer größer als jede vorhandene Task-ID ist
  const maxExistingId = tasks.reduce((max, task) => Math.max(max, task.id), 0);
  let nextId = initialState
    ? Math.max(initialState.nextId, maxExistingId + 1)
    : maxExistingId + 1;
  let version = initialState ? initialState.version : 1;

  /**
   * Liefert einen serialisierbaren Schnappschuss für die Persistenz (JSON-Datei).
   */
  function getSnapshot() {
    return {
      tasks: tasks.map((task) => ({ ...task })),
      nextId,
      version,
    };
  }

  /**
   * Liefert die initiale Zustandsnachricht für einen neu verbundenen Client.
   */
  function getInitMessage() {
    return {
      cmd: "init",
      // Flache Kopien verhindern versehentliche Änderungen von außen
      tasks: tasks.map((task) => ({ ...task })),
      version,
    };
  }

  /**
   * Verarbeitet eine rohe Client-Nachricht (JSON-Text) nach PROTOKOLL.md.
   *
   * Rückgabeformen für den WebSocket-Server:
   * - { type: "broadcast", payload } -> an alle offenen Clients senden
   * - { type: "error", payload }     -> nur an den Absender senden
   * - { type: "noop" }               -> keine Nachricht senden (z. B. move in gleiche Spalte)
   */
  function handleMessage(rawData) {
    // 1. JSON sicher parsen (kaputtes JSON darf den Server nicht abstürzen lassen)
    let message;
    try {
      message = JSON.parse(String(rawData));
    } catch {
      return createError("Ungültiges JSON-Format.");
    }

    // 2. Sicherstellen, dass die Nachricht ein echtes JSON-Objekt ist (kein null, kein Array, keine Zahl)
    if (typeof message !== "object" || message === null || Array.isArray(message)) {
      return createError("Nachricht muss ein JSON-Objekt sein.");
    }

    // 3. Befehl anhand von cmd verteilen
    switch (message.cmd) {
      case "create":
        return handleCreate(message);
      case "move":
        return handleMove(message);
      case "delete":
        return handleDelete(message);
      case "rename":
        return handleRename(message);
      default:
        return createError("Unbekannter Befehl (cmd). Erlaubt sind: create, move, delete, rename.");
    }
  }

  /**
   * Legt eine neue Aufgabe in der Spalte "todo" an.
   */
  function handleCreate(message) {
    if (typeof message.title !== "string") {
      return createError("Feld 'title' muss ein Text (String) sein.");
    }

    const title = message.title.trim();
    if (title.length === 0) {
      return createError("Der Titel darf nicht leer sein.");
    }
    if (title.length > MAX_TITLE_LENGTH) {
      return createError(`Der Titel darf maximal ${MAX_TITLE_LENGTH} Zeichen lang sein.`);
    }

    const task = { id: nextId++, title, column: "todo" };
    tasks.push(task);
    version += 1;

    return {
      type: "broadcast",
      payload: { cmd: "created", task: { ...task }, version },
    };
  }

  /**
   * Verschiebt eine bestehende Aufgabe in eine andere Spalte.
   */
  function handleMove(message) {
    if (!Number.isInteger(message.id)) {
      return createError("Feld 'id' muss eine ganze Zahl sein.");
    }
    if (!VALID_COLUMNS.includes(message.column)) {
      return createError(`Ungültige Spalte. Erlaubt sind: ${VALID_COLUMNS.join(", ")}.`);
    }

    const task = tasks.find((entry) => entry.id === message.id);
    if (!task) {
      return createError(`Aufgabe mit id ${message.id} wurde nicht gefunden.`);
    }

    // Protokollregel: Ein move in dieselbe Spalte bewirkt nichts (kein Broadcast, kein Fehler)
    if (task.column === message.column) {
      return { type: "noop" };
    }

    // WIP-Limit für "In Progress": höchstens 3 Aufgaben gleichzeitig erlaubt
    if (message.column === "doing") {
      const doingCount = tasks.filter((entry) => entry.column === "doing").length;
      if (doingCount >= WIP_LIMIT_DOING) {
        return createError(
          `WIP-Limit erreicht: Maximal ${WIP_LIMIT_DOING} Aufgaben in "In Progress" erlaubt.`
        );
      }
    }

    task.column = message.column;
    version += 1;

    return {
      type: "broadcast",
      payload: { cmd: "moved", id: task.id, column: task.column, version },
    };
  }

  /**
   * Löscht eine bestehende Aufgabe anhand ihrer ID.
   */
  function handleDelete(message) {
    if (!Number.isInteger(message.id)) {
      return createError("Feld 'id' muss eine ganze Zahl sein.");
    }

    const index = tasks.findIndex((entry) => entry.id === message.id);
    if (index === -1) {
      return createError(`Aufgabe mit id ${message.id} wurde nicht gefunden.`);
    }

    tasks.splice(index, 1);
    version += 1;

    return {
      type: "broadcast",
      payload: { cmd: "deleted", id: message.id, version },
    };
  }

  /**
   * Ändert den Titel einer bestehenden Aufgabe (Erweiterung: rename -> renamed).
   */
  function handleRename(message) {
    if (!Number.isInteger(message.id)) {
      return createError("Feld 'id' muss eine ganze Zahl sein.");
    }
    if (typeof message.title !== "string") {
      return createError("Feld 'title' muss ein Text (String) sein.");
    }

    const title = message.title.trim();
    if (title.length === 0) {
      return createError("Der Titel darf nicht leer sein.");
    }
    if (title.length > MAX_TITLE_LENGTH) {
      return createError(`Der Titel darf maximal ${MAX_TITLE_LENGTH} Zeichen lang sein.`);
    }

    const task = tasks.find((entry) => entry.id === message.id);
    if (!task) {
      return createError(`Aufgabe mit id ${message.id} wurde nicht gefunden.`);
    }

    // Bleibt der Titel unverändert, ist kein Broadcast nötig
    if (task.title === title) {
      return { type: "noop" };
    }

    task.title = title;
    version += 1;

    return {
      type: "broadcast",
      payload: { cmd: "renamed", id: task.id, title: task.title, version },
    };
  }

  return {
    getInitMessage,
    getSnapshot,
    handleMessage,
  };
}
