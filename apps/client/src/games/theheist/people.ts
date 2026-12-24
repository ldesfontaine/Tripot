import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CLASSES, Cls, Job, St, Team, ladderAt, type ActorPose, type MapDef, type Space } from "@tripot/shared/theheist";
import { Feet } from "../common/models/feet.js";
import { Animator, Figures } from "../common/models/figures.js";
import { loadModel, loadRig, type Anchor } from "../common/models/glb.js";
import { dressMaterial } from "../common/models/material.js";
import { climb, ladder, letGo, vault } from "../common/models/passages.js";
import { fetchPerso, pairUv, persoImages, persoNode, persoPair, type PersoQuality } from "../common/models/perso.js";
import { pose } from "./objects.js";
import { Hands } from "./hands.js";
import { MINE, placeMaterial, type Light } from "./place.js";
import { Stance } from "./stance.js";
import { CLEAR, sheer } from "./stuck.js";

/*
 * Les quatre classes. Un seul appel de dessin par maillage pour tout le monde ; les gestes se choisissent d'après
 * l'état reçu, et avancent avec le temps écoulé. Une arme tenue pointe toujours là où regarde le joueur : c'est du bout de
 * l'arme et de la lampe que partent tirs et faisceaux.
 */

const MAX = 10;

interface Look {
  id: string;
  low: string;
  gun: string;
  /** Arme tenue à l'arrêt, en marche, en course ; une matraque pend au bout du bras. */
  hold: readonly [string, string, string] | null;
  fire: string;
  reload: string;
}
const hold = (k: string): readonly [string, string, string] => [`${k}_tenu`, `${k}_marche`, `${k}_course`];
const LOOKS: Record<number, Look> = {
  [Cls.Tireur]: { id: "tireur", low: "tireur_bas", gun: "fusil", hold: hold("long"), fire: "long_tir", reload: "long_recharge" },
  [Cls.Costaud]: { id: "costaud", low: "costaud_bas", gun: "canon", hold: hold("court"), fire: "court_tir", reload: "court_recharge" },
  [Cls.Ombre]: { id: "ombre", low: "ombre_bas", gun: "matraque", hold: null, fire: "matraque_coup", reload: "pistolet_recharge" },
  [Cls.Technicien]: { id: "technicien", low: "technicien_bas", gun: "pistolet", hold: hold("pistolet"), fire: "pistolet_tir", reload: "pistolet_recharge" },
};
const RELOAD = 1.4;
/** L'Ombre sort son petit pistolet pour tirer, puis reprend sa matraque (s). C'est celui du Technicien. */
const PULLED = 1.4;
/** Par mes yeux, l'Ombre tient sa matraque devant elle, comme on tient un pistolet. */
const FIST = hold("pistolet");

/**
 * Personnages réalistes : les quatre ensemble, ou aucun. `?persos=anciens` dans l'adresse ramène les précédents, `?persos=vrais`
 * les réalistes ; le choix reste ensuite sur cet appareil.
 */
const KEY = "tripot.theheist.persos";
export const realPeople = {
  get(): boolean {
    const asked = new URLSearchParams(location.search).get("persos");
    if (asked) this.set(asked !== "anciens");
    return localStorage.getItem(KEY) !== "anciens";
  },
  set: (on: boolean): void => (on ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, "anciens")),
};
/** Du plus fin au plus léger, comme les crans du lieu. */
const FINE: readonly PersoQuality[] = ["haut", "moyen", "bas"];
/** Les images des personnages, à la finesse probable de cette machine : le reste n'arrive que s'il sert. */
export async function preloadPeople(level: number): Promise<void> {
  if (!realPeople.get()) return;
  for (const l of Object.values(LOOKS)) for (const id of [l.id, l.gun]) await fetchPerso(`theheist/${id}`, FINE[level] ?? "bas").catch(() => {});
}
/** Au-delà (m), le maillage moyen suffit : à cette distance, un corps tient dans un sixième de la hauteur de l'écran. */
const FAR = 5;
/** Au-delà (m), un pied qui glisse ne se voit pas : on ne corrige plus les jambes. */
const FEET = 16;
/** Fichiers à précharger. */
export const peopleModels = (): string[] => (realPeople.get() ? ["animations_vrai", ...Object.values(LOOKS).map((l) => `${l.id}_vrai`)] : ["animations", ...Object.values(LOOKS).map((l) => l.id)]);

