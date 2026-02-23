import express from "express";
import { WebSocketServer } from "ws";
import path from "path";
import { fileURLToPath } from "url";
import { Game } from "./game.js";

const PORT = process.env.PORT || 3000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ✅ caminho correto pra pasta client (Windows-safe)
const clientDir = path.join(__dirname, "..", "client");

const app = express();
app.use(express.static(clientDir));

// ✅ garante que "/" retorna o index.html
app.get("/", (req, res) => {
  res.sendFile(path.join(clientDir, "index.html"));
});

const server = app.listen(PORT, () => {
  console.log(`Servidor em http://localhost:${PORT}`);
});

const wss = new WebSocketServer({ server });

function safeSend(ws, obj) {
  if (ws.readyState !== ws.OPEN) return;
  ws.send(JSON.stringify(obj));
}

const clients = new Map();
let nextId = 1;

const game = new Game((msg, targetId = null) => {
  if (targetId) {
    const ws = clients.get(targetId);
    if (ws) safeSend(ws, msg);
    return;
  }
  for (const ws of clients.values()) safeSend(ws, msg);
});

game.start();

wss.on("connection", (ws) => {
  const id = String(nextId++);
  clients.set(id, ws);

  safeSend(ws, { t: "hello", id });
  game.addPlayer(id);

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    if (msg.t === "join") {
      const name = (typeof msg.name === "string" && msg.name.length <= 16) ? msg.name : "Player";
      const p = game.players.get(id);
      if (p) p.name = name;
      return;
    }

    if (msg.t === "input") {
      game.onInput(id, msg.input || {});
      return;
    }
  });

  ws.on("close", () => {
    clients.delete(id);
    game.removePlayer(id);
  });
});