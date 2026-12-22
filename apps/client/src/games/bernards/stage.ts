import * as THREE from "three";
import { CrabSt, DAWN_TICKS, SHADE, Hk, Hs, MAX_HUMANS, NEST, POWERS, PROPS, Phase, PropSt, capacity, crabRadius, hasMue, sees, type City, type GameEvent, type Loot, type Scene } from "@tripot/shared/bernards";
import { reportFrame, stopReporting } from "../../perf.js";
import { FAST, qualityPref } from "../common/prefs.js";
import { Pace, firstLevel, pixelRatio } from "../common/three/pace.js";
import { PostFx } from "../common/three/postfx.js";
import { Crabs } from "./crabs.js";
import { Crowd } from "./crowd.js";
import { Effects, Icon } from "./fx.js";
import { Batch, pose } from "./instances.js";
import { TORCHES, cityLight, cityMaterial, paintPools, type CityLight } from "./light.js";
import { shellGeometry } from "./models.js";
import { buildTown, type Screen, type Town } from "./town.js";

/*
 * La scène 3D. Elle ne décide de rien : elle montre l'image que lui donne le client réseau. Tout est
 * créé à l'ouverture ; en jeu on ne fait que remplir des stocks.
 */

/**
 * Mêmes crans et même régulateur que les plateaux. Le dernier vise un laptop à puce graphique intégrée :
 * pixels plafonnés, pas de post-traitement, sol sec, et seuls les corps, les crabes et les objets portent ombre.
 * `rest` : temps sans rien qui bouge (pause, fin de partie) après lequel on ne dessine plus.
 */
const LEVELS = [
  { name: "haute", post: true, ratio: 1.5, pixels: 9_000_000, shadow: 2048, rest: 60_000 },
  { name: "moyenne", post: true, ratio: 1, pixels: 2_100_000, shadow: 1024, rest: 60_000 },
  { name: "basse", post: false, ratio: 1, pixels: 1_300_000, shadow: 1024, rest: 6_000 },
] as const;
const LOWEST = LEVELS.length - 1;
const LEVEL_OF = { auto: 0, haute: 0, moyenne: 1, basse: 2 } as const;
/** Cran trouvé en automatique. À part de celui des plateaux : la charge n'est pas la même. */
const AUTO_KEY = "tripot.bernards.cran";
const CALM_AFTER = 1500;
const CALM_FRAME = 1000 / 24;
/** Un changement de cran attend un moment sans poursuite, mais pas indéfiniment si l'image rame. */
const HOLD_MS = 4000;
const COMPILE_MS = 800;
const FADE_MS = 450;

const NIGHT = { sky: new THREE.Color(0x8d86dc), soil: new THREE.Color(0x4a2f52), moon: new THREE.Color(0xb4c2ff), back: new THREE.Color(0x140d22) };
const DAWN = { sky: new THREE.Color(0xffc9a0), soil: new THREE.Color(0x7a4a60), moon: new THREE.Color(0xffb27a), back: new THREE.Color(0x8a4a5a) };

/** États où un vigile tient sa lampe devant lui. */
const viewing = (st: number): boolean => sees(st as never) || st === Hs.Grab;

const m = new THREE.Matrix4();
const v3 = new THREE.Vector3();
const buffer = new THREE.Vector2();
const tone = new THREE.Color();

export interface Marker {
  x: number;
  y: number;
  /** Hors de l'écran. */
  off: boolean;
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(33, 1, 1, 90);
  private readonly light: CityLight;
  private readonly mat: THREE.Material;
  private readonly town: Town;
  private readonly crowd: Crowd;
  readonly crabs: Crabs;
  readonly fx = new Effects();
  private readonly shells: Batch[];
  private readonly rings: THREE.InstancedMesh;
  private readonly here: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly hemi = new THREE.HemisphereLight(NIGHT.sky, NIGHT.soil, 1.4);
  private readonly moon = new THREE.DirectionalLight(NIGHT.moon, 1.25);
  private post: PostFx | null = null;
  private quality = 0;
  /** Régulateur du mode automatique ; null si le joueur a choisi un cran. */
  private pace: Pace | null = null;
  private pending: { level: number; urgent: boolean; since: number } | null = null;
  private activeAt = performance.now();
  private drawnAt = 0;
  /** Ce qui porte ombre, sauf au cran bas : le décor, et les détails des gens. */
  private readonly casters: THREE.Object3D[] = [];
  private readonly ro: ResizeObserver;
  private readonly look = new THREE.Vector3(0, 0, -2);
  private dist = 15;
  private readonly ahead = { x: 0, z: 0 };
  private shake = 0;
  private darkFor = 0;
  private fear = 0;
  private stepAt = 0;
  private flash = 0;
  private dawn = 0;
  private breaking = new Map<number, number>();
  private village: { k: number; m: THREE.Matrix4; at: number }[] = [];
  private villageFor = -1;
  private readonly worth: { size: number; x: number; y: number; z: number; heavy: boolean }[] = [];
  private pop = new Map<number, number>();
  /** Matériaux transparents, prêtés au décor qui cache mon crabe. D'abord la profondeur, puis la couleur :
   *  on voit au travers du bâtiment, pas l'intérieur de ses murs. */
  private readonly ghosts: { mat: THREE.MeshLambertMaterial; depth: THREE.Mesh; of: Screen | null }[] = [];
  zoom = Number(localStorage.getItem("tripot.bernards.zoom") ?? 1) || 1;
  /** Cadrage imposé (affiche, film) ; null en jeu. */
  cinema: { x: number; y: number; h: number; dist: number; pitch: number; yaw: number; dim?: number } | null = null;
  thumbs: HTMLCanvasElement[] = [];
  /** Éclairage de mon crabe, donné par le client réseau. */
  lit = 1;