interface Memory {
  st: number;
  /** Sur une échelle à l'image d'avant. */
  rung: boolean;
  air: boolean;
  /** En l'air depuis (s), hauteur d'avant, et vitesse de chute la plus forte (m/s). */
  up: number;
  z: number;
  fall: number;
  /** Vu à l'image précédente : sinon on ne fond pas depuis une vieille pose. */
  seen: boolean;
  /** Tombé sur le ventre : frappé dans le dos. */
  front: boolean;
  x: number;
  y: number;
  /** Franchissement en cours : 1 enjamber, 2 grimper ; l'arête devant lui, sa hauteur, et depuis quand (s). */
  over: number;
  top: number;
  ex: number;
  ey: number;
  dir: number;
  t: number;
}
export type Gesture = "fire" | "pop" | "reload" | "throw" | "pulse" | "door" | "shoulder" | "coin";
const OTHER: Partial<Record<Gesture, string>> = { pulse: "impulsion", door: "ouvre_porte", shoulder: "epaule_porte", coin: "lance_jeton" };

/** Une géométrie sans ses attributs par personnage : chaque maillage a les siens. */
function bare(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.clone();
  out.deleteAttribute("row");
  out.deleteAttribute("allume");
  return out;
}
const at = new THREE.Vector3();
const to = new THREE.Vector3();
const chest = new THREE.Matrix4();

/** Une silhouette pleine et translucide, plus dense sur les bords : on voit qui est là, et ce qu'il y a derrière. */
function ghostMaterial(skin: Figures): THREE.Material {
  const mat = new THREE.MeshBasicMaterial({ color: 0xb5a797, transparent: true, fog: false });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vEdge;").replace("#include <project_vertex>", "#include <project_vertex>\nvEdge = 1.0 - abs(dot(normalize(normalMatrix * mat3(instanceMatrix) * mat3(skinOf()) * normal), normalize(mvPosition.xyz)));");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vEdge;").replace("#include <opaque_fragment>", "#include <opaque_fragment>\ngl_FragColor.a = mix(0.3, 0.88, vEdge * vEdge);");
  };
  mat.customProgramCacheKey = () => "silhouette";
  return dressMaterial(mat, { skin, paint: false });
}

export class People {
  readonly group = new THREE.Group();
  private readonly animators: Animator[] = [];
  private readonly memory: Memory[] = Array.from({ length: MAX }, () => ({ st: 0, rung: false, air: false, up: 0, z: 0, fall: 0, seen: false, front: false, x: 0, y: 0, over: 0, top: 0, ex: 0, ey: 0, dir: 0, t: 0 }));
  /** Le lieu, pour trouver l'arête qu'on franchit et les plafonds bas. */
  private space: Space | null = null;
  private def: MapDef | null = null;
  at(def: MapDef, space: Space): void {
    this.def = def;
    this.space = space;
  }
  /** Occupé à dégager une grille, ou à lever une trappe à ses pieds ? */
  private atGate(p: ActorPose): boolean {
    const kind = this.def?.gates[p.loot - Job.Switch - this.def.switches.length]?.kind;
    return kind === "grille" || kind === "trappe";
  }
  private readonly tints = Array.from({ length: MAX }, () => new THREE.Color(1, 1, 1));
  /** Classe de chacun, retenue pour les gestes qui arrivent entre deux images. */
  private readonly cls = new Uint8Array(MAX);
  /** Pieds, bassin et inclinaison de chacun ; et sa place dans l'image. */
  private readonly stances = Array.from({ length: MAX }, () => new Stance());
  /** Secondes pendant lesquelles l'Ombre garde encore son pistolet en main. */
  private readonly pulled = new Float32Array(MAX);
  private readonly feet = Array.from({ length: MAX }, () => new Feet());
  private readonly spots = Array.from({ length: MAX }, () => new THREE.Matrix4());
  /** Trop près de la caméra d'épaule. */
  private readonly stuck = new Uint8Array(MAX);
  private readonly tilt = new THREE.Matrix4();
  private readonly lean = new THREE.Euler();
  /** « Réduire les animations » : les corps restent droits. */
  calm = false;
  /** Mes mains, par mes yeux ; et la caméra qui les porte. */
  private readonly hands = new Hands();
  camera: THREE.PerspectiveCamera | null = null;
  private mine = -1;
  private low = false;
  /** Finesse montrée des personnages réalistes, et celles dont les images sont là. */
  private fine: PersoQuality | null = null;
  private wanted: PersoQuality = "haut";
  private readonly dressed = new Set<PersoQuality>();

