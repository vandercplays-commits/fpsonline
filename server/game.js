import {
  segmentAABB,
  segmentHitsPlayer,
  resolvePlayerVsWorld,
  clamp
} from "./physics.js";

const TICK_RATE = 60;
const DT = 1 / TICK_RATE;

const ROUND_TIME = 300; // segundos

// Movimentação estilo shooter “clássico” (simples, mas com strafe/crouch/jump)
// + autoritativo no servidor.
const MOVE = {
  walkSpeed: 3,
  runSpeed: 4,
  crouchSpeed: 2,
  jumpVel: 7,
  gravity: 18.0,
  friction: 15,
  airControl: 0.12
};

const PLAYER = {
  height: 1.7,
  crouchHeight: 1.1,
  radius: 0.35,
  // AABB aprox para colisão: (x,z) ~ radius, y ~ height
  aabbHalf: { x: 0.35, y: 1.7, z: 0.35 }
};

const WEAPONS = {
  pistol: {
    name: "pistol",
    clipSize: 12,
    reserve: 36,
    fireRate: 3.5,      // tiros/s
    damage: 26,
    spreadBase: 0.006,
    spreadInc: 0.003,
    spreadMax: 0.03,
    recoilPitch: 0.9
  },
  rifle: {
    name: "rifle",
    clipSize: 30,
    reserve: 90,
    fireRate: 9.5,
    damage: 18,
    spreadBase: 0.010,
    spreadInc: 0.004,
    spreadMax: 0.06,
    recoilPitch: 0.6
  }
};

// Mapa procedural: arena com paredes/caixas AABB (sem assets).
function buildArena() {
  const boxes = [];

  // Piso/limites (paredes)
  const wallThickness = 1.0;
  const arenaSize = 26;

  // Quatro paredes
  boxes.push(aabb(-arenaSize, 0, -arenaSize, arenaSize, 4, -arenaSize + wallThickness));
  boxes.push(aabb(-arenaSize, 0, arenaSize - wallThickness, arenaSize, 4, arenaSize));
  boxes.push(aabb(-arenaSize, 0, -arenaSize, -arenaSize + wallThickness, 4, arenaSize));
  boxes.push(aabb(arenaSize - wallThickness, 0, -arenaSize, arenaSize, 4, arenaSize));

  // Obstáculos internos (caixas)
  boxes.push(aabb(-4, 0, -2, 4, 2.2, 2));
  boxes.push(aabb(-14, 0, 6, -8, 3.0, 12));
  boxes.push(aabb(8, 0, -12, 14, 3.0, -6));
  boxes.push(aabb(-2, 0, 10, 2, 1.4, 14));
  boxes.push(aabb(10, 0, 8, 14, 1.8, 12));

  // “Pilares”
  boxes.push(aabb(-10.5, 0, -10.5, -8.5, 4.0, -8.5));
  boxes.push(aabb(8.5, 0, 10.5, 10.5, 4.0, 12.5));

  // Spawn points (2 times)
  const spawnsA = [
    { x: -18, y: 0, z: -18 }, { x: -20, y: 0, z: -12 }, { x: -12, y: 0, z: -20 }
  ];
  const spawnsB = [
    { x: 18, y: 0, z: 18 }, { x: 20, y: 0, z: 12 }, { x: 12, y: 0, z: 20 }
  ];

  return { boxes, spawnsA, spawnsB };
}

function aabb(x1, y1, z1, x2, y2, z2) {
  return {
    min: { x: Math.min(x1, x2), y: Math.min(y1, y2), z: Math.min(z1, z2) },
    max: { x: Math.max(x1, x2), y: Math.max(y1, y2), z: Math.max(z1, z2) }
  };
}

function randChoice(arr) { return arr[(Math.random() * arr.length) | 0]; }

// Aplica spread no servidor (autoridade do tiro).
function applySpread(dir, spread) {
  // Jitter simples em yaw/pitch
  const yawJ = (Math.random() * 2 - 1) * spread;
  const pitJ = (Math.random() * 2 - 1) * spread;

  // Converte dir para yaw/pitch, aplica jitter e volta para vetor
  const yaw = Math.atan2(dir.x, dir.z) + yawJ;
  const pitch = Math.asin(clamp(dir.y, -1, 1)) + pitJ;

  const cp = Math.cos(pitch);
  return {
    x: Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: Math.cos(yaw) * cp
  };
}

