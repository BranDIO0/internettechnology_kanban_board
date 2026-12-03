/**
 * public/js/app.js – Client-Logik für das kollaborative Kanban-Board.
 *
 * Grundprinzipien (KISS & Single Source of Truth):
 * - Aktionen (Anlegen, Verschieben, Löschen) senden nur Befehle an den Server.
 * - Das DOM ändert sich erst, wenn die bestätigte Server-Nachricht eintrifft.
 * - Beim Verschieben wird die bestehende Karte umgehängt (append), nicht das
 *   gesamte Board neu gezeichnet.
 * - Alle Nutzereingaben werden ausschließlich über textContent eingefügt (XSS-Schutz).
 */

const COLUMNS = ["todo", "doing", "done"];
const MAX_TITLE_LENGTH = 100;
const WIP_LIMIT_DOING = 3;

// Abstände für das automatische Neuverbinden nach einem Verbindungsabbruch
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 5000;

// Zentrale DOM-Referenzen
const boardEl = document.getElementById("board");
const createForm = document.getElementById("create-form");
const taskTitleInput = document.getElementById("task-title");
const createBtn = document.getElementById("create-btn");
const statusBadgeEl = document.getElementById("connection-status");
const statusTextEl = document.getElementById("status-text");
const feedbackEl = document.getElementById("feedback");
const themeToggleBtn = document.getElementById("theme-toggle");

// Karten-Container und Zähler je Spalte einmalig zuordnen
const columnLists = Object.fromEntries(
  COLUMNS.map((col) => [col, document.querySelector(`[data-spalte="${col}"]`)])
);
const countBadges = Object.fromEntries(
  COLUMNS.map((col) => [col, document.querySelector(`[data-count="${col}"]`)])
);

// Laufzeitzustand der WebSocket-Verbindung
let ws = null;
let isConnected = false;
let onlineCount = 0;
let reconnectDelay = RECONNECT_BASE_MS;
let reconnectTimer = null;
let feedbackTimer = null;
let draggedCardId = null;

/* ==========================================================================
   1. Verbindungsstatus & Benutzer-Rückmeldungen
   ========================================================================== */

/**
 * Zeigt eine Fehler- oder Hinweismeldung sichtbar über dem Board an.
 */
function showFeedback(message) {
  feedbackEl.textContent = message;
  feedbackEl.hidden = false;

  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => {
    clearFeedback();
  }, 5000);
}

/**
 * Blendet das Meldungsbanner wieder aus.
 */
function clearFeedback() {
  clearTimeout(feedbackTimer);
  feedbackTimer = null;
  feedbackEl.textContent = "";
  feedbackEl.hidden = true;
}

/**
 * Aktualisiert Statuspunkt, Statustext im Header und den Aktivierungszustand
 * aller Bedienelemente (bei getrennter Verbindung werden Klicks gesperrt).
 */
function setConnectionState(state) {
  isConnected = state === "connected";

  statusBadgeEl.classList.remove("is-connected", "is-connecting", "is-disconnected");
  statusBadgeEl.classList.add(`is-${state}`);

  if (state === "connected") {
    statusTextEl.textContent =
      onlineCount > 0 ? `verbunden · ${onlineCount} online` : "verbunden";
  } else if (state === "connecting") {
    statusTextEl.textContent = "verbinde…";
  } else {
    statusTextEl.textContent = "getrennt – verbinde neu…";
  }

  updateInteractiveState();
}

/**
 * Sperrt oder entsperrt Formular und Karten-Buttons passend zum Verbindungsstatus.
 */
function updateInteractiveState() {
  taskTitleInput.disabled = !isConnected;
  createBtn.disabled = !isConnected;

  for (const card of boardEl.querySelectorAll(".card")) {
    card.draggable = isConnected;
    updateCardButtons(card, card.dataset.column);
  }
}

/* ==========================================================================
   2. Gezielte DOM-Manipulation (Karten erzeugen, umhängen, entfernen)
   ========================================================================== */

/**
 * Aktualisiert die Aktionsbuttons einer Karte abhängig von Spalte und Verbindung.
 * In "todo" ist "←" deaktiviert, in "done" ist "→" deaktiviert.
 */
function updateCardButtons(card, column) {
  const colIndex = COLUMNS.indexOf(column);
  const leftBtn = card.querySelector('[data-action="left"]');
  const rightBtn = card.querySelector('[data-action="right"]');
  const editBtn = card.querySelector('[data-action="edit"]');
  const deleteBtn = card.querySelector('[data-action="delete"]');

  if (leftBtn) leftBtn.disabled = !isConnected || colIndex <= 0;
  if (rightBtn) rightBtn.disabled = !isConnected || colIndex >= COLUMNS.length - 1;
  if (editBtn) editBtn.disabled = !isConnected;
  if (deleteBtn) deleteBtn.disabled = !isConnected;
}

