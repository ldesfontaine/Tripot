import * as THREE from "three";
import { CLASSES, Cls, St, Team, type ActorPose } from "@tripot/shared/theheist";
import { Animator, Figures } from "../common/models/figures.js";
import { loadModel, loadRig, type Anchor } from "../common/models/glb.js";
import { dressMaterial } from "../common/models/material.js";
import { model, pose } from "./objects.js";
import { placeMaterial, type Light } from "./place.js";

/*
 * Les quatre classes. Un seul appel de dessin par maillage pour tout le monde ; les gestes se choisissent d'après
 * l'état reçu, et avancent avec le temps écoulé. Une arme tenue pointe toujours là où regarde le joueur : c'est du bout de
 * l'arme et de la lampe que partent tirs et faisceaux.
 */

const MAX = 10;
const ACCESSORIES = ["acc_casque", "acc_lunettes", "acc_visiere", "acc_foulard", "acc_oreilles", "acc_frontale"];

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
  [Cls.Ombre]: { id: "ombre", low: "ombre_bas", gun: "matraque", hold: null, fire: "matraque_coup", reload: "" },
  [Cls.Technicien]: { id: "technicien", low: "technicien_bas", gun: "pistolet", hold: hold("pistolet"), fire: "pistolet_tir", reload: "pistolet_recharge" },
};
const RELOAD = 1.4;

interface Memory {
  st: number;
  air: boolean;
  /** Vu à l'image précédente : sinon on ne fond pas depuis une vieille pose. */
  seen: boolean;
  /** Tombé sur le ventre : frappé dans le dos. */
  front: boolean;
  x: number;
  y: number;
}
export type Gesture = "fire" | "reload" | "throw" | "pulse";

const at = new THREE.Vector3();
const to = new THREE.Vector3();

export class People {
  readonly group = new THREE.Group();
  private readonly animators: Animator[] = [];
  private readonly memory: Memory[] = Array.from({ length: MAX }, () => ({ st: 0, air: false, seen: false, front: false, x: 0, y: 0 }));
  private readonly tints = Array.from({ length: MAX }, () => new THREE.Color(1, 1, 1));
  /** Classe de chacun, retenue pour les gestes qui arrivent entre deux images. */
  private readonly cls = new Uint8Array(MAX);
  private readonly m = new THREE.Matrix4();
  private low = false;

  private constructor(
    private readonly figures: Figures,
    /** Points d'attache, par classe. */
    private readonly points: Map<string, Anchor>[],
    private readonly material: THREE.Material,
  ) {
    this.group.add(figures.group);
  }

  static async load(light: Light): Promise<People> {
    const [rig, hats, ...bodies] = await Promise.all([loadRig("theheist/animations"), model("voleur"), ...CLASSES.map((c) => loadModel(`theheist/${LOOKS[c.id]!.id}`))]);
    const figures = new Figures(rig, MAX);
    const mat = dressMaterial(placeMaterial(light, { body: true }), { skin: figures, allume: true });
    for (const b of bodies) for (const [name, geo] of b.parts) figures.add(name, geo, mat);
    for (const [name, geo] of hats ?? []) if (ACCESSORIES.includes(name)) figures.add(name, geo, mat);
    light.bodies(figures);
    const p = new People(figures, bodies.map((b) => b.points), mat);
    for (let i = 0; i < MAX; i++) p.animators.push(new Animator(rig));
    return p;
  }

  setLow(low: boolean): void {
    this.low = low;
  }
  tint(slot: number, color: number): void {
    this.tints[slot]!.setHex(color);
  }
  /** Un coup se montre tout de suite, sans attendre l'état. */
  gesture(slot: number, name: Gesture): void {
    const a = this.animators[slot];
    const look = LOOKS[this.cls[slot]!];
    if (!a || !look) return;
    if (name === "reload") look.reload && a.upper(look.reload, { restart: true, fade: 0.08, speed: RELOAD / Math.max(0.3, CLASSES[this.cls[slot]!]!.weapon.reload / 60) });
    else a.upper(name === "fire" ? look.fire : name === "pulse" ? "impulsion" : "throw", { restart: true, fade: 0.04 });
  }
  flinch(slot: number): void {
    this.animators[slot]?.flinch();
  }
  /** `front` : le coup vient de derrière, on tombe en avant. */
  fall(slot: number, front: boolean): void {
    if (this.memory[slot]) this.memory[slot]!.front = front;
  }

