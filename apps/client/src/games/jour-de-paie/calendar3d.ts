import * as THREE from "three";
import { DAYS, WEEKDAYS, type Day, type JView } from "@tripot/shared";
import { sfx } from "../../sound.js";
import { BILL_GEO, DIE, billMaterial, dieFace, ease, makePawn, simulateDie } from "../common/three-kit.js";

/*
 * Calendrier 3D de Jour de paie : une grande feuille de calendrier posée sur la table, le pion
 * de chaque joueur qui saute de jour en jour, un dé qui roule devant le calendrier, la pile de
 * courrier et le bocal de la cagnotte. Purement visuel : l'état vient du serveur.
 */

const CW = 2048;
const CH = 1400;
const BW = 12; // largeur du calendrier (monde)
const BH = (BW * CH) / CW;
const TOP = 0.12;
const HEAD = 240; // bandeau titre + jours de la semaine (px de texture)
const CELL = CW / 8;
const ROWH = (CH - HEAD) / 5;

const KIND_COLOR: Record<string, number> = {
  start: 0x69407b,
  courrier: 0xb999c7,
  affaire: 0xe8b04a,
  acheteur: 0xd99a42,
  malus: 0xe0607e,
  bonus: 0x8c9cff,
  mini: 0xc2417a,
  paie: 0xd96542,
};

interface Tween {
  t: number;
  dur: number;
  step: (k: number) => void;
  done: () => void;
}

/** Rectangle (px de texture) d'un jour du calendrier ; le 0 est la case « Début du mois ». */
export function dayRect(d: number): { x: number; y: number; w: number; h: number } {
  if (d === 0) return { x: 0, y: HEAD, w: CELL, h: ROWH };
  const col = ((d - 1) % 7) + 1;
  const row = Math.floor((d - 1) / 7);
  return { x: col * CELL, y: HEAD + row * ROWH, w: CELL, h: ROWH };
}

const toWorld = (x: number, y: number) => new THREE.Vector3((x / CW - 0.5) * BW, TOP, (y / CH - 0.5) * BH);
const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

