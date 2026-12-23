import * as THREE from "three";
import { CLASSES, MAP_IDS, MAX_ACTORS, Cls, Gate, PLATFORM, PROPS, Phase, Prize, St, TALL, TRACK, Team, Train, eyeOf, fieldOf, loadMap, movingOf, propRadius, type ActorPose, type GameEvent, type MapDef, type Scene, type Solid, type Space } from "@tripot/shared/theheist";
import { reportFrame, stopReporting } from "../../perf.js";
import { FAST, qualityPref } from "../common/prefs.js";
import { Pace, firstLevel, pixelRatio } from "../common/three/pace.js";
import { Surface, type Room } from "../common/matter/surface.js";
import { PostFx } from "../common/three/postfx.js";
import { Moonbeams } from "./light/beams.js";
import { Grounds } from "./light/grounds.js";
import { HUSH, Nightfall } from "./light/night.js";
import { ROOMS, SHEETS_OF, fineMatter } from "./matters.js";
import { AMBIANCES } from "./ambiance.js";
import { buildDetails, type DetailSet } from "./details.js";
import { disposeBackdrop, loadBackdrop, type Backdrop } from "./fonds.js";
import { Effects, Spots } from "./fx.js";
import { Objects, model, pose } from "./objects.js";
import { Heroes } from "./heroes.js";
import { Sight } from "./sight.js";
import { People } from "./people.js";
import { buildCasinoDetails, type MapDetails } from "./details-casino.js";
import { buildRueDetails } from "./details-rue.js";
import { Doors } from "./doors.js";
import { Gear, PRIZE } from "./gear.js";
import { Lamps } from "./lamps.js";
import { Passages } from "./passages.js";
import { Light, bakeSome, buildPlace, type Place } from "./place.js";

/*
 * La scène 3D : caméra derrière l'épaule, lieu, objets, personnages. Elle ne décide de rien, elle montre
 * l'image que lui donne le client réseau. Tout est créé à l'ouverture ou au changement de lieu.
 */

/**
 * Mêmes crans et même régulateur que les plateaux. Le dernier vise un laptop à puce graphique intégrée :
 * pixels plafonnés, pas de post-traitement, silhouettes allégées. L'éclairage dit la même chose à tous les crans. `rest` : temps sans rien qui bouge après lequel on
 * ne dessine plus.
 */
const LEVELS = [
  { name: "haute", post: true, ratio: 1.5, pixels: 9_000_000, rest: 60_000 },
  { name: "moyenne", post: true, ratio: 1, pixels: 2_100_000, rest: 60_000 },
  { name: "basse", post: false, ratio: 1, pixels: 1_300_000, rest: 6_000 },
] as const;
const LOWEST = LEVELS.length - 1;
/** La qualité automatique allège la matière avant de changer de cran : quatre pas par cran. */
const TRIMS = 4;
const LEVEL_OF = { auto: 0, haute: 0, moyenne: 1, basse: 2 } as const;
const AUTO_KEY = "tripot.theheist.cran";

const EVERYWHERE = new THREE.Frustum(...[1, -1].flatMap((s) => [0, 1, 2].map((a) => new THREE.Plane(new THREE.Vector3().setComponent(a, s), 1e4))) as [THREE.Plane, THREE.Plane, THREE.Plane, THREE.Plane, THREE.Plane, THREE.Plane]);
const CALM_AFTER = 1500;
const CALM_FRAME = 1000 / 24;
const HOLD_MS = 4000;
const COMPILE_MS = 800;
const FADE_MS = 450;

/** Objets sur pieds : la lumière passe dessous. */
const LEGGED = new Set(["chaise", "tabouret", "banc", "chariot", "chevalet"]);

/** « Réduire les animations » : ni secousse, ni survol tournant, ni lumière qui bat. */
const CALM = matchMedia("(prefers-reduced-motion: reduce)");

const v = new THREE.Vector3();
const v2 = new THREE.Vector3();
const m = new THREE.Matrix4();
const buffer = new THREE.Vector2();

