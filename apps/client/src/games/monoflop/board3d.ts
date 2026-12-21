import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { maxLevel, theme, type BoardTheme, type CView, type Tile } from "@tripot/shared";
import { sfx } from "../../sound.js";

/*
 * Plateau MonoFlop en 3D (Three.js). Purement visuel : l'état vient du serveur.
 *  - Plateau en carton : boîte dont le dessus est une texture dessinée dans un canvas
 *    (noms, prix, bandeaux de quartier, propriétaires, hypothèques).
 *  - Pions tournés (LatheGeometry), maisons et hôtels en volume, billets qui volent.
 *  - Dés physiques : on simule un vrai lancer (gravité, rebonds, frottements, rotation), puis
 *    on oriente la face voulue pour que le dé s'arrête sur la valeur tirée par le serveur.
 *  - Toutes les animations passent par des courbes d'easing et un facteur de vitesse réglable.
 */

const C = 2048; // résolution de la texture du plateau
const W = 12; // côté du plateau en unités monde
const TOP = 0.3; // hauteur du dessus du plateau
const CORNER = 0.135;
const DIE = 0.46;

type V2 = { x: number; y: number };
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  side: number;
}

const ease = {
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  out: (t: number) => 1 - (1 - t) ** 3,
  outBack: (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2,
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
};

interface Tween {
  t: number;
  dur: number;
  step: (k: number) => void;
  done: () => void;
}

function computeRects(S: number): Rect[] {
  const c = S * CORNER;
  const w = (S - 2 * c) / 9;
  const r: Rect[] = [];
  for (let i = 0; i < 40; i++) {
    const side = Math.floor(i / 10);
    const k = i % 10;
    if (k === 0) {
      const corners = [
        { x: S - c, y: S - c },
        { x: 0, y: S - c },
        { x: 0, y: 0 },
        { x: S - c, y: 0 },
      ];
      r.push({ ...corners[side]!, w: c, h: c, side: -1 });
    } else if (side === 0) r.push({ x: S - c - k * w, y: S - c, w, h: c, side });
    else if (side === 1) r.push({ x: 0, y: S - c - k * w, w: c, h: w, side });
    else if (side === 2) r.push({ x: c + (k - 1) * w, y: 0, w, h: c, side });
    else r.push({ x: S - c, y: c + (k - 1) * w, w: c, h: w, side });
  }
  return r;
}

const RECTS = computeRects(C);
const toWorld = (p: V2) => new THREE.Vector3((p.x / C - 0.5) * W, TOP, (p.y / C - 0.5) * W);
const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

/** Normales locales des faces d'un dé (valeurs opposées qui font 7). */
const FACE_NORMALS: Record<number, THREE.Vector3> = {
  1: new THREE.Vector3(0, 1, 0),
  6: new THREE.Vector3(0, -1, 0),
  2: new THREE.Vector3(1, 0, 0),
  5: new THREE.Vector3(-1, 0, 0),
  3: new THREE.Vector3(0, 0, 1),
  4: new THREE.Vector3(0, 0, -1),
};

export class Board3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  private readonly canvas = document.createElement("canvas");
  private readonly texture: THREE.CanvasTexture;
  private readonly tokens = new Map<string, THREE.Group>();
  private readonly tokenPos = new Map<string, number>();
  private readonly moving = new Set<string>();
  private readonly buildings: THREE.Group[] = [];
  private readonly dice: { group: THREE.Group; mesh: THREE.Mesh }[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly boardMesh: THREE.Mesh;
  private readonly fx = new THREE.Group();
  private tweens: Tween[] = [];
  private view: CView | null = null;
  private th: BoardTheme = theme(undefined);
  private owners: { color: number | null; mortgaged: boolean }[] = Array.from({ length: 40 }, () => ({ color: null, mortgaged: false }));
  private dirtyTexture = true;
  private shaking = false;
  private shakeT = 0;
  private camTarget = new THREE.Vector3(0, 0, 0.6);
  private camFocus = new THREE.Vector3(0, 0, 0.6);
  private zoom = 1;
  private last = performance.now();
  private hover = -1;
  private readonly ro: ResizeObserver;
  /** Facteur de vitesse : >1 plus rapide. ≥ 50 : mode test, animations instantanées. */
  speed = 1;
  onTileClick: (i: number) => void = () => {};
  onTileHover: (i: number | null, x: number, y: number) => void = () => {};

  private constructor(private readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x18131f);

    // Lumières : ciel chaud + soleil de fin d'après-midi + contre-jour prune.
    this.scene.add(new THREE.HemisphereLight(0xfff1e0, 0x2a2132, 0.9));
    const sun = new THREE.DirectionalLight(0xffe9cc, 2.2);
    sun.position.set(-6, 14, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -9;
    sun.shadow.camera.right = 9;
    sun.shadow.camera.top = 9;
    sun.shadow.camera.bottom = -9;
    sun.shadow.bias = -0.0004;
    sun.shadow.radius = 4;
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0xb999c7, 0.6);
    rim.position.set(8, 6, -10);
    this.scene.add(rim);

    // Table.
    const table = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ color: 0x241b2d, roughness: 0.92 }));
    table.rotation.x = -Math.PI / 2;
    table.receiveShadow = true;
    this.scene.add(table);

    // Plateau : boîte en carton, dessus texturé.
    this.canvas.width = this.canvas.height = C;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const side = new THREE.MeshStandardMaterial({ color: 0xa98d68, roughness: 0.85 });
    const top = new THREE.MeshStandardMaterial({ map: this.texture, roughness: 0.78 });
    this.boardMesh = new THREE.Mesh(new THREE.BoxGeometry(W, TOP, W), [side, side, top, side, side, side]);
    this.boardMesh.position.y = TOP / 2;
    this.boardMesh.receiveShadow = true;
    this.boardMesh.castShadow = true;
    this.scene.add(this.boardMesh);
    this.scene.add(this.fx);

    for (let k = 0; k < 2; k++) this.dice.push(this.makeDie(k));
    this.resetDice();

    const el = this.renderer.domElement;
    el.addEventListener("pointermove", (e) => this.pointer(e, false));
    el.addEventListener("click", (e) => this.pointer(e, true));
    el.addEventListener("pointerleave", () => this.setHover(-1, 0, 0));
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.zoom = Math.max(0.65, Math.min(1.35, this.zoom + Math.sign(e.deltaY) * 0.06));
    }, { passive: false });
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.renderer.setAnimationLoop(this.frame);
  }

  static async create(host: HTMLElement): Promise<Board3D> {
    return new Board3D(host);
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

  // --- Texture du plateau ----------------------------------------------------------

  private drawTexture(): void {
    const g = this.canvas.getContext("2d")!;
    const P = this.th.palette;
    g.fillStyle = hex(P.board);
    g.fillRect(0, 0, C, C);
    // Cœur du plateau : lignes d'impression + titre.
    g.strokeStyle = "rgba(120,100,80,0.10)";
    g.lineWidth = 2;
    for (let y = C * CORNER + 24; y < C * (1 - CORNER); y += 28) {
      g.beginPath();
      g.moveTo(C * CORNER + 10, y);
      g.lineTo(C * (1 - CORNER) - 10, y);
      g.stroke();
    }
    g.save();
    g.translate(C / 2, C / 2);
    g.rotate(-Math.PI / 4);
    g.textAlign = "center";
    g.fillStyle = hex(P.accent);
    g.font = "800 210px 'Bricolage Grotesque Variable', sans-serif";
    g.fillText("MonoFlop", 0, -10);
    g.fillStyle = "#d96542";
    g.fillRect(-470, 30, 940, 16);
    g.fillStyle = hex(P.ink);
    g.font = "600 64px 'DM Sans Variable', sans-serif";
    g.fillText(this.th.name, 0, 130);
    g.restore();

    this.th.tiles.forEach((t, i) => this.drawTile(g, t, RECTS[i]!, i));
    this.texture.needsUpdate = true;
    this.dirtyTexture = false;
  }

  private drawTile(g: CanvasRenderingContext2D, t: Tile, r: Rect, i: number): void {
    const P = this.th.palette;
    const corner = r.side === -1;
    g.fillStyle = hex(i === this.hover ? 0xfffaf0 : corner ? 0xefe2cc : P.tile);
    g.fillRect(r.x, r.y, r.w, r.h);
    g.strokeStyle = hex(P.edge);
    g.lineWidth = 3;
    g.strokeRect(r.x + 1.5, r.y + 1.5, r.w - 3, r.h - 3);
    // Repère local : le bas du texte pointe vers l'extérieur du plateau.
    g.save();
    g.translate(r.x + r.w / 2, r.y + r.h / 2);
    const rot = r.side === -1 ? [0, Math.PI / 4, Math.PI / 2, -Math.PI / 4][Math.floor(i / 10)]! : [0, Math.PI / 2, Math.PI, -Math.PI / 2][r.side]!;
    g.rotate(rot);
    const w = r.side === 1 || r.side === 3 ? r.h : r.w;
    const h = r.side === 1 || r.side === 3 ? r.w : r.h;
    if (t.group !== undefined) {
      g.fillStyle = hex(this.th.quartiers[t.group]!.color);
      g.fillRect(-w / 2 + 4, -h / 2 + 4, w - 8, h * 0.2);
    }
    g.fillStyle = hex(P.ink);
    g.textAlign = "center";
    g.textBaseline = "middle";
    const size = corner ? 34 : 25;
    g.font = `${corner ? 800 : 600} ${size}px 'DM Sans Variable', sans-serif`;
    const lines = wrap(g, t.name, w - 16);
    const lh = size * 1.1;
    const y0 = (corner ? 0 : -h * 0.02) - ((lines.length - 1) * lh) / 2;
    lines.forEach((l, k) => g.fillText(l, 0, y0 + k * lh, w - 10));
    if (t.price !== undefined || t.tax !== undefined) {
      g.font = "700 24px 'DM Sans Variable', sans-serif";
      g.fillStyle = "#6e5a4c";
      g.fillText(`${t.price ?? t.tax} ${this.th.currency}`, 0, h / 2 - 30);
    }
    if (t.kind === "rumeur" || t.kind === "arrete") {
      g.fillStyle = t.kind === "rumeur" ? "#69407b" : "#d96542";
      g.font = "800 64px 'Bricolage Grotesque Variable', sans-serif";
      g.fillText(t.kind === "rumeur" ? "?" : "!", 0, h / 2 - 52);
    }
    // Propriétaire : liseré épais côté extérieur.
    const own = this.owners[i]!;
    if (own.color !== null) {
      g.fillStyle = hex(own.color);
      g.fillRect(-w / 2 + 4, h / 2 - 16, w - 8, 12);
      if (own.mortgaged) {
        g.fillStyle = "rgba(42,31,51,0.55)";
        g.fillRect(-w / 2, -h / 2, w, h);
        g.strokeStyle = "#e0607e";
        g.lineWidth = 6;
        g.beginPath();
        g.moveTo(-w / 2 + 10, -h / 2 + 10);
        g.lineTo(w / 2 - 10, h / 2 - 10);
        g.stroke();
      }
    }
    g.restore();
  }

  // --- Pions, maisons, dés -------------------------------------------------------------

  private makeToken(color: number): THREE.Group {
    const profile = [
      [0, 0],
      [0.2, 0],
      [0.21, 0.03],
      [0.17, 0.07],
      [0.1, 0.12],
      [0.075, 0.3],
      [0.11, 0.34],
      [0.06, 0.37],
      [0, 0.37],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.05 });
    const body = new THREE.Mesh(new THREE.LatheGeometry(profile, 40), mat);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 32, 16), mat);
    head.position.y = 0.46;
    const g = new THREE.Group();
    for (const m of [body, head]) {
      m.castShadow = true;
      g.add(m);
    }
    g.scale.setScalar(1.15);
    this.scene.add(g);
    return g;
  }

  private makeDie(k: number): { group: THREE.Group; mesh: THREE.Mesh } {
    const faces = [2, 5, 1, 6, 3, 4].map((v) => new THREE.MeshStandardMaterial({ map: dieFace(v), roughness: 0.35 }));
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(DIE, DIE, DIE, 4, DIE * 0.14), faces);
    mesh.castShadow = true;
    const group = new THREE.Group();
    group.add(mesh);
    group.position.set(k ? 0.45 : -0.45, TOP + DIE / 2, 0.9);
    this.scene.add(group);
    return { group, mesh };
  }

  private resetDice(): void {
    this.dice.forEach((d, k) => {
      d.group.position.set(k ? 0.4 : -0.4, TOP + DIE / 2, 1.1);
      d.group.quaternion.identity();
    });
  }

  private tileCenter(i: number): THREE.Vector3 {
    const r = RECTS[i]!;
    return toWorld({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  }

  private tokenSpot(pid: string, pos: number): THREE.Vector3 {
    const alive = this.view?.players.filter((p) => !p.bankrupt) ?? [];
    const here = alive.filter((p) => (this.tokenPos.get(p.id) ?? p.pos) === pos).map((p) => p.id);
    const idx = Math.max(0, here.indexOf(pid));
    const c = this.tileCenter(pos);
    // On décale vers l'extérieur pour laisser les maisons visibles.
    const r = RECTS[pos]!;
    const out = r.side === 0 ? new THREE.Vector3(0, 0, 0.2) : r.side === 1 ? new THREE.Vector3(-0.2, 0, 0) : r.side === 2 ? new THREE.Vector3(0, 0, -0.2) : r.side === 3 ? new THREE.Vector3(0.2, 0, 0) : new THREE.Vector3();
    c.add(out);
    if (here.length > 1) {
      const a = (idx / here.length) * Math.PI * 2;
      c.x += Math.cos(a) * 0.2;
      c.z += Math.sin(a) * 0.2;
    }
    return c;
  }

  private restack(): void {
    for (const [id, pos] of this.tokenPos) {
      const t = this.tokens.get(id);
      if (t && !this.moving.has(id)) t.position.copy(this.tokenSpot(id, pos));
    }
  }

  private drawBuildings(i: number, houses: number, animate: boolean): void {
    const old = this.buildings[i];
    if (old && !animate && old.userData.houses === houses) return;
    if (old) {
      this.scene.remove(old);
      old.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
    const g = new THREE.Group();
    g.userData.houses = houses;
    this.buildings[i] = g;
    this.scene.add(g);
    const t = this.th.tiles[i];
    if (!t || houses === 0) return;
    const r = RECTS[i]!;
    const hotel = houses === maxLevel(t);
    const n = hotel ? 1 : houses;
    // Bandeau de quartier = côté intérieur de la case.
    const band = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    const inset = (r.side === 1 || r.side === 3 ? r.w : r.h) * 0.4;
    if (r.side === 0) band.y = r.y + r.h / 2 - inset;
    if (r.side === 1) band.x = r.x + r.w / 2 + inset;
    if (r.side === 2) band.y = r.y + r.h / 2 + inset;
    if (r.side === 3) band.x = r.x + r.w / 2 - inset;
    const along = r.side === 0 || r.side === 2 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const center = toWorld(band);
    const span = 0.7;
    for (let k = 0; k < n; k++) {
      const house = makeHouse(hotel);
      const off = n === 1 ? 0 : -span / 2 + (span * k) / (n - 1);
      house.position.copy(center).addScaledVector(along, off);
      if (r.side === 1 || r.side === 3) house.rotation.y = Math.PI / 2;
      g.add(house);
      if (animate && k === n - 1) {
        const y0 = house.position.y;
        house.scale.setScalar(0.01);
        this.tween(700, (q) => {
          house.scale.setScalar(Math.max(0.01, ease.outBack(q)));
          house.position.y = y0 + (1 - ease.out(q)) * 0.6;
        });
      }
    }
  }

  // --- État ---------------------------------------------------------------------------

  sync(view: CView, instant = false): void {
    this.view = view;
    const th = theme(view.settings.board);
    if (th !== this.th) {
      this.th = th;
      this.dirtyTexture = true;
    }
    view.tiles.forEach((o, i) => {
      const color = o.owner ? (view.players.find((p) => p.id === o.owner)?.color ?? null) : null;
      this.setOwner(i, color, o.mortgaged);
      this.drawBuildings(i, o.houses, false);
    });
    for (const p of view.players) {
      let tok = this.tokens.get(p.id);
      if (!tok) {
        tok = this.makeToken(p.color);
        this.tokens.set(p.id, tok);
      }
      tok.visible = !p.bankrupt;
      if (instant || this.tokenPos.get(p.id) !== p.pos) this.tokenPos.set(p.id, p.pos);
    }
    this.restack();
  }

  setOwner(i: number, color: number | null, mortgaged: boolean): void {
    const o = this.owners[i]!;
    if (o.color === color && o.mortgaged === mortgaged) return;
    this.owners[i] = { color, mortgaged };
    this.dirtyTexture = true;
  }

  tokenTile(pid: string): number | null {
    return this.tokenPos.get(pid) ?? null;
  }

  // --- Animations ---------------------------------------------------------------------

  private tween(ms: number, step: (k: number) => void): Promise<void> {
    if (this.speed >= 50) {
      step(1);
      return Promise.resolve();
    }
    return new Promise((done) => this.tweens.push({ t: 0, dur: Math.max(1, ms / this.speed), step, done }));
  }

  private wait(ms: number): Promise<void> {
    return this.tween(ms, () => {});
  }

  /** Pion qui avance case par case en petits bonds (ou vol plané direct pour la prison). */
  async moveToken(pid: string, from: number, to: number, steps: number): Promise<void> {
    const tok = this.tokens.get(pid);
    if (!tok) return;
    this.moving.add(pid);
    if (steps === 0) {
      const a = tok.position.clone();
      const b = this.tokenSpot(pid, to);
      this.focus(b);
      await this.tween(1300, (k) => {
        const e = ease.inOut(k);
        tok.position.lerpVectors(a, b, e);
        tok.position.y = TOP + Math.sin(k * Math.PI) * 2.2;
        tok.rotation.y = k * Math.PI * 4;
      });
      tok.rotation.y = 0;
    } else {
      const dir = Math.sign(steps);
      let cur = from;
      for (let k = 0; k < Math.abs(steps); k++) {
        const next = (cur + dir + 40) % 40;
        const a = tok.position.clone();
        const b = this.tokenSpot(pid, next);
        this.focus(b);
        await this.tween(330, (q) => {
          const e = ease.inOutSine(q);
          tok.position.lerpVectors(a, b, e);
          tok.position.y = TOP + Math.sin(q * Math.PI) * 0.45;
          const squash = Math.sin(q * Math.PI);
          tok.scale.set(1.15 * (1 - squash * 0.06), 1.15 * (1 + squash * 0.1), 1.15 * (1 - squash * 0.06));
        });
        sfx.step();
        cur = next;
      }
      await this.tween(260, (q) => {
        const s = Math.sin(q * Math.PI) * 0.12;
        tok.scale.set(1.15 * (1 + s), 1.15 * (1 - s), 1.15 * (1 + s));
      });
      tok.scale.setScalar(1.15);
    }
    this.tokenPos.set(pid, to);
    this.moving.delete(pid);
    this.restack();
    this.focus(null);
  }

  private focus(p: THREE.Vector3 | null): void {
    // La caméra suit doucement l'action sans perdre le plateau de vue.
    this.camTarget = p ? new THREE.Vector3(p.x * 0.35, 0, p.z * 0.35 + 0.6) : new THREE.Vector3(0, 0, 0.6);
  }

  /** Lancer optimiste : les dés s'agitent dans la main dès le clic. */
  startShake(): void {
    if (this.shaking) return;
    this.shaking = true;
    this.shakeT = 0;
    sfx.dice();
  }

  /** Lancer physique qui s'arrête sur les valeurs tirées par le serveur. */
  async showDice(d: [number, number]): Promise<void> {
    this.shaking = false;
    sfx.dice();
    const runs = this.dice.map((_, k) => simulateDie(k, d[k]!));
    const frames = Math.max(...runs.map((r) => r.frames.length));
    // Orientation fixe de la face voulue (le dé « tombe » sur la bonne valeur).
    this.dice.forEach((die, k) => die.mesh.quaternion.copy(runs[k]!.fix));
    await this.tween((frames / 120) * 1000 * 1.25, (q) => {
      const f = Math.min(frames - 1, Math.floor(q * (frames - 1)));
      this.dice.forEach((die, k) => {
        const run = runs[k]!;
        const fr = run.frames[Math.min(run.frames.length - 1, f)]!;
        die.group.position.copy(fr.p);
        die.group.quaternion.copy(fr.q);
      });
    });
    await this.wait(250);
  }

  /** Billets qui volent d'un pion à l'autre (null = banque, au centre). */
  async coins(fromTile: number | null, toTile: number | null, amount: number): Promise<void> {
    const mid = new THREE.Vector3(0, TOP, 0.6);
    const a = fromTile === null ? mid : this.tileCenter(fromTile);
    const b = toTile === null ? mid : this.tileCenter(toTile);
    const n = Math.min(6, 1 + Math.floor(amount / 100));
    const notes = Array.from({ length: n }, () => {
      const m = new THREE.Mesh(BILL_GEO, billMaterial(this.th.currency));
      m.castShadow = true;
      this.fx.add(m);
      return m;
    });
    await this.tween(1100 + n * 90, (t) => {
      notes.forEach((m, k) => {
        const tt = Math.min(1, Math.max(0, t * 1.35 - k * 0.07));
        const e = ease.inOut(tt);
        m.position.lerpVectors(a, b, e);
        m.position.y = TOP + 0.1 + Math.sin(tt * Math.PI) * 1.6;
        m.rotation.set(-Math.PI / 2 + Math.sin(tt * 9 + k) * 0.5, tt * 3 + k, Math.cos(tt * 7 + k) * 0.4);
        m.visible = tt > 0 && tt < 1;
      });
    });
    notes.forEach((m) => this.fx.remove(m));
  }

  async pulseTile(i: number, color = 0xd96542): Promise<void> {
    const c = this.tileCenter(i);
    const r = RECTS[i]!;
    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry((r.w / C) * W, (r.h / C) * W),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(c.x, TOP + 0.01, c.z);
    this.fx.add(ring);
    await this.tween(900, (t) => {
      (ring.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - ease.out(t));
      ring.scale.setScalar(1 + t * 0.15);
    });
    this.fx.remove(ring);
    ring.geometry.dispose();
  }

  async buildAnim(i: number, houses: number): Promise<void> {
    this.drawBuildings(i, houses, true);
    await this.wait(750);
  }

  // --- Survol et clic -----------------------------------------------------------------

  private pointer(e: PointerEvent | MouseEvent, click: boolean): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObject(this.boardMesh)[0];
    let tile = -1;
    if (hit?.uv && hit.point.y >= TOP - 0.01) {
      const x = hit.uv.x * C;
      const y = (1 - hit.uv.y) * C;
      tile = RECTS.findIndex((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
    }
    if (click) {
      if (tile >= 0) this.onTileClick(tile);
      return;
    }
    this.setHover(tile, e.clientX, e.clientY);
  }

  private setHover(tile: number, x: number, y: number): void {
    this.renderer.domElement.style.cursor = tile >= 0 ? "pointer" : "default";
    if (tile !== this.hover) {
      this.hover = tile;
      this.dirtyTexture = true;
    }
    this.onTileHover(tile >= 0 ? tile : null, x, y);
  }

  // --- Boucle ---------------------------------------------------------------------------

  private readonly frame = (): void => {
    const now = performance.now();
    const dt = Math.min(100, now - this.last);
    // Mode test : on rend peu d'images pour ménager le rendu logiciel.
    if (this.speed >= 50 && dt < 500) return;
    this.last = now;
    if (this.dirtyTexture) this.drawTexture();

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
      this.dice.forEach((d, k) => {
        d.group.position.set((k ? 0.35 : -0.35) + Math.sin(this.shakeT * 31 + k) * 0.06, TOP + 0.9 + Math.abs(Math.sin(this.shakeT * 17 + k)) * 0.15, 1.6);
        d.group.rotation.set(this.shakeT * 9 + k, this.shakeT * 7, this.shakeT * 11 + k);
      });
    }

    // Caméra : amortie vers sa cible, légère respiration.
    this.camFocus.lerp(this.camTarget, 1 - Math.pow(0.04, dt / 1000));
    // Distance qui fait tenir tout le plateau dans la fenêtre, quel que soit son format.
    const fit = 19.5 / Math.min(1, this.camera.aspect / 1.15);
    const dist = fit * this.zoom;
    const breathe = Math.sin(now / 4000) * 0.12;
    this.camera.position.set(this.camFocus.x * 0.6 + breathe, dist * 0.9, this.camFocus.z * 0.6 + dist * 0.46);
    this.camera.lookAt(this.camFocus.x * 0.6, 0, this.camFocus.z * 0.6 - 0.2);
    this.renderer.render(this.scene, this.camera);
  };

  destroy(): void {
    this.renderer.setAnimationLoop(null);
    this.ro.disconnect();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
    });
    this.texture.dispose();
    this.renderer.dispose();
    this.host.replaceChildren();
  }
}