export class Game {
  constructor(broadcastFn) {
    this.broadcast = broadcastFn;
    this.arena = buildArena();
    this.players = new Map(); // id -> player
    this.time = 0;

    this.round = {
      number: 1,
      state: "buyfree", // "live" | "ended"
      timeLeft: ROUND_TIME,
      winner: null
    };

    this._tickHandle = null;
  }

  start() {
    if (this._tickHandle) return;
    this._tickHandle = setInterval(() => this.tick(), 1000 / TICK_RATE);
  }

  stop() {
    if (!this._tickHandle) return;
    clearInterval(this._tickHandle);
    this._tickHandle = null;
  }

  addPlayer(id, name = "Player") {
    // time alternado para balancear
    const countA = [...this.players.values()].filter(p => p.team === "A").length;
    const countB = [...this.players.values()].filter(p => p.team === "B").length;
    const team = (countA <= countB) ? "A" : "B";

    const spawn = this.getSpawn(team);
    const p = {
      id,
      name,
      team,
      alive: true,
      hp: 100,

      pos: { x: spawn.x, y: 0, z: spawn.z },
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      pitch: 0,
      grounded: true,
      crouching: false,

      input: {
        fwd: 0, str: 0,
        run: false, crouch: false,
        jump: false,
        shoot: false,
        weapon: "rifle",
        reload: false,
        yaw: 0,
        pitch: 0
      },

      weaponState: {
        current: "rifle",
        rifle: { clip: WEAPONS.rifle.clipSize, reserve: WEAPONS.rifle.reserve, nextShotAt: 0, spread: WEAPONS.rifle.spreadBase },
        pistol:{ clip: WEAPONS.pistol.clipSize, reserve: WEAPONS.pistol.reserve, nextShotAt: 0, spread: WEAPONS.pistol.spreadBase }
      }
    };

    this.players.set(id, p);
    this.sendFullStateTo(id);
    this.broadcastState();
  }

  removePlayer(id) {
    this.players.delete(id);
    this.broadcastState();
  }

  onInput(id, input) {
    const p = this.players.get(id);
    if (!p) return;

    // Atualiza input (servidor confia só no que ele decide aplicar)
    p.input.fwd = clamp(input.fwd ?? 0, -1, 1);
    p.input.str = clamp(input.str ?? 0, -1, 1);
    p.input.run = !!input.run;
    p.input.crouch = !!input.crouch;
    p.input.jump = !!input.jump;
    p.input.shoot = !!input.shoot;
    p.input.weapon = (input.weapon === "pistol" || input.weapon === "rifle") ? input.weapon : p.input.weapon;
    p.input.reload = !!input.reload;

    // visão (autoridade parcial: usada para tiro; o servidor aplica clamp)
    p.input.yaw = Number.isFinite(input.yaw) ? input.yaw : p.input.yaw;
    p.input.pitch = Number.isFinite(input.pitch) ? clamp(input.pitch, -1.35, 1.35) : p.input.pitch;
  }

  getSpawn(team) {
    return team === "A" ? randChoice(this.arena.spawnsA) : randChoice(this.arena.spawnsB);
  }

  startNewRound() {
    this.round.number += 1;
    this.round.state = "live";
    this.round.timeLeft = ROUND_TIME;
    this.round.winner = null;

    // respawn e reset básico
    for (const p of this.players.values()) {
      const spawn = this.getSpawn(p.team);
      p.alive = true;
      p.hp = 100;
      p.pos = { x: spawn.x, y: 0, z: spawn.z };
      p.vel = { x: 0, y: 0, z: 0 };
      p.grounded = true;
      p.crouching = false;

      p.weaponState.current = "rifle";
      p.weaponState.rifle.clip = WEAPONS.rifle.clipSize;
      p.weaponState.rifle.reserve = WEAPONS.rifle.reserve;
      p.weaponState.rifle.spread = WEAPONS.rifle.spreadBase;
      p.weaponState.rifle.nextShotAt = 0;

      p.weaponState.pistol.clip = WEAPONS.pistol.clipSize;
      p.weaponState.pistol.reserve = WEAPONS.pistol.reserve;
      p.weaponState.pistol.spread = WEAPONS.pistol.spreadBase;
      p.weaponState.pistol.nextShotAt = 0;
    }

    this.broadcast({ t: "round", round: this.round });
    this.broadcastState();
  }