export interface Look {
  yaw: number;
  pitch: number;
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(62, 1, 0.08, 180);
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0x808080, 1);
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  private readonly fx = new Effects();
  private place: Place | null = null;
  private objects: Objects | null = null;
  private details: DetailSet | null = null;
  private people: People | null = null;
  private loots: { full: THREE.Object3D; empty: THREE.Object3D }[] = [];
  private map: MapDef | null = null;
  /** Les lampes sont dans leur état du moment : au premier affichage, elles s'y mettent d'un coup. */
  private lit = false;
  private space: Space | null = null;
  private readonly spots = new Spots();
  private gear: Gear | null = null;
  private lamps: Lamps | null = null;
  private passages: Passages | null = null;
  /** Habillage du lieu, et l'état des lampes qu'il montre. */
  private dressing: MapDetails | null = null;
  private heroes: Heroes | null = null;
  private backdrop: Backdrop | null = null;
  private lampsShown = new Int8Array(0);
  private readonly doors = new Doors();
  /** Feuilles et sonde des matières travaillées ; absentes, celles d'avant. */
  private surface: Surface | null = null;
  private grounds: Grounds | null = null;
  private nightfall: Nightfall | null = null;
  private beams: Moonbeams | null = null;
  private sight: Sight | null = null;
  /** La sonde attend que le lieu soit meublé. */
  private probeAt = 0;
  private probeWarm = false;
  /** Tables du décor, qui font de l'ombre comme les objets. */
  private tables: readonly Solid[] = [];
  private building = 0;
  private post: PostFx | null = null;
  private quality = 0;
  private pace: Pace | null = null;
  private pending: { level: number; step: number; urgent: boolean; since: number } | null = null;
  private activeAt = performance.now();
  private drawnAt = 0;
  private readonly ro: ResizeObserver;
  /** Caméra : distance réelle, hauteur d'épaule, secousse. */
  private dist = 3.4;
  private lift = 1.5;
  private side = 0.5;
  private crowd = 0;
  private readonly eye = new THREE.Vector3();
  private shake = 0;
  private time = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly proj = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly mark: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly pops = new Map<string, number>();
  private readonly dust: number[] = new Array(MAX_ACTORS).fill(0);
  private lastEvent = 0;
  private rain = 0;
  /** Vue d'en haut : ancienne caméra, gardée pour comparer et pour le survol. */
  above = false;
  /** Prise de vue imposée (affiche) : d'où, vers où, et l'ouverture. Même repère que les règles. */
  shot: { from: [number, number, number]; to: [number, number, number]; fov: number } | null = null;

  constructor(
    private readonly host: HTMLElement,
    private readonly colors: () => readonly number[],
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.info.autoReset = false;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    host.append(this.renderer.domElement);
    // Carte graphique perdue puis rendue : Three renvoie tout, sauf les feuilles et la sonde, dont la mémoire ne garde rien.
    this.renderer.domElement.addEventListener("webglcontextrestored", () => {
      this.surface?.dispose();
      this.surface = null;
      this.applyMatter();
    });
    const ring = new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2);
    this.mark = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }));
    this.mark.visible = false;
    this.mark.renderOrder = 6;
    this.scene.add(this.hemi, this.sun, this.sun.target, this.fx.group, this.spots.mesh, this.doors.group, this.mark);
    this.scene.fog = new THREE.Fog(0, 10, 100);
    this.applyQuality();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
  }

  // --- Lieu ----------------------------------------------------------------------------------------------

  private hung: Hung[] = [];
  /** Équipiers trop près de la caméra, par place. */
  private readonly blur = new Uint8Array(16);
  private open(def: MapDef): void {
    this.building++;
    this.place?.dispose();
    this.objects?.dispose();
    this.people?.dispose();
    if (this.gear) this.scene.remove(this.gear.group), this.gear.dispose();
    if (this.lamps) this.scene.remove(this.lamps.group), this.lamps.dispose();
    if (this.passages) this.scene.remove(this.passages.group), this.passages.dispose();
    if (this.dressing) this.scene.remove(this.dressing.group), this.dressing.dispose();
    if (this.heroes) this.scene.remove(this.heroes.group), this.heroes.dispose();
    if (this.backdrop) this.backdrop.dispose?.(), (this.backdrop = null);
    for (const o of [this.place?.group, this.objects?.group, this.people?.group, ...this.loots.flatMap((l) => [l.full, l.empty])]) if (o) this.scene.remove(o);
    this.people = null;
    this.map = def;
    const { space } = loadMap(def.id, def.small);
    this.space = space;
    this.hung = [
      ...def.signs.map((g): Hung => [g.x, g.y, g.z, Math.abs(Math.sin(g.dir)) > 0.5 ? g.w / 2 : 0.06, Math.abs(Math.sin(g.dir)) > 0.5 ? 0.06 : g.w / 2, g.w / 8]),
      ...(def.id === "casino" ? [CLOCK] : []),
    ];
    const amb = AMBIANCES[def.id];
    const light = new Light(def);
    this.lit = false;
    this.stopped = "";
    light.detail(LEVELS[this.quality]!.name);
    if (this.grounds) this.scene.remove(this.grounds.mesh), this.grounds.dispose();
    this.grounds = null;
    this.nightfall?.dispose();
    this.nightfall = null;
    if (this.beams) this.scene.remove(this.beams.mesh), this.beams.dispose();
    this.beams = null;
    if (ROOMS[def.id] && fineMatter.get() && !FAST) {
      // Chaque lieu a ses feuilles ; ce que la qualité a déjà allégé le reste.
      if (this.surface && this.surface.names !== SHEETS_OF[def.id]) this.surface.dispose(), (this.surface = null);
      if (!this.surface) (this.surface = new Surface(this.renderer, SHEETS_OF[def.id])), this.surface.trim((this.pace?.level ?? 0) % TRIMS);
      this.loadSheets();
      this.nightfall = new Nightfall(def, HUSH[def.id]!);
      light.surface = { ...this.surface.uniforms, ...this.nightfall.uniforms };
      this.grounds = new Grounds(def, fieldOf(def), { ...light.uniforms, ...this.nightfall.uniforms }, light.level);
      this.scene.add(this.grounds.mesh);
      if (this.nightfall.h.pane) {
        this.beams = new Moonbeams({ ...light.uniforms, ...this.nightfall.uniforms }, 0.011);
        this.beams.detail(LEVELS[this.quality]!.name);
        this.scene.add(this.beams.mesh);
      }
      this.probeAt = 3;
    }
    this.objects = new Objects(light);
    this.sight?.dispose();
    const sight = (this.sight = new Sight(def));
    sight.setLow(this.quality === LOWEST);
    this.place = buildPlace(def, space, light, this.objects.material, (o) => sight.adopt(o));
    this.gear = new Gear(def, space, this.objects.material);
    this.lamps = new Lamps(def, space, this.objects.material);
    this.scene.add(this.place.group, this.objects.group, this.gear.group, this.lamps.group);
    this.passages = new Passages(def.id, def.gates, this.objects.material, this.place.glass);
    this.scene.add(this.passages.group);
    this.details = buildDetails(def.id, light);
    this.details.setLow(this.quality === LOWEST);
    this.place.group.add(this.details.group);
    this.dressing = def.id === "casino" ? buildCasinoDetails(this.objects.material) : def.id === "rue" ? buildRueDetails(this.objects.material) : null;
    this.lampsShown = new Int8Array(def.lamps.length).fill(-1);
    if (this.dressing) this.dressing.setLow(this.quality === LOWEST), this.scene.add(this.dressing.group), this.dressing.parts.forEach((p) => sight.part(p));
    const furniture = this.place.group;
    this.heroes = new Heroes(def, this.place.light, () => furniture.getObjectByName("table_roulette"), (o) => sight.adopt(o));
    this.heroes.setLow(this.quality === LOWEST);
    this.scene.add(this.heroes.group);
    this.scene.background = new THREE.Color(amb.back);
    Object.assign(this.scene.fog as THREE.Fog, { near: amb.fog[1], far: amb.fog[2] });
    (this.scene.fog as THREE.Fog).color.setHex(amb.fog[0]);
    // Le lieu a son propre éclairage (light/). Ces deux-là n'éclairent que les immeubles du fond, sous la même nuit.
    const { sky, ground, moon } = amb.night;
    this.hemi.color.setHex(sky[0]).multiplyScalar(sky[1]);
    this.hemi.groundColor.setHex(ground[0]).multiplyScalar(ground[1]);
    this.hemi.intensity = Math.PI;
    this.sun.color.setHex(moon?.color ?? 0);
    this.sun.intensity = (moon?.power ?? 0) * Math.PI;
    if (moon) this.sun.position.set(moon.from[0], moon.from[2], -moon.from[1]);
    this.setShade();
    this.buildLoots(def);
    this.tables = def.solids.filter((q) => q.look === "tapis" || q.look === "roulette");
    this.doors.open(def.exits);
    const id = this.building;
    void this.objects.load();
    const { place } = this;
    const inside = this.objects.material;
    void loadBackdrop(def.id, inside, this.quality === LOWEST).then((f) => {
      if (id !== this.building) return disposeBackdrop(f, inside);
      this.backdrop = f;
      place.group.add(f.group);
      place.roofs.add(f.roofs);
      for (const o of [...f.group.children, ...f.roofs.children]) if (o.userData.fixed) sight.adopt(o as THREE.InstancedMesh);
    });
    void People.load(this.place.light, this.quality).then((p) => {
      if (id !== this.building) return p.dispose();
      this.people = p;
      p.at(def, space);
      p.setLevel(this.quality);
      this.scene.add(p.group);
    });
    this.wake();
  }

  /** Rouvre le lieu avec l'autre jeu de matières. */
  applyMatter(): void {
    if (this.map) this.map = null;
    this.wake();
  }
  private sheetSide(): 512 | 1024 {
    return this.quality === 0 ? 1024 : 512;
  }
  /** Les matières arrivent quand elles peuvent ; en cas d'échec, on redemande un peu plus tard. */
  private loadSheets(tries = 4): void {
    const s = this.surface;
    void s?.load(this.sheetSide()).catch(() => tries > 0 && setTimeout(() => s === this.surface && this.loadSheets(tries - 1), 4000));
  }
  private warmProbe(): void {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.probeWarm = true;
    this.renderer.setRenderTarget(target);
    const ready = this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    void ready.finally(() => ((this.probeWarm = false), target.dispose()));
  }
  /** Prend la sonde une fois le lieu meublé : lampes allumées, personnages et objets absents. */
  private probe(s: Scene): void {
    const room = ROOMS[s.map.id];
    if (!room || !this.surface || !this.place) return;
    const { light } = this.place;
    const { box: b, at } = room;
    const hidden = [this.objects?.group, this.people?.group, this.grounds?.mesh, this.beams?.mesh, this.spots.mesh, this.mark, this.fx.group, light.air.group].filter((o): o is THREE.Mesh => !!o && o.visible);
    for (const o of hidden) o.visible = false;
    // La sonde voit tout : ce qu'un mur cachait à la caméra compte dans ses reflets.
    if (this.sight) (this.sight.off = true), this.sight.frame(this.camera, EVERYWHERE, 0);
    const roofs = this.place.roofs.visible;
    this.place.roofs.visible = true;
    light.settle({ ...s.light, lamps: new Uint8Array(s.map.lamps.length).fill(1), torches: [], flashes: [] });
    light.refresh();
    light.frame(this.renderer, this.camera, { lamps: new Uint8Array(s.map.lamps.length).fill(1), torches: [], flashes: [] }, { x: at[0], y: at[1], z: 0, night: 0 }, 0);
    const box: Room = { low: new THREE.Vector3(b[0], b[2], -b[4]), high: new THREE.Vector3(b[3], b[5], -b[1]), at: new THREE.Vector3(at[0], at[2], -at[1]) };
    // La sonde garde la lumière telle quelle.
    this.nightfall?.grade.set(0, 0);
    this.surface.look(this.scene, box);
    this.place.roofs.visible = roofs;
    for (const o of hidden) o.visible = true;
    light.settle(s.light);
  }

  private setShade(): void {
    if (this.post && this.map) this.post.shade.set(...AMBIANCES[this.map.id].shade);
  }

  /** Vitrines : pleines, elles s'éclairent de l'intérieur ; vides, elles s'éteignent. */
  private buildLoots(def: MapDef): void {
    const wood = new THREE.MeshLambertMaterial({ color: 0x5a3b2a });
    const lit = new THREE.MeshBasicMaterial({ color: 0xffd98f });
    const off = new THREE.MeshLambertMaterial({ color: 0x3b3530 });
    const glass = new THREE.MeshBasicMaterial({ color: 0xe8f4ff, transparent: true, opacity: 0.22, depthWrite: false });
    const base = new THREE.BoxGeometry(1.2, 0.7, 0.6).translate(0, 0.35, 0);
    const pane = new THREE.BoxGeometry(1.18, 0.4, 0.58).translate(0, 0.9, 0);
    const tray = new THREE.BoxGeometry(1.1, 0.04, 0.5).translate(0, 0.73, 0);
    const jewel = new THREE.OctahedronGeometry(0.08);
    this.loots = [def.target].map((l) => {
      const full = new THREE.Group();
      const empty = new THREE.Group();
      full.add(new THREE.Mesh(base, wood), new THREE.Mesh(tray, lit), new THREE.Mesh(pane, glass));
      for (let i = 0; i < 4; i++) {
        const j = new THREE.Mesh(jewel, new THREE.MeshBasicMaterial({ color: [0xff6f61, 0xffffff, 0x7cc4ff, 0xffe08a][i]! }));
        j.position.set(-0.39 + i * 0.26, 0.85, 0);
        full.add(j);
      }
      empty.add(new THREE.Mesh(base, wood), new THREE.Mesh(tray, off), new THREE.Mesh(pane, glass));
      for (const g of [full, empty]) {
        g.applyMatrix4(pose(m, l.x, l.y, l.z, l.dir));
        g.traverse((o) => void (o.castShadow = o instanceof THREE.Mesh && o.material === wood));
        this.scene.add(g);
      }
      return { full, empty };
    });
    const id = this.building;
    void Promise.all([model(`socle_${PRIZE[def.id]}`)]).then((sets) => {
      if (id !== this.building || !this.objects) return;
      const mat = this.objects.material;
      this.loots.forEach((g, i) => {
        const parts = sets[i % sets.length];
        if (!parts) return;
        for (const [k, node] of [["full", "plein"], ["empty", "vide"]] as const) {
          const geo = parts.get(node);
          if (!geo) continue;
          g[k].clear();
          const mesh = new THREE.Mesh(geo, mat);
          mesh.castShadow = mesh.receiveShadow = true;
          g[k].add(mesh);
        }
      });
    });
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
    this.pace = q === "auto" && !FAST ? new Pace(level * TRIMS, LEVELS.length * TRIMS - 1) : null;
    this.surface?.trim(0);
    this.setLevel(level);
    this.wake();
  }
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
    if (l.post && !this.post) (this.post = new PostFx(this.renderer)), this.setShade();
    if (!l.post) {
      this.post?.dispose();
      this.post = null;
    }
    this.place?.light.detail(l.name);
    this.beams?.detail(l.name);
    if (this.place?.light.surface) this.loadSheets();
    this.fx.sparse = level === LOWEST;
    this.people?.setLevel(level);
    this.details?.setLow(level === LOWEST);
    this.dressing?.setLow(level === LOWEST);
    this.heroes?.setLow(level === LOWEST);
    this.sight?.setLow(level === LOWEST);
    this.backdrop?.setLow?.(level === LOWEST);
    this.resize();
  }
  private watch(dt: number, now: number): void {
    if (!this.pace || this.pending || dt > 400) return;
    const next = this.pace.frame(dt);
    if (!next) return;
    // Une machine à la peine, ou un lieu sans matière à alléger : on saute droit au cran suivant.
    const down = next.level > this.pace.level;
    const whole = next.urgent || !this.place?.light.surface;
    const step = !whole ? next.level : down ? Math.min(LEVELS.length * TRIMS - 1, (this.quality + 1) * TRIMS) : Math.max(0, this.quality - 1) * TRIMS;
    const level = Math.floor(step / TRIMS);
    if (level === this.quality) return this.surface?.trim(step % TRIMS), this.pace.moved(step);
    this.pending = { level, step, urgent: next.urgent, since: now };
    this.warmUp(level);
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
  /** Change de cran sous un court fondu, hors du feu de l'action. */
  private switchLevel(now: number, busy: boolean): void {
    const p = this.pending;
    if (!p || !this.pace || now - p.since < COMPILE_MS) return;
    if (busy && !(p.level > this.quality && (p.urgent || now - p.since > HOLD_MS))) return;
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
    this.surface?.trim(p.step % TRIMS);
    this.pace.moved(p.step);
    localStorage.setItem(AUTO_KEY, String(p.level));
  }
  wake(): void {
    this.activeAt = performance.now();
  }
  /** Faut-il sauter cette image ? `still` : plus rien ne bouge (pause, fin de partie). */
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
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    this.renderer.getDrawingBufferSize(buffer);
    this.post?.setSize(buffer.x, buffer.y);
    this.camera.aspect = w / h;
    // Champ horizontal constant : un écran large voit plus, un écran étroit ne perd pas le côté.
    this.camera.fov = Math.min(70, (2 * Math.atan(Math.tan((92 * Math.PI) / 360) / this.camera.aspect) * 180) / Math.PI);
    this.camera.updateProjectionMatrix();
    this.wake();
  }

  // --- Image -------------------------------------------------------------------------------------------------

  /** `look` : visée du joueur ; `target` : objet que la touche copierait ; `watch` : acteur suivi. */
  frame(s: Scene, now: number, dt: number, look: Look, watch: number, target: { x: number; y: number; z: number; k: number } | null, over: { won: number } | null, serverTick: number): void {
    const started = performance.now();
    this.renderer.info.reset();
    if (this.map?.id !== s.map.id) this.open(s.map);
    this.drawnAt = now;
    const sec = Math.min(0.1, dt / 1000);
    this.time += sec;
    const place = this.place!;
    const objects = this.objects!;
    place.light.time.value = this.time;
    const me = s.actors[watch] ?? s.actors[0]!;
    this.weather(s, sec, serverTick);
    this.moveCamera(s, me, look, sec);
    const near = (x: number, y: number, z: number): boolean => this.frustum.intersectsSphere((this.sphere.center.set(x, z + 0.8, -y), (this.sphere.radius = 1.8), this.sphere));
    /** Un personnage hors champ peut encore jeter son ombre devant une torche. */
    const nearby = (x: number, y: number, z: number): boolean => near(x, y, z) || place.light.touches(x, y, z + 0.8);

    const { sight } = this;
    if (sight) (sight.off = !place.roofs.visible || !!this.shot), sight.frame(this.camera, this.frustum, sec);
    objects.begin();
    const { spots, grounds } = this;
    spots.begin();
    grounds?.begin();
    if (grounds) for (const t of this.tables) grounds.add(t.x, t.y, t.z0, 0, t.hw, t.hd, t.z1 - t.z0 - 0.05, false);
    // Vibration du jackpot : tout tremble pareil, vrai ou faux.
    const buzz = s.map.event === "jackpot" && s.eventOn ? (CALM.matches ? 0.006 : 0.018) : 0;
    const put = (key: string, k: number, x: number, y: number, z: number, dir: number): void => {
      const shown = near(x, y, z);
      const born = this.pops.get(key);
      let sy = 1;
      let sx = 1;
      if (born !== undefined) {
        const t = (now - born) / 320;
        if (t > 1) this.pops.delete(key);
        else (sy = 1 + Math.sin(t * Math.PI * 2.5) * 0.2 * (1 - t)), (sx = 2 - sy);
      }
      const j = buzz ? Math.sin(now * 0.09 + x * 7 + y * 3) * buzz : 0;
      place.light.cast(k, pose(m, x + j, y, z, dir, sx, sy));
      if (!shown) return;
      if (this.sight!.thing(key, k, x, y, z)) objects.add(k, m);
      const p = PROPS[k]!;
      if (grounds) grounds.add(x, y, z, dir - Math.PI / 2, p.hw * (p.round ? 0.8 : 0.94), p.hd * (p.round ? 0.8 : 0.94), Math.min(1.1, p.h * (LEGGED.has(p.id) ? 0.55 : 0.8)), !LEGGED.has(p.id));
      else spots.add(x, z, -y, p.hw * 3, p.hd * 3, dir + Math.PI / 2);
    };
    for (const t of s.things) put(`t${t.slot}`, t.k, t.x, t.y, t.z, t.dir);
    for (const a of s.actors) if (a.seen && a.k >= 0 && !(a.slot === watch && this.dist < 0.7 && !this.above)) put(`a${a.slot}`, a.k, a.x, a.y, a.z, a.pdir);
    objects.end();
    for (const a of s.actors) if (a.seen && a.k < 0 && near(a.x, a.y, a.z)) {
        const floor = a.air ? this.space!.groundAt(a.x, a.y, a.z, 0.2) : a.z;
        // Sous un personnage, le contact seul : sa silhouette projetée vient de light/shadows.ts.
        if (grounds) grounds.add(a.x, a.y, floor, a.face, 0.15, 0.17, 0.02, true);
        else spots.add(a.x, floor, -a.y, 1.05, 1.05, 0);
      }
    spots.end();
    grounds?.end();

    const colors = this.colors();
    for (const a of s.actors) this.people?.tint(a.slot, colors[a.slot] ?? 0xffffff);
    // Un équipier collé à la caméra remplirait l'écran de sa nuque : on ne le dessine pas. Un adversaire, si.
    const eye = this.camera.position;
    for (const a of s.actors) this.blur[a.slot] = !a.local && a.team === me.team && Math.hypot(a.x - eye.x, a.y + eye.z, a.z + 1.2 - eye.y) < 1.1 ? 1 : 0;
    this.people?.draw(s.actors, sec, over, this.dist < 0.6 && !this.above ? me.slot : -1, look, nearby, this.blur);
    const kept = s.prize.st === Prize.Home;
    for (const l of this.loots) (l.full.visible = kept), (l.empty.visible = !kept);
    this.gear?.frame(s, this.dist < (this.lift < 0.9 ? 1.7 : 0.6) && !this.above ? me.slot : -1, CALM.matches ? 0 : this.time, this.blur);
    this.lamps?.frame(s);
    this.passages?.frame(s.gates);
    this.details?.setLamps(s.light.lamps, !s.cut);
    this.trail(s, sec);
    this.doors.frame(s.phase <= Phase.Play ? s.exit : -1, s.wide, CALM.matches ? 0 : this.time, this.camera.position);
    if (target) {
      const r = Math.max(PROPS[target.k]!.hw, PROPS[target.k]!.hd) + 0.16;
      this.mark.visible = true;
      this.mark.scale.setScalar(r + Math.sin(now * 0.008) * 0.02);
      this.mark.position.set(target.x, target.z + 0.03, -target.y);
    } else this.mark.visible = false;
    this.furnish(s, CALM.matches ? 0 : sec);
    this.backdrop?.update?.(CALM.matches ? 0 : sec);
    this.fx.frame(sec, s.glows, this.time);

    if (now - this.activeAt < CALM_AFTER) this.watch(dt, now);
    if (this.pending) this.switchLevel(now, s.actors.some((a) => a.seen && a.k < 0 && a.team !== me.team && Math.hypot(a.x - me.x, a.y - me.y) < 9));
    for (const t of s.light.torches) {
      const a = s.actors[t.slot];
      if (a?.seen && this.people?.tip(a, "bout_lampe", v)) place.light.lens(t.slot, v);
    }
    const { crowd } = place.light;
    crowd.length = 0;
    for (const a of s.actors) if (a.seen && a.k < 0) crowd.push({ x: a.x, y: a.y, z: a.z, h: 1.62, r: a.cls === Cls.Costaud ? 0.3 : 0.2 });
    if (!this.lit) (this.lit = true), place.light.settle(s.light);
    // Les feuilles arrivées, une image de plus pour les modèles, puis la sonde.
    if (this.probeAt > 0 && !this.probeWarm && this.surface?.sheets.ready && this.people) {
      if (--this.probeAt === 0) this.probe(s);
      // Sans traitement d'image, le jeu dessine droit à l'écran : la sonde veut d'autres programmes, compilés entre les images.
      else if (this.probeAt === 1 && !this.post) this.warmProbe();
    }
    place.light.frame(this.renderer, this.camera, s.light, { x: me.x, y: me.y, z: me.z, night: CLASSES[me.cls]?.night ?? 0 }, sec);
    this.nightfall?.frame(s.cut, s.map.event === "averse" && !!s.eventOn, sec);
    this.surface?.frame(sec);
    this.beams?.frame(this.camera);
    this.render();
    // Les lieux des manches suivantes, un peu à chaque image : changer de map ne fige rien.
    if (!FAST && s.phase < Phase.Over) MAP_IDS.every((id) => bakeSome(id, 1.5, s.map.small));
    const { render, memory } = this.renderer.info;
    reportFrame("lieu", started, { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures, level: this.qualityName });
  }

  /** Les luminaires du décor suivent les lampes des règles, seulement quand l'une change. */
  private furnish(s: Scene, sec: number): void {
    const { dressing, lampsShown } = this;
    this.heroes?.update(sec);
    if (!dressing) return;
    const { lamps } = s.light;
    let changed = false;
    for (let i = 0; i < lamps.length; i++) if (lampsShown[i] !== lamps[i]) (lampsShown[i] = lamps[i]!), dressing.setLampLit(i, lamps[i] === 1), (changed = true);
    if (changed) s.map.zones.forEach((_, z) => dressing.setZoneLit(z, s.map.lamps.some((l, i) => l.zone === z && l.mains && lamps[i])));
    dressing.update(sec);
  }

  private render(): void {
    const { nightfall } = this;
    if (nightfall) nightfall.grade.set(this.post ? 0 : nightfall.h.grade[0], this.post ? 0 : nightfall.h.grade[1]);
    if (this.post) {
      this.post.focus = 6;
      this.post.aperture = 0;
      if (nightfall) this.post.grade.set(nightfall.h.grade[0], nightfall.h.grade[1], CALM.matches ? 1 : 1 + ((this.time * 24) | 0) % 61);
      else this.post.grade.set(0, 0, 0);
      this.post.render(this.scene, this.camera);
    } else this.renderer.render(this.scene, this.camera);
  }

  /** Averse, jackpot, rame : la lumière et le décor changent, les règles sont ailleurs. */
  private weather(s: Scene, sec: number, serverTick: number): void {
    const { light, train } = this.place!;
    const amb = AMBIANCES[s.map.id];
    const on = s.eventOn > 0;
    if (s.map.event === "averse") {
      // Sous l'averse, la brume se rapproche ; les lampes, elles, ne changent pas : les règles les lisent.
      this.rain += ((on ? 1 : 0) - this.rain) * Math.min(1, sec * 1.6);
      const fog = this.scene.fog as THREE.Fog;
      fog.near = amb.fog[1] + (6 - amb.fog[1]) * this.rain;
      fog.far = amb.fog[2] + (34 - amb.fog[2]) * this.rain;
      fog.color.setHex(amb.fog[0]).lerp(RAIN, this.rain);
      (this.scene.background as THREE.Color).copy(fog.color);
      if (on && !FAST) for (let i = 0; i < 9; i++) this.fx.emit({ x: this.eye.x + (Math.random() - 0.5) * 16, y: this.eye.y + 4 + Math.random() * 2, z: this.eye.z + (Math.random() - 0.5) * 16, vy: -17, vx: 1.6, life: 0.42, size: 0.045, color: 0xcfe0ee, a: 0.7 });
    } else if (s.map.event === "jackpot") {
      light.gain = on ? 1.1 + 0.25 * (CALM.matches ? 0.5 : Math.max(0, Math.sin(this.time * 9))) : 1;
      if (on && !FAST && Math.random() < sec * 26) this.fx.emit({ x: this.eye.x + (Math.random() - 0.5) * 12, y: this.eye.y + 3.4, z: this.eye.z + (Math.random() - 0.5) * 12, vy: -1.1, vx: Math.random() - 0.5, vz: Math.random() - 0.5, life: 2.6, size: 0.07, color: [0xffd98a, 0xe8b04a, 0xfff3c8][Math.floor(Math.random() * 3)]! });
    }
    if (!train) return;
    const left = Math.max(0, s.eventEnd - serverTick) / 60;
    const away = 74;
    let x = away;
    if (s.eventOn === Train.In) x = -away * (left / 1.4) ** 2;
    else if (s.eventOn === Train.Docked || s.eventOn === Train.Closing) x = 0;
    else if (s.eventOn === Train.Out) x = away * (1 - left / 1.6) ** 2;
    train.visible = s.eventOn >= Train.In;
    train.position.x = x;
    if (s.eventOn === Train.In || s.eventOn === Train.Out) this.shake = Math.max(this.shake, 0.03);
    if (s.eventOn === Train.Warn && s.tick - this.lastEvent > 20) {
      this.lastEvent = s.tick;
      for (const p of [8, 28, 48]) this.fx.ring(p, PLATFORM + 0.05, -(TRACK.y0 + TRACK.y1) / 2, 1.6, 0xe0483e, 0.45);
    } else if (s.tick < this.lastEvent) this.lastEvent = s.tick;
  }

  private moveCamera(s: Scene, me: ActorPose, look: Look, sec: number): void {
    const brief = s.phase === Phase.Brief && me.team === Team.Guard && me.local;
    const roofs = !(brief || this.above);
    this.place!.roofs.visible = roofs;
    if (brief) {
      // Survol : le vigile voit ce qu'il garde, et ce qui l'entoure.
      const t = CALM.matches ? 0 : this.time * 0.22;
      const o = s.map.target;
      v.set(o.x + Math.cos(t) * 13, o.z + 15, -o.y + Math.sin(t) * 13);
      this.camera.position.lerp(v, Math.min(1, sec * 6));
      this.camera.lookAt(o.x, o.z, -o.y);
    } else if (this.shot) {
      const { from, to, fov } = this.shot;
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(from[0], from[2], -from[1]);
      this.camera.lookAt(to[0], to[2], -to[1]);
    } else if (this.above) {
      this.camera.position.set(me.x, me.z + 13.5, -me.y + 8.6);
      this.camera.lookAt(me.x, me.z, -me.y - 1);
    } else {
      const disguised = me.k >= 0;
      const h = disguised ? PROPS[me.k]!.h : me.duck || me.st === St.Slide ? 0.95 : TALL;
      // Dos au mur, la caméra monte au lieu de coller à la nuque.
      this.crowd += (Math.max(0, Math.min(1, 1.7 - this.dist)) * 0.75 - this.crowd) * Math.min(1, sec * 6);
      // Dans un conduit ou sous la scène : la caméra descend avec le corps, juste derrière lui.
      const roof = this.space!.ray(me.x, me.y, me.z + 0.4, me.x, me.y, me.z + 4.4, false) + 0.4;
      const crawl = !disguised && roof < 1.35;
      const wantLift = disguised ? Math.min(1.75, h + 0.35) : crawl ? 0.72 : me.duck || me.st === St.Slide ? 1.05 : 1.62;
      const wantDist = disguised ? 2.5 + propRadius(me.k) * 1.6 : crawl ? 1.5 : me.team === Team.Guard ? 2.7 : 3.1;
      this.lift += (wantLift - this.lift) * Math.min(1, sec * 10);
      this.side += ((disguised ? 0.25 : crawl ? 0.16 : 0.52) - this.side) * Math.min(1, sec * 8);
      const cy = Math.cos(look.yaw);
      const sy = Math.sin(look.yaw);
      const cp = Math.cos(look.pitch);
      const sp = Math.sin(look.pitch);
      const space = this.space!;
      this.obstacles(s);
      // Épaule d'abord, puis recul : la caméra ne traverse ni mur ni plafond.
      const ax = me.x;
      const ay = me.y;
      const az = me.z + Math.min(this.lift + (crawl ? 0 : this.crowd), Math.max(0.5, roof - 0.2));
      const side = Math.min(this.side + Math.max(0, 1.5 - this.dist) * 0.4, Math.max(0, space.ray(ax, ay, az, ax + sy * 1, ay - cy * 1, az, false) - 0.22));
      const bx = ax + sy * side;
      const by = ay - cy * side;
      let free = space.ray(bx, by, az, bx - cy * cp * (wantDist + 0.3), by - sy * cp * (wantDist + 0.3), az - sp * (wantDist + 0.3), false) - 0.28;
      for (const o of this.hung) free = Math.min(free, reach(o, bx, by, az, [-cy * cp, -sy * cp, -sp], 0.16) - 0.06);
      // Un montant de porte ou un pilier tout près du regard mangerait la moitié de l'image : on passe devant, en glissant.
      let open = free;
      for (const k of WHISKERS) {
        const [wx, wy] = [bx + sy * k, by - cy * k];
        if (space.ray(bx, by, az, wx, wy, az, false) < Math.abs(k) - 0.01) continue; // le mur qu'on longe ne gêne pas
        open = Math.min(open, space.ray(wx, wy, az, wx - cy * cp * wantDist, wy - sy * cp * wantDist, az - sp * wantDist, false) - 0.1);
      }
      const hard = Math.max(0.25, Math.min(wantDist, free));
      const d = Math.max(0.25, Math.min(hard, open));
      // On se rapproche d'un coup devant un mur, on recule en douceur.
      this.dist = Math.min(hard, this.dist + (d - this.dist) * Math.min(1, sec * (d < this.dist ? 14 : 7)));
      this.shake = CALM.matches ? 0 : this.shake * Math.pow(0.002, sec);
      const shx = this.shake * Math.sin(this.time * 71);
      const shy = this.shake * Math.cos(this.time * 83);
      this.camera.position.set(bx - cy * cp * this.dist + shx, Math.min(s.map.ceiling - 0.45, Math.max(me.z + 0.16, az - sp * this.dist)) + shy, -(by - sy * cp * this.dist));
      v.set(this.camera.position.x + cy * cp, this.camera.position.y + sp, this.camera.position.z - sy * cp);
      this.camera.lookAt(v);
    }
    this.eye.copy(this.camera.position);
    this.camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.proj.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
  }
  /** Rame et passages fermés : la caméra ne les traverse pas. Refait seulement quand l'un change. */
  private stopped = "";
  private obstacles(s: Scene): void {
    let key = `${s.map.id}${s.map.small}${s.eventOn}`;
    for (const g of s.gates) key += g;
    if (key === this.stopped) return;
    this.stopped = key;
    this.space!.extra = movingOf(s.map, s.eventOn, s.gates);
    this.place?.light.maps.shut(this.space!.extra.filter((o) => o.soft));
  }

  /** Point visé au centre de l'écran, ramené à une visée depuis les yeux du personnage. */
  aim(me: ActorPose, look: Look, hit: (ox: number, oy: number, oz: number, ux: number, uy: number, uz: number, far: number) => number): Look {
    const o = this.camera.position;
    const cp = Math.cos(look.pitch);
    const u = { x: Math.cos(look.yaw) * cp, y: Math.sin(look.yaw) * cp, z: Math.sin(look.pitch) };
    // On part de la hauteur du personnage : rien de ce qui est derrière lui ne compte.
    const from = Math.max(0, (me.x - o.x) * u.x + (me.y + o.z) * u.y + (me.z + 1.2 - o.y) * u.z);
    const [ox, oy, oz] = [o.x + u.x * from, -o.z + u.y * from, o.y + u.z * from];
    const d = Math.max(0.6, hit(ox, oy, oz, u.x, u.y, u.z, 24));
    const [tx, ty, tz] = [ox + u.x * d, oy + u.y * d, oz + u.z * d];
    const ez = eyeOf({ z: me.z, k: me.k, duck: me.duck ? 1 : 0, st: me.st } as Parameters<typeof eyeOf>[0]);
    return { yaw: Math.atan2(ty - me.y, tx - me.x), pitch: Math.atan2(tz - ez, Math.hypot(tx - me.x, ty - me.y)) };
  }

  /** Poussière des pas, étincelles des glissades. */
  private trail(s: Scene, sec: number): void {
    if (FAST) return;
    for (const a of s.actors) {
      if (!a.seen || a.air || a.speed < 3) continue;
      this.dust[a.slot]! += sec * (a.st === St.Slide ? 40 : a.speed);
      if (this.dust[a.slot]! < (a.st === St.Slide ? 1 : 2.4)) continue;
      this.dust[a.slot] = 0;
      this.fx.emit({ x: a.x, y: a.z + 0.06, z: -a.y, vy: 0.35, life: 0.4, size: a.st === St.Slide ? 0.3 : 0.16, grow: 0.5, color: 0xcfc6ba, a: 0.3, soft: true });
    }
  }

  // --- Événements -----------------------------------------------------------------------------------------------

  play(e: GameEvent, s: Scene, now: number, mine: boolean): void {
    // Entendu sans être vu : sa place n'est qu'une direction, il n'y a rien à montrer.
    if (e.h < 0 && HEARD.has(e.e)) return;
    const a = e.h >= 0 ? s.actors[e.h] : undefined;
    const at = a?.seen ? { x: a.x, y: a.z, z: -a.y } : { x: e.x, y: e.z, z: -e.y };
    const puff = (n = 12): void => this.fx.burst(at.x, at.y + 0.5, at.z, n, { speed: 1.9, up: 1.2, life: 0.42, size: 0.42, colors: [0xefe9e0, 0xd8cfc4], grow: 0.9, a: 0.6, soft: true });
    switch (e.e) {
      case "swap":
        if (e.h >= 0) this.pops.set(`a${e.h}`, now);
        puff();
        break;
      case "reveal":
        puff();
        break;
      case "fire":
        this.muzzle(e.h, a, e.n, at);
        if (mine) this.shake = Math.max(this.shake, e.n === Cls.Costaud ? 0.12 : e.n === Cls.Ombre ? 0 : 0.035);
        break;
      case "shot": {
        const from = a?.seen && this.people ? this.people.hand(e.h, a, v) : null;
        v2.set(e.x, e.z, -e.y);
        const color = [0x9fd4ff, 0xffd98a, 0xffffff, 0xa6ffb8][a?.cls ?? 0]!;
        if (from && a?.cls !== Cls.Costaud) this.fx.beam(from, v2, color);
        this.fx.burst(e.x, e.z, -e.y, e.n ? 10 : 6, { speed: 2.2, up: 1.4, life: 0.28, size: 0.07, colors: [color, 0xffffff], fall: 6 });
        break;
      }
      case "swing":
        if (e.n) puff(e.n === 2 ? 16 : 7);
        break;
      case "hit":
        this.fx.burst(at.x, at.y + 1.1, at.z, 7, { speed: 2, up: 1.6, life: 0.32, size: 0.09, colors: [0xfff3c8, 0xffc04a], fall: 5 });
        if (mine) this.shake = 0.16;
        if (e.h >= 0) this.people?.flinch(e.h);
        break;
      case "reload":
        if (e.h >= 0) this.people?.gesture(e.h, "reload");
        break;
      case "down": {
        // Frappé dans le dos, on tombe en avant.
        const by = s.actors[e.n];
        if (a && e.h >= 0) this.people?.fall(e.h, !!by?.seen && (by.x - a.x) * Math.cos(a.face) + (by.y - a.y) * Math.sin(a.face) < 0);
        // Des étoiles : on tombe assommé, pas plus.
        this.fx.burst(at.x, at.y + 1.2, at.z, 14, { speed: 1.7, up: 2.6, life: 0.9, size: 0.12, colors: [0xffe08a, 0xffffff, 0xffc04a], fall: 5 });
        puff(8);
        break;
      }
      case "smash":
        this.fx.burst(e.x, e.z, -e.y, 20, { speed: 2, up: 0.4, life: 0.8, size: 0.06, colors: [0xffffff, 0xffe9b0, 0xcfe4ee], fall: 11 });
        break;
      case "pulse":
        if (e.h >= 0) this.people?.gesture(e.h, "pulse");
        this.fx.ring(at.x, at.y + 0.15, at.z, 7.5, 0x8fe0ff, 0.7);
        this.fx.ring(at.x, at.y + 1.2, at.z, 5, 0x8fe0ff, 0.5);
        break;
      case "vault":
      case "climb":
        if (a?.seen) this.people?.cross(e.h, a, e.e === "vault" ? 1 : 2);
        break;
      case "gate":
        if (e.h >= 0 && s.map.gates[e.n >> 3]?.kind === "porte") this.people?.gesture(e.h, e.n & 1 ? "shoulder" : "door");
        // Un volet qui casse, une porte enfoncée : des éclats, un peu de poussière.
        if (((e.n >> 1) & 3) === Gate.Broken) this.fx.burst(e.x, e.z + 0.5, -e.y, 18, { speed: 2.4, up: 1.2, life: 0.6, size: 0.09, colors: [0x8a5a34, 0xb98d5c, 0x5e3b22], fall: 9 });
        else if (e.n & 1) this.fx.burst(e.x, e.z + 1, -e.y, 8, { speed: 1.4, up: 0.6, life: 0.4, size: 0.34, colors: [0xefe9e0, 0xd8cfc4], grow: 0.8, a: 0.4, soft: true });
        break;
      case "toss":
        if (e.h >= 0) this.people?.gesture(e.h, "coin");
        this.fx.burst(e.x, e.z + 0.05, -e.y, 5, { speed: 1.2, up: 1.6, life: 0.35, size: 0.05, colors: [0xffd23f, 0xfff3c8], fall: 9 });
        break;
      case "flare":
        if (e.h >= 0) this.people?.gesture(e.h, "throw");
        this.fx.burst(e.x, e.z - 0.4, -e.y, 12, { speed: 1.6, up: 2.4, life: 0.6, size: 0.08, colors: [0xffb060, 0xffe0a0], fall: 6 });
        break;
      case "out":
        this.fx.burst(e.x, e.z + 0.8, -e.y, 26, { speed: 2.8, up: 4.4, life: 1.1, size: 0.09, colors: [0xffd98a, 0xffffff, 0xf08a5a], fall: 9 });
        this.fx.ring(e.x, e.z + 0.08, -e.y, 2.4, 0xffd98a, 0.8);
        break;
      case "stolen":
        this.fx.burst(e.x, e.z + 1, -e.y, 14, { speed: 1.6, up: 2.2, life: 0.7, size: 0.07, colors: [0xffe08a, 0xffffff], fall: 7 });
        break;
      case "land":
        if (e.n > 5) this.fx.burst(at.x, at.y + 0.05, at.z, 8, { speed: 1.8, up: 0.5, life: 0.35, size: 0.24, colors: [0xcfc6ba], grow: 0.6, a: 0.4, soft: true });
        break;
      case "slip":
        puff(16);
        if (mine) this.shake = 0.24;
        break;
    }
  }

  /** Geste de l'arme, et sa flamme. */
  private muzzle(slot: number, a: ActorPose | undefined, cls: number, at: { x: number; y: number; z: number }): void {
    if (slot >= 0) this.people?.gesture(slot, "fire");
    if (cls === Cls.Ombre || !a?.seen || !this.people) return;
    this.people.hand(slot, a, v);
    if (Math.hypot(v.x - at.x, v.z - at.z) > 3) return;
    this.fx.emit({ x: v.x, y: v.y, z: v.z, life: 0.07, size: cls === Cls.Costaud ? 0.8 : 0.4, color: 0xfff0c0, a: 0.95, soft: true });
    if (cls === Cls.Costaud) this.fx.burst(v.x, v.y, v.z, 8, { speed: 2.6, up: 0.4, life: 0.25, size: 0.3, colors: [0xe8e2d6], grow: 0.8, a: 0.4, soft: true });
  }

  /** Position à l'écran (px) d'un point du monde ; `off` : hors champ, ramenée au bord. */
  project(x: number, y: number, z: number, margin = 46, foot = 118): { x: number; y: number; off: boolean; d: number } {
    v.set(x, z, -y);
    const d = v.distanceTo(this.camera.position);
    v.project(this.camera);
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    const behind = v.z > 1;
    let px = ((behind ? -v.x : v.x) * 0.5 + 0.5) * w;
    let py = behind ? h - foot : (0.5 - v.y * 0.5) * h;
    const off = behind || px < margin || py < margin || px > w - margin || py > h - foot;
    px = Math.max(margin, Math.min(w - margin, px));
    py = Math.max(margin, Math.min(h - foot, py));
    return { x: px, y: py, off, d };
  }

  destroy(): void {
    this.building++;
    this.ro.disconnect();
    this.post?.dispose();
    this.place?.dispose();
    this.objects?.dispose();
    this.people?.dispose();
    this.fx.dispose();
    this.spots.dispose();
    this.gear?.dispose();
    this.lamps?.dispose();
    this.passages?.dispose();
    this.dressing?.dispose();
    this.heroes?.dispose();
    this.grounds?.dispose();
    this.nightfall?.dispose();
    this.beams?.dispose();
    this.sight?.dispose();
    this.surface?.dispose();
    this.backdrop?.dispose?.();
    this.doors.dispose();
    this.scene.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
    this.mark.material.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    stopReporting("lieu");
  }
}
const HEARD = new Set<GameEvent["e"]>(["fire", "swing", "pulse", "hit", "down", "slip"]);
/** Écarts de part et d'autre du regard où rien ne doit s'interposer (m). */
const WHISKERS = [0.34, -0.34];
/** Ce qui pend au-dessus des têtes, hors des collisions : enseignes, horloge du casino. Centre, puis demi-tailles. */
type Hung = readonly [x: number, y: number, z: number, hw: number, hd: number, hh: number];
const CLOCK: Hung = [23, 18, 3.2, 0.74, 0.74, 0.56];
/** Distance, le long d'un rayon de direction unitaire, jusqu'à ce volume grossi de `pad`. */
function reach(b: Hung, x: number, y: number, z: number, u: readonly [number, number, number], pad: number): number {
  let near = 0;
  let far = Infinity;
  const from = [x, y, z];
  for (let k = 0; k < 3; k++) {
    const h = b[k + 3]! + pad;
    const d = b[k]! - from[k]!;
    if (Math.abs(u[k]!) < 1e-6) {
      if (Math.abs(d) > h) return Infinity;
      continue;
    }
    const [p, q] = [(d - h) / u[k]!, (d + h) / u[k]!];
    near = Math.max(near, Math.min(p, q));
    far = Math.min(far, Math.max(p, q));
  }
  // Déjà dedans : c'est au recul de choisir, pas à ce rayon.
  return near > far || near === 0 ? Infinity : near;
}
const RAIN = new THREE.Color(0x1f2936);
