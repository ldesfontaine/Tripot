import * as THREE from "three";
import { St, Team, type ActorPose } from "@tripot/shared/theheist";
import { Animator, Figures } from "../common/models/figures.js";
import { loadRig } from "../common/models/glb.js";
import { dressMaterial } from "../common/models/material.js";
import { model, pose } from "./objects.js";
import { placeMaterial, type Light } from "./place.js";

/*
 * Voleurs et vigiles. Un seul appel de dessin par maillage pour tout le monde ; les gestes se
 * choisissent d'après l'état reçu, et avancent avec le temps écoulé.
 */

const MAX = 10;
const ACCESSORIES = ["acc_casque", "acc_lunettes", "acc_visiere", "acc_foulard", "acc_oreilles", "acc_frontale"];
const TAU = Math.PI * 2;

interface Memory {
  st: number;
  air: boolean;
  /** Vu à l'image précédente : sinon on ne fond pas depuis une vieille pose. */
  seen: boolean;
  shot: number;
  face: number;
}

export class People {
  readonly group = new THREE.Group();
  private readonly animators: Animator[] = [];
  private readonly memory: Memory[] = Array.from({ length: MAX }, () => ({ st: 0, air: false, seen: false, shot: -1e9, face: 0 }));
  private readonly tints = Array.from({ length: MAX }, () => new THREE.Color(1, 1, 1));
  private readonly m = new THREE.Matrix4();
  private low = false;

  private constructor(
    private readonly figures: Figures,
    private readonly names: Set<string>,
    private readonly material: THREE.Material,
  ) {
    this.group.add(figures.group);
  }

  static async load(light: Light): Promise<People> {
    const [rig, thief, guard] = await Promise.all([loadRig("theheist/animations"), model("voleur"), model("vigile")]);
    const figures = new Figures(rig, MAX);
    const mat = dressMaterial(placeMaterial(light), { skin: figures });
    const names = new Set<string>();
    for (const parts of [thief, guard]) for (const [name, geo] of parts ?? []) figures.add(name, geo, mat), names.add(name);
    const p = new People(figures, names, mat);
    for (let i = 0; i < MAX; i++) p.animators.push(new Animator(rig));
    return p;
  }

  setLow(low: boolean): void {
    this.low = low;
  }
  tint(slot: number, color: number): void {
    this.tints[slot]!.setHex(color);
  }
  /** Un tir ou une prise se montrent tout de suite, sans attendre l'état. */
  gesture(slot: number, name: "shoot" | "grab" | "throw"): void {
    const a = this.animators[slot];
    if (!a) return;
    if (name === "grab") a.play("grab", { restart: true, fade: 0.05, speed: 1.6 });
    else a.upper(name, { restart: true, fade: 0.06 });
  }

  /** `hide` : à ne pas dessiner (ma tête quand la caméra entre dedans). */
  draw(actors: readonly ActorPose[], dt: number, over: { won: number } | null, hide: number, look: { yaw: number; pitch: number } | null, near: (x: number, y: number, z: number) => boolean): void {
    this.figures.begin();
    for (const p of actors) {
      const mem = this.memory[p.slot]!;
      const shown = p.seen && p.k < 0;
      if (!shown) {
        mem.seen = false;
        continue;
      }
      const a = this.animators[p.slot]!;
      const guard = p.team === Team.Guard;
      const fade = mem.seen ? undefined : { fade: 0 };
      if (p.st === St.Caught) a.play("caught", fade);
      else if (p.st === St.Stun) a.play("stun", fade);
      else if (over) a.play((guard ? 1 : 0) === over.won ? "win" : "lose", fade);
      else if (p.st === St.Search) a.play("search", fade);
      else if (p.st === St.Slide) a.play("slide", { fade: 0.08 });
      else if (p.st === St.Grab) {
        if (mem.st !== St.Grab) a.play("grab", { restart: true, fade: 0.05, speed: 1.6 });
      } else if (p.air) a.play(a.playing === "jump" && a.time > 0.3 ? "fall" : a.playing === "fall" ? "fall" : "jump", { fade: 0.08 });
      else if (mem.air && a.playing) a.play("land", { fade: 0.06, speed: 1.5 });
      else if (a.playing && a.playing !== "land" && !(a.playing === "grab" && a.time < 0.4)) a.release();
      else if (a.playing === "land" && p.speed > 1) a.release(0.1);
      a.upper(guard && !over && p.st === St.Free ? "torch" : null);
      const aim = p.local && look && p.st === St.Free;
      a.lookYaw = aim ? Math.max(-1, Math.min(1, Math.atan2(Math.sin(look.yaw - p.face), Math.cos(look.yaw - p.face)))) : 0;
      a.lookPitch = aim ? -look.pitch * 0.7 : 0;
      a.update(dt, p.speed, p.duck);
      mem.st = p.st;
      mem.air = p.air;
      mem.seen = true;
      if (p.slot === hide || !near(p.x, p.y, p.z)) continue;
      this.figures.put(p.slot, a);
      pose(this.m, p.x, p.y, p.z, p.face);
      const base = guard ? "vigile" : "voleur";
      const body = this.low && this.names.has(`${base}_bas`) ? `${base}_bas` : base;
      this.figures.show(body, p.slot, this.m, this.tints[p.slot]);
      if (guard) {
        if (!this.low) this.figures.show("lampe", p.slot, this.m, this.tints[p.slot]);
        this.figures.show("scanner", p.slot, this.m, this.tints[p.slot]);
      } else this.figures.show(ACCESSORIES[p.slot % ACCESSORIES.length]!, p.slot, this.m, this.tints[p.slot]);
    }
    this.figures.end();
  }

  /** Position d'une main, pour en faire partir un tir. */
  hand(slot: number, p: ActorPose, out: THREE.Vector3): THREE.Vector3 {
    this.figures.bone(slot, "main_d", this.m);
    out.setFromMatrixPosition(this.m);
    const f = p.face + Math.PI / 2;
    const { x, z } = out;
    return out.set(p.x + x * Math.cos(f) + z * Math.sin(f), p.z + out.y, -p.y - x * Math.sin(f) + z * Math.cos(f));
  }

  dispose(): void {
    this.figures.dispose();
    this.material.dispose();
  }
}
export { TAU };
