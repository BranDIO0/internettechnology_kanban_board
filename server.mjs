/**
 * server.mjs – Kombiniert HTTP-Dateiserver (public/) und WebSocket-Server (/ws) auf einem Port.
 *
 * Start:
 *   npm install
 *   npm start            (Standard: Port 3000, überschreibbar über Umgebungsvariable PORT)
 */

import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import { createBoard } from "./src/board.mjs";
import { createStorage } from "./src/storage.mjs";

// Port aus Umgebungsvariable PORT oder Standard 3000
const PORT = Number(process.env.PORT ?? 3000);

// Absoluter Pfad zum public/-Ordner und zur JSON-Speicherdatei
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_FILE = process.env.BOARD_FILE ?? path.join(__dirname, "data", "board.json");

// Zuordnung von Dateiendungen zu HTTP Content-Type-Headern
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
};

// Persistenz-Adapter laden und zentralen Board-Zustand initialisieren
const storage = createStorage(DATA_FILE);
const savedState = await storage.loadState();
const board = createBoard(savedState);

/**
 * Liefert statische Dateien aus dem Ordner public/ aus.
 */
async function serveStaticFile(req, res) {
  // Nur lesende HTTP-Methoden für statische Dateien erlauben
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }

  // URL-Pfad sicher zerlegen und dekodieren
  let pathname;
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad Request");
    return;
  }

  // Startseite "/" auf "index.html" abbilden und führende Slashes entfernen
  const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const filePath = path.resolve(PUBLIC_DIR, relativePath);

  // Schutz vor Path-Traversal (z. B. "/../server.mjs" darf nie ausgeliefert werden)
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  try {
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? "application/octet-stream";

    res.writeHead(200, { "Content-Type": contentType });
    if (req.method === "HEAD") {
      res.end();
    } else {
      res.end(data);
    }
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EISDIR") {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }

    console.error("HTTP-Fehler beim Lesen einer Datei:", error.message);
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Internal Server Error");
  }
}

// HTTP-Server und WebSocket-Server teilen sich denselben Port
const server = http.createServer(serveStaticFile);
const wss = new WebSocketServer({ server, path: "/ws" });

/**
 * Sendet ein JSON-Objekt an genau einen Client, sofern dessen Verbindung offen ist.
 */
function sendJson(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

/**
 * Sendet ein JSON-Objekt per Broadcast an alle aktuell offenen Clients.
 */
function broadcastJson(payload) {
  const serialized = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}

/**
 * Zählt alle aktuell verbundenen (offenen) Clients und meldet den Wert an alle.
 */
function broadcastOnlineCount() {
  let count = 0;
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      count += 1;
    }
  }
  broadcastJson({ cmd: "online", count });
}

// Reaktionen auf neue WebSocket-Verbindungen
wss.on("connection", (ws) => {
  // 1. Neuer Client erhält sofort den vollständigen aktuellen Board-Zustand
  sendJson(ws, board.getInitMessage());

  // 2. Alle Clients über die neue Anzahl verbundener Nutzer informieren
  broadcastOnlineCount();

  // 3. Eingehende Nachrichten über board.mjs prüfen und verarbeiten
  ws.on("message", (rawData) => {
    const result = board.handleMessage(rawData);

    if (result.type === "broadcast") {
      broadcastJson(result.payload);
      // Geänderten Board-Zustand direkt in data/board.json sichern
      storage.saveState(board.getSnapshot());
    } else if (result.type === "error") {
      // Fehler gehen laut Protokoll ausschließlich an den Absender
      sendJson(ws, result.payload);
    }
    // Bei result.type === "noop" (z. B. move in dieselbe Spalte) erfolgt keine Antwort
  });

  // 4. Beim Trennen einer Verbindung Online-Zähler für die übrigen Clients aktualisieren
  ws.on("close", () => {
    broadcastOnlineCount();
  });

  // 5. Socket-Fehler abfangen, damit der Server stabil weiterläuft
  ws.on("error", (error) => {
    console.error("WebSocket-Client-Fehler:", error.message);
  });
});

// Server starten
server.listen(PORT, () => {
  console.log(`Kanban-Server läuft auf http://localhost:${PORT}`);
  console.log(`WebSocket-Endpunkt erreichbar unter ws://localhost:${PORT}/ws`);
});