/**
 * Zählt die Karten in allen drei Spalten, aktualisiert die Badges und hebt
 * "In Progress" hervor, sobald das WIP-Limit erreicht ist.
 */
function updateCounts() {
  for (const col of COLUMNS) {
    const list = columnLists[col];
    const badge = countBadges[col];
    if (!list || !badge) continue;

    const count = list.children.length;
    if (col === "doing") {
      badge.textContent = `${count} / ${WIP_LIMIT_DOING}`;
      const columnEl = list.closest(".column");
      columnEl?.classList.toggle("is-wip-full", count >= WIP_LIMIT_DOING);
    } else {
      badge.textContent = String(count);
    }
  }
}

/**
 * Erzeugt ein einzelnes Karten-Element sicher ohne innerHTML (XSS-Schutz).
 */
function createCardElement(task) {
  const card = document.createElement("article");
  card.className = "card";
  card.dataset.id = String(task.id);
  card.dataset.column = task.column;
  card.draggable = isConnected;

  const titleEl = document.createElement("span");
  titleEl.className = "card-title";
  // textContent verhindert, dass HTML oder Skripte aus Titeln ausgeführt werden
  titleEl.textContent = task.title;

  const actionsEl = document.createElement("div");
  actionsEl.className = "card-actions";

  const leftBtn = document.createElement("button");
  leftBtn.type = "button";
  leftBtn.className = "card-btn";
  leftBtn.dataset.action = "left";
  leftBtn.textContent = "←";
  leftBtn.title = "Nach links verschieben";
  leftBtn.setAttribute("aria-label", "Nach links verschieben");

  const rightBtn = document.createElement("button");
  rightBtn.type = "button";
  rightBtn.className = "card-btn";
  rightBtn.dataset.action = "right";
  rightBtn.textContent = "→";
  rightBtn.title = "Nach rechts verschieben";
  rightBtn.setAttribute("aria-label", "Nach rechts verschieben");

  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.className = "card-btn";
  editBtn.dataset.action = "edit";
  editBtn.textContent = "✎";
  editBtn.title = "Titel bearbeiten";
  editBtn.setAttribute("aria-label", "Titel bearbeiten");

  const deleteBtn = document.createElement("button");
  deleteBtn.type = "button";
  deleteBtn.className = "card-btn card-btn-delete";
  deleteBtn.dataset.action = "delete";
  deleteBtn.textContent = "×";
  deleteBtn.title = "Aufgabe löschen";
  deleteBtn.setAttribute("aria-label", "Aufgabe löschen");

  actionsEl.append(leftBtn, rightBtn, editBtn, deleteBtn);
  card.append(titleEl, actionsEl);

  updateCardButtons(card, task.column);
  return card;
}

/**
 * Baut das Board bei "init" (Erstverbindung oder Reconnect) vollständig auf.
 */
function renderAllTasks(tasks) {
  for (const col of COLUMNS) {
    columnLists[col]?.replaceChildren();
  }

  for (const task of tasks) {
    const list = columnLists[task.column];
    if (list) {
      list.append(createCardElement(task));
    }
  }

  updateCounts();
}

/**
 * Fügt eine neu angelegte Karte gezielt in ihre Spalte ein ("created").
 */
function addTaskCard(task) {
  // Duplikat-Schutz: Karte nicht doppelt einfügen, falls ID bereits existiert
  if (boardEl.querySelector(`[data-id="${task.id}"]`)) {
    return;
  }

  const list = columnLists[task.column];
  if (!list) return;

  list.append(createCardElement(task));
  updateCounts();
}

/**
 * Hängt eine vorhandene Karte gezielt in die Zielspalte um ("moved"),
 * statt das gesamte Board neu zu zeichnen.
 */
function moveTaskCard(id, targetColumn) {
  const card = boardEl.querySelector(`[data-id="${id}"]`);
  const targetList = columnLists[targetColumn];
  if (!card || !targetList) return;

  targetList.append(card);
  card.dataset.column = targetColumn;
  updateCardButtons(card, targetColumn);
  updateCounts();
}

/**
 * Entfernt eine gelöschte Karte gezielt aus dem DOM ("deleted").
 */
function removeTaskCard(id) {
  const card = boardEl.querySelector(`[data-id="${id}"]`);
  if (!card) return;

  card.remove();
  updateCounts();
}

/**
 * Aktualisiert gezielt nur den Titel einer bestehenden Karte ("renamed").
 */
function renameTaskCard(id, newTitle) {
  const card = boardEl.querySelector(`[data-id="${id}"]`);
  const titleEl = card?.querySelector(".card-title");
  if (!titleEl) return;

  // textContent schützt auch beim Umbenennen sicher vor XSS
  titleEl.textContent = newTitle;
}