  endRound(winner) {
    this.round.state = "ended";
    this.round.winner = winner;
    this.round.timeLeft = 5; // pequena pausa antes do próximo
    this.broadcast({ t: "round_end", winner, round: this.round });
  }

  tick() {
    this.time += DT;

    // Round timer
    if (this.round.state === "live") {
      this.round.timeLeft -= DT;
      if (this.round.timeLeft <= 0) {
        // empate -> escolhe winner por vivos, se igual fica null
        const aliveA = this.countAlive("A");
        const aliveB = this.countAlive("B");
        let w = null;
        if (aliveA > aliveB) w = "A";
        else if (aliveB > aliveA) w = "B";
        this.endRound(w);
      }
    } else if (this.round.state === "ended") {
      this.round.timeLeft -= DT;
      if (this.round.timeLeft <= 0) this.startNewRound();
    } else {
      // inicial
      this.round.state = "live";
    }

    // Simulação players
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      this.stepPlayer(p, DT);
      this.stepWeapon(p);
    }

    // Checa fim do round por eliminação
    if (this.round.state === "live") {
      const a = this.countAlive("A");
      const b = this.countAlive("B");
      if (a === 0 && b > 0) this.endRound("B");
      else if (b === 0 && a > 0) this.endRound("A");
      else if (a === 0 && b === 0) this.endRound(null);
    }

    // Snapshot
    if (((this.time * TICK_RATE) | 0) % 2 === 0) this.broadcastState(); // ~15fps snapshot
  }

  countAlive(team) {
    let c = 0;
    for (const p of this.players.values()) if (p.team === team && p.alive) c++;
    return c;
  }

  stepPlayer(p, dt) {
    p.yaw = p.input.yaw;
    p.pitch = p.input.pitch;

    // crouch
    p.crouching = p.input.crouch;

    const speed = p.crouching ? MOVE.crouchSpeed : (p.input.run ? MOVE.runSpeed : MOVE.walkSpeed);

    // Direção relativa ao yaw
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);

    // Forward (W) deve andar para frente na direção do yaw
    // Strafe (A/D) deve ser perpendicular ao forward
    const wishX = (sin * (-p.input.fwd)) + (cos * p.input.str);
    const wishZ = (cos * (-p.input.fwd)) + (-sin * p.input.str);

    // normalize
    const len = Math.hypot(wishX, wishZ);
    const nx = len > 1e-6 ? (wishX / len) : 0;
    const nz = len > 1e-6 ? (wishZ / len) : 0;

    // aceleração (ground vs air)
    // ✅ Só acelera no chão. No ar: mantém e só desacelera (drag)
