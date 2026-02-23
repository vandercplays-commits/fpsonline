export class Input {
  constructor(canvasEl) {
    this.canvasEl = canvasEl;

    this.keys = new Set();
    this.mouse = { dx: 0, dy: 0 };
    this.shoot = false;

    this.weapon = "rifle";
    this.reload = false;

    this.yaw = 0;
    this.pitch = 0;

    this._locked = false;

    window.addEventListener("keydown", (e) => {
      if (["KeyW","KeyA","KeyS","KeyD","ShiftLeft","ShiftRight","ControlLeft","ControlRight","Space","KeyR","Digit1","Digit2"].includes(e.code)) {
        e.preventDefault();
      }
      this.keys.add(e.code);

      if (e.code === "Digit1") this.weapon = "pistol";
      if (e.code === "Digit2") this.weapon = "rifle";
      if (e.code === "KeyR") this.reload = true;
    });

    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener("mousedown", (e) => {
      if (e.button === 0) this.shoot = true;
    });

    window.addEventListener("mouseup", (e) => {
      if (e.button === 0) this.shoot = false;
    });

    // Pointer lock
    document.addEventListener("pointerlockchange", () => {
      this._locked = (document.pointerLockElement === this.canvasEl);
    });

    window.addEventListener("mousemove", (e) => {
      if (!this._locked) return;
      this.mouse.dx += e.movementX || 0;
      this.mouse.dy += e.movementY || 0;
    });
  }

  lockPointer() {
    this.canvasEl.requestPointerLock?.();
  }

  updateLook(sens = 0.0022) {
    const dx = this.mouse.dx;
    const dy = this.mouse.dy;
    this.mouse.dx = 0;
    this.mouse.dy = 0;

    this.yaw -= dx * sens;
    this.pitch -= dy * sens;

    const minP = -1.35, maxP = 1.35;
    if (this.pitch < minP) this.pitch = minP;
    if (this.pitch > maxP) this.pitch = maxP;
  }

  read() {
    const fwd = (this.keys.has("KeyW") ? 1 : 0) + (this.keys.has("KeyS") ? -1 : 0);
    const str = (this.keys.has("KeyD") ? 1 : 0) + (this.keys.has("KeyA") ? -1 : 0);

    const run = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");
    const crouch = this.keys.has("ControlLeft") || this.keys.has("ControlRight");
    const jump = this.keys.has("Space");

    const out = {
      fwd, str, run, crouch, jump,
      shoot: this.shoot,
      weapon: this.weapon,
      reload: this.reload,
      yaw: this.yaw,
      pitch: this.pitch
    };

    // reload é “one-shot”
    this.reload = false;
    return out;
  }
}