/**
 * Öffnet ein Inline-Eingabefeld direkt in der Karte zum Umbenennen.
 * Enter sendet den rename-Befehl an den Server, Escape oder Fokusverlust bricht ab.
 */
function startEditingTitle(card) {
  if (!isConnected) return;
  if (card.querySelector(".card-edit-input")) return;

  const titleEl = card.querySelector(".card-title");
  if (!titleEl) return;

  const id = Number(card.dataset.id);
  const currentTitle = titleEl.textContent;

  const input = document.createElement("input");
  input.type = "text";
  input.className = "card-edit-input";
  input.maxLength = MAX_TITLE_LENGTH;
  input.value = currentTitle;
  input.setAttribute("aria-label", "Neuer Aufgabentitel");
  input.title = "Enter zum Speichern, Escape zum Abbrechen";

  titleEl.hidden = true;
  card.prepend(input);
  input.focus();
  input.select();

  let finished = false;
  function finishEdit(shouldCommit) {
    if (finished) return;
    finished = true;

    const nextTitle = input.value.trim();
    input.remove();
    titleEl.hidden = false;

    if (!shouldCommit) return;

    if (nextTitle.length === 0) {
      showFeedback("Der Titel darf nicht leer sein.");
      return;
    }
    if (nextTitle.length > MAX_TITLE_LENGTH) {
      showFeedback(`Der Titel darf maximal ${MAX_TITLE_LENGTH} Zeichen lang sein.`);
      return;
    }
    if (nextTitle === currentTitle) return;

    clearFeedback();
    sendCommand({ cmd: "rename", id, title: nextTitle });
  }

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finishEdit(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finishEdit(false);
    }
  });

  input.addEventListener("blur", () => {
    finishEdit(false);
  });
}

/* ==========================================================================
   3. WebSocket-Verbindung, Nachrichten-Verteilung & Auto-Reconnect
   ========================================================================== */

/**
 * Sendet einen JSON-Befehl an den Server. Bei getrennter Verbindung geht
 * der Klick nicht still verloren, sondern meldet einen sichtbaren Hinweis.
 */
function sendCommand(payload) {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    showFeedback("Keine Verbindung zum Server. Aktion konnte nicht gesendet werden.");
    return false;
  }

  ws.send(JSON.stringify(payload));
  return true;
}

/**
 * Verarbeitet alle eingehenden Server-Nachrichten laut PROTOKOLL.md.
 */
function handleServerMessage(rawText) {
  let msg;
  try {
    msg = JSON.parse(rawText);
  } catch {
    return;
  }

  switch (msg.cmd) {
    case "init":
      if (Array.isArray(msg.tasks)) {
        renderAllTasks(msg.tasks);
      }
      break;

    case "created":
      if (msg.task) {
        addTaskCard(msg.task);
      }
      break;

    case "moved":
      moveTaskCard(msg.id, msg.column);
      break;

    case "deleted":
      removeTaskCard(msg.id);
      break;

    case "renamed":
      if (typeof msg.title === "string") {
        renameTaskCard(msg.id, msg.title);
      }
      break;

    case "online":
      if (Number.isInteger(msg.count)) {
        onlineCount = msg.count;
        if (isConnected) {
          setConnectionState("connected");
        }
      }
      break;

    case "error":
      showFeedback(msg.message || "Der Server hat die Anfrage abgelehnt.");
      break;
  }
}

/**
 * Plant nach einem Verbindungsabbruch automatisch den nächsten Verbindungsversuch.
 */
function scheduleReconnect() {
  if (reconnectTimer !== null) return;

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, reconnectDelay);

  // Backoff langsam erhöhen, damit ein gestoppter Server nicht überflutet wird
  reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS);
}

/**
 * Öffnet die WebSocket-Verbindung zum Server (/ws auf demselben Host und Port).
 */
function connect() {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const wsUrl = `${protocol}//${location.host}/ws`;

  setConnectionState("connecting");
  ws = new WebSocket(wsUrl);

  ws.addEventListener("open", () => {
    reconnectDelay = RECONNECT_BASE_MS;
    clearFeedback();
    setConnectionState("connected");
  });

  ws.addEventListener("message", (event) => {
    handleServerMessage(event.data);
  });

  ws.addEventListener("close", () => {
    onlineCount = 0;
    setConnectionState("disconnected");
    scheduleReconnect();
  });

  ws.addEventListener("error", () => {
    // Nach einem Fehler löst der Browser automatisch "close" aus -> dort erfolgt Reconnect
  });
}

/* ==========================================================================
   4. Benutzerinteraktionen (Formular & Event-Delegation am Board)
   ========================================================================== */