if (p.grounded) {
  const accel = 45;
  p.vel.x += nx * speed * accel * dt;
  p.vel.z += nz * speed * accel * dt;

  // fricção no chão
  p.vel.x -= p.vel.x * MOVE.friction * dt;
  p.vel.z -= p.vel.z * MOVE.friction * dt;
} else {
  // drag no ar (diminui velocidade atual)
  const airDrag = 0.5; // aumente se quiser cair mais rápido a velocidade
  p.vel.x -= p.vel.x * airDrag * dt;
  p.vel.z -= p.vel.z * airDrag * dt;
}

    // pulo
    if (p.input.jump && p.grounded) {
      p.vel.y = MOVE.jumpVel;
      p.grounded = false;
    }

    // gravidade
    p.vel.y -= MOVE.gravity * dt;

    // integrar
    p.pos.x += p.vel.x * dt;
    p.pos.y += p.vel.y * dt;
    p.pos.z += p.vel.z * dt;

    // chão
    if (p.pos.y < 0) {
      p.pos.y = 0;
      p.vel.y = 0;
      p.grounded = true;
    }

    // colisão com mundo (AABB aprox)
    const h = p.crouching ? PLAYER.crouchHeight : PLAYER.height;
    const half = { x: PLAYER.aabbHalf.x, y: h, z: PLAYER.aabbHalf.z };
    resolvePlayerVsWorld(p.pos, half, this.arena.boxes);
  }

  stepWeapon(p) {
    // troca arma
    if (p.input.weapon) p.weaponState.current = p.input.weapon;

    const wKey = p.weaponState.current;
    const wConf = WEAPONS[wKey];
    const ws = p.weaponState[wKey];

    // reload
    if (p.input.reload) {
      const need = wConf.clipSize - ws.clip;
      if (need > 0 && ws.reserve > 0) {
        const take = Math.min(need, ws.reserve);
        ws.reserve -= take;
        ws.clip += take;
      }
    }

    // controle de spread: se não está atirando, retorna ao base
    if (!p.input.shoot) {
      ws.spread = Math.max(wConf.spreadBase, ws.spread - wConf.spreadInc * 1.5);
      return;
    }

    // fire rate
    if (this.time < ws.nextShotAt) return;

    // sem bala
    if (ws.clip <= 0) return;

    // pistola: semi (o cliente vai mandar shoot enquanto apertado, mas aqui limitamos)
    // Para simplificar, mantemos rate geral (serve pro rifle também).
    ws.nextShotAt = this.time + (1 / wConf.fireRate);

    // consome munição
    ws.clip -= 1;

    // aumenta spread progressivo
    ws.spread = Math.min(wConf.spreadMax, ws.spread + wConf.spreadInc);

    // calcula origem/direção do tiro (olho do player)
    const eyeY = p.pos.y + (p.crouching ? 0.95 : 1.45);
    const origin = { x: p.pos.x, y: eyeY, z: p.pos.z };

    const yawShot = p.yaw + Math.PI; // ✅ inverte 180° só no tiro
const cp = Math.cos(p.pitch);

const dir0 = {
  x: Math.sin(yawShot) * cp,
  y: Math.sin(p.pitch),
  z: Math.cos(yawShot) * cp
};

    // aplica spread autoritativo
    const dir = applySpread(dir0, ws.spread);

    const maxDist = 120;
    const end = {
      x: origin.x + dir.x * maxDist,
      y: origin.y + dir.y * maxDist,
      z: origin.z + dir.z * maxDist
    };

    // Primeiro: ray vs mundo para achar impacto mais próximo
    let tWorld = null;
    for (const box of this.arena.boxes) {
      const t = segmentAABB(origin, end, box);
      if (t === null) continue;
      if (tWorld === null || t < tWorld) tWorld = t;
    }

    // Segundo: ray vs players (exceto self) e pega o mais próximo ANTES do mundo
    let best = null;
    for (const other of this.players.values()) {
      if (other.id === p.id) continue;
      if (!other.alive) continue;

      const t = segmentHitsPlayer(origin, end, other.pos, 0.45, other.crouching ? PLAYER.crouchHeight : PLAYER.height);
      if (t === null) continue;

      // se colide com mundo antes do player, ignora
      if (tWorld !== null && t > tWorld) continue;

      if (!best || t < best.t) best = { t, target: other };
    }

    // aplica dano
    if (best) {
      best.target.hp -= wConf.damage;
      if (best.target.hp <= 0) {
        best.target.hp = 0;
        best.target.alive = false;
      }

      this.broadcast({
        t: "hit",
        from: p.id,
        to: best.target.id,
        dmg: wConf.damage
      });
    }

    // avisa tiro (pra efeitos no cliente)
    this.broadcast({
      t: "shot",
      id: p.id,
      weapon: wKey
    });
  }

  snapshot() {
    const players = [];
    for (const p of this.players.values()) {
      players.push({
        id: p.id,
        name: p.name,
        team: p.team,
        alive: p.alive,
        hp: p.hp,
        pos: p.pos,
        yaw: p.yaw,
        pitch: p.pitch,
        crouch: p.crouching,
        weapon: p.weaponState.current,
        ammo: {
          clip: p.weaponState[p.weaponState.current].clip,
          reserve: p.weaponState[p.weaponState.current].reserve
        }
      });
    }

    return {
      t: "state",
      time: this.time,
      round: this.round,
      arena: {
        boxes: this.arena.boxes,
        spawnsA: this.arena.spawnsA,
        spawnsB: this.arena.spawnsB
      },
      players
    };
  }

  broadcastState() {
    this.broadcast(this.snapshot());
  }

  sendFullStateTo(id) {
    this.broadcast(this.snapshot(), id);
    this.broadcast({ t: "round", round: this.round }, id);
  }
}