// --- Aides ------------------------------------------------------------------------------

function wrap(g: CanvasRenderingContext2D, text: string, max: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (g.measureText(next).width > max && cur) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 4);
}

function dieFace(v: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fbf7ef";
  g.fillRect(0, 0, 128, 128);
  const P: Record<number, [number, number][]> = {
    1: [[0, 0]],
    2: [[-1, -1], [1, 1]],
    3: [[-1, -1], [0, 0], [1, 1]],
    4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
    6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
  };
  g.fillStyle = v === 1 ? "#d96542" : "#2a1f33";
  for (const [x, y] of P[v]!) {
    g.beginPath();
    g.arc(64 + x * 32, 64 + y * 32, v === 1 ? 17 : 12, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const BILL_GEO = new THREE.PlaneGeometry(0.56, 0.3);
const billCache = new Map<string, THREE.MeshStandardMaterial>();
function billMaterial(currency: string): THREE.MeshStandardMaterial {
  const hit = billCache.get(currency);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 136;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f1dcae";
  g.fillRect(0, 0, 256, 136);
  g.strokeStyle = "#69407b";
  g.lineWidth = 6;
  g.strokeRect(10, 10, 236, 116);
  g.fillStyle = "#d96542";
  g.beginPath();
  g.arc(128, 68, 30, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#2a1f33";
  g.font = "800 34px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(currency, 128, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide, roughness: 0.9 });
  billCache.set(currency, m);
  return m;
}

function makeHouse(hotel: boolean): THREE.Group {
  const g = new THREE.Group();
  const w = hotel ? 0.34 : 0.17;
  const h = hotel ? 0.22 : 0.13;
  const wall = new THREE.MeshStandardMaterial({ color: hotel ? 0xd96542 : 0xfbf7ef, roughness: 0.6 });
  const roofM = new THREE.MeshStandardMaterial({ color: hotel ? 0x8a2f1f : 0x69407b, roughness: 0.55 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.17), wall);
  body.position.y = TOP + h / 2;
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0, 0.15, 0.1, 4, 1), roofM);
  roof.scale.set(w / 0.21, 1, 1);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = TOP + h + 0.05;
  for (const m of [body, roof]) {
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

/**
 * Simulation physique d'un dé (corps rigide simplifié) : gravité, rebonds amortis sur le plateau,
 * murs invisibles autour du centre, frottements, puis pose à plat. Retourne les images clés et
 * la rotation locale qui fait apparaître `value` sur la face du dessus.
 */
function simulateDie(k: number, value: number): { frames: { p: THREE.Vector3; q: THREE.Quaternion }[]; fix: THREE.Quaternion } {
  const dt = 1 / 120;
  const half = DIE / 2;
  const L = W / 2 - W * CORNER - 0.5;
  const p = new THREE.Vector3((k ? 0.35 : -0.35) + 2.2, TOP + 1.6, 2.6);
  const v = new THREE.Vector3(-3.4 - Math.random() * 1.2, 1.5, -4.6 - Math.random() * 1.4);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
  const w = new THREE.Vector3((Math.random() - 0.5) * 22, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 22);
  const frames: { p: THREE.Vector3; q: THREE.Quaternion }[] = [];
  const corners = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => new THREE.Vector3(x * half, y * half, z * half))));
  const tmp = new THREE.Vector3();
  let rest = 0;
  for (let step = 0; step < 600; step++) {
    v.y -= 34 * dt;
    p.addScaledVector(v, dt);
    const dq = new THREE.Quaternion(w.x * dt * 0.5, w.y * dt * 0.5, w.z * dt * 0.5, 0).multiply(q);
    q.set(q.x + dq.x, q.y + dq.y, q.z + dq.z, q.w + dq.w).normalize();
    // Contact avec le plateau : coin le plus bas.
    let minY = Infinity;
    let low = corners[0]!;
    for (const c of corners) {
      tmp.copy(c).applyQuaternion(q);
      if (tmp.y < minY) {
        minY = tmp.y;
        low = c;
      }
    }
    const bottom = p.y + minY;
    if (bottom < TOP) {
      p.y += TOP - bottom;
      if (v.y < 0) {
        const impact = -v.y;
        v.y = impact * 0.38;
        v.x *= 0.78;
        v.z *= 0.78;
        // Le choc sur un coin fait basculer le dé : couple ∝ bras de levier × vitesse.
        const arm = tmp.copy(low).applyQuaternion(q);
        w.multiplyScalar(0.72).add(new THREE.Vector3(arm.z * impact * 2.2 - v.z * 0.6, 0, -arm.x * impact * 2.2 + v.x * 0.6));
      }
      v.x *= 0.985;
      v.z *= 0.985;
      w.multiplyScalar(0.975);
    }
    for (const axis of ["x", "z"] as const) {
      if (Math.abs(p[axis]) > L) {
        p[axis] = Math.sign(p[axis]) * L;
        v[axis] *= -0.5;
        w.multiplyScalar(0.8);
      }
    }
    frames.push({ p: p.clone(), q: q.clone() });
    if (bottom <= TOP + 0.002 && v.length() < 0.25 && w.length() < 1.2) {
      if (++rest > 8) break;
    } else rest = 0;
  }
  // Pose à plat : on aligne la face la plus haute sur la verticale en douceur.
  const up = new THREE.Vector3(0, 1, 0);
  let best = 1;
  let bestDot = -2;
  for (const [val, n] of Object.entries(FACE_NORMALS)) {
    const d = tmp.copy(n).applyQuaternion(q).dot(up);
    if (d > bestDot) {
      bestDot = d;
      best = Number(val);
    }
  }
  const worldN = FACE_NORMALS[best]!.clone().applyQuaternion(q);
  const target = new THREE.Quaternion().setFromUnitVectors(worldN, up).multiply(q);
  const start = q.clone();
  const pEnd = p.clone();
  pEnd.y = TOP + half;
  const pStart = p.clone();
  for (let s = 1; s <= 24; s++) {
    const t = ease.out(s / 24);
    frames.push({ p: pStart.clone().lerp(pEnd, t), q: start.clone().slerp(target, t) });
  }
  // La face « best » finit en haut ; on fait correspondre la valeur voulue à cette face.
  const fix = new THREE.Quaternion().setFromUnitVectors(FACE_NORMALS[value]!, FACE_NORMALS[best]!);
  return { frames, fix };
}