  private constructor(
    private readonly figures: Figures,
    /** Points d'attache, par classe. */
    private readonly points: Map<string, Anchor>[],
    private readonly material: THREE.Material,
    private readonly light: Light,
    /** Corps et armes réalistes, par nœud. */
    private readonly parts: Map<string, THREE.BufferGeometry> | null,
  ) {
    this.group.add(figures.group);
  }

  /** `level` : cran du lieu, 0 le plus fin. */
  static async load(light: Light, level = 0): Promise<People> {
    const real = realPeople.get();
    const more = real ? "_vrai" : "";
    const [rig, ...bodies] = await Promise.all([loadRig(`theheist/animations${more}`), ...CLASSES.map((c) => loadModel(`theheist/${LOOKS[c.id]!.id}${more}`))]);
    const figures = new Figures(rig, MAX);
    const mat = dressMaterial(placeMaterial(light, { body: true }), { skin: figures, allume: true });
    if (!real) {
      for (const b of bodies) for (const [name, geo] of b.parts) figures.add(name, geo, mat);
      // Au cran bas, un corps et son arme font un seul dessin.
      for (const l of Object.values(LOOKS)) {
        const parts = bodies.map((b) => b.parts).find((p) => p.has(l.low) && p.has(l.gun));
        const both = parts && mergeGeometries([bare(parts.get(l.low)!), bare(parts.get(l.gun)!)]);
        if (both) figures.add(`arme:${l.low}`, both, mat), figures.armed.add(l.low);
      }
    }
    // Une silhouette par corps, pour toutes les ombres : elle ne se dessine jamais elle-même.
    else for (const b of bodies) for (const [name, geo] of b.parts) if (name.endsWith("_ombre")) figures.add(name, geo, mat);
    // Celle de chaque corps, pour qui se colle à la caméra d'épaule.
    const ghost = ghostMaterial(figures);
    const parts = new Map(bodies.flatMap((b) => [...b.parts]));
    for (const l of Object.values(LOOKS)) {
      const geo = parts.get(real ? persoNode(l.id, "bas") : l.low);
      if (geo) figures.add(`colle:${l.id}`, bare(geo), ghost, false).renderOrder = 5;
    }
    const p = new People(figures, bodies.map((b) => b.points), mat, light, real ? parts : null);
    for (let i = 0; i < MAX; i++) p.animators.push(new Animator(rig));
    p.wanted = FINE[level] ?? "bas";
    p.low = p.wanted === "bas";
    if (real) await p.dress(p.wanted);
    light.bodies(figures);
    return p;
  }

