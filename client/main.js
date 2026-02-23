import { NetClient } from "./net.js";
import { Input } from "./input.js";
import { Renderer } from "./render.js";
import { HUD } from "./hud.js";

const hud = new HUD();
const renderer = new Renderer();
const input = new Input(renderer.canvas);

let net = null;
let localId = null;

let latestState = null;

// recoil visual no cliente (o servidor já aplica spread/dano; isso é só “feel”)
let recoilKick = 0;

function wsUrl() {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}`;
}

async function start() {
  hud.setStatus("Conectando...");
  net = new NetClient(wsUrl());

  net.on("hello", (m) => {
    localId = m.id;
  });

  net.on("state", (m) => {
    latestState = m;
  });

  net.on("shot", (m) => {
    // se fui eu: aplica recoil kick visual
    if (m.id === localId) {
      recoilKick = Math.min(0.25, recoilKick + 0.06);
    }
  });

  net.on("round_end", (m) => {
    // Mostra no HUD por alguns segundos (simples)
    if (m.winner) hud.setStatus(`Round acabou. Vencedor: Time ${m.winner}`);
    else hud.setStatus(`Round acabou. Empate.`);
    setTimeout(() => hud.setStatus(""), 2500);
  });

  await net.connect();
  hud.setStatus("Conectado. Clique em Entrar.");
}

function sendJoin() {
  const name = hud.el.name.value?.trim() || "Player";
  net.send({ t: "join", name });
}

function gameLoop() {
  requestAnimationFrame(gameLoop);

  input.updateLook();

  // Envia input em taxa fixa (client -> server)
  // Para simplicidade: manda em todo frame; WS aguenta bem em LAN,
  // mas em produção você limitaria para ~30-60Hz.
  if (net?.connected && localId) {
    const inp = input.read();
    net.send({ t: "input", input: inp });
  }

  // recoil decay
  recoilKick *= 0.85;

  // Render
  renderer.renderFrame({
    localId,
    state: latestState,
    localLook: { yaw: input.yaw, pitch: input.pitch },
    recoilKick
  });

  // HUD
  hud.updateFromState(latestState, localId);
}

hud.el.play.addEventListener("click", async () => {
  hud.setOverlayVisible(false);

  // Inicia pointer lock
  input.lockPointer();

  // Join
  sendJoin();
});

start().then(() => {
  gameLoop();
}).catch(() => {
  hud.setStatus("Falha ao conectar no servidor.");
});