  constructor(
    private readonly host: HTMLElement,
    private readonly city: City,
    colors: number[],
    private readonly mySlot: number,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    host.append(this.renderer.domElement);
    this.light = cityLight(city);
    this.mat = cityMaterial(this.light);
    this.town = buildTown(city, this.light);
    this.crowd = new Crowd(this.mat, MAX_HUMANS);
    this.crabs = new Crabs(this.mat, colors);
    this.shells = PROPS.map((_, k) => new Batch(shellGeometry(k), this.mat, 36));
    const ring = new THREE.RingGeometry(0.86, 1, 40);
    ring.rotateX(-Math.PI / 2);
    this.rings = new THREE.InstancedMesh(ring, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false }), 24);
    this.rings.setColorAt(0, tone);
    const thin = new THREE.RingGeometry(0.93, 1, 48);
    thin.rotateX(-Math.PI / 2);
    this.here = new THREE.Mesh(thin, new THREE.MeshBasicMaterial({ color: colors[Math.max(0, mySlot)] ?? 0xffffff, transparent: true, opacity: 0.38, depthTest: false, depthWrite: false }));
    this.here.matrixAutoUpdate = false;
    this.here.renderOrder = 15;
    this.scene.add(this.here);
    this.rings.frustumCulled = false;
    this.rings.renderOrder = 3;
    this.scene.background = NIGHT.back.clone();
    this.scene.fog = new THREE.Fog(NIGHT.back.clone(), 34, 78);
    this.moon.castShadow = true;
    Object.assign(this.moon.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 2, far: 50 });
    this.moon.shadow.bias = -0.0006;
    this.moon.shadow.normalBias = 0.03;
    this.moon.shadow.radius = 4;
    this.scene.add(this.town.group, this.crowd.group, this.crabs.group, this.fx.group, this.rings, this.hemi, this.moon, this.moon.target, ...this.shells.map((b) => b.mesh));
    const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
    for (let i = 0; i < 9; i++) {
      const mat = cityMaterial(this.light);
      mat.transparent = true;
      const depth = new THREE.Mesh(new THREE.BufferGeometry(), depthOnly);
      depth.renderOrder = 4;
      depth.visible = false;
      this.scene.add(depth);
      this.ghosts.push({ mat, depth, of: null });
    }
    this.town.group.traverse((o) => o.castShadow && this.casters.push(o));
    this.casters.push(...this.crowd.details);
    this.applyQuality();
    if (!FAST) this.thumbs = this.portraits();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
  }

  // --- Qualité ---------------------------------------------------------------------------------------

  applyQuality(): void {
    const q = qualityPref.get();
    this.pending = null;
    let level = LEVEL_OF[q] as number;
    if (q === "auto") {
      const known = localStorage.getItem(AUTO_KEY);
      level = known !== null && Number(known) in LEVELS ? Number(known) : firstLevel(this.gpuName(), LOWEST);
    }
    if (FAST) level = LOWEST;
    this.pace = q === "auto" && !FAST ? new Pace(level, LOWEST) : null;
    this.setLevel(level);
    this.wake();
  }

  /** Cran en cours, pour le menu et le panneau F2. */
  get qualityName(): string {
    return LEVELS[this.quality]!.name;
  }

  private gpuName(): string {
    const gl = this.renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
  }

  private setLevel(level: number): void {
    this.quality = level;
    const l = LEVELS[level]!;
    if (l.post && !this.post) this.post = new PostFx(this.renderer);
    if (!l.post) {
      this.post?.dispose();
      this.post = null;
    }
    this.renderer.shadowMap.enabled = !FAST;
    if (this.moon.shadow.mapSize.x !== l.shadow) {
      this.moon.shadow.mapSize.set(l.shadow, l.shadow);
      this.moon.shadow.map?.dispose();
      this.moon.shadow.map = null;
    }
    const low = level === LOWEST;
    for (const o of this.casters) o.castShadow = !low;
    this.light.rich.value = low ? 0 : 1;
    this.fx.sparse = low;
    this.resize();
  }

  /** Mesure une image en jeu et prépare un éventuel changement de cran. */
  private watch(dt: number, now: number): void {
    if (!this.pace || this.pending || dt > 400) return;
    const next = this.pace.frame(dt);
    if (!next) return;
    this.pending = { ...next, since: now };
    this.warmUp(next.level);
  }

  /** Compile les programmes du cran voulu sans rien afficher : la carte s'en charge entre les images. */
  private warmUp(level: number): void {
    const post = LEVELS[level]!.post;
    if (post === !!this.post) return;
    const target = post ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }) : null;
    this.renderer.setRenderTarget(target);
    this.renderer.compile(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    target?.dispose();
  }

  /** Change de cran sous un court fondu, hors d'une poursuite. */
  private switchLevel(now: number, chased: boolean): void {
    const p = this.pending;
    if (!p || !this.pace || now - p.since < COMPILE_MS) return;
    if (chased && !(p.level > this.quality && (p.urgent || now - p.since > HOLD_MS))) return;
    this.pending = null;
    const live = this.renderer.domElement;
    this.render();
    const still = document.createElement("canvas");
    still.width = live.width;
    still.height = live.height;
    still.getContext("2d")!.drawImage(live, 0, 0);
    Object.assign(still.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" });
    live.after(still);
    void still.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: "ease-out" }).finished.finally(() => still.remove());
    this.setLevel(p.level);
    this.pace.moved(p.level);
    localStorage.setItem(AUTO_KEY, String(p.level));
  }

  /** Quelque chose vient de changer : on redessine à pleine cadence. */
  wake(): void {
    this.activeAt = performance.now();
  }

  /**
   * Faut-il sauter cette image ? `still` : plus rien ne bouge (pause, fin de partie). On ralentit d'abord,
   * puis la dernière image reste affichée et la carte graphique se repose.
   */
  idle(still: boolean, now: number): boolean {
    if (!still) this.wake();
    const calm = now - this.activeAt;
    if (FAST || calm < CALM_AFTER) return false;
    return calm > LEVELS[this.quality]!.rest || now - this.drawnAt < CALM_FRAME - 4;
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setPixelRatio(FAST ? 0.2 : pixelRatio(w, h, window.devicePixelRatio || 1, LEVELS[this.quality]!));
    this.renderer.setSize(w, h, false);
    this.wake();
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    this.renderer.getDrawingBufferSize(buffer);
    this.post?.setSize(buffer.x, buffer.y);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Portraits des 32 coquilles, pour l'interface : rendus une fois, d'un coup. */
  private portraits(): HTMLCanvasElement[] {
    const S = 128;
    const cols = 8;
    const rows = Math.ceil(PROPS.length / cols);
    const target = new THREE.WebGLRenderTarget(S * cols, S * rows, { samples: 4 });
    const scene = new THREE.Scene();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const key = new THREE.DirectionalLight(0xfff0dc, 2.6);
    key.position.set(3, 5, 4);
    scene.add(key, new THREE.HemisphereLight(0xb8a8ff, 0x6a3a50, 1.8));
    const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 60);
    const r = this.renderer;
    r.setRenderTarget(target);
    r.setClearColor(0, 0);
    r.clear();
    PROPS.forEach((p, k) => {
      const mesh = new THREE.Mesh(this.shells[k]!.mesh.geometry, mat);
      scene.add(mesh);
      const size = Math.max(p.h, p.r * 2.1);
      cam.position.set(size * 2.1, size * 1.6, size * 1.5);
      cam.lookAt(0, p.h * 0.46, 0);
      target.viewport.set((k % cols) * S, (rows - 1 - Math.floor(k / cols)) * S, S, S);
      target.scissor.copy(target.viewport);
      target.scissorTest = true;
      r.setRenderTarget(target);
      r.render(scene, cam);
      scene.remove(mesh);
    });
    const px = new Uint8Array(S * cols * S * rows * 4);
    r.readRenderTargetPixels(target, 0, 0, S * cols, S * rows, px);
    r.setRenderTarget(null);
    target.dispose();
    mat.dispose();
    const srgb = (x: number) => 255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055);
    const table = Uint8Array.from({ length: 256 }, (_, i) => srgb(i / 255));
    return PROPS.map((_, k) => {
      const c = document.createElement("canvas");
      c.width = c.height = S;
      const g = c.getContext("2d")!;
      const img = g.createImageData(S, S);
      const ox = (k % cols) * S;
      const oy = (rows - 1 - Math.floor(k / cols)) * S;
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++) {
          const from = ((oy + S - 1 - y) * S * cols + ox + x) * 4;
          const to = (y * S + x) * 4;
          for (let j = 0; j < 3; j++) img.data[to + j] = table[px[from + j]!]!;
          img.data[to + 3] = px[from + 3]!;
        }
      g.putImageData(img, 0, 0);
      return c;
    });
  }

  // --- Village -------------------------------------------------------------------------------------------

  /** Le butin s'entasse à la planque, sous les yeux de tous. */
  setLoot(loot: readonly Loot[], now: number): void {
    if (loot.length === this.villageFor) return;
    const first = this.villageFor < 0;
    this.villageFor = loot.length;
    const cursor = [4.1, 4.1, 3.7, 3.7, 4.1, 4.1];
    const old = this.village.length;
    this.village = [];
    loot.forEach((l, i) => {
      const def = PROPS[l.k]!;
      const s = def.size >= 5 ? 0.62 : def.size >= 3 ? 0.8 : 1;
      const w = def.r * 2 * s + 0.12;
      // La rangée la moins avancée ; quand le quai est plein, on empile.
      let lane = 0;
      for (let k = 1; k < 6; k++) if (cursor[k]! < cursor[lane]! - 0.01) lane = k;
      let x = cursor[lane]! + w / 2;
      cursor[lane]! += w;
      let y = 0;
      const span = 17;
      while (x > 5 + span) {
        x -= span;
        y += 0.95;
      }
      const side = lane % 2 ? -1 : 1;
      const z = 2.55 - Math.floor(lane / 2) * 2.15;
      this.village.push({ k: l.k, m: pose(new THREE.Matrix4(), side * x, y, z, -Math.PI / 2 + (((i * 37) % 11) - 5) * 0.07, 0, 0, s), at: first || i < old ? 0 : now });
    });
  }

  // --- Image -------------------------------------------------------------------------------------------------

  frame(s: Scene, now: number, dt: number, reach: { i: number; big: boolean }, serverTick: number): void {
    const started = performance.now();
    this.drawnAt = now;
    const sec = Math.min(0.1, dt / 1000);
    const me = s.crabs[this.mySlot] ?? s.crabs[0]!;
    this.light.time.value = now / 1000;

    // Lumière : nuit, aube, panne, éclairs.
    const left = s.phaseEnd - serverTick;
    const dawnTo = s.phase === Phase.Over ? 1 : s.phase === Phase.Moult ? 0.75 : Math.max(0, Math.min(1, 1 - left / DAWN_TICKS)) * 0.9;
    this.dawn += (dawnTo - this.dawn) * Math.min(1, sec * 1.2);
    const thunder = s.event === "orage" && s.sight > 1.2 && s.phase === Phase.Night;
    this.flash += ((thunder ? 1 : 0) - this.flash) * Math.min(1, sec * (thunder ? 18 : 3));
    const k = this.dawn;
    const f = this.flash * (0.75 + Math.sin(now * 0.05) * 0.25);
    this.hemi.color.copy(NIGHT.sky).lerp(DAWN.sky, k);
    this.hemi.groundColor.copy(NIGHT.soil).lerp(DAWN.soil, k);
    this.hemi.intensity = (s.event === "panne" && s.phase === Phase.Night ? 1.5 : 1.22) + k * 0.75 + f * 3.4;
    this.moon.color.copy(NIGHT.moon).lerp(DAWN.moon, k);
    this.moon.intensity = 1.25 + k * 1.2 + f * 2.5;
    // Affiche : la nuit s'assombrit, seuls restent les néons et la lampe torche.
    this.hemi.intensity *= this.cinema?.dim ?? 1;
    this.moon.intensity *= this.cinema?.dim ?? 1;
    const flicker = s.event === "panne" ? (Math.sin(now * 0.002) > 0.96 || Math.sin(now * 0.0171) > 0.985 ? 0.5 : 0.06) : 1;
    this.light.power.value += ((s.phase === Phase.Night ? flicker : 1) * (1 - k * 0.45) - this.light.power.value) * Math.min(1, sec * 12);
    this.town.water.uniforms.uDawn!.value = k;
    (this.scene.background as THREE.Color).copy(NIGHT.back).lerp(DAWN.back, k);
    (this.scene.fog as THREE.Fog).color.copy(this.scene.background as THREE.Color);
    this.town.gates.forEach((g, i) => (g.visible = s.night <= i));

    // Lampes torches des vigiles les plus proches ; réverbères tombés : leur halo s'éteint pour de bon.
    const beams = s.phase === Phase.Night ? s.humans.filter((h) => h.k === Hk.Vigile && viewing(h.st) && Math.hypot(h.x - me.x, h.y - me.y) < 24).slice(0, TORCHES) : [];
    this.light.torches.value.forEach((v, i) => {
      const h = beams[i];
      if (h) v.set(h.x, -h.y, h.dir, 10.5 * s.sight);
      else v.w = 0;
    });
    const dark = this.city.lamps.reduce((n, l) => n + (l.post !== undefined && s.broken[l.post] ? 1 : 0), 0);
    if (dark !== this.darkFor) {
      this.darkFor = dark;
      paintPools(this.light.pools.value.image as HTMLCanvasElement, this.city, s.broken);
      this.light.pools.value.needsUpdate = true;
    }

    // Décor écrasé : il s'aplatit, puis disparaît.
    for (const [id, mesh] of this.town.soft) {
      if (!s.broken[id]) {
        if (!mesh.visible || mesh.scale.y !== 1) {
          mesh.visible = true;
          mesh.scale.set(1, 1, 1);
          this.breaking.delete(id);
        }
      } else if (mesh.visible) {
        const at = this.breaking.get(id) ?? (this.breaking.set(id, now), now);
        const t = Math.min(1, (now - at) / 260);
        mesh.scale.set(1 + t * 0.35, Math.max(0.03, 1 - t), 1 + t * 0.35);
        if (t === 1) mesh.visible = false;
      }
    }

    const near = (x: number, y: number) => Math.abs(x - this.look.x) < 21 && Math.abs(-y - this.look.z) < 19;
    this.crabs.begin();
    this.crabs.draw(s.crabs, s.props, s.level, sec, now, this.mySlot);
    this.crabs.end();
    this.crowd.update(s.humans, s.props, now, near);
    this.drawShells(s, now, near);
    this.drawRings(s, now, reach);

    this.fx.begin();
    if (s.phase === Phase.Night && !this.cinema) this.fx.drawCones(s.humans, this.city, s.broken, s.sight, me, this.mySlot);
    else this.fx.drawCones([], this.city, s.broken, 1, me, this.mySlot);
    this.fx.drawPatches(s.patches, now);
    this.drawBubbles(s, now, near);
    if (s.event === "orage" && s.phase === Phase.Night && !FAST) this.fx.rain(this.look.x, this.look.z, Math.min(8, Math.ceil(dt / 4)));
    this.ambient(s, dt, near);
    this.fx.end(dt);

    this.unveil(s, me.slot, sec);
    this.moveCamera(s, me.slot, sec);
    if (now - this.activeAt < CALM_AFTER) this.watch(dt, now);
    if (this.pending) this.switchLevel(now, s.humans.some((x) => x.who === this.mySlot && (x.st === Hs.Chase || x.st === Hs.Grab)));
    this.render();
    const { render, memory } = this.renderer.info;
    reportFrame("ville", started, { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures, level: this.qualityName });
  }

  private render(): void {
    this.renderer.info.reset();
    if (this.post) {
      this.post.focus = this.dist;
      this.post.aperture = 0.42;
      this.post.render(this.scene, this.camera);
    } else this.renderer.render(this.scene, this.camera);
  }

  private drawShells(s: Scene, now: number, near: (x: number, y: number) => boolean): void {
    for (const b of this.shells) b.begin();
    s.props.forEach((p, i) => {
      if (p.st === PropSt.Home || (p.worn < 0 && !near(p.x, p.y))) return;
      const worn = this.crabs.shells.get(i);
      if (worn) m.copy(worn);
      else if (p.st === PropSt.Taken) pose(m, p.x, 0.75, -p.y, p.dir, 0, Math.sin(now * 0.01) * 0.08);
      else pose(m, p.x, 0, -p.y, p.dir);
      const def = PROPS[p.k]!;
      const born = this.pop.get(i);
      let sx = 1;
      let sy = 1;
      if (born !== undefined) {
        const t = (now - born) / 380;
        if (t > 1) this.pop.delete(i);
        else (sy = 1 + Math.sin(t * Math.PI * 3) * 0.16 * (1 - t)), (sx = 2 - sy);
      }
      if (p.on > 0) {
        const b = Math.sin(now * (def.power === "danse" ? 0.0236 : 0.012));
        sy *= 1 + b * 0.05;
        sx *= 1 - b * 0.03;
      }
      if (p.guest >= 0 && def.cabin) m.multiply(pose(new THREE.Matrix4(), 0, 0, 0, 0, Math.sin(now * 0.03) * 0.03, Math.sin(now * 0.041) * 0.035));
      if (sx !== 1 || sy !== 1) m.scale(v3.set(sx, sy, sx));
      this.shells[p.k]!.add(m);
    });
    for (const h of this.village) {
      if (!near(h.m.elements[12]!, -h.m.elements[14]!)) continue;
      const t = h.at ? Math.min(1, (now - h.at) / 520) : 1;
      if (t < 1) {
        m.copy(h.m);
        const b = 1 + Math.sin(t * Math.PI * 2.5) * 0.25 * (1 - t);
        m.scale(v3.set(b, t < 0.3 ? t / 0.3 : 2 - b, b));
        this.shells[h.k]!.add(m);
      } else this.shells[h.k]!.add(h.m);
    }
    for (const b of this.shells) b.end();
  }

  /** Au sol : ce que je peux porter près de moi. Blanc : facile ; ambre : lourd ; épais : à portée. */
  private drawRings(s: Scene, now: number, reach: { i: number; big: boolean }): void {
    let n = 0;
    this.worth.length = 0;
    const me = s.crabs[this.mySlot];
    if (me && me.shell < 0 && me.st === CrabSt.Free && s.phase === Phase.Night) {
      s.props.forEach((p, i) => {
        if (n >= 24 || (p.st !== PropSt.Rest && !(p.st === PropSt.Worn && PROPS[p.k]!.size >= 3 && p.worn !== this.mySlot))) return;
        const def = PROPS[p.k]!;
        const d = Math.hypot(p.x - me.x, p.y - me.y);
        if (d > 7.5 && i !== reach.i) return;
        const over = def.size - capacity(me, s.level, p.st === PropSt.Worn ? 1 : 0);
        if (over > 1) return;
        const hit = i === reach.i;
        const r = def.r * (hit ? 1.28 + Math.sin(now * 0.009) * 0.05 : 1.15);
        m.makeScale(r, 1, r);
        m.setPosition(p.x, 0.06, -p.y);
        this.rings.setMatrixAt(n, m);
        tone.setHex(over === 1 ? 0xffa63a : 0xfff3dc).multiplyScalar(hit ? 1.5 : 0.62 * (1 - Math.max(0, d - 5) / 2.6));
        this.rings.setColorAt(n++, tone);
        // Sa valeur, tant qu'on est en quête.
        if (d < 6.5 && !(p.k === s.whim && !s.whimDone)) this.worth.push({ size: def.size, x: p.x, y: def.h + 0.42, z: -p.y, heavy: over === 1 });
      });
    }
    // Où je suis, même sous un auvent ou dans la foule.
    if (!this.cinema && me && me.fly < 0 && s.phase === Phase.Night) {
      const r = (me.shell >= 0 ? PROPS[s.props[me.shell]!.k]!.r : crabRadius(s.level)) * 1.45;
      m.makeScale(r, 1, r);
      m.setPosition(me.x, 0.05, -me.y);
      this.here.matrix.copy(m);
      this.here.visible = true;
      // L'anneau dit si on me voit bien : clair sous une lampe, bleu nuit dans l'ombre.
      const lit = this.lit;
      this.here.material.color.setHex(lit > SHADE ? 0xffe9b0 : 0x6f8cff);
      this.here.material.opacity = lit > SHADE ? 0.3 + lit * 0.35 : 0.5;
      // Un gros objet qui court s'entend : le cercle montre jusqu'où.
      const loud = me.shell >= 0 && PROPS[s.props[me.shell]!.k]!.size >= 3 && Math.hypot(me.vx, me.vy) > 2.6;
      if (loud && now - this.stepAt > 520) {
        this.stepAt = now;
        this.fx.ring(me.x, 0.06, -me.y, 3.4, 0xcfd6ff, 480);
      }
    } else this.here.visible = false;
    this.rings.count = n;
    this.rings.visible = n > 0;
    if (n) this.rings.instanceMatrix.needsUpdate = this.rings.instanceColor!.needsUpdate = true;
  }

  private drawBubbles(s: Scene, now: number, near: (x: number, y: number) => boolean): void {
    const bob = Math.sin(now * 0.006) * 0.05;
    const me = s.crabs[this.mySlot];
    s.humans.forEach((h, i) => {
      if (h.st === Hs.Gone || !near(h.x, h.y)) return;
      const y = (this.crowd.top[i] ?? 1.9) + 0.32 + bob;
      const at = (icon: number, size: number, color: number, fill = 0, gauge = false) => this.fx.bubble(icon, h.x, y, -h.y, size, color, fill, gauge);
      if (h.k === Hk.Chien) return h.st === Hs.Follow && Math.sin(now * 0.012) > 0 ? this.fx.bubble(Icon.Bark, h.x, 1.35, -h.y, 0.95, 0xffffff) : undefined;
      switch (h.st) {
        case Hs.Chase:
        case Hs.Grab:
          return at(Icon.Alert, 0.95 + Math.abs(Math.sin(now * 0.012)) * 0.15, 0xff4a3d);
        case Hs.Flee:
          return at(Icon.Scream, 0.95, 0xffe08a);
        case Hs.Dance:
          return at(Icon.Note, 0.6, 0xff8fc0);
        case Hs.Charm:
          return at(Icon.Swirl, 0.7, 0x9fe8ff);
        case Hs.Follow:
          return at(Icon.Heart, 0.7, 0xff7fae);
        case Hs.Sleep:
          return at(Icon.Sleep, 0.75, 0xcfd6ff);
        case Hs.Down:
        case Hs.Hop:
          return at(Icon.Hop, 0.62, 0xffc23e);
        case Hs.Blind:
          return at(Icon.Hop, 0.7, 0xfff6c0);
        case Hs.Search:
        case Hs.Watch:
          return at(Icon.Eye, 0.62, 0xffab2e);
        case Hs.Guest:
          return i % 2 ? at(Icon.Note, 0.55, 0xffd48a) : undefined;
        default:
          if (h.gauge > 0.04 || h.st === Hs.Doubt || h.st === Hs.Inspect) at(Icon.Doubt, 0.78 + h.gauge * 0.3, h.gauge > 0.7 ? 0xff5a3d : 0xffb23e, Math.max(0.02, h.gauge), true);
      }
    });
    s.props.forEach((p, i) => {
      if (p.st === PropSt.Home || !near(p.x, p.y)) return;
      const def = PROPS[p.k]!;
      if (p.guest >= 0 && def.cabin) this.fx.bubble(Icon.Lock, p.x, def.h + 0.6 + bob, -p.y, 0.6, 0xffffff);
      if (p.k === s.whim && !s.whimDone && s.phase === Phase.Night) this.fx.bubble(Icon.Star, p.x + (p.guest >= 0 ? 0.75 : 0), def.h + (this.crabs.shells.has(i) ? 0.9 : 0.62) + bob, -p.y, 0.62, 0xffd23e);
    });
    for (const o of this.worth) this.fx.bubble((me && hasMue(me.mues, "deco") ? Icon.WorthDeco : Icon.Worth) + o.size, o.x, o.y + bob, o.z, 0.62, o.heavy ? 0xffb85a : 0xfff3dc);
    // « Hé ! » : un équipier appelle à l'aide devant quelque chose de trop lourd pour lui.
    for (const c of s.crabs) if (c.signal > 0 && c.slot !== this.mySlot && c.shell < 0 && s.props.some((p) => p.st === PropSt.Rest && PROPS[p.k]!.size > capacity(c, s.level, 0) && PROPS[p.k]!.size >= 3 && Math.hypot(p.x - c.x, p.y - c.y) < 3.5)) this.fx.bubble(Icon.Call, this.crabs.at[c.slot]!.x, this.crabs.at[c.slot]!.y + 0.8, this.crabs.at[c.slot]!.z, 1.3, 0xffffff);
  }

  /** Vie continue : traînées, notes, étincelles d'essorage, pas dans les flaques. */
  private ambient(s: Scene, dt: number, near: (x: number, y: number) => boolean): void {
    if (FAST) return;
    const often = (perSec: number) => Math.random() < (perSec * dt) / 1000;
    for (const c of s.crabs) {
      const at = this.crabs.at[c.slot]!;
      if (c.boost > 0 && c.shell >= 0) {
        this.fx.emit({ x: at.x + (Math.random() - 0.5) * 0.5, y: 0.4 + Math.random() * 0.4, z: at.z + (Math.random() - 0.5) * 0.5, life: 700, size: 0.7, grow: 1.6, color: c.boostK === 1 ? 0xf3f0ff : 0xbfe6ff, a: 0.7, vy: 0.3 });
      } else if (c.fly >= 0 && often(40)) this.fx.emit({ x: at.x, y: at.y, z: at.z, life: 420, size: 0.25, color: 0xfff0d8, a: 0.6 });
      else if (Math.hypot(c.vx, c.vy) > 3 && often(12)) this.fx.emit({ x: at.x, y: 0.08, z: at.z, life: 380, size: 0.22, grow: 0.6, color: 0xb6a6c4, a: 0.35, vy: 0.3 });
    }
    for (const p of s.props) {
      if (p.on <= 0 || !near(p.x, p.y)) continue;
      const def = PROPS[p.k]!;
      if (often(def.power === "danse" ? 2.2 : 1.6)) this.fx.ring(p.x, 0.07 + def.h * 0.4, -p.y, POWERS[def.power].range * 0.4, def.power === "danse" ? 0xff6fa8 : 0x7fe6ff, 900);
      if (def.power === "danse" && often(5)) this.fx.emit({ x: p.x + Math.random() - 0.5, y: def.h, z: -p.y, vy: 1.4, vx: Math.random() - 0.5, life: 1200, size: 0.16, color: [0xff6fa8, 0xffd23e, 0x7fe6ff][Math.floor(Math.random() * 3)]!, kind: 2, spin: 4 });
      if (def.id === "dab" && often(16)) this.fx.emit({ x: p.x, y: 1, z: -p.y + 0.4, vy: 3 + Math.random(), vx: (Math.random() - 0.5) * 4, vz: Math.random() * 3, life: 1700, size: 0.24, color: 0x9be08a, kind: 2, spin: 9, fall: 6 });
    }
  }

  /** Gerbe d'eau dans le canal. */
  plouf(x: number, z: number): void {
    this.fx.burst(x, -0.8, z, 46, { speed: 4, up: 8.5, life: 1100, size: 0.27, colors: [0xbfe6ff, 0xffffff, 0x7cc4ff], fall: 14 });
    this.fx.ring(x, -0.95, z, 2.8, 0xbfe6ff, 900);
  }

  /** Ce qu'un événement ajoute à l'image. */
  play(e: GameEvent, s: Scene, now: number): void {
    const h = s.humans[e.h];
    const c = this.crabs.at[e.h];
    const p = s.props[e.n];
    const mine = e.h === this.mySlot;
    switch (e.e) {
      case "enter":
        this.pop.set(e.n, now);
        this.crabs.thump(e.h, 3.4);
        if (c) this.fx.burst(c.x, 0.1, c.z, 8, { speed: 2.4, up: 0.6, life: 380, size: 0.32, colors: [0xcdbfe0], a: 0.55, grow: 0.8 });
        break;
      case "leave":
        if (p) {
          this.pop.set(e.n, now);
          this.fx.burst(p.x, 0.2, -p.y, 7, { speed: 2, up: 1.2, life: 360, size: 0.28, colors: [0xcdbfe0], a: 0.5 });
        }
        break;
      case "home":
        this.fx.burst(NEST.x, 0.6, -NEST.y, 34, { speed: 4.6, up: 6.5, life: 1500, size: 0.17, colors: [0xffd23e, 0xff6fa8, 0x7fe6ff, 0xfff3dc, 0xff8a4a], kind: 2, fall: 11 });
        this.fx.ring(NEST.x, 0.12, -NEST.y, 4.2, 0xffb23e, 700);
        break;
      case "power": {
        if (!p) break;
        const def = PROPS[p.k]!;
        const x = p.x;
        const z = -p.y;
        this.pop.set(e.n, now);
        const range = POWERS[def.power].range;
        if (def.power === "clang") {
          for (let i = 0; i < 3; i++) this.fx.ring(x, 0.1 + i * 0.12, z, range * (0.35 + i * 0.3), 0xfff3dc, 560 + i * 130);
          this.crabs.thump(e.h, 5);
          if (mine) this.shake = Math.max(this.shake, 0.16);
        } else if (def.power === "flash") {
          this.fx.ring(x, 0.2, z, range, 0xffffff, 380);
          this.fx.burst(x, def.h * 0.8, z, 26, { speed: 9, up: 2, life: 420, size: 0.5, colors: [0xfff6c0, 0xffffff], kind: 1 });
        } else if (def.power === "fumee") this.fx.burst(x, 0.5, z, 34, { speed: 3.4, up: 0.9, life: 1900, size: 1.3, grow: 1, colors: [0xb8aecb, 0xa59abb], a: 0.7 });
        else if (def.power === "flaque") this.fx.burst(x, def.h * 0.6, z, 20, { speed: 2.6, up: 3.6, life: 700, size: 0.13, colors: def.id === "bonbons" ? [0xff6f9c, 0xffc23e, 0x7cc4ff] : [0x9fdcff, 0xe6f7ff], kind: def.id === "bonbons" ? 2 : 0, fall: 12 });
        else if (def.power === "jet") {
          this.fx.burst(x, 0.5, z, 22, { speed: 4, up: 1, life: 900, size: 0.8, grow: 1.4, colors: [0xf3f0ff], a: 0.75 });
          if (mine) this.shake = Math.max(this.shake, 0.2);
        } else this.fx.ring(x, 0.12, z, range, def.power === "danse" ? 0xff6fa8 : 0x7fe6ff, 620);
        break;
      }
      case "dive": {
        const out = this.city.exits[Math.min(2, s.night) - 1];
        for (const p2 of [NEST, ...(out ? [out] : [])]) this.fx.burst(p2.x, 0.2, -p2.y, 16, { speed: 2.4, up: 3.4, life: 620, size: 0.24, colors: [0xffb27a, 0xcdbfe0], a: 0.7, fall: 9 });
        break;
      }
      case "pinch":
        if (c) this.fx.ring(c.x, 0.25, c.z, 0.8, 0xffffff, 200);
        break;
      case "bump":
        if (c) this.fx.burst(c.x, 0.4, c.z, 12, { speed: 5, up: 2, life: 420, size: 0.18, colors: [0xffd23e, 0xffffff], kind: 1 });
        if (mine) this.shake = Math.max(this.shake, 0.32);
        break;
      case "crush":
        if (c) this.fx.burst(c.x, 0.5, c.z, 15, { speed: 5.5, up: 5, life: 1200, size: 0.26, colors: [0x9a5b34, 0x5d3423, 0xf3e6cf, 0xd8432f], kind: 2, fall: 13 });
        if (mine) this.shake = Math.max(this.shake, 0.4);
        break;
      case "trip":
      case "slip":
      case "miss":
      case "dumped":
      case "knock":
      case "slippery":
        if (h) this.fx.burst(h.x, 0.3, -h.y, 16, { speed: 3.6, up: 1.6, life: 560, size: 0.42, colors: [0xcdbfe0, 0xe9dff5], a: 0.65, grow: 0.7 });
        break;
      case "pinched":
        if (h) this.fx.burst(h.x, 0.4, -h.y, 12, { speed: 4, up: 3, life: 480, size: 0.2, colors: [0xffd23e, 0xff6f4a], kind: 1 });
        break;
      case "kick":
        if (h) this.fx.burst(h.x + Math.cos(h.dir) * 0.6, 0.3, -h.y - Math.sin(h.dir) * 0.6, 12, { speed: 4.5, up: 2, life: 420, size: 0.2, colors: [0xffffff, 0xffd23e], kind: 1 });
        break;
      case "caught":
        if (h) this.fx.burst(h.x, 1.2, -h.y, 18, { speed: 4, up: 3, life: 600, size: 0.24, colors: [0xffffff, 0xffb23e], kind: 1 });
        if (e.n === this.mySlot) this.shake = 0.5;
        break;
      case "splash":
        if (c) {
          this.fx.burst(c.x, 0.3, c.z, 16, { speed: 2.6, up: 3, life: 600, size: 0.14, colors: [0xbfe6ff, 0xffffff], fall: 12 });
        }
        break;
      case "grow":
        for (const a of this.crabs.at) if (a) this.fx.burst(a.x, 0.4, a.z, 18, { speed: 2.4, up: 4.5, life: 1100, size: 0.3, colors: [0xffd23e, 0xfff3dc], kind: 1 });
        break;
      case "music":
        for (const x of s.humans) if (x.st === Hs.Dance) this.fx.burst(x.x, 2, -x.y, 4, { speed: 1, up: 1.6, life: 900, size: 0.16, colors: [0xff6fa8, 0xffd23e], kind: 2 });
        break;
    }
  }

  /** Ce qui se dresse entre la caméra et mon crabe s'efface en douceur, d'un bloc. */
  private unveil(s: Scene, slot: number, dt: number): void {
    const c = s.crabs[slot]!;
    const def = c.shell >= 0 && s.props[c.shell] ? PROPS[s.props[c.shell]!.k]! : null;
    const r = def ? def.r : 0.5;
    const hide = s.phase === Phase.Night && !this.cinema && c.fly < 0;
    for (const o of this.town.screens) {
      // La caméra regarde vers le nord, d'en haut : un décor de hauteur h cache ce qui le suit sur 0,75 h environ.
      const behind = c.y - (o.y - o.hd);
      const over = hide && o.mesh.visible && Math.abs(c.x - o.x) < o.hw + r + 0.25 && behind > -0.2 && c.y - r - (o.y + o.hd) < o.h * 0.75;
      // Les grands toits au sud mangent la rue : ceux d'à côté s'allègent aussi.
      const beside = hide && o.h > 3.6 && !over && behind > 0 && behind < 12 && Math.abs(c.x - o.x) < o.hw + 9;
      const want = over ? 0.14 : beside ? 0.4 : 1;
      let g = this.ghosts.find((x) => x.of === o);
      if (!g && want === 1) continue;
      if (!g) {
        g = this.ghosts.find((x) => !x.of);
        if (!g) continue;
        g.of = o;
        o.mesh.material = g.mat;
        o.mesh.renderOrder = 5;
        g.depth.geometry = o.mesh.geometry;
        g.depth.visible = true;
      }
      o.alpha += (want - o.alpha) * Math.min(1, dt * 9);
      if (want === 1 && o.alpha > 0.985) {
        o.alpha = 1;
        o.mesh.material = this.town.solid;
        o.mesh.renderOrder = 0;
        g.depth.visible = false;
        g.of = null;
        continue;
      }
      g.mat.opacity = o.alpha;
      g.depth.position.copy(o.mesh.position);
      g.depth.scale.copy(o.mesh.scale);
      g.depth.visible = o.mesh.visible;
    }
  }

  private moveCamera(s: Scene, slot: number, dt: number): void {
    const c = s.crabs[slot]!;
    const at = this.crabs.at[slot]!;
    const def = c.shell >= 0 && s.props[c.shell] ? PROPS[s.props[c.shell]!.k]! : null;
    // Regarder où l'on va. Vers le sud la perspective raccourcit la vue, et c'est là qu'on rentre, chargé :
    // la caméra y prend de l'avance, en douceur pour ne pas balancer à chaque demi-tour.
    const lazy = 1 - Math.exp(-dt * 2.6);
    this.ahead.x += (c.vx * 0.3 - this.ahead.x) * lazy;
    this.ahead.z += ((c.vy < 0 ? -c.vy * 0.5 : -c.vy * 0.12) + (def ? 0.5 : 0) - this.ahead.z) * lazy;
    let tx = at.x + this.ahead.x;
    let tz = at.z + this.ahead.z + 0.5;
    let want = 16.5 + s.level * 1.0 + (def ? def.size * 0.55 : 0);
    if (c.fly >= 0) want += 6 * Math.sin(c.fly * Math.PI);
    // Poursuivi : on prend du recul, pour voir par où fuir.
    this.fear += ((s.humans.some((h) => h.who === slot && (h.st === Hs.Chase || h.st === Hs.Grab)) ? 1 : 0) - this.fear) * Math.min(1, dt * 2.5);
    want += this.fear * 2.4;
    if (s.phase !== Phase.Night) {
      tx = s.phase === Phase.Over ? Math.sin(performance.now() * 0.00016) * 11 : 0;
      tz = 0.6;
      want = 17;
    }
    // Au bord du canal, on regarde la ville plutôt que l'eau.
    if (s.phase === Phase.Night && c.fly < 0) tz = Math.max(Math.min(tz, -2.6), at.z - 2);
    want *= this.zoom;
    const far = Math.hypot(tx - this.look.x, tz - this.look.z) > 30;
    const k = far ? 1 : 1 - Math.exp(-dt * 8);
    this.look.x += (Math.max(-15.5, Math.min(15.5, tx)) - this.look.x) * k;
    this.look.z += (tz - this.look.z) * k;
    this.dist += (want - this.dist) * (1 - Math.exp(-dt * 2.4));
    this.shake *= Math.exp(-dt * 7);
    const sx = (Math.random() - 0.5) * this.shake;
    const sy = (Math.random() - 0.5) * this.shake;
    const pitch = 0.95;
    this.camera.position.set(this.look.x + sx, Math.sin(pitch) * this.dist + sy, this.look.z + Math.cos(pitch) * this.dist);
    this.camera.lookAt(this.look.x + sx, 0.5 + sy, this.look.z);
    const film = this.cinema;
    if (film) {
      const flat = Math.cos(film.pitch) * film.dist;
      this.look.set(film.x, 0, -film.y);
      this.dist = film.dist;
      this.camera.position.set(film.x + Math.sin(film.yaw) * flat, film.h + Math.sin(film.pitch) * film.dist, -film.y + Math.cos(film.yaw) * flat);
      this.camera.lookAt(film.x, film.h, -film.y);
    }
    this.camera.updateMatrixWorld();
    // La lune suit la caméra, par pas entiers : les ombres ne tremblent pas.
    const step = 0.5;
    const lx = Math.round(this.look.x / step) * step;
    const lz = Math.round(this.look.z / step) * step;
    this.moon.position.set(lx - 7, 17, lz + 7);
    this.moon.target.position.set(lx, 0, lz);
  }

  /** Point du sol sous la souris, en coordonnées de jeu. */
  ground(clientX: number, clientY: number): { x: number; y: number } | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    v3.set(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2, 0.5).unproject(this.camera).sub(this.camera.position);
    if (v3.y > -0.01) return null;
    const t = (0.3 - this.camera.position.y) / v3.y;
    return { x: this.camera.position.x + v3.x * t, y: -(this.camera.position.z + v3.z * t) };
  }

  /** Position à l'écran (px) d'un point du monde, ramenée au bord s'il est dehors. */
  project(x: number, h: number, y: number, margin = 46, inside = false): Marker {
    v3.set(x, h, -y).project(this.camera);
    const w = this.host.clientWidth;
    const hh = this.host.clientHeight;
    const behind = v3.z > 1;
    let px = ((behind ? -v3.x : v3.x) * 0.5 + 0.5) * w;
    let py = (0.5 - (behind ? -v3.y : v3.y) * 0.5) * hh;
    const off = behind || px < margin || py < margin || px > w - margin || py > hh - margin;
    if (off) {
      const dx = px - w / 2;
      const dy = py - hh / 2;
      const k = Math.min((w / 2 - margin) / Math.max(1, Math.abs(dx)), (hh / 2 - margin) / Math.max(1, Math.abs(dy)));
      px = w / 2 + dx * Math.min(1, k);
      py = hh / 2 + dy * Math.min(1, k);
    }
    // Un repère au bord reste hors des textes : sous le score et le chrono, au-dessus des commandes.
    if (inside && (off || py < 176 || py > hh - 128 || px < 128 || px > w - 128)) {
      px = Math.max(128, Math.min(w - 128, px));
      py = Math.max(206, Math.min(hh - 128, py));
    }
    return { x: px, y: py, off };
  }

  destroy(): void {
    this.ro.disconnect();
    this.post?.dispose();
    for (const g of this.ghosts) {
      if (g.of) g.of.mesh.material = this.town.solid;
      g.mat.dispose();
    }
    (this.ghosts[0]?.depth.material as THREE.Material | undefined)?.dispose();
    this.town.dispose();
    this.crowd.dispose();
    this.crabs.dispose();
    this.fx.dispose();
    for (const b of this.shells) b.dispose();
    this.rings.geometry.dispose();
    (this.rings.material as THREE.Material).dispose();
    this.rings.dispose();
    this.here.geometry.dispose();
    this.here.material.dispose();
    this.mat.dispose();
    this.light.pools.value.dispose();
    this.moon.dispose();
    this.hemi.dispose();
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.host.replaceChildren();
    stopReporting("ville");
  }
}
