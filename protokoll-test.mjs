// protokoll-test.mjs – prüft einen laufenden Kanban-Server gegen PROTOKOLL.md
//
//   1. Server starten:   npm start
//   2. zweites Terminal: node protokoll-test.mjs            (Standard: ws://localhost:3000/ws)
//                        node protokoll-test.mjs ws://localhost:4000/ws
//
// Braucht keine Pakete: Node.js ab Version 22 hat einen WebSocket-Client eingebaut.
// Achtung: Der Test legt Aufgaben an, verschiebt und löscht sie wieder.

const URL_WS = process.argv[2] ?? "ws://localhost:3000/ws";
const WARTEN_MS = 1500;
let ok = 0, fehler = 0;

function pruefe(bedingung, text, detail = "") {
  if (bedingung) { ok++; console.log(`  ✓ ${text}`); }
  else { fehler++; console.log(`  ✗ ${text}${detail ? `  →  ${detail}` : ""}`); }
}

// Öffnet einen Client, der alle Nachrichten sammelt
function client() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL_WS);
    const eingang = [];
    const wartende = [];
    ws.addEventListener("message", (e) => {
      let n;
      try { n = JSON.parse(e.data); } catch { n = { cmd: "__kein_json__", roh: String(e.data) }; }
      eingang.push(n);
      for (const w of [...wartende]) if (w.filter(n)) { wartende.splice(wartende.indexOf(w), 1); w.resolve(n); }
    });
    ws.addEventListener("open", () => resolve({
      ws, eingang,
      senden: (obj) => ws.send(typeof obj === "string" ? obj : JSON.stringify(obj)),
      // wartet auf die nächste passende Nachricht (auch eine schon eingegangene, ab Index ab)
      warte(filter, ab = 0) {
        const schon = eingang.slice(ab).find(filter);
        if (schon) return Promise.resolve(schon);
        return new Promise((res) => {
          const w = { filter, resolve: res };
          wartende.push(w);
          setTimeout(() => { if (wartende.includes(w)) { wartende.splice(wartende.indexOf(w), 1); res(null); } }, WARTEN_MS);
        });
      },
      schliessen: () => ws.close(),
    }));
    ws.addEventListener("error", () => reject(new Error(`Keine Verbindung zu ${URL_WS} – läuft der Server?`)));
  });
}

const istTask = (t) => t && Number.isInteger(t.id) && typeof t.title === "string" && ["todo", "doing", "done"].includes(t.column);

try {
  console.log(`Protokolltest gegen ${URL_WS}\n\nVerbinden und init`);
  const a = await client();
  const init = await a.warte((n) => n.cmd === "init");
  pruefe(init, "init kommt direkt nach dem Verbinden");
  pruefe(Array.isArray(init?.tasks) && init.tasks.every(istTask), "init.tasks ist ein Array gültiger Aufgaben", JSON.stringify(init?.tasks?.[0]));
  pruefe(Number.isInteger(init?.version), "init.version ist eine ganze Zahl");

  const b = await client();
  await b.warte((n) => n.cmd === "init");
  const online = await a.warte((n) => n.cmd === "online" && n.count >= 2);
  pruefe(online, "online mit count ≥ 2 an den ersten Client, wenn ein zweiter kommt");

  console.log("\ncreate");
  let abA = a.eingang.length, abB = b.eingang.length;
  a.senden({ cmd: "create", title: "  Protokolltest  " });
  const createdA = await a.warte((n) => n.cmd === "created", abA);
  const createdB = await b.warte((n) => n.cmd === "created", abB);
  pruefe(istTask(createdA?.task), "created.task ist eine gültige Aufgabe", JSON.stringify(createdA));
  pruefe(createdA?.task?.column === "todo", "neue Aufgabe steht in todo");
  pruefe(createdA?.task?.title === "Protokolltest", "title wird mit trim() bereinigt", JSON.stringify(createdA?.task?.title));
  pruefe(createdB?.task?.id === createdA?.task?.id, "created geht auch an den anderen Client");
  pruefe(createdA?.version > init?.version, "version steigt");
  const id = createdA?.task?.id;

  console.log("\nmove");
  abA = a.eingang.length; abB = b.eingang.length;
  b.senden({ cmd: "move", id, column: "doing" });
  const movedA = await a.warte((n) => n.cmd === "moved", abA);
  const movedB = await b.warte((n) => n.cmd === "moved", abB);
  pruefe(movedA?.id === id && movedA?.column === "doing", "moved an den anderen Client (id, column)", JSON.stringify(movedA));
  pruefe(movedB?.id === id, "moved auch an den Absender");
  pruefe(movedA?.version > createdA?.version, "version steigt");

  console.log("\nneuer Client sieht den aktuellen Zustand");
  const c = await client();
  const initC = await c.warte((n) => n.cmd === "init");
  pruefe(initC?.tasks?.some((t) => t.id === id && t.column === "doing"), "init enthält die verschobene Aufgabe in doing");
  c.schliessen();

  console.log("\nungültige Nachrichten → error, Server läuft weiter");
  const ungueltig = [
    ["kein JSON", "{kaputt"], ["JSON-Zahl", "42"], ["null", "null"], ["Array", "[]"],
    ["unbekanntes cmd", { cmd: "fliegen" }],
    ["id als String", { cmd: "move", id: String(id), column: "done" }],
    ["unbekannte Spalte", { cmd: "move", id, column: "irgendwo" }],
    ["unbekannte id", { cmd: "move", id: 987654, column: "done" }],
    ["leerer title", { cmd: "create", title: "   " }],
    ["title fehlt", { cmd: "create" }],
    ["title zu lang", { cmd: "create", title: "x".repeat(101) }],
    ["delete unbekannte id", { cmd: "delete", id: 987654 }],
  ];
  for (const [name, nachricht] of ungueltig) {
    abA = a.eingang.length; abB = b.eingang.length;
    a.senden(nachricht);
    const antwort = await a.warte((n) => n.cmd === "error" || n.cmd === "created" || n.cmd === "moved" || n.cmd === "deleted", abA);
    pruefe(antwort?.cmd === "error" && typeof antwort.message === "string", `${name}: error mit message`, JSON.stringify(antwort));
    pruefe(!b.eingang.slice(abB).some((n) => n.cmd === "error"), `${name}: error nur an den Absender`);
  }

  console.log("\ndelete");
  abB = b.eingang.length;
  a.senden({ cmd: "delete", id });
  const deleted = await b.warte((n) => n.cmd === "deleted", abB);
  pruefe(deleted?.id === id, "deleted an den anderen Client", JSON.stringify(deleted));

  console.log("\nonline nach dem Trennen");
  abA = a.eingang.length;
  b.schliessen();
  const weniger = await a.warte((n) => n.cmd === "online", abA);
  pruefe(weniger && weniger.count >= 1, "online mit kleinerem count, wenn ein Client geht", JSON.stringify(weniger));
  a.schliessen();
} catch (e) {
  fehler++;
  console.log(`  ✗ ${e.message}`);
}

console.log(`\n${ok} erfüllt, ${fehler} nicht erfüllt`);
process.exit(fehler ? 1 : 0);
