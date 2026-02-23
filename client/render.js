import * as THREE from "https://unpkg.com/three@0.160.0/build/three.module.js";

export class Renderer {
  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    document.body.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0f14);

    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 250);

    this.clock = new THREE.Clock();

    const hemi = new THREE.HemisphereLight(0xbfd6ff, 0x16202c, 1.0);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xffffff, 0.65);
    dir.position.set(8, 18, 12);
    this.scene.add(dir);

    // chão
    const floorGeo = new THREE.PlaneGeometry(200, 200, 1, 1);
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x111a24, roughness: 1, metalness: 0 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    this.scene.add(floor);

    // minimapa de objetos (arena)
    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);

    // players
    this.playerMeshes = new Map(); // id -> group

    // arma “fake” (viewmodel procedural simples)
    this.viewModel = this.buildViewModel();
    this.camera.add(this.viewModel);
    this.scene.add(this.camera);

    addEventListener("resize", () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
    });
  }

  get canvas() { return this.renderer.domElement; }

  buildArena(boxes) {
    this.worldGroup.clear();

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x2a394a, roughness: 0.95, metalness: 0 });
    const boxMat  = new THREE.MeshStandardMaterial({ color: 0x203041, roughness: 0.9,  metalness: 0 });

    for (const b of boxes) {
      const sx = b.max.x - b.min.x;
      const sy = b.max.y - b.min.y;
      const sz = b.max.z - b.min.z;

      const geo = new THREE.BoxGeometry(sx, sy, sz);
      const isWallish = sy >= 3.5 && (sx > 20 || sz > 20);
      const mesh = new THREE.Mesh(geo, isWallish ? wallMat : boxMat);
      mesh.position.set((b.min.x + b.max.x) * 0.5, (b.min.y + b.max.y) * 0.5, (b.min.z + b.max.z) * 0.5);
      this.worldGroup.add(mesh);
    }
  }

  buildViewModel() {
    const g = new THREE.Group();
    g.position.set(0.25, -0.22, -0.55);

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.12, 0.55),
      new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.7, metalness: 0.1 })
    );
    body.position.set(0, 0, 0);

    const tip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 0.35, 10),
      new THREE.MeshStandardMaterial({ color: 0x404040, roughness: 0.5, metalness: 0.2 })
    );
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0, 0.02, -0.35);

    const grip = new THREE.Mesh(
      new THREE.BoxGeometry(0.10, 0.16, 0.14),
      new THREE.MeshStandardMaterial({ color: 0x1f1f1f, roughness: 0.9, metalness: 0 })
    );
    grip.position.set(-0.05, -0.12, 0.10);

    g.add(body, tip, grip);
    return g;
  }

  setViewWeapon(mode) {
    // muda um pouco a “silhueta” do viewmodel (pistola vs rifle)
    if (mode === "pistol") {
      this.viewModel.scale.set(0.85, 0.85, 0.75);
      this.viewModel.position.set(0.20, -0.22, -0.48);
    } else {
      this.viewModel.scale.set(1.0, 1.0, 1.0);
      this.viewModel.position.set(0.25, -0.22, -0.55);
    }
  }

  ensurePlayerMesh(p) {
    if (this.playerMeshes.has(p.id)) return;

    const g = new THREE.Group();

    const teamColor = (p.team === "A") ? 0x3aa0ff : 0xff4d4d;

    const mat = new THREE.MeshStandardMaterial({ color: teamColor, roughness: 0.85, metalness: 0.0 });

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.05, 6, 10), mat);
    body.position.y = 0.9;

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 10), mat);
    head.position.y = 1.75;

    g.add(body, head);

    this.scene.add(g);
    this.playerMeshes.set(p.id, g);
  }

  removeMissingPlayers(currentIds) {
    for (const [id, mesh] of this.playerMeshes.entries()) {
      if (currentIds.has(id)) continue;
      this.scene.remove(mesh);
      this.playerMeshes.delete(id);
    }
  }

  renderFrame({ localId, state, localLook, recoilKick = 0 }) {
    if (!state) return;

    // Atualiza camera (FPS)
    this.camera.position.set(0, 0, 0);

    // Posição camera do player local vem do state (servidor)
    const me = state.players.find(x => x.id === localId);
    if (me) {
      const eyeY = me.pos.y + (me.crouch ? 0.95 : 1.45);
      this.camera.position.set(me.pos.x, eyeY, me.pos.z);

      this.camera.rotation.order = "YXZ";
      this.camera.rotation.y = localLook.yaw;
      this.camera.rotation.x = localLook.pitch + recoilKick;

      this.setViewWeapon(me.weapon);
    }

    // Arena
    if (state.arena?.boxes && this.worldGroup.children.length === 0) {
      this.buildArena(state.arena.boxes);
    }

    // Players remotos
    const ids = new Set(state.players.map(p => p.id));
    for (const p of state.players) {
      if (p.id === localId) continue;

      this.ensurePlayerMesh(p);
      const mesh = this.playerMeshes.get(p.id);

      mesh.visible = p.alive;
      if (!p.alive) continue;

      mesh.position.set(p.pos.x, p.pos.y, p.pos.z);
      mesh.rotation.y = p.yaw;

      // ajuste visual crouch
      mesh.scale.y = p.crouch ? 0.82 : 1.0;
    }
    this.removeMissingPlayers(ids);

    this.renderer.render(this.scene, this.camera);
  }
}