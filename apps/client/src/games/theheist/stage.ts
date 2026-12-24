import * as THREE from "three";
import { CLASSES, Chase, MAP_IDS, MAX_ACTORS, Cls, Gate, PLATFORM, POP, PROPS, Phase, St, TRACK, Team, Train, OwnAct, trainAt, eyeOf, fieldOf, heightOf, indoorsOf, LIT, loadMap, movingOf, throughEyes, type ActorPose, type GameEvent, type MapDef, type Scene, type Solid, type Space } from "@tripot/shared/theheist";
import { reportFrame, stopReporting } from "../../perf.js";
import type { Cadence } from "../common/cadence.js";
import { CALM, FAST } from "../common/prefs.js";
import { AutoQuality } from "../common/quality/auto.js";
import { Display } from "../common/three/display.js";
import { Surface, type Room } from "../common/matter/surface.js";
import { PostFx, VERT } from "../common/three/postfx.js";
import { hazeMaterial } from "./light/haze.js";
import { SHARP_NIGHT } from "./light/lighting.js";
import { Moonbeams } from "./light/beams.js";
import { Grounds } from "./light/grounds.js";
import { HUSH, Nightfall } from "./light/night.js";
import { ROOMS, SHEETS_OF, fineMatter } from "./matters.js";
import { AMBIANCES } from "./ambiance.js";
import { buildDetails, type DetailSet } from "./details.js";
import { disposeBackdrop, loadBackdrop, type Backdrop } from "./fonds.js";
import { Effects, Spots } from "./fx.js";
import { aimFrom } from "./aim.js";
import { Objects, pose } from "./objects.js";
import { Heroes } from "./heroes.js";
import { Sight } from "./sight.js";
import { field, reach, tallOf } from "./view.js";
import { People } from "./people.js";
import { buildCasinoDetails, type MapDetails } from "./details-casino.js";
import { buildRueDetails } from "./details-rue.js";
import { Doors } from "./doors.js";
import { Gear } from "./gear.js";
import { Lustre } from "./lustre.js";
import { Lamps } from "./lamps.js";
import { buildOutdoors, type Outdoors } from "./outdoors.js";
import { Passages } from "./passages.js";
import { Veil } from "./veil.js";
import { newRoom } from "./salle/plan.js";
import { Salle } from "./salle/salle.js";
import { Light, MINE, MINE_LIT, bakeSome, buildPlace, type Place } from "./place.js";

/*
 * La scène 3D : caméra derrière l'épaule, lieu, objets, personnages. Elle ne décide de rien, elle montre
 * l'image que lui donne le client réseau. Tout est créé à l'ouverture ou au changement de lieu.
 */

/**
 * Mêmes crans que les plateaux. Le dernier vise une petite puce graphique : pas de post-traitement, silhouettes allégées. L'éclairage dit la même chose à
 * tous les crans.
 */
/** Rendu des torches : `?torches=0` rend l'ancien, pour comparer (docs/etudes/lumiere-torches.md). */
const TORCH = /[?&]torches=0/.test(location.search) ? 0 : 2;
const LEVELS = [
  { name: "haute", post: true },
  { name: "moyenne", post: true },
  { name: "basse", post: false },
] as const;
const LOWEST = LEVELS.length - 1;
/**
 * Pour la qualité automatique (common/quality/), la basse s'allège encore, en fondu d'une seconde : sans relief, sans reflet du lieu, sans nuances lentes.
 * `weight` : coût d'un pixel, en gros, d'après un vrai portable ; `floor` : pixels qu'il faut pour mériter le cran ; `blind` : ceux qu'on prend sans mesure.
 */
const RUNGS = [
  { weight: 1.2, floor: 2_200_000, blind: 2_600_000 },
  { weight: 1.12, floor: 1_600_000, blind: 2_100_000 },
  { weight: 1, floor: 1_200_000, blind: 1_300_000 },
  { weight: 0.93, floor: 1_100_000, blind: 1_300_000 },
  { weight: 0.87, floor: 1_000_000, blind: 1_300_000 },
  { weight: 0.82, floor: 0, blind: 1_300_000 },
] as const;
const trims = (rung: number): number => Math.max(0, rung - LOWEST);

