/**
 * src/storage.mjs – Einfache JSON-Persistenz für das Kanban-Board (KISS).
 *
 * Speichert den Board-Zustand (tasks, nextId, version) in einer JSON-Datei.
 * Schreibvorgänge laufen sequenziell über eine kleine Warteschlange und nutzen
 * eine temporäre Datei + rename(), damit die Datei auch bei schnellen Klicks
 * nicht beschädigt wird.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { VALID_COLUMNS } from "./board.mjs";

/**
 * Prüft, ob ein geladener JSON-Stand ein gültiges Board-Snapshot-Objekt ist.
 */
function isValidSnapshot(data) {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return false;
  }
  if (!Array.isArray(data.tasks)) return false;
  if (!Number.isInteger(data.nextId) || data.nextId < 1) return false;
  if (!Number.isInteger(data.version) || data.version < 0) return false;

  return data.tasks.every(
    (task) =>
      typeof task === "object" &&
      task !== null &&
      Number.isInteger(task.id) &&
      typeof task.title === "string" &&
      task.title.trim().length >= 1 &&
      task.title.trim().length <= 100 &&
      VALID_COLUMNS.includes(task.column)
  );
}

/**
 * Erzeugt einen Speicher-Adapter für eine JSON-Datei unter filePath.
 */
export function createStorage(filePath) {
  // Warteschlange garantiert, dass mehrere Schreibvorgänge nacheinander laufen
  let writeQueue = Promise.resolve();

  /**
   * Lädt den gespeicherten Board-Zustand beim Serverstart.
   * Gibt null zurück, falls noch keine Datei existiert oder sie ungültig ist.
   */
  async function loadState() {
    try {
      const raw = await fs.readFile(filePath, "utf8");
      const parsed = JSON.parse(raw);

      if (!isValidSnapshot(parsed)) {
        console.warn(`Warnung: Ungültiges Format in ${filePath} – starte mit Beispielaufgaben.`);
        return null;
      }

      return parsed;
    } catch (error) {
      if (error.code === "ENOENT") {
        // Erster Start: noch keine Datei vorhanden -> normaler Fall
        return null;
      }

      console.warn(`Warnung: Konnte ${filePath} nicht lesen (${error.message}) – starte mit Beispielaufgaben.`);
      return null;
    }
  }

  /**
   * Speichert den aktuellen Snapshot atomar über eine temporäre Datei.
   */
  function saveState(snapshot) {
    const json = JSON.stringify(snapshot, null, 2);
    const dir = path.dirname(filePath);
    const tmpPath = `${filePath}.tmp`;

    writeQueue = writeQueue
      .then(async () => {
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(tmpPath, json, "utf8");
        await fs.rename(tmpPath, filePath);
      })
      .catch((error) => {
        console.error(`Fehler beim Speichern von ${filePath}:`, error.message);
      });

    return writeQueue;
  }

  return {
    loadState,
    saveState,
  };
}