// Formular: Neue Aufgabe anlegen
createForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const title = taskTitleInput.value.trim();
  if (title.length === 0) {
    showFeedback("Bitte einen Aufgabentitel eingeben.");
    taskTitleInput.focus();
    return;
  }
  if (title.length > MAX_TITLE_LENGTH) {
    showFeedback(`Der Titel darf maximal ${MAX_TITLE_LENGTH} Zeichen lang sein.`);
    taskTitleInput.focus();
    return;
  }

  clearFeedback();
  if (sendCommand({ cmd: "create", title })) {
    taskTitleInput.value = "";
    taskTitleInput.focus();
  }
});

// Event-Delegation: Ein Listener am Board verarbeitet ←, → und × für alle Karten
boardEl.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button || button.disabled) return;

  const card = button.closest("[data-id]");
  if (!card) return;

  const id = Number(card.dataset.id);
  const currentColumn = card.dataset.column;
  const action = button.dataset.action;

  if (action === "edit") {
    startEditingTitle(card);
    return;
  }

  if (action === "delete") {
    sendCommand({ cmd: "delete", id });
    return;
  }

  const currentIndex = COLUMNS.indexOf(currentColumn);
  if (currentIndex === -1) return;

  const targetIndex = action === "right" ? currentIndex + 1 : currentIndex - 1;
  if (targetIndex < 0 || targetIndex >= COLUMNS.length) return;

  sendCommand({ cmd: "move", id, column: COLUMNS[targetIndex] });
});

// Komfort: Doppelklick auf den Kartentitel öffnet ebenfalls das Inline-Eingabefeld
boardEl.addEventListener("dblclick", (event) => {
  const titleEl = event.target.closest(".card-title");
  if (!titleEl) return;

  const card = titleEl.closest("[data-id]");
  if (card) {
    startEditingTitle(card);
  }
});

/* ==========================================================================
   5. HTML5 Drag & Drop (Karten per Maus zwischen Spalten verschieben, AP 9)
   ========================================================================== */

/**
 * Entfernt die Drop-Markierung von allen Spalten.
 */
function clearDropHighlights() {
  for (const colEl of boardEl.querySelectorAll(".column.is-drag-over")) {
    colEl.classList.remove("is-drag-over");
  }
}

boardEl.addEventListener("dragstart", (event) => {
  const card = event.target.closest(".card");
  // Während einer Titelbearbeitung oder ohne Verbindung kein Ziehen erlauben
  if (!card || !isConnected || card.querySelector(".card-edit-input")) {
    event.preventDefault();
    return;
  }

  draggedCardId = Number(card.dataset.id);
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", card.dataset.id);
  card.classList.add("is-dragging");
});

boardEl.addEventListener("dragend", () => {
  draggedCardId = null;
  for (const card of boardEl.querySelectorAll(".card.is-dragging")) {
    card.classList.remove("is-dragging");
  }
  clearDropHighlights();
});

boardEl.addEventListener("dragover", (event) => {
  const columnEl = event.target.closest(".column");
  if (!columnEl || draggedCardId === null) return;

  // preventDefault() signalisiert dem Browser, dass hier abgelegt werden darf
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";

  clearDropHighlights();
  columnEl.classList.add("is-drag-over");
});

boardEl.addEventListener("dragleave", (event) => {
  const columnEl = event.target.closest(".column");
  if (!columnEl) return;

  // Nur entfernen, wenn der Mauszeiger die Spalte wirklich verlässt (nicht bei Kindelementen)
  if (!columnEl.contains(event.relatedTarget)) {
    columnEl.classList.remove("is-drag-over");
  }
});

boardEl.addEventListener("drop", (event) => {
  event.preventDefault();
  clearDropHighlights();

  const columnEl = event.target.closest(".column");
  const targetColumn = columnEl?.querySelector("[data-spalte]")?.dataset.spalte;
  const rawId = event.dataTransfer.getData("text/plain");
  const id = Number(rawId || draggedCardId);
  draggedCardId = null;

  if (!targetColumn || !Number.isInteger(id)) return;

  const card = boardEl.querySelector(`[data-id="${id}"]`);
  if (!card || card.dataset.column === targetColumn) return;

  sendCommand({ cmd: "move", id, column: targetColumn });
});

/* ==========================================================================
   6. Darkmode-Umschalter (speichert Auswahl in localStorage)
   ========================================================================== */

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.dataset.theme = isDark ? "dark" : "light";

  if (themeToggleBtn) {
    themeToggleBtn.textContent = isDark ? "☀️" : "🌙";
    themeToggleBtn.setAttribute("aria-pressed", String(isDark));
    themeToggleBtn.title = isDark ? "In den Hellmodus wechseln" : "In den Darkmode wechseln";
  }
}

function initTheme() {
  const saved = localStorage.getItem("kanban-theme");
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  applyTheme(saved ?? (prefersDark ? "dark" : "light"));

  themeToggleBtn?.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    localStorage.setItem("kanban-theme", next);
    applyTheme(next);
  });
}

// Anwendung starten
initTheme();
connect();