  /** `hide` : à ne pas dessiner (ma tête quand la caméra entre dedans). */
  draw(actors: readonly ActorPose[], dt: number, over: { won: number } | null, hide: number, look: { yaw: number; pitch: number } | null, near: (x: number, y: number, z: number) => boolean): void {
    this.figures.begin();
    for (const p of actors) {
      const mem = this.memory[p.slot]!;
      this.cls[p.slot] = p.cls;
      const shown = p.seen && p.k < 0;
      if (!shown) {
        mem.seen = false;
        continue;
      }
      const a = this.animators[p.slot]!;
      const mine = LOOKS[p.cls]!;
      const guard = p.team === Team.Guard;
      const fade = mem.seen ? undefined : { fade: 0 };
      // Revenu ailleurs : on ne se relève pas à l'autre bout du lieu.
      const near0 = Math.hypot(p.x - mem.x, p.y - mem.y) < 1;
      if (p.st === St.Down) a.play(mem.front ? "tombe_avant" : "tombe_arriere", { fade: mem.seen ? 0.05 : 0, ...(mem.seen ? {} : { at: 0.7 }) });
      else if (mem.st === St.Down && mem.seen && near0) a.play(mem.front ? "releve_avant" : "releve_arriere", { fade: 0.05, restart: true });
      else if (p.st === St.Stun) a.play("stun", fade);
      else if (over) a.play((guard ? 1 : 0) === over.won ? "win" : "lose", fade);
      else if (p.st === St.Charge) a.play("charge", { fade: 0.1, speed: Math.max(0.6, p.speed / 7) });
      else if (p.st === St.Search) a.play("search", fade);
      else if (p.st === St.Slide) a.play("slide", { fade: 0.08 });
      else if (p.air) a.play(a.playing === "jump" && a.time > 0.3 ? "fall" : a.playing === "fall" ? "fall" : "jump", { fade: 0.08 });
      else if (mem.air && a.playing) a.play("land", { fade: 0.06, speed: 1.5 });
      else if (a.playing?.startsWith("releve") && p.speed < 1) void 0;
      else if (a.playing && a.playing !== "land") a.release();
      else if (a.playing === "land" && p.speed > 1) a.release(0.1);
      const armed = !over && (p.st === St.Free || p.st === St.Slide) && !a.playing?.startsWith("releve");
      a.upper(armed && mine.hold ? mine.hold[p.speed < 0.5 ? 0 : p.speed < 4 ? 1 : 2] : null);
      const aim = p.local && look && (p.st === St.Free || p.st === St.Slide);
      a.lookYaw = aim ? Math.max(-1, Math.min(1, Math.atan2(Math.sin(look.yaw - p.face), Math.cos(look.yaw - p.face)))) : 0;
      a.lookPitch = armed ? Math.max(-0.9, Math.min(0.9, -(aim ? look.pitch : p.pitch))) * (mine.hold ? 1 : 0.7) : 0;
      a.update(dt, p.speed, p.duck);
      mem.st = p.st;
      mem.air = p.air;
      mem.seen = true;
      mem.x = p.x;
      mem.y = p.y;
      if (p.slot === hide || !near(p.x, p.y, p.z)) continue;
      this.figures.put(p.slot, a);
      pose(this.m, p.x, p.y, p.z, p.face);
      const c = this.tints[p.slot];
      // La lampe d'un vigile éteinte, ou à terre, ne luit plus.
      const lit = !guard || (p.lamp && p.st !== St.Down) ? 1 : 0;
      this.figures.show(this.low ? mine.low : mine.id, p.slot, this.m, c, lit, p.vis);
      if (p.st !== St.Search || p.cls !== Cls.Tireur) this.figures.show(mine.gun, p.slot, this.m, c, lit, p.vis);
      if (p.cls === Cls.Ombre && !this.low) this.figures.show(ACCESSORIES[p.slot % ACCESSORIES.length]!, p.slot, this.m, c, 1, p.vis);
    }
    this.figures.end();
  }

  /** Bout de l'arme (`bout_arme`) ou de la lampe (`bout_lampe`) d'un personnage dessiné, dans le repère de l'image. */
  tip(p: ActorPose, name: "bout_arme" | "bout_lampe" | "bout_impulsion", out: THREE.Vector3, dir: THREE.Vector3 = to): boolean {
    const a = this.points[CLASSES.findIndex((c) => c.id === p.cls)]?.get(name);
    if (!a || !p.seen || p.k >= 0) return false;
    this.figures.point(p.slot, a, at, dir);
    const f = p.face + Math.PI / 2;
    const [c, s] = [Math.cos(f), Math.sin(f)];
    out.set(p.x + at.x * c + at.z * s, p.z + at.y, -p.y - at.x * s + at.z * c);
    dir.set(dir.x * c + dir.z * s, dir.y, -dir.x * s + dir.z * c);
    return true;
  }
  /** Bout de l'arme ; à défaut, à hauteur de poitrine. */
  hand(_slot: number, p: ActorPose, out: THREE.Vector3): THREE.Vector3 {
    return this.tip(p, "bout_arme", out) ? out : out.set(p.x, p.z + 1.1, -p.y);
  }

  dispose(): void {
    this.figures.dispose();
    this.material.dispose();
  }
}