const CALM_AFTER = 1500;
const CALM_FRAME = 1000 / 24;
/** En pause, plus rien ne se dessine après ce temps. */
const REST = 2500;

/** Objets sur pieds : la lumière passe dessous. */
const LEGGED = new Set(["chaise", "tabouret", "banc", "chariot", "chevalet"]);

/** « Réduire les animations » : ni secousse, ni survol tournant, ni lumière qui bat. */

const v = new THREE.Vector3();
const v2 = new THREE.Vector3();
const q = new THREE.Quaternion();
/** Durée du passage du survol à l'épaule (s). */
const GLIDE = 0.5;
const m = new THREE.Matrix4();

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
  private lustre: Lustre | null = null;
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
  /** Voleur : le serveur me juge-t-il éclairé (1) ou caché (0) ? -1 : la question ne se pose pas. */
  judged = -1;
  private quality = -1;
  /** La grande salle du casino, quand elle est d'un seul tenant. */
  private salle: Salle | null = null;
  private readonly display: Display;
  private readonly tuning: AutoQuality;
  /** Le lieu était complet à l'image d'avant. */
  private settled = false;
  private spent = 0;
  private activeAt = performance.now();
  private drawnAt = 0;
  private readonly ro: ResizeObserver;
  /** La caméra d'épaule (shared/…/camera.ts). */
  private readonly chase = new Chase();
  private readonly veil = new Veil();
  /** Une enseigne l'arrête aussi. */
  private readonly signs = (x: number, y: number, z: number, u: { x: number; y: number; z: number }): number => this.hung.reduce((d, o) => Math.min(d, signAt(o, x, y, z, [u.x, u.y, u.z], 0.16)), Infinity);
  private readonly eye = new THREE.Vector3();
  /** Où l'épaule la place, sans secousse ni glissement : la visée part de là. */
  private readonly seat = new THREE.Vector3();
  /** Du survol à l'épaule : temps restant (s), et d'où elle part. */
  private glide = 0;
  private readonly from = { at: new THREE.Vector3(), turn: new THREE.Quaternion() };
  private shake = 0;
  private time = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly proj = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly mark: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly pops = new Map<string, number>();
  private readonly dust: number[] = new Array(MAX_ACTORS).fill(0);
  private lastEvent = 0;
  /** Taille de lieu dont toutes les lumières sont calculées. */
  private baked = "";
  private rain = 0;
  /** Par les yeux du personnage : demandé par le joueur (touches envoyées au serveur), et vrai en ce moment. */
  keys = 0;
  private inside = false;
  /** Vue d'en haut : ancienne caméra, gardée pour comparer et pour le survol. */
  above = false;
  /** Prise de vue imposée (affiche) : d'où, vers où, et l'ouverture. Même repère que les règles. */
  shot: { from: [number, number, number]; to: [number, number, number]; fov: number } | null = null;

  constructor(
    private readonly host: HTMLElement,
    private readonly colors: () => readonly number[],
  ) {
    // L'anticrénelage est dans l'image à part (display.ts).
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.info.autoReset = false;
    this.display = new Display(this.renderer);
    this.tuning = new AutoQuality(
      {
        rungs: RUNGS,
        key: "tripot.auto.theheist",
        oldKey: "tripot.theheist.cran",
        density: 1.5,
        humble: LOWEST,
        room: () => this.room(),
        set: (rung, pixels, clean) => this.setQuality(rung, pixels, clean),
        warm: (rung) => this.warmUp(Math.min(LOWEST, rung)),
        redraw: () => this.render(),
      },
      this.renderer.getContext() as WebGL2RenderingContext,
    );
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
    for (const o of [this.place?.group, this.objects?.group, this.people?.group]) if (o) this.scene.remove(o);
    this.people = null;
    this.map = def;
    const { space } = loadMap(def.id, def.small);
    this.space = space;
    // Le lieu se dessine et se cache sans son dehors, qui a son propre décor.
    const indoors = indoorsOf(def);
    if (this.outdoors) this.scene.remove(this.outdoors.group), this.outdoors.dispose();
    this.outdoors = buildOutdoors(def, this.renderer);
    this.outdoors.group.visible = false;
    this.scene.add(this.outdoors.group);
    this.side = "";
    this.hung = [
      ...def.signs.map((g): Hung => [g.x, g.y, g.z, Math.abs(Math.sin(g.dir)) > 0.5 ? g.w / 2 : 0.06, Math.abs(Math.sin(g.dir)) > 0.5 ? 0.06 : g.w / 2, g.w / 8]),
      ...(def.id === "casino" ? [CLOCK] : []),
    ];
    const amb = AMBIANCES[def.id];
    const light = new Light(def);
    light.torch = TORCH;
    if (TORCH) light.sight = SHARP_NIGHT;
    this.lit = this.primed = false;
    this.stopped = "";
    light.detail(LEVELS[this.quality]!.name);
    if (this.grounds) this.scene.remove(this.grounds.mesh), this.grounds.dispose();
    this.grounds = null;
    this.nightfall?.dispose();
    this.nightfall = null;
    if (this.beams) this.scene.remove(this.beams.mesh), this.beams.dispose();
    this.beams = null;
    this.salle?.dispose();
    this.salle = null;
    if (ROOMS[def.id] && fineMatter.get() && !FAST) {
      // Chaque lieu a ses feuilles ; ce que la qualité a déjà allégé le reste.
      if (this.surface && this.surface.names !== SHEETS_OF[def.id]) this.surface.dispose(), (this.surface = null);
      if (!this.surface) (this.surface = new Surface(this.renderer, SHEETS_OF[def.id])), this.surface.trim(trims(this.tuning.rung));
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
    const sight = (this.sight = new Sight(indoors));
    sight.setLow(this.quality === LOWEST);
    this.lustre = null;
    this.place = buildPlace(indoors, space, light, this.objects.material, (o) => sight.adopt(o));
    this.breathe();
    if (light.surface && newRoom(def.id)) {
      const salle = (this.salle = new Salle(this.renderer, light));
      const home = this.place;
      salle.setLow(this.quality === LOWEST);
      // Chargée et compilée à part ; l'ancienne reste affichée jusque-là.
      void salle.load(this.scene, this.camera, this.sheetSide()).then((ok) => {
        if (!ok || salle !== this.salle) return;
        home.group.add(salle.group, ...(salle.crown ? [salle.crown, ...salle.others] : []), ...(salle.counters ? [salle.counters] : []));
        home.roofs.add(salle.roof);
        salle.entrust(sight);
        home.roomReady(salle.train);
        this.gear?.roomReady();
        this.probeAt = Math.max(this.probeAt, 3);
        // Ce qui vient d'arriver et reste caché, la rame par exemple, se compile maintenant et pas en pleine partie.
        this.primed = false;
        this.wake();
      }).catch((e: unknown) => console.warn("Lieu refait :", e));
    }
    this.gear = new Gear(def, space, this.objects.material);
    this.lamps = new Lamps(def, space, this.objects.material);
    this.scene.add(this.place.group, this.objects.group, this.gear.group, this.lamps.group);
    this.passages = new Passages(def.id, def.gates, this.objects.material, this.place.glass, (b) => sight.place(b));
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
  /**
   * Le premier tir, la première fusée, la première sortie demandaient leurs shaders en pleine partie. On les compile tous une fois le lieu meublé, y
   * compris ce qui est encore caché, pendant que la carte travaille à côté.
   */
  private primed = false;
  private prime(): void {
    if (this.primed || !this.people || this.probeAt > 0 || this.probeWarm || FAST) return;
    this.primed = true;
    const target = this.post ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }) : null;
    this.renderer.setRenderTarget(target);
    const ready = this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    void ready.finally(() => target?.dispose());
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
    const hidden = [this.objects?.group, this.people?.group, this.grounds?.mesh, this.beams?.mesh, this.spots.mesh, this.mark, this.fx.group, light.air.group, this.salle?.haze].filter((o): o is THREE.Mesh => !!o && o.visible);
    for (const o of hidden) o.visible = false;
    const roofs = this.place.roofs.visible;
    this.place.roofs.visible = true;
    light.settle({ ...s.light, lamps: new Uint8Array(s.map.lamps.length).fill(1), torches: [], flashes: [] });
    light.refresh();
    light.frame(this.renderer, this.camera, { lamps: new Uint8Array(s.map.lamps.length).fill(1), torches: [], flashes: [] }, { x: at[0], y: at[1], z: 0, night: 0 }, 0);
    const box: Room = { low: new THREE.Vector3(b[0], b[2], -b[4]), high: new THREE.Vector3(b[3], b[5], -b[1]), at: new THREE.Vector3(at[0], at[2], -at[1]) };
    // La sonde garde la lumière telle quelle.
    this.nightfall?.grade.set(0, 0);
    // Six faces d'un coup : chacune ne dessine que ce qu'elle voit, d'où elle est. Tout dessiner six fois ferait deux millions de triangles.
    const eye = new THREE.PerspectiveCamera();
    const frustum = new THREE.Frustum();
    const off = this.sight?.off;
    // Un reflet est flou : les modèles légers lui suffisent.
    if (this.sight) (this.sight.off = false), this.sight.setLow(true);
    this.surface.look(this.scene, box, (cam) => {
      eye.position.setFromMatrixPosition(cam.matrixWorld);
      eye.matrixWorld.copy(cam.matrixWorld);
      this.sight?.frame(eye, frustum.setFromProjectionMatrix(this.proj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)), 0, true);
      this.passages?.frame(s.gates);
    });
    if (this.sight) (this.sight.off = !!off), this.sight.setLow(this.quality === LOWEST);
    this.place.roofs.visible = roofs;
    for (const o of hidden) o.visible = true;
    light.settle(s.light);
  }

  private setShade(): void {
    if (this.post && this.map) this.post.shade.set(...AMBIANCES[this.map.id].shade);
  }

  /** Vitrines : pleines, elles s'éclairent de l'intérieur ; vides, elles s'éteignent. */

  // --- Qualité ---------------------------------------------------------------------------------------

  get cadence(): Cadence {
    return this.tuning.cadence;
  }
  /** Relit la préférence de qualité. */
  applyQuality(): void {
    this.tuning.read();
    this.wake();
  }
  get qualityName(): string {
    return LEVELS[Math.max(0, this.quality)]!.name;
  }
  private room(): { w: number; h: number } {
    return { w: Math.max(1, this.host.clientWidth), h: Math.max(1, this.host.clientHeight) };
  }
  /** Prend ce cran et cette taille. */
  private setQuality(rung: number, pixels: number, clean: boolean): number {
    const level = Math.min(LOWEST, rung);
    if (level !== this.quality) this.setLevel(level);
    this.surface?.trim(trims(rung));
    const { w, h } = this.room();
    const { display } = this;
    display.fit(w, h, FAST ? w * h * 0.04 : pixels, clean);
    this.post?.setSize(display.size.x, display.size.y);
    this.wake();
    return display.size.x * display.size.y;
  }
  /** Les faisceaux dans l'air : une passe de la chaîne d'images quand il y en a une, des tranches sinon. */
  private breathe(): void {
    const light = this.place?.light;
    if (!light) return;
    const inPost = !!this.post && light.torch > 0;
    light.air.slices = !inPost;
    if (!this.post) return;
    this.post.air?.dispose();
    this.post.air = inPost ? hazeMaterial(light.uniforms, AMBIANCES[light.def.id].night.haze * 1.1, VERT) : null;
  }
  private setLevel(level: number): void {
    this.quality = level;
    const l = LEVELS[level]!;
    if (l.post && !this.post) (this.post = new PostFx(this.renderer)), this.display.drop(), this.setShade();
    if (!l.post) {
      this.post?.dispose();
      this.post = null;
    }
    this.place?.light.detail(l.name);
    this.breathe();
    this.beams?.detail(l.name);
    if (this.place?.light.surface) this.loadSheets();
    this.fx.sparse = level === LOWEST;
    this.people?.setLevel(level);
    this.details?.setLow(level === LOWEST);
    this.dressing?.setLow(level === LOWEST);
    this.salle?.setLow(level === LOWEST);
    if (this.salle?.sheets.ready) void this.salle.sheets.load(this.sheetSide()).catch(() => {});
    this.heroes?.setLow(level === LOWEST);
    this.sight?.setLow(level === LOWEST);
    this.backdrop?.setLow?.(level === LOWEST);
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
  wake(): void {
    this.activeAt = performance.now();
  }
  /** Faut-il sauter cette image ? `still` : plus rien ne bouge (pause, fin de partie). */
  idle(still: boolean, now: number): boolean {
    if (!still) this.wake();
    const calm = now - this.activeAt;
    if (FAST || calm < CALM_AFTER) return false;
    return calm > REST || now - this.drawnAt < CALM_FRAME - 4;
  }
  /** Le joueur a changé un réglage de la vue. */
  refit(): void {
    this.resize();
  }
  private resize(): void {
    const { w, h } = this.room();
    this.tuning.refit();
    this.camera.aspect = w / h;
    this.camera.fov = tallOf(field.get(), this.camera.aspect);
    this.chase.reach = reach.get();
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
    for (const a of s.actors) if (a.seen && a.k >= 0 && !(a.slot === watch && this.chase.dist < 0.7 && !this.above)) put(`a${a.slot}`, a.k, a.x, a.y, a.z, a.pdir);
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
    if (this.people) (this.people.calm = CALM.matches), (this.people.camera = this.camera);
    // Collé à la caméra par un mur, mon corps s'efface.
    const left = !this.above && !this.shot && !this.inside && this.glide <= 0 ? this.veil.step(this.chase.dist, sec) : this.veil.reset();
    MINE.value.set(me.slot, left, MINE.value.z);
    // La lumière de mon corps suit la décision du serveur, en un battement.
    if (!TORCH || this.judged < 0) MINE_LIT.value = -1;
    else MINE_LIT.value = MINE_LIT.value < 0 ? this.judged : MINE_LIT.value + (this.judged - MINE_LIT.value) * (1 - Math.exp(-sec / 0.07));
    this.people?.draw(s.actors, sec, over, left <= 0 ? me.slot : -1, this.inside ? me.slot : -1, look, nearby, this.blur, (a) => {
      // Un équipier ne se cache pas de moi : collé à la caméra, il se traverse du regard même dans le noir, ou dans la rue, que les règles n'éclairent pas.
      if (a.team === me.team) return LIT;
      const f = fieldOf(s.map);
      f.moving = this.space!.extra;
      const h = heightOf({ k: a.k, duck: a.duck ? 1 : 0, st: a.st });
      return Math.max(f.at(a.x, a.y, a.z + h * 0.8, s.light), f.at(a.x, a.y, a.z + h * 0.35, s.light));
    });
    this.place!.boards(s.prizes);
    if (s.map.own?.kind === "lustre") (this.lustre ??= new Lustre(s.map.own, this.place!.group)).frame(s.broken[s.map.own.lamps[0]!] === 1, sec);
    this.gear?.frame(s, this.chase.dist < (this.chase.lift < 0.9 ? 1.7 : 0.9) && !this.above ? me.slot : -1, CALM.matches ? 0 : this.time, this.blur);
    this.lamps?.frame(s);
    this.passages?.frame(s.gates);
    this.details?.setLamps(s.light.lamps, !s.cut);
    this.trail(s, sec);
    this.doors.frame(s.phase <= Phase.Play ? s.exit : -1, CALM.matches ? 0 : this.time, this.camera.position);
    if (target) {
      const r = Math.max(PROPS[target.k]!.hw, PROPS[target.k]!.hd) + 0.16;
      this.mark.visible = true;
      this.mark.scale.setScalar(r + Math.sin(now * 0.008) * 0.02);
      this.mark.position.set(target.x, target.z + 0.03, -target.y);
    } else this.mark.visible = false;
    this.furnish(s, CALM.matches ? 0 : sec);
    this.backdrop?.update?.(CALM.matches ? 0 : sec);
    this.fx.frame(sec, s.glows, this.time);

    // Rien à apprendre d'un lieu qui arrive encore : il coûte moins qu'il ne coûtera, ou bien plus le temps de recevoir ses modèles.
    const { whole } = this;
    if (whole && !this.settled) this.tuning.search();
    this.settled = whole;
    if (whole) this.tuning.step(now, { dt, paced: now - this.activeAt < CALM_AFTER, whole: true, quiet: !s.actors.some((a) => a.seen && a.k < 0 && a.team !== me.team && Math.hypot(a.x - me.x, a.y - me.y) < 9), cpu: this.spent });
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
    this.prime();
    this.tuning.clock.around(() => {
      place.light.frame(this.renderer, this.camera, s.light, { x: me.x, y: me.y, z: me.z, night: CLASSES[me.cls]?.night ?? 0 }, sec);
      this.nightfall?.frame(s.cut, s.map.event === "averse" && !!s.eventOn, sec);
      this.surface?.frame(sec);
      this.beams?.frame(this.camera);
      this.render();
    });
    // Les lieux des manches suivantes, un peu à chaque image : changer de map ne fige rien.
    // Une fois prêts, on n'y revient plus : demander si c'est fini coûtait un dixième de l'image.
    const size = s.map.small ? "petit" : "grand";
    if (!FAST && s.phase < Phase.Over && this.baked !== size && MAP_IDS.every((id) => bakeSome(id, 1.5, s.map.small))) this.baked = size;
    const { render, memory } = this.renderer.info;
    this.spent += (performance.now() - started - this.spent) * 0.1;
    const { fps, why } = this.cadence.limit;
    reportFrame("lieu", started, { gpu: this.tuning.clock.ms, pixels: this.tuning.pixels, scale: this.display.scale, auto: this.tuning.auto, limit: fps, why, calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures, whole: this.whole, level: this.qualityName });
  }

  /** Le lieu a fini d'arriver : modèles, grande salle et reflets. */
  private get whole(): boolean {
    return !!this.people && this.probeAt === 0 && (!this.salle || !!this.salle.group.parent);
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
      if (nightfall) this.post.cool.set(...nightfall.h.cool), this.post.warm.set(...nightfall.h.warm), this.post.grade.set(nightfall.h.grade[0], nightfall.h.grade[1], CALM.matches ? 1 : 1 + ((this.time * 24) | 0) % 61);
      else this.post.grade.set(0, 0, 0);
      this.post.out = this.display.after();
      this.post.render(this.scene, this.camera);
      if (this.post.out) this.display.show(this.post.out, this.post.grade.z);
    } else {
      const image = FAST ? null : this.display.scene();
      this.renderer.setRenderTarget(image);
      this.renderer.render(this.scene, this.camera);
      if (image) this.display.show(image);
    }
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
    const at = trainAt(s.eventOn, s.eventEnd - serverTick);
    train.visible = at !== null;
    train.position.x = at ?? 0;
    if (s.eventOn === Train.In || s.eventOn === Train.Out) this.shake = Math.max(this.shake, 0.03);
    if (s.eventOn === Train.Warn && s.tick - this.lastEvent > 20) {
      this.lastEvent = s.tick;
      for (const p of [8, 28, 48]) this.fx.ring(p, PLATFORM + 0.05, -(TRACK.y0 + TRACK.y1) / 2, 1.6, 0xe0483e, 0.45);
    } else if (s.tick < this.lastEvent) this.lastEvent = s.tick;
  }

  private moveCamera(s: Scene, me: ActorPose, look: Look, sec: number): void {
    const brief = s.phase === Phase.Brief && me.team === Team.Guard && me.local;
    // Le toit reste ouvert tant qu'elle descend.
    if (!brief) this.glide = Math.max(0, this.glide - sec);
    const roofs = !(brief || this.above || this.glide > 0);
    this.place!.roofs.visible = roofs;
    if (brief) {
      // Survol : le vigile voit ce qu'il garde, et ce qui l'entoure.
      const t = CALM.matches ? 0 : this.time * 0.22;
      // Assez haut pour avoir toutes les vitrines pleines sous les yeux.
      const n = Math.max(1, s.prizes.length);
      const o = { x: s.prizes.reduce((q, p) => q + p.x, 0) / n, y: s.prizes.reduce((q, p) => q + p.y, 0) / n, z: s.map.target.z };
      const wide = Math.max(0, ...s.prizes.map((p) => Math.hypot(p.x - o.x, p.y - o.y)));
      v.set(o.x + Math.cos(t) * (13 + wide * 0.35), o.z + 15 + wide * 0.8, -o.y + Math.sin(t) * (13 + wide * 0.35));
      this.camera.position.lerp(v, Math.min(1, sec * 6));
      this.camera.lookAt(o.x, o.z, -o.y);
      this.glide = CALM.matches ? 0 : GLIDE;
      this.from.at.copy(this.camera.position);
      this.from.turn.copy(this.camera.quaternion);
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
      this.obstacles(s);
      this.inside = me.local && throughEyes(this.keys, me);
      const at = this.inside ? this.chase.eyes(me, sec) : this.chase.step(this.space!, s.map.ceiling, me, me.team, look.yaw, look.pitch, sec, this.signs);
      const [cy, sy, cp, sp] = [Math.cos(look.yaw), Math.sin(look.yaw), Math.cos(look.pitch), Math.sin(look.pitch)];
      this.shake = CALM.matches ? 0 : this.shake * Math.pow(0.002, sec);
      const shx = this.shake * Math.sin(this.time * 71);
      const shy = this.shake * Math.cos(this.time * 83);
      this.camera.position.set(at.x + shx, at.z + shy, -at.y);
      v.set(this.camera.position.x + cy * cp, this.camera.position.y + sp, this.camera.position.z - sy * cp);
      this.camera.lookAt(v);
      this.seat.set(at.x, at.z, -at.y);
      if (this.glide > 0) {
        const k = 1 - this.glide / GLIDE;
        const way = k * k * (3 - 2 * k);
        this.camera.position.lerpVectors(this.from.at, this.camera.position, way);
        this.camera.quaternion.copy(q.slerpQuaternions(this.from.turn, this.camera.quaternion, way));
      }
    }
    if (brief || this.shot || this.above) this.inside = false;
    if (brief || this.shot || this.above) this.seat.copy(this.camera.position), !brief && (this.glide = 0);
    this.eye.copy(this.camera.position);
    this.pickSide(s);
    this.camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.proj.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
  }
  /** Le dehors, et de quel côté des murs est la caméra : « dedans », « dehors », ou « seuil » quand une entrée est ouverte tout près. */
  private outdoors: Outdoors | null = null;
  private side = "";
  /** Dedans ou dehors : un seul des deux se dessine. Une porte pleine les sépare ; le temps qu'elle batte, les deux. */
  private pickSide(s: Scene): void {
    const { x, z } = this.camera.position;
    const { w, d, entries, gates } = s.map;
    const out = x < 0.3 || -z < 0.3 || x > w - 0.3 || -z > d - 0.3;
    const ajar = entries.some((g) => s.gates[gates.indexOf(g)] === Gate.Open && Math.hypot(g.x - x, g.y + z) < 14);
    if (this.outdoors?.group.visible) this.outdoors.gates(s.gates);
    const side = this.above ? "seuil" : ajar ? "seuil" : out ? "dehors" : "dedans";
    if (side === this.side || !this.place) return;
    this.side = side;
    const [inn, street] = [side !== "dehors", side !== "dedans"];
    for (const o of [this.place.group, this.gear?.group, this.lamps?.group, this.dressing?.group, this.heroes?.group, this.grounds?.mesh, this.beams?.mesh]) if (o) o.visible = inn;
    this.outdoors!.group.visible = street;
    const amb = AMBIANCES[s.map.id];
    (this.scene.background as THREE.Color).setHex(out ? this.outdoors!.sky : amb.back);
    (this.scene.fog as THREE.Fog).color.setHex(out ? this.outdoors!.sky : amb.fog[0]);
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
  aim(me: ActorPose, look: Look, walls: (o: { x: number; y: number; z: number }, u: { x: number; y: number; z: number }, far: number) => number, bodies: readonly ActorPose[]): Look {
    const o = this.seat;
    const eye = eyeOf({ z: me.z, k: me.k, duck: me.duck ? 1 : 0, st: me.st } as Parameters<typeof eyeOf>[0]);
    return aimFrom({ x: o.x, y: -o.z, z: o.y }, look, me, eye, walls, bodies);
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
        if (mine) this.shake = Math.max(this.shake, e.n === Cls.Costaud ? 0.12 : e.n === Cls.Ombre ? 0 : e.n === POP ? 0.02 : 0.035);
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
      case "switch":
        // L'annonce devance la lumière d'un quart de seconde : l'ampoule grésille avant de prendre.
        if (e.n & 1) this.warm(s, (i) => s.map.lamps[i]!.zone === e.n >> 1);
        break;
      case "own":
        // L'enseigne : une gerbe d'étincelles quand elle lâche, un grésillement avant qu'elle revienne.
        if (e.n === OwnAct.Warn) this.warm(s, (i) => !!s.map.own?.lamps.includes(i));
        else if (e.n === OwnAct.Loose) this.lustre?.drop();
        else if (e.n === OwnAct.Crash) {
          this.fx.burst(e.x, 0.4, -e.y, 34, { speed: 4.2, up: 2.6, life: 0.9, size: 0.07, colors: [0xffffff, 0xffe9b0, 0xcfe4ee], fall: 11 });
          this.fx.burst(e.x, 0.2, -e.y, 14, { speed: 2.6, up: 0.6, life: 0.8, size: 0.6, colors: [0xcfc6ba, 0xe8e2d6], grow: 1, a: 0.4, soft: true });
          if (Math.hypot(this.camera.position.x - e.x, this.camera.position.z + e.y) < 14) this.shake = 0.24;
        } else for (const k of [-0.6, 0, 0.6]) this.fx.burst(e.x + k * (s.map.own?.hw ?? 1), e.z, -e.y, 9, { speed: 1.6, up: 0.8, life: 0.7, size: 0.06, colors: [0xffffff, 0xffd98a, 0xffa04a], fall: 9 });
        break;
      case "cut":
        // Au retour du courant, seules reprennent celles qui brillaient avant la coupure.
        if (e.n) this.beforeCut = s.light.lamps.slice();
        else this.warm(s, (i) => s.map.lamps[i]!.mains && this.beforeCut[i] === 1);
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

  private beforeCut = new Uint8Array(0);
  private warm(s: Scene, which: (lamp: number) => boolean): void {
    this.place?.light.warm((i) => {
      const at = s.map.lamps[i]!.place;
      return which(i) && !s.broken[i] && (at === undefined || s.prizes.some((p) => p.at === at));
    }, CALM.matches);
  }
  /** Geste de l'arme, et sa flamme. */
  private muzzle(slot: number, a: ActorPose | undefined, cls: number, at: { x: number; y: number; z: number }): void {
    if (slot >= 0) this.people?.gesture(slot, cls === POP ? "pop" : "fire");
    if (cls === Cls.Ombre || !a?.seen || !this.people) return;
    this.people.hand(slot, a, v);
    if (Math.hypot(v.x - at.x, v.z - at.z) > 3) return;
    this.fx.emit({ x: v.x, y: v.y, z: v.z, life: 0.07, size: cls === Cls.Costaud ? 0.8 : cls === POP ? 0.3 : 0.4, color: 0xfff0c0, a: 0.95, soft: true });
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
    this.tuning.dispose();
    this.display.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    stopReporting("lieu");
  }
}
const HEARD = new Set<GameEvent["e"]>(["fire", "swing", "pulse", "hit", "down", "slip"]);
/** Ce qui pend au-dessus des têtes, hors des collisions : enseignes, horloge du casino. Centre, puis demi-tailles. */
type Hung = readonly [x: number, y: number, z: number, hw: number, hd: number, hh: number];
const CLOCK: Hung = [23, 18, 3.2, 0.74, 0.74, 0.56];
/** Distance, le long d'un rayon de direction unitaire, jusqu'à ce volume grossi de `pad`. */
function signAt(b: Hung, x: number, y: number, z: number, u: readonly [number, number, number], pad: number): number {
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