  setLevel(level: number): void {
    this.wanted = FINE[level] ?? "bas";
    this.low = this.wanted === "bas";
    if (this.parts) void this.dress(this.wanted).then((news) => news && this.light.bodies(this.figures));
  }
  /** Habille les personnages réalistes à cette finesse ; d'ici là, on garde celle d'avant. Rend vrai s'il y a de nouveaux maillages. */
  private async dress(q: PersoQuality): Promise<boolean> {
    let news = false;
    if (!this.dressed.has(q)) {
      if (q === "bas") return this.dressLow();
      const ids = Object.values(LOOKS).flatMap((l) => [l.id, l.gun]);
      const images = await Promise.all(ids.map((id) => persoImages(`theheist/${id}`, q)));
      if (this.gone || this.dressed.has(q)) return false;
      this.dressed.add(q);
      ids.forEach((id, i) => {
        const mat = dressMaterial(placeMaterial(this.light, { body: true, images: images[i]! }), { skin: this.figures, allume: true });
        // Au plus fin, les corps éloignés prennent le maillage moyen avec les mêmes images : rien de plus en mémoire.
        for (const node of q === "haut" ? [persoNode(id, q), persoNode(id, "moyen")] : [persoNode(id, q)]) {
          const there = this.figures.group.children.find((o) => o.name === node) as THREE.InstancedMesh | undefined;
          if (there) there.material = mat;
          else this.figures.add(node, this.parts!.get(node)!, mat), (news = true);
        }
      });
    }
    if (this.wanted === q) this.fine = q;
    return news;
  }
  /** Au cran bas, un corps et son arme font un seul dessin, avec des images communes. */
  private async dressLow(): Promise<boolean> {
    const looks = Object.values(LOOKS);
    const images = await Promise.all(looks.map((l) => persoPair(`theheist/${l.id}`, `theheist/${l.gun}`)));
    if (this.gone || this.dressed.has("bas")) return false;
    this.dressed.add("bas");
    looks.forEach((l, i) => {
      const mat = dressMaterial(placeMaterial(this.light, { body: true, images: images[i]! }), { skin: this.figures, allume: true });
      const body = pairUv(bare(this.parts!.get(persoNode(l.id, "bas"))!), false);
      this.figures.add(l.low, body, mat);
      this.figures.add(`arme:${l.low}`, mergeGeometries([bare(body), pairUv(bare(this.parts!.get(persoNode(l.gun, "bas"))!), true)]), mat);
      this.figures.armed.add(l.low);
      // Le petit pistolet que l'Ombre sort pour tirer : le même objet, les mêmes images, dessiné à part.
      if (l === LOOKS[Cls.Technicien]) this.figures.add(persoNode(l.gun, "bas"), pairUv(bare(this.parts!.get(persoNode(l.gun, "bas"))!), true), mat);
    });
    if (this.wanted === "bas") this.fine = "bas";
    return true;
  }
  private gone = false;
  tint(slot: number, color: number): void {
    this.tints[slot]!.setHex(color);
  }
  /** Un coup se montre tout de suite, sans attendre l'état. */
  gesture(slot: number, name: Gesture): void {
    const a = this.animators[slot];
    const look = LOOKS[this.cls[slot]!];
    if (!a || !look) return;
    if (this.cls[slot] === Cls.Ombre) {
      const { reload } = CLASSES[Cls.Ombre]!.weapon;
      this.pulled[slot] = name === "pop" ? PULLED : name === "reload" ? reload / 60 + 0.2 : 0;
    }
    if (name === "pop") a.upper(LOOKS[Cls.Technicien]!.fire, { restart: true, fade: 0.04 });
    else if (name === "reload") look.reload && a.upper(look.reload, { restart: true, fade: 0.08, speed: RELOAD / Math.max(0.3, CLASSES[this.cls[slot]!]!.weapon.reload / 60) });
    else a.upper(name === "fire" ? look.fire : OTHER[name] ?? "throw", { restart: true, fade: 0.04 });
  }
  /** Il franchit ce qu'il a devant lui : on retient l'arête, les mains s'y posent. */
  cross(slot: number, p: { x: number; y: number; z: number; face: number }, kind: 1 | 2): void {
    const mem = this.memory[slot];
    if (!mem || !this.space) return;
    const [c, q] = [Math.cos(p.face), Math.sin(p.face)];
    for (let d = 0.1; d < 1.3; d += 0.08) {
      let top = 0;
      this.space.near(p.x + c * d, p.y + q * d, 0.03, (s) => {
        if (!s.soft && !s.ramp && s.z0 < p.z + 1.4 && s.z1 > p.z + 0.4 && s.z1 < p.z + 2.3) top = Math.max(top, s.z1);
      });
      if (!top) continue;
      Object.assign(mem, { over: kind, top, ex: p.x + c * d, ey: p.y + q * d, dir: p.face, t: 0 });
      return;
    }
  }
  /** Montre le franchissement en cours. Rend faux quand il est fini. */
  private crossing(a: Animator, mem: Memory, p: ActorPose, dt: number): boolean {
    mem.t += dt;
    const ahead = (mem.ex - p.x) * Math.cos(mem.dir) + (mem.ey - p.y) * Math.sin(mem.dir);
    const rise = mem.top - p.z;
    let on = mem.t < 1.1 && Math.abs(ahead) < 1.6;
    if (on && mem.over === 1) {
      // Au-dessus, puis de l'autre côté : le geste suit la descente.
      const past = ahead > -0.1 ? 0 : Math.min(1, Math.max((-ahead - 0.1) / 0.9, rise > 0.05 ? rise / Math.max(0.3, mem.top - p.z + 0.3) : 0));
      if (past >= 1 || (!p.air && ahead < -0.25)) on = false;
      else vault(a, rise, ahead, past);
    } else if (on) on = climb(a, rise, ahead) && ahead > -0.4;
    if (!on) (mem.over = 0), letGo(a), a.release(0.18);
    return on;
  }
  flinch(slot: number): void {
    this.animators[slot]?.flinch();
  }
  /** `front` : le coup vient de derrière, on tombe en avant. */
  fall(slot: number, front: boolean): void {
    if (this.memory[slot]) this.memory[slot]!.front = front;
  }

