export class HUD {
  constructor() {
    this.el = {
      overlay: document.getElementById("overlay"),
      status: document.getElementById("status"),
      play: document.getElementById("play"),
      name: document.getElementById("name"),
      hp: document.getElementById("hp"),
      alive: document.getElementById("alive"),
      ammo: document.getElementById("ammo"),
      weapon: document.getElementById("weapon"),
      timer: document.getElementById("timer"),
      roundInfo: document.getElementById("roundInfo"),
      teamInfo: document.getElementById("teamInfo"),
    };
  }

  setOverlayVisible(v) {
    this.el.overlay.style.display = v ? "grid" : "none";
  }

  setStatus(text) {
    this.el.status.textContent = text || "";
  }

  formatTime(seconds) {
    const s = Math.max(0, seconds | 0);
    const mm = String((s / 60) | 0).padStart(2, "0");
    const ss = String(s % 60).padStart(2, "0");
    return `${mm}:${ss}`;
  }

  updateFromState(state, localId) {
    if (!state) return;
    const me = state.players.find(p => p.id === localId);
    if (!me) return;

    this.el.hp.textContent = `HP: ${me.hp}`;
    this.el.alive.textContent = `Status: ${me.alive ? "vivo" : "eliminado"}`;
    this.el.weapon.textContent = `Arma: ${me.weapon}`;
    this.el.ammo.textContent = `Munição: ${me.ammo.clip} | ${me.ammo.reserve}`;

    this.el.roundInfo.textContent = `Round: ${state.round?.number ?? "-"}`;
    this.el.timer.textContent = `Tempo: ${this.formatTime(state.round?.timeLeft ?? 0)}`;
    this.el.teamInfo.textContent = `Time: ${me.team}`;
  }
}