export class Calendar3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
  private readonly canvas = document.createElement("canvas");
  private readonly texture: THREE.CanvasTexture;
  private readonly sheet: THREE.Mesh;
  private readonly tokens = new Map<string, THREE.Group>();
  private readonly tokenPos = new Map<string, number>();
  private readonly moving = new Set<string>();
  private readonly die: { group: THREE.Group; mesh: THREE.Mesh };
  private readonly jarCoins: THREE.Mesh;
  private readonly mailPile = new THREE.Group();
  private readonly fx = new THREE.Group();
  private readonly raycaster = new THREE.Raycaster();
  private readonly ro: ResizeObserver;
  private tweens: Tween[] = [];
  private view: JView | null = null;
  private dirty = true;
  private hover = -1;
  private shaking = false;
  private shakeT = 0;
  private last = performance.now();
  private focus = new THREE.Vector3(0, 0, 0.8);
  private target = new THREE.Vector3(0, 0, 0.8);
  speed = 1;
  onDayClick: (d: number) => void = () => {};
  onDayHover: (d: number | null, x: number, y: number) => void = () => {};

  private constructor(private readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: location.search.includes("fast") });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x18131f);

    this.scene.add(new THREE.HemisphereLight(0xfff1e0, 0x2a2132, 0.95));
    const sun = new THREE.DirectionalLight(0xffe9cc, 2.1);
    sun.position.set(-7, 14, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10 });
    sun.shadow.bias = -0.0004;
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0xb999c7, 0.5);
    rim.position.set(9, 6, -10);
    this.scene.add(rim);

    const table = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ color: 0x241b2d, roughness: 0.92 }));
    table.rotation.x = -Math.PI / 2;
    table.receiveShadow = true;
    this.scene.add(table);

    // La feuille de calendrier, légèrement épaisse, avec une reliure à spirale en haut.
    this.canvas.width = CW;
    this.canvas.height = CH;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const side = new THREE.MeshStandardMaterial({ color: 0xd9cbb3, roughness: 0.9 });
    this.sheet = new THREE.Mesh(new THREE.BoxGeometry(BW, TOP, BH), [side, side, new THREE.MeshStandardMaterial({ map: this.texture, roughness: 0.82 }), side, side, side]);
    this.sheet.position.y = TOP / 2;
    this.sheet.receiveShadow = true;
    this.sheet.castShadow = true;
    this.scene.add(this.sheet);
    const ringMat = new THREE.MeshStandardMaterial({ color: 0xaaa1ae, metalness: 0.7, roughness: 0.3 });
    for (let k = 0; k < 16; k++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.03, 8, 20), ringMat);
      ring.position.set(-BW / 2 + 0.5 + k * ((BW - 1) / 15), TOP + 0.02, -BH / 2);
      ring.castShadow = true;
      this.scene.add(ring);
    }

    // Pile de courrier (à gauche) et bocal de la cagnotte (à droite).
    const env = new THREE.MeshStandardMaterial({ color: 0xf2e6d8, roughness: 0.9 });
    for (let k = 0; k < 7; k++) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.03, 0.7), env);
      e.position.set(0, 0.015 + k * 0.035, 0);
      e.rotation.y = (k % 3) * 0.12 - 0.1;
      e.castShadow = true;
      this.mailPile.add(e);
    }
    this.mailPile.position.set(-BW / 2 - 1.3, 0, 0.5);
    this.scene.add(this.mailPile);
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.5, 1.2, 32, 1, true), new THREE.MeshStandardMaterial({ color: 0xded6e0, transparent: true, opacity: 0.28, roughness: 0.1, side: THREE.DoubleSide }));
    jar.position.set(BW / 2 + 1.3, 0.6, 0.5);
    this.scene.add(jar);
    this.jarCoins = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 1, 24), new THREE.MeshStandardMaterial({ color: 0xe8b04a, metalness: 0.6, roughness: 0.35 }));
    this.jarCoins.position.set(BW / 2 + 1.3, 0, 0.5);
    this.jarCoins.scale.y = 0.01;
    this.scene.add(this.jarCoins);
    this.scene.add(this.fx);

    const faces = [2, 5, 1, 6, 3, 4].map((v) => new THREE.MeshStandardMaterial({ map: dieFace(v), roughness: 0.35 }));
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(DIE, DIE, DIE), faces);
    mesh.castShadow = true;
    const group = new THREE.Group();
    group.add(mesh);
    group.position.set(0, DIE / 2, BH / 2 + 1.2);
    this.scene.add(group);
    this.die = { group, mesh };

    const el = this.renderer.domElement;
    el.addEventListener("pointermove", (e) => this.pointer(e, false));
    el.addEventListener("click", (e) => this.pointer(e, true));
    el.addEventListener("pointerleave", () => this.setHover(-1, 0, 0));
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.renderer.setAnimationLoop(this.frame);
  }

  static async create(host: HTMLElement): Promise<Calendar3D> {
    return new Calendar3D(host);
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // --- Texture --------------------------------------------------------------------

  private drawTexture(): void {
    const g = this.canvas.getContext("2d")!;
    g.fillStyle = "#f4ead8";
    g.fillRect(0, 0, CW, CH);
    const v = this.view;
    const months = v?.settings.months ?? 1;
    const me = v?.players[0];
    g.fillStyle = "#69407b";
    g.fillRect(0, 0, CW, 150);
    g.fillStyle = "#f5f1f4";
    g.textBaseline = "middle";
    g.font = "800 92px 'Bricolage Grotesque Variable', sans-serif";
    g.fillText("Jour de paie", 40, 78);
    g.textAlign = "right";
    g.font = "600 54px 'DM Sans Variable', sans-serif";
    g.fillText(`Partie en ${months} mois${me ? "" : ""}`, CW - 40, 78);
    g.textAlign = "center";
    g.fillStyle = "#2a1f33";
    g.font = "700 40px 'DM Sans Variable', sans-serif";
    WEEKDAYS.forEach((w, k) => {
      g.fillStyle = k === 6 ? "#d96542" : "#2a1f33";
      g.fillText(w, (k + 1.5) * CELL, 195);
    });
    for (const day of DAYS) this.drawDay(g, day);
    // Colonne de gauche : légende.
    const legend: [string, number][] = [
      ["Courrier", KIND_COLOR.courrier!],
      ["Affaire", KIND_COLOR.affaire!],
      ["Acheteur", KIND_COLOR.acheteur!],
      ["Malus", KIND_COLOR.malus!],
      ["Bonus", KIND_COLOR.bonus!],
      ["Mini-jeu", KIND_COLOR.mini!],
      ["Spécial", 0xd96542],
    ];
    g.textAlign = "left";
    g.font = "600 30px 'DM Sans Variable', sans-serif";
    legend.forEach(([label, color], k) => {
      const y = HEAD + ROWH + 40 + k * 58;
      g.fillStyle = hex(color);
      g.fillRect(24, y - 16, 34, 32);
      g.fillStyle = "#2a1f33";
      g.fillText(label, 72, y);
    });
    // Cases libres en bas à droite : la cagnotte et les pioches.
    const free = { x: 4 * CELL, y: HEAD + 4 * ROWH, w: 4 * CELL, h: ROWH };
    g.textAlign = "center";
    g.fillStyle = "#69407b";
    g.font = "800 58px 'Bricolage Grotesque Variable', sans-serif";
    g.fillText(`Cagnotte : ${(v?.pot ?? 0).toLocaleString("fr-FR")} ¤`, free.x + free.w / 2, free.y + free.h * 0.38);
    g.fillStyle = "#6e5a4c";
    g.font = "600 30px 'DM Sans Variable', sans-serif";
    g.fillText("Le 31 : salaire, factures et intérêts. Puis mois suivant.", free.x + free.w / 2, free.y + free.h * 0.7);
    this.texture.needsUpdate = true;
    this.dirty = false;
    this.drawnPot = v?.pot ?? 0;
  }

  private drawnPot = -1;

  private drawDay(g: CanvasRenderingContext2D, day: Day): void {
    const r = dayRect(day.d);
    const sunday = day.d > 0 && (day.d - 1) % 7 === 6;
    g.fillStyle = day.d === this.hover ? "#fffaf0" : day.d === 0 ? "#efe2cc" : "#f8f0e2";
    g.fillRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6);
    g.strokeStyle = "#b79c78";
    g.lineWidth = 3;
    g.strokeRect(r.x + 1.5, r.y + 1.5, r.w - 3, r.h - 3);
    const color = KIND_COLOR[day.kind] ?? 0xd96542;
    g.fillStyle = hex(color);
    g.fillRect(r.x + 6, r.y + r.h - 30, r.w - 12, 24);
    g.textAlign = "left";
    g.textBaseline = "top";
    g.fillStyle = sunday ? "#d96542" : "#2a1f33";
    g.font = "800 64px 'Bricolage Grotesque Variable', sans-serif";
    if (day.d > 0) g.fillText(String(day.d), r.x + 16, r.y + 12);
    g.fillStyle = "#2a1f33";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `${day.kind === "paie" || day.d === 0 ? 800 : 600} 30px 'DM Sans Variable', sans-serif`;
    const words = day.name.split(" ");
    const lines: string[] = [];
    let cur = "";
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w;
      if (g.measureText(t).width > r.w - 24 && cur) {
        lines.push(cur);
        cur = w;
      } else cur = t;
    }
    lines.push(cur);
    lines.slice(0, 3).forEach((l, k) => g.fillText(l, r.x + r.w / 2, r.y + r.h * 0.6 + (k - (lines.length - 1) / 2) * 34, r.w - 16));
  }

  // --- État ------------------------------------------------------------------------------

  sync(view: JView): void {
    const first = !this.view;
    this.view = view;
    if (first) this.dirty = true;
    for (const p of view.players) {
      let t = this.tokens.get(p.id);
      if (!t) {
        t = makePawn(p.color);
        this.scene.add(t);
        this.tokens.set(p.id, t);
      }
      t.visible = !p.left;
      if (!this.moving.has(p.id)) this.tokenPos.set(p.id, p.pos);
    }
    this.restack();
    if (view.pot !== this.drawnPot) this.dirty = true;
    const h = Math.min(1.1, view.pot / 400);
    this.jarCoins.scale.y = Math.max(0.01, h);
    this.jarCoins.position.y = h / 2;
  }

  tokenDay(pid: string): number | null {
    return this.tokenPos.get(pid) ?? null;
  }

  private spot(pid: string, d: number): THREE.Vector3 {
    const r = dayRect(d);
    const c = toWorld(r.x + r.w / 2, r.y + r.h * 0.55);
    const here = [...this.tokenPos.entries()].filter(([id, p]) => p === d && this.tokens.get(id)?.visible).map(([id]) => id);
    const k = Math.max(0, here.indexOf(pid));
    if (here.length > 1) {
      const a = (k / here.length) * Math.PI * 2;
      c.x += Math.cos(a) * 0.32;
      c.z += Math.sin(a) * 0.26;
    }
    return c;
  }

  private restack(): void {
    for (const [id, d] of this.tokenPos) {
      const t = this.tokens.get(id);
      if (t && !this.moving.has(id)) t.position.copy(this.spot(id, d));
    }
  }

  // --- Animations ---------------------------------------------------------------------------

  private tween(ms: number, step: (k: number) => void): Promise<void> {
    if (this.speed >= 50) {
      step(1);
      return Promise.resolve();
    }
    return new Promise((done) => this.tweens.push({ t: 0, dur: Math.max(1, ms / this.speed), step, done }));
  }

  wait(ms: number): Promise<void> {
    return this.tween(ms, () => {});
  }

  /** Le pion saute de jour en jour (ou glisse au début du mois). */
  async moveToken(pid: string, from: number, to: number): Promise<void> {
    const tok = this.tokens.get(pid);
    if (!tok) return;
    this.moving.add(pid);
    if (to === 0 && from > 0 && from >= 28) {
      const a = tok.position.clone();
      const b = this.spot(pid, 0);
      await this.tween(1400, (k) => {
        tok.position.lerpVectors(a, b, ease.inOut(k));
        tok.position.y = TOP + Math.sin(k * Math.PI) * 2.4;
        tok.rotation.y = k * Math.PI * 2;
      });
      tok.rotation.y = 0;
    } else {
      const dir = Math.sign(to - from);
      for (let d = from; d !== to; d += dir) {
        const a = tok.position.clone();
        const b = this.spot(pid, d + dir);
        this.target = new THREE.Vector3(b.x * 0.4, 0, b.z * 0.4 + 0.8);
        await this.tween(340, (q) => {
          tok.position.lerpVectors(a, b, ease.inOutSine(q));
          tok.position.y = TOP + Math.sin(q * Math.PI) * 0.5;
          const s = Math.sin(q * Math.PI);
          tok.scale.set(1.15 * (1 - s * 0.06), 1.15 * (1 + s * 0.1), 1.15 * (1 - s * 0.06));
        });
        sfx.step();
      }
      tok.scale.setScalar(1.15);
    }
    this.tokenPos.set(pid, to);
    this.moving.delete(pid);
    this.restack();
    this.target = new THREE.Vector3(0, 0, 0.8);
  }

  startShake(): void {
    if (this.shaking) return;
    this.shaking = true;
    this.shakeT = 0;
    sfx.dice();
  }

  /** Lancer physique sur la table, devant le calendrier, qui s'arrête sur la valeur du serveur. */
  async showDie(value: number): Promise<void> {
    this.shaking = false;
    sfx.dice();
    const run = simulateDie(0, value, {
      top: 0,
      bound: 1.6,
      center: { x: 0, z: BH / 2 + 0.9 },
      start: new THREE.Vector3(3, 1.6, BH / 2 + 2.4),
      vel: new THREE.Vector3(-3.2, 1.2, -2.6),
    });
    this.die.mesh.quaternion.copy(run.fix);
    const n = run.frames.length;
    await this.tween((n / 120) * 1000 * 1.25, (q) => {
      const f = run.frames[Math.min(n - 1, Math.floor(q * (n - 1)))]!;
      this.die.group.position.copy(f.p);
      this.die.group.quaternion.copy(f.q);
    });
    await this.wait(300);
  }

  /** Billets qui volent d'un pion à l'autre (null = banque, ou le bocal si `pot`). */
  async bills(from: string | null, to: string | null, amount: number, pot = false): Promise<void> {
    const bank = new THREE.Vector3(0, TOP, BH / 2 + 1);
    const jar = new THREE.Vector3(BW / 2 + 1.3, 1.2, 0.5);
    const at = (id: string | null, isPot: boolean) => (id ? (this.tokens.get(id)?.position.clone() ?? bank) : isPot ? jar : bank);
    const a = at(from, false);
    const b = at(to, pot && !to);
    const n = Math.min(6, 1 + Math.floor(amount / 150));
    const notes = Array.from({ length: n }, () => {
      const m = new THREE.Mesh(BILL_GEO, billMaterial("¤"));
      m.castShadow = true;
      this.fx.add(m);
      return m;
    });
    await this.tween(1150 + n * 90, (t) => {
      notes.forEach((m, k) => {
        const tt = Math.min(1, Math.max(0, t * 1.35 - k * 0.07));
        m.position.lerpVectors(a, b, ease.inOut(tt));
        m.position.y = TOP + 0.1 + Math.sin(tt * Math.PI) * 1.8;
        m.rotation.set(-Math.PI / 2 + Math.sin(tt * 9 + k) * 0.5, tt * 3 + k, Math.cos(tt * 7 + k) * 0.4);
        m.visible = tt > 0 && tt < 1;
      });
    });
    notes.forEach((m) => this.fx.remove(m));
  }

  /** Une enveloppe quitte la pile et vole jusqu'au joueur. */
  async letter(pid: string): Promise<void> {
    const tok = this.tokens.get(pid);
    if (!tok) return;
    const env = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.03, 0.7), new THREE.MeshStandardMaterial({ color: 0xf2e6d8 }));
    env.castShadow = true;
    this.fx.add(env);
    const a = this.mailPile.position.clone().setY(0.3);
    const b = tok.position.clone().setY(0.9);
    await this.tween(900, (t) => {
      env.position.lerpVectors(a, b, ease.inOut(t));
      env.position.y += Math.sin(t * Math.PI) * 1.6;
      env.rotation.set(Math.sin(t * 6) * 0.3, t * 4, 0);
      env.scale.setScalar(1 - t * 0.5);
    });
    this.fx.remove(env);
    env.geometry.dispose();
  }

  async pulseDay(d: number, color = 0xd96542): Promise<void> {
    const r = dayRect(d);
    const c = toWorld(r.x + r.w / 2, r.y + r.h / 2);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry((r.w / CW) * BW, (r.h / CH) * BH), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false }));
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(c.x, TOP + 0.01, c.z);
    this.fx.add(plane);
    await this.tween(900, (t) => ((plane.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - ease.out(t))));
    this.fx.remove(plane);
    plane.geometry.dispose();
  }

  // --- Survol -------------------------------------------------------------------------

  private pointer(e: MouseEvent, click: boolean): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), this.camera);
    const hit = this.raycaster.intersectObject(this.sheet)[0];
    let day = -1;
    if (hit?.uv && hit.point.y >= TOP - 0.01) {
      const x = hit.uv.x * CW;
      const y = (1 - hit.uv.y) * CH;
      day = DAYS.findIndex((d) => {
        const r = dayRect(d.d);
        return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
      });
    }
    if (click) {
      if (day >= 0) this.onDayClick(day);
      return;
    }
    this.setHover(day, e.clientX, e.clientY);
  }

  private setHover(day: number, x: number, y: number): void {
    this.renderer.domElement.style.cursor = day >= 0 ? "pointer" : "default";
    if (day !== this.hover) {
      this.hover = day;
      this.dirty = true;
    }
    this.onDayHover(day >= 0 ? day : null, x, y);
  }

  private readonly frame = (): void => {
    const now = performance.now();
    // Mode test : on rend peu d'images pour ménager le rendu logiciel.
    if (this.speed >= 50 && now - this.last < 500) return;
    const dt = Math.min(100, now - this.last);
    this.last = now;
    if (this.dirty) this.drawTexture();
    const list = this.tweens;
    this.tweens = [];
    const keep: Tween[] = [];
    for (const tw of list) {
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur);
      tw.step(k);
      if (k >= 1) tw.done();
      else keep.push(tw);
    }
    this.tweens.push(...keep);
    if (this.shaking) {
      this.shakeT += dt / 1000;
      this.die.group.position.set(Math.sin(this.shakeT * 31) * 0.08, 1 + Math.abs(Math.sin(this.shakeT * 17)) * 0.2, BH / 2 + 0.9);
      this.die.group.rotation.set(this.shakeT * 9, this.shakeT * 7, this.shakeT * 11);
    }
    this.focus.lerp(this.target, 1 - Math.pow(0.05, dt / 1000));
    const fit = 19 / Math.min(1, this.camera.aspect / 1.45);
    const breathe = Math.sin(now / 4000) * 0.1;
    this.camera.position.set(this.focus.x + breathe, fit * 0.86, this.focus.z + fit * 0.52);
    this.camera.lookAt(this.focus.x, 0, this.focus.z - 0.1);
    this.renderer.render(this.scene, this.camera);
  };

  destroy(): void {
    this.renderer.setAnimationLoop(null);
    this.ro.disconnect();
    this.scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.texture.dispose();
    this.renderer.dispose();
    this.host.replaceChildren();
  }
}