  /** `hide` : à ne pas dessiner (moi, quand la caméra entre dedans) ; `eyes` : celui par les yeux de qui on regarde, sans sa tête. */
  draw(actors: readonly ActorPose[], dt: number, over: { won: number } | null, hide: number, eyes: number, look: { yaw: number; pitch: number } | null, near: (x: number, y: number, z: number) => boolean, blur: Uint8Array, litAt: (p: ActorPose) => number): void {
    this.figures.begin();
    const eye = actors.find((p) => p.local);
    this.mine = look && this.camera ? eyes : -1;
    MINE.value.z = this.mine < 0 ? -1 : 0;
    if (this.mine < 0) this.hands.cut();
    for (const p of actors) {
      const mem = this.memory[p.slot]!;
      this.cls[p.slot] = p.cls;
      const shown = p.seen && p.k < 0 && !blur[p.slot];
      const stance = this.stances[p.slot]!;
      if (!shown) {
        mem.seen = false;
        stance.cut();
        this.feet[p.slot]!.free();
        continue;
      }
      if (!mem.seen) stance.cut(), this.feet[p.slot]!.free();
      const mineEyes = p.slot === eyes && !!look;
      // Par ses yeux, son corps est toujours sous le regard.
      const face = p.face;
      if (mineEyes && p.st === St.Free) p.face = look.yaw;
      stance.step(p, dt, this.calm || mineEyes);
      if (mineEyes && p.st === St.Free) stance.yaw = look.yaw;
      const { speed } = stance;
      const a = this.animators[p.slot]!;
      const mine = LOOKS[p.cls]!;
      const pulled = p.cls === Cls.Ombre && (this.pulled[p.slot] = Math.max(0, this.pulled[p.slot]! - dt)) > 0;
      const arm = pulled ? LOOKS[Cls.Technicien]! : mine;
      const guard = p.team === Team.Guard;
      const fade = mem.seen ? undefined : { fade: 0 };
      const rung = p.air && (p.st === St.Free || p.st === St.Search) && this.def ? ladderAt(this.def.ladders, p) : undefined;
      if (mem.rung && !rung) letGo(a), a.release(0.18);
      const down = dt > 0 ? (mem.z - p.z) / dt : 0;
      mem.z = p.z;
      mem.up = p.air ? mem.up + dt : 0;
      if (p.air) mem.fall = Math.max(down, mem.fall * (1 - Math.min(1, dt * 6)));
      // Une marche d'escalier n'est pas un saut.
      const aloft = p.air && (mem.up > 0.05 || down < -2);
      // Revenu ailleurs : on ne se relève pas à l'autre bout du lieu.
      const near0 = Math.hypot(p.x - mem.x, p.y - mem.y) < 1;
      if (p.st === St.Down) a.play(mem.front ? "tombe_avant" : "tombe_arriere", { fade: mem.seen ? 0.1 : 0, ...(mem.seen ? {} : { at: 0.7 }) });
      else if (mem.st === St.Down && mem.seen && near0) a.play(mem.front ? "releve_avant" : "releve_arriere", { fade: 0.12, restart: true });
      else if (p.st === St.Stun) a.play("stun", fade);
      else if (over) a.play((guard ? 1 : 0) === over.won ? "win" : "lose", fade);
      else if (rung) {
        // La phase vient de la hauteur : les barreaux tombent sous les mains, en montée comme en descente.
        ladder(a, p.z - (rung.z1 - 3.6));
      } else if (mem.over && this.crossing(a, mem, p, dt)) void 0;
      else if (p.st === St.Charge) a.play("charge", { fade: 0.14, speed: Math.max(0.6, speed / 7) });
      else if (p.st === St.Search) a.play(this.atGate(p) ? "degage_grille" : "search", mem.seen ? { fade: 0.18 } : fade);
      else if (p.duck && !p.air && this.space && this.space.ceilingAt(p.x, p.y, p.z, 0.3) < p.z + 1.35) a.play("rampe", { fade: 0.18, speed: speed / 1.8 });
      else if (p.st === St.Slide) a.play("slide", { fade: 0.1 });
      // Saut en trois temps : l'appel, la jambe qui monte, puis le corps qui s'ouvre en retombant.
      else if (aloft) down > 1.5 || a.playing === "fall" ? a.play("fall", { fade: 0.2 }) : a.playing !== "bond" && a.playing !== "jump" && a.play(speed > 3 ? "bond" : "jump", { fade: 0.08 });
      else if (mem.air && !p.air && (a.playing === "jump" || a.playing === "bond" || a.playing === "fall")) {
        // Réception : à l'arrêt, on plie et on se relève ; en course, les jambes encaissent sans s'arrêter.
        const hard = Math.min(1, mem.fall / 7);
        mem.fall = 0;
        if (speed < 1.2 && hard > 0.3) a.play("land", { fade: 0.06, speed: 1.1 });
        else a.release(0.24), a.land(0.25 + 0.4 * hard);
      } else if (p.air && !aloft) void 0;
      else if (a.playing?.startsWith("releve") && speed < 1) void 0;
      else if (a.playing && a.playing !== "land") a.release(0.14);
      else if (a.playing === "land" && speed > 0.6) a.release(0.14);
      mem.rung = !!rung;
      const armed = !over && !mem.over && !rung && a.playing !== "rampe" && (p.st === St.Free || p.st === St.Slide) && !a.playing?.startsWith("releve");
      // Par mes yeux, l'arme reste en joue : c'est hands.ts qui la balance.
      a.upper(armed && mineEyes ? (arm.hold ?? FIST)[0] : armed && arm.hold ? arm.hold[speed < 0.5 ? 0 : speed < 4 ? 1 : 2] : null);
      const aim = !mineEyes && p.local && look && (p.st === St.Free || p.st === St.Slide);
      a.lookYaw = aim ? Math.max(-1, Math.min(1, Math.atan2(Math.sin(look.yaw - stance.yaw - stance.twist(p)), Math.cos(look.yaw - stance.yaw - stance.twist(p))))) : 0;
      a.lookPitch = armed && !mineEyes ? Math.max(-0.9, Math.min(0.9, -(aim ? look.pitch : p.pitch))) * (arm.hold ? 1 : 0.7) : 0;
      stance.drive(a, p, dt);
      // Les pieds tiennent au sol tant qu'on se déplace debout ou accroupi ; tout autre geste mène les siens.
      const legs = this.feet[p.slot]!;
      if (mineEyes || p.air || p.st !== St.Free || a.playing || (eye && Math.hypot(p.x - eye.x, p.y - eye.y) > FEET)) legs.free();
      else legs.hold(a, p.x, p.y, stance.yaw, speed, dt);
      p.face = face;
      const m = pose(this.spots[p.slot]!, p.x, p.y, p.z, stance.yaw);
      if (Math.abs(stance.pitch) + Math.abs(stance.roll) > 0.004) m.multiply(this.tilt.makeRotationFromEuler(this.lean.set(stance.pitch, 0, -stance.roll)));
      mem.st = p.st;
      mem.air = p.air;
      mem.seen = true;
      mem.x = p.x;
      mem.y = p.y;
      if (p.slot === hide || !near(p.x, p.y, p.z)) continue;
      this.figures.put(p.slot, a);
      if (mineEyes) {
        this.figures.bone(p.slot, "torse", chest);
        // Grimper, fouiller, glisser : le geste mène les mains, elles restent où il les pose.
        this.hands.frame(pulled ? Cls.Technicien : p.cls, this.camera!, at.setFromMatrixPosition(chest), look, speed, p.air ? -down : 0, dt, this.calm, armed && p.st === St.Free ? null : this.spots[p.slot]!);
      }
      const c = this.tints[p.slot];
      const cam = this.camera?.position;
      const gap = cam && !p.local && this.mine < 0 ? Math.hypot(p.x - cam.x, p.y + cam.z, Math.max(0, cam.y - p.z - 1.7)) : 9;
      if (gap < CLEAR && this.figures.has(`colle:${mine.id}`) && sheer(gap, this.stuck[p.slot] === 1, litAt(p), p.vis)) {
        this.stuck[p.slot] = 1;
        this.figures.show(`colle:${mine.id}`, p.slot, m);
        continue;
      }
      this.stuck[p.slot] = 0;
      // La lampe d'un vigile éteinte, ou à terre, ne luit plus.
      const lit = !guard || (p.lamp && p.st !== St.Down) ? 1 : 0;
      const gun = (p.st !== St.Search || p.cls !== Cls.Tireur) && !mem.over && !rung && a.playing !== "rampe";
      const fine = this.fine === "haut" && eye && Math.hypot(p.x - eye.x, p.y - eye.y) > FAR ? "moyen" : this.fine;
      const both = gun && !pulled && (fine ? fine === "bas" : this.low) && this.figures.armed.has(mine.low);
      this.figures.show(both ? `arme:${mine.low}` : fine ? persoNode(mine.id, fine) : this.low ? mine.low : mine.id, p.slot, m, c, lit, p.vis);
      if (gun && !both) this.figures.show(fine ? persoNode(arm.gun, fine) : arm.gun, p.slot, m, c, lit, p.vis);
    }
    this.figures.end();
  }

  /** Bout de l'arme (`bout_arme`) ou de la lampe (`bout_lampe`) d'un personnage dessiné, dans le repère de l'image. */
  tip(p: ActorPose, name: "bout_arme" | "bout_lampe" | "bout_impulsion", out: THREE.Vector3, dir: THREE.Vector3 = to): boolean {
    const armed = this.pulled[p.slot]! > 0 && p.cls === Cls.Ombre ? Cls.Technicien : p.cls;
    const a = this.points[CLASSES.findIndex((c) => c.id === armed)]?.get(name);
    if (!a || !p.seen || p.k >= 0) return false;
    this.figures.point(p.slot, a, at, dir);
    if (p.slot === this.mine) this.hands.place(out.copy(at), this.camera!);
    else out.copy(at).applyMatrix4(this.spots[p.slot]!);
    dir.transformDirection(this.spots[p.slot]!);
    return true;
  }
  /** Bout de l'arme ; à défaut, à hauteur de poitrine. */
  hand(_slot: number, p: ActorPose, out: THREE.Vector3): THREE.Vector3 {
    return this.tip(p, "bout_arme", out) ? out : out.set(p.x, p.z + 1.1, -p.y);
  }

  dispose(): void {
    this.gone = true;
    if (this.parts) for (const o of this.figures.group.children) ((o as THREE.InstancedMesh).material as THREE.Material).dispose();
    this.figures.dispose();
    this.material.dispose();
  }
}
