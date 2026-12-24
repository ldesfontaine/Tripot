import * as THREE from "three";
import type { Anchor, Clip, Rig } from "./glb.js";
import { skinDepthMaterial, type SkinSource } from "./material.js";

/*
 * Personnages animés. Chaque Animator calcule sa pose (déplacement, geste, haut du corps) ; Figures écrit toutes
 * les poses dans une texture et dessine toute la foule en un appel par maillage. Rien ne s'alloue en jeu.
 */

/** Os du haut du corps, menés par `upper` pendant que les jambes marchent. */
const UPPER = /^(epaule|bras|avantbras|main)_/;
const UPPER_HALF = /^(torse|cou|tete)$/;

function mix(out: Float32Array, to: Float32Array, k: number, weights: Float32Array | null, n: number): void {
  for (let i = 0; i < n; i++) {
    const w = weights ? k * weights[i]! : k;
    if (w <= 0) continue;
    const j = i * 4;
    let bx = to[j]!, by = to[j + 1]!, bz = to[j + 2]!, bw = to[j + 3]!;
    const ax = out[j]!, ay = out[j + 1]!, az = out[j + 2]!, aw = out[j + 3]!;
    if (ax * bx + ay * by + az * bz + aw * bw < 0) (bx = -bx), (by = -by), (bz = -bz), (bw = -bw);
    const x = ax + (bx - ax) * w, y = ay + (by - ay) * w, z = az + (bz - az) * w, q = aw + (bw - aw) * w;
    const l = 1 / Math.sqrt(x * x + y * y + z * z + q * q);
    out[j] = x * l;
    out[j + 1] = y * l;
    out[j + 2] = z * l;
    out[j + 3] = q * l;
  }
  // Le bassin se déplace : trois valeurs après les rotations.
  const w = weights ? 0 : k;
  for (let j = n * 4; j < n * 4 + 3; j++) out[j]! += (to[j]! - out[j]!) * w;
}

/** Pose d'un clip au temps t (s), entre deux images. */
function sample(clip: Clip, t: number, n: number, out: Float32Array): void {
  const d = clip.info.duration;
  const u = clip.info.loop ? ((t % d) + d) % d : Math.min(d, Math.max(0, t));
  const f = clip.frames > 1 ? (u / d) * (clip.frames - 1) : 0;
  const a = Math.min(clip.frames - 1, Math.floor(f));
  const b = Math.min(clip.frames - 1, a + 1);
  const k = f - a;
  const ra = a * n * 4;
  const rb = b * n * 4;
  for (let j = 0; j < n * 4; j++) out[j] = clip.rot[ra + j]!;
  for (let j = 0; j < 3; j++) out[n * 4 + j] = clip.hips[a * 3 + j]! + (clip.hips[b * 3 + j]! - clip.hips[a * 3 + j]!) * k;
  if (k <= 0) return;
  for (let i = 0; i < n; i++) {
    const j = i * 4;
    const x = out[j]! + (clip.rot[rb + j]! - out[j]!) * k, y = out[j + 1]! + (clip.rot[rb + j + 1]! - out[j + 1]!) * k;
    const z = out[j + 2]! + (clip.rot[rb + j + 2]! - out[j + 2]!) * k, w = out[j + 3]! + (clip.rot[rb + j + 3]! - out[j + 3]!) * k;
    const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
    out[j] = x * l;
    out[j + 1] = y * l;
    out[j + 2] = z * l;
    out[j + 3] = w * l;
  }
}

const sa = new Float32Array(256);
/** Phase de la foulée au départ : le pied gauche finit son appui, le droit part devant. */
const START = 0.15;

/** `out` = p × q, quaternions rangés à la suite. */
function times(out: Float32Array, o: number, p: Float32Array, a: number, q: Float32Array, b: number): void {
  const ax = p[a]!, ay = p[a + 1]!, az = p[a + 2]!, aw = p[a + 3]!;
  const bx = q[b]!, by = q[b + 1]!, bz = q[b + 2]!, bw = q[b + 3]!;
  out[o] = aw * bx + ax * bw + ay * bz - az * by;
  out[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[o + 2] = aw * bz + ax * by - ay * bx + az * bw;
  out[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
/** Vers `to`, d'une part `k`. */
function toward(q: Float32Array, j: number, to: Float32Array, i: number, k: number): void {
  const s = q[j]! * to[i]! + q[j + 1]! * to[i + 1]! + q[j + 2]! * to[i + 2]! + q[j + 3]! * to[i + 3]! < 0 ? -k : k;
  let l = 0;
  for (let c = 0; c < 4; c++) (q[j + c] = q[j + c]! * (1 - k) + to[i + c]! * s), (l += q[j + c]! ** 2);
  l = 1 / Math.sqrt(l);
  for (let c = 0; c < 4; c++) q[j + c]! *= l;
}
const qa = new Float32Array(12);

/** Membres qu'on peut poser sur le décor, et le point qui touche, depuis leur dernier os : milieu de la paume, boule du pied. */
export type Limb = "main_g" | "main_d" | "pied_g" | "pied_d";
const PALM: Record<Limb, THREE.Vector3> = { main_g: new THREE.Vector3(-0.028, -0.05, 0), main_d: new THREE.Vector3(0.028, -0.05, 0), pied_g: new THREE.Vector3(0, -0.085, 0.115), pied_d: new THREE.Vector3(0, -0.085, 0.115) };
interface Touch {
  bones: [upper: number, lower: number, end: number];
  /** Des os du bassin à l'épaule ou à la hanche. */
  up: number[];
  l1: number;
  l2: number;
  palm: THREE.Vector3;
  at: THREE.Vector3;
  k: number;
}
const [t0, t1, t2, t3, t4, t5, t6] = Array.from({ length: 7 }, () => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
const [q0, q1, q2, q3, q4] = Array.from({ length: 5 }, () => new THREE.Quaternion()) as [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion, THREE.Quaternion, THREE.Quaternion];

export class Animator {
  /** Pose finale : rotations locales, puis décalage du bassin. */
  readonly pose: Float32Array;
  /** Écart entre la pose d'avant et celle d'après, par os : il s'efface pendant que le nouveau geste avance déjà. */
  private readonly from: Float32Array;
  private late = false;
  /** Pose sans le regard ni le sac : c'est d'elle que partent les fondus. */
  private readonly plain: Float32Array;
  private readonly n: number;
  private readonly masks: Float32Array;
  private clip: Clip | null = null;
  private t = 0;
  private rate = 1;
  /** Reste du fondu, de 1 à 0. */
  private blend = 0;
  private fade = 0.15;
  private gait = 0;
  private pace = 0;
  /** Vitesse lissée, devant et à gauche : un départ brusque ne fait pas sauter la pose. */
  private ahead = 0;
  private aside = 0;
  /** Allures dans les huit directions, si le fichier les a : `run`, `run_45` à gauche en avant… */
  private readonly gaits = new Map<string, Clip[]>();
  /** Réception d'un saut en pleine course : reste, de 1 à 0, et force. */
  private dip = 0;
  private dipK = 0;
  private top: Clip | null = null;
  private topT = 0;
  private topW = 0;
  private topTo = 0;
  private topRate = 1;
  private topFade = 0.12;
  /** Ce qui reprendra quand le geste bref en cours sera fini. */
  private topNext: string | null = null;
  private crouched = false;
  private readonly head: number;
  private readonly bag: number;
  /** Coup reçu : reste de la secousse, de 1 à 0, et son côté. */
  private jolt = 0;
  private readonly touches: Record<Limb, Touch>;
  /** Geste ajouté par-dessus tout le reste : la tête d'un garde qui balaie. */
  private extra: Clip | null = null;
  private extraT = 0;
  private joltSide = 1;
  private swing = 0;
  private swingV = 0;
  private readonly trunk: boolean[];
  private readonly spine: [hips: number, back: number, chest: number];
  /** Bras menés par un geste d'arme : les deux, un seul, ou aucun. */
  private readonly arms: Record<string, Float32Array>;
  /** Regard ajouté à la pose, en radians : gauche, bas. Une arme tenue suit `lookPitch`. */
  lookYaw = 0;
  lookPitch = 0;
  /** Buste tourné par rapport aux jambes (rad, à gauche) : on vise sans que les pieds pivotent. */
  twist = 0;

  constructor(private readonly rig: Rig) {
    this.n = rig.names.length;
    this.pose = new Float32Array(this.n * 4 + 3);
    this.from = new Float32Array(this.n * 4 + 3);
    this.plain = new Float32Array(this.n * 4 + 3);
    this.masks = Float32Array.from(rig.names, (b) => (UPPER.test(b) ? 1 : UPPER_HALF.test(b) ? 0.5 : 0));
    this.head = rig.names.indexOf("tete");
    this.bag = rig.names.indexOf("sac");
    this.trunk = rig.names.map((b) => /^(dos|torse|cou|tete)$/.test(b));
    this.spine = [rig.names.indexOf("bassin"), rig.names.indexOf("dos"), rig.names.indexOf("torse")];
    this.arms = Object.fromEntries(["gd", "g", "d", ""].map((k) => [k, Float32Array.from(rig.names, (b) => (UPPER.test(b) && k.includes(b.slice(-1)) ? 1 : /^(cou|tete)$/.test(b) ? 0.6 : 0))]));
    const idx = (b: string): number => rig.names.indexOf(b);
    const touch = (limb: Limb, chain: [string, string]): Touch => {
      const c = limb.slice(-1);
      const bones: [number, number, number] = [idx(`${chain[0]}_${c}`), idx(`${chain[1]}_${c}`), idx(limb)];
      const up: number[] = [];
      for (let b = rig.parent[bones[0]]!; b >= 0; b = rig.parent[b]!) up.unshift(b);
      const len = (b: number): number => Math.hypot(rig.offset[b * 3]!, rig.offset[b * 3 + 1]!, rig.offset[b * 3 + 2]!);
      return { bones, up, l1: len(bones[1]), l2: len(bones[2]), palm: rig.palms?.get(limb) ?? PALM[limb], at: new THREE.Vector3(), k: 0 };
    };
    this.touches = { main_g: touch("main_g", ["bras", "avantbras"]), main_d: touch("main_d", ["bras", "avantbras"]), pied_g: touch("pied_g", ["cuisse", "tibia"]), pied_d: touch("pied_d", ["cuisse", "tibia"]) };
    for (const k of ["walk", "jog", "run", "crouch_walk"]) this.gaits.set(k, [0, 45, 90, 135, 180, -135, -90, -45].map((d) => rig.clips.get(d ? `${k}_${d}` : k) ?? rig.clips.get(k)!));
    sample(rig.clips.get("idle")!, 0, this.n, this.pose);
    this.plain.set(this.pose);
  }

  /** Geste du corps entier en cours, ou null : le personnage se déplace. */
  get playing(): string | null {
    return this.clip?.name ?? null;
  }
  /** Temps écoulé dans le geste (s). */
  get time(): number {
    return this.t;
  }

  private freeze(fade: number): void {
    this.late = fade > 0;
    this.blend = fade > 0 ? 1 : 0;
    this.fade = fade;
  }

  /** Joue un geste. Rejouer le même ne fait rien, sauf avec `restart`. */
  play(name: string, o: { fade?: number; speed?: number; restart?: boolean; at?: number } = {}): void {
    if (this.clip?.name === name && !o.restart) {
      this.rate = o.speed ?? 1;
      return;
    }
    const c = this.rig.clips.get(name);
    if (!c) return;
    this.freeze(o.fade ?? 0.12);
    this.clip = c;
    this.t = o.at ?? 0;
    this.rate = o.speed ?? 1;
  }

  /**
   * Montre un geste à une phase imposée, de 0 à 1 : un franchissement suit la hauteur du bord, pas l'horloge. À rappeler
   * à chaque image, avant `update`.
   */
  scrub(name: string, phase: number, fade = 0.1): void {
    if (this.clip?.name !== name) this.play(name, { fade });
    if (this.clip) (this.t = Math.max(0, Math.min(0.9999, phase)) * this.clip.info.duration), (this.rate = 0);
  }

  /**
   * Pose une paume ou la boule d'un pied sur un point du décor, dans le repère du personnage (x à sa gauche, y vers le haut,
   * z devant). `k` : part du contact, 0 relâche. La main garde l'orientation du geste ; hors de portée, le bras se tend vers le point.
   */
  touch(limb: Limb, x: number, y: number, z: number, k: number): void {
    const t = this.touches[limb];
    t.at.set(x, y, z);
    t.k = Math.max(0, Math.min(1, k));
  }

  /** Où en est la paume ou la boule d'un pied dans la pose en cours, dans le repère du personnage. */
  ball(limb: Limb, out: { x: number; y: number; z: number }): void {
    const t = this.touches[limb];
    this.root(t);
    for (const b of t.bones) {
      t0.add(t1.fromArray(this.rig.offset, b * 3).applyQuaternion(q0));
      q0.multiply(q1.fromArray(this.pose, b * 4));
    }
    t0.add(t1.copy(t.palm).applyQuaternion(q0));
    (out.x = t0.x), (out.y = t0.y), (out.z = t0.z);
  }
  /** Y amène ce membre tout de suite, dans la pose en cours. */
  pin(limb: Limb, x: number, y: number, z: number): void {
    this.touch(limb, x, y, z, 1);
    this.settle(this.touches[limb]);
    this.touches[limb].k = 0;
  }

  /** Geste ajouté au reste (`tete_balaie`) : les mains gardent leur arme. Rejouer le même ne fait rien tant qu'il dure. */
  add(name: string): void {
    if (this.extra) return;
    this.extra = this.rig.clips.get(name) ?? null;
    this.extraT = 0;
  }

  /** Revient au déplacement (attente, marche, course). */
  release(fade = 0.16): void {
    if (!this.clip) return;
    this.freeze(fade);
    this.clip = null;
  }

  /**
   * Geste du haut du corps seulement, par-dessus la marche ; null l'arrête. Un geste bref (tir, lancer) va
   * toujours au bout : ce qu'on demande pendant ce temps, à chaque image s'il le faut, prend la suite.
   */
  upper(name: string | null, o: { fade?: number; speed?: number; restart?: boolean } = {}): void {
    if (this.brief() && !o.restart) {
      if (name !== this.top!.name) this.topNext = name;
      return;
    }
    if (name && this.top && !o.restart && this.topTo === 1 && this.top.name === name) return;
    this.setTop(name, o.fade ?? 0.12, o.speed ?? 1);
  }

  /** Un geste bref du haut du corps est-il en cours ? */
  private brief(): boolean {
    return !!this.top && this.topTo === 1 && !this.top.info.loop && !this.top.info.hold;
  }

  private setTop(name: string | null, fade: number, speed: number): void {
    this.topFade = fade;
    const c = name ? this.rig.clips.get(name) : null;
    if (!c) {
      this.topTo = 0;
      return;
    }
    // Ce qui devait suivre un geste bref : ce qu'on faisait déjà.
    this.topNext = this.top && this.topTo === 1 && this.top.info.loop ? this.top.name : this.topNext;
    if (this.top !== c || this.topW <= 0) this.topT = 0;
    if (!c.info.loop) this.topT = 0;
    if (this.topW > 0 && this.top !== c) {
      // D'un geste à l'autre : fondu depuis la pose en cours, pas un saut.
      this.freeze(fade);
      this.topW = 1;
    }
    this.top = c;
    this.topTo = 1;
    this.topRate = speed;
  }

  /** Touché : le buste encaisse pendant 0,2 s, par-dessus tout le reste. Les mains gardent ce qu'elles tiennent. */
  flinch(): void {
    this.jolt = 1;
    this.joltSide = -this.joltSide;
  }

  /** Réception sans s'arrêter : les jambes encaissent, la course continue. `k` de 0 à 1. */
  land(k: number): void {
    this.dip = 1;
    this.dipK = k;
  }

  /** À appeler une fois par image. `speed` : vitesse au sol en m/s, vers l'avant ; `side` : vers la gauche ; `dt` en secondes. */
  update(dt: number, speed = 0, crouch = false, side = 0): void {
    const { n, pose } = this;
    if (this.clip) {
      this.t += dt * this.rate;
      if (!this.clip.info.loop && !this.clip.info.hold && this.t >= this.clip.info.duration) this.release(0.1);
    }
    if (this.clip) sample(this.clip, this.t, n, pose);
    else {
      if (crouch !== this.crouched) this.freeze(0.14);
      this.move(dt, speed, side, crouch);
    }
    this.crouched = crouch;
    if (this.dip > 0) {
      this.dip = Math.max(0, this.dip - dt / 0.26);
      // Plie en 60 ms, se redresse en 200.
      const k = (this.dip > 0.77 ? (1 - this.dip) / 0.23 : this.dip / 0.77) * this.dipK;
      const low = this.rig.clips.get("land");
      if (low && k > 0) sample(low, low.info.duration * 0.3, n, sa), mix(pose, sa, k * k * (3 - 2 * k), null, n);
    }
    // Haut du corps.
    if (this.brief() && this.topT + dt * this.topRate >= this.top!.info.duration) {
      const next = this.topNext;
      this.topNext = null;
      this.topTo = 0;
      if (next) this.setTop(next, 0.14, 1);
    }
    this.topW += Math.max(-dt / this.topFade, Math.min(dt / this.topFade, this.topTo - this.topW));
    if (this.top && this.topW > 0) {
      this.topT += dt * this.topRate;
      const { info } = this.top;
      const w = this.topW * this.topW * (3 - 2 * this.topW);
      // Un geste de la main gauche laisse l'arme où elle est : le buste et le bras droit suivent toujours l'arme tenue.
      const kept = info.bras === "g" && this.topNext ? this.rig.clips.get(this.topNext) : undefined;
      if (kept?.info.aplomb) {
        sample(kept, kept.info.pas ? this.gait * kept.info.duration : this.topT, n, sa);
        mix(pose, sa, w, this.arms[String(kept.info.bras)]!, n);
        this.upright(w);
      }
      // Un ballant avance avec la foulée.
      sample(this.top, info.pas ? this.gait * info.duration : this.topT, n, sa);
      mix(pose, sa, w, info.aplomb ? this.arms[String(info.bras)]! : this.masks, n);
      if (info.aplomb && !kept?.info.aplomb) this.upright(w);
    }
    if (this.late) this.part();
    if (this.blend > 0) {
      this.blend = Math.max(0, this.blend - dt / Math.max(0.001, this.fade));
      const k = this.blend * this.blend * (3 - 2 * this.blend);
      if (k > 0) this.join(k);
    }
    this.plain.set(pose);
    // Buste d'aplomb : la tête suit déjà la visée avec lui.
    const nod = this.lookPitch * (this.top?.info.aplomb ? 1 - this.topW : 1);
    if (this.lookYaw || nod) this.turn(this.head, this.lookYaw, nod);
    if (this.extra) this.layer(dt);
    if (this.jolt > 0) {
      this.jolt = Math.max(0, this.jolt - dt / 0.2);
      // Monte en 40 ms, redescend en 160.
      const k = this.jolt > 0.8 ? (1 - this.jolt) * 5 : this.jolt / 0.8;
      this.turn(this.spine[2], 0.34 * k * this.joltSide, -0.26 * k);
      this.turn(this.head, -0.2 * k * this.joltSide, 0.34 * k);
    }
    // Le sac a son poids : il retarde sur les à-coups.
    const pace = Math.hypot(speed, side);
    const push = Math.max(-40, Math.min(40, (pace - this.pace) / Math.max(dt, 0.004)));
    this.pace = pace;
    for (let left = Math.min(dt, 0.1); left > 0; left -= 0.008) {
      const h = Math.min(0.008, left);
      this.swingV += (-this.swing * 190 - this.swingV * 12 - push * 0.5) * h;
      this.swing += this.swingV * h;
    }
    if (this.twist && !this.clip && !this.top?.info.aplomb) this.turn(this.spine[1], this.twist * 0.45, 0), this.turn(this.spine[2], this.twist * 0.55, 0);
    if (Math.abs(this.swing) > 0.002) this.turn(this.bag, 0, Math.max(-0.35, Math.min(0.35, this.swing)));
    for (const k in this.touches) if (this.touches[k as Limb].k > 0) this.settle(this.touches[k as Limb]);
  }

  /** Retient de combien chaque os s'écarte du nouveau geste, au moment d'en changer. */
  private part(): void {
    const { n, pose, plain, from } = this;
    this.late = false;
    for (let b = 0; b < n; b++) {
      const j = b * 4;
      // Ancienne × inverse de la nouvelle.
      const bx = -pose[j]!, by = -pose[j + 1]!, bz = -pose[j + 2]!, bw = pose[j + 3]!;
      const ax = plain[j]!, ay = plain[j + 1]!, az = plain[j + 2]!, aw = plain[j + 3]!;
      const w = aw * bw - ax * bx - ay * by - az * bz;
      const s = w < 0 ? -1 : 1;
      from[j] = s * (aw * bx + ax * bw + ay * bz - az * by);
      from[j + 1] = s * (aw * by - ax * bz + ay * bw + az * bx);
      from[j + 2] = s * (aw * bz + ax * by - ay * bx + az * bw);
      from[j + 3] = s * w;
    }
    for (let j = n * 4; j < n * 4 + 3; j++) from[j] = plain[j]! - pose[j]!;
  }
  /** Remet une part `k` de cet écart par-dessus le geste en cours. */
  private join(k: number): void {
    const { n, pose, from } = this;
    for (let b = 0; b < n; b++) {
      const j = b * 4;
      let ax = from[j]! * k, ay = from[j + 1]! * k, az = from[j + 2]! * k, aw = 1 - k + from[j + 3]! * k;
      const l = 1 / Math.sqrt(ax * ax + ay * ay + az * az + aw * aw);
      (ax *= l), (ay *= l), (az *= l), (aw *= l);
      const bx = pose[j]!, by = pose[j + 1]!, bz = pose[j + 2]!, bw = pose[j + 3]!;
      pose[j] = aw * bx + ax * bw + ay * bz - az * by;
      pose[j + 1] = aw * by - ax * bz + ay * bw + az * bx;
      pose[j + 2] = aw * bz + ax * by - ay * bx + az * bw;
      pose[j + 3] = aw * bw - ax * bx - ay * by - az * bz;
    }
    for (let j = n * 4; j < n * 4 + 3; j++) pose[j]! += from[j]! * k;
  }

  /** Ajoute l'écart entre le geste et sa première image, sur le tronc et la tête. */
  private layer(dt: number): void {
    const c = this.extra!;
    this.extraT += dt;
    if (this.extraT >= c.info.duration) return void (this.extra = null);
    sample(c, this.extraT, this.n, sa);
    for (let b = 0; b < this.n; b++) {
      if (!this.trunk[b]) continue;
      const j = b * 4;
      q0.fromArray(c.rot, j).invert();
      q1.fromArray(sa, j);
      q2.fromArray(this.pose, j).multiply(q0.multiply(q1)).toArray(this.pose, j);
    }
  }

  /** De la racine à l'attache d'un membre : q0 l'orientation, t0 la place. */
  private root(t: Touch): void {
    const { rig, pose, n } = this;
    q0.identity();
    t0.set(0, 0, 0);
    for (const b of t.up) {
      const hips = b === this.spine[0];
      t1.set(hips ? pose[n * 4]! : rig.offset[b * 3]!, hips ? pose[n * 4 + 1]! : rig.offset[b * 3 + 1]!, hips ? pose[n * 4 + 2]! : rig.offset[b * 3 + 2]!);
      t0.add(t1.applyQuaternion(q0));
      q0.multiply(q1.fromArray(pose, b * 4));
    }
  }
  /** Deux os vers un point : la main ou le pied y va, le coude ou le genou reste dans son plan. */
  private settle(t: Touch): void {
    const { rig, pose } = this;
    this.root(t);
    const [a, b, c] = t.bones;
    const off = (i: number, out: THREE.Vector3, q: THREE.Quaternion): THREE.Vector3 => out.fromArray(rig.offset, i * 3).applyQuaternion(q);
    t0.add(off(a, t1, q0)); // épaule
    q1.copy(q0).multiply(q3.fromArray(pose, a * 4)); // bras, dans le repère du personnage
    t2.copy(t0).add(off(b, t1, q1)); // coude
    q2.copy(q1).multiply(q3.fromArray(pose, b * 4)); // avant-bras
    t3.copy(t2).add(off(c, t1, q2)); // poignet
    q4.copy(q2).multiply(q3.fromArray(pose, c * 4)); // main : elle garde son orientation
    // Là où doit aller le poignet pour que la paume touche.
    t4.copy(t.at).sub(t1.copy(t.palm).applyQuaternion(q4)).lerp(t3, 1 - t.k);
    t5.copy(t4).sub(t0);
    const d = Math.max(0.05, Math.min((t.l1 + t.l2) * 0.9995, t5.length()));
    t5.normalize();
    // Le coude reste du côté où le geste l'a mis.
    t6.copy(t2).sub(t0);
    t6.addScaledVector(t5, -t6.dot(t5));
    if (t6.lengthSq() < 1e-6) t6.set(0, 0, -1).addScaledVector(t5, t5.z);
    t6.normalize();
    const cos = Math.max(-1, Math.min(1, (t.l1 * t.l1 + d * d - t.l2 * t.l2) / (2 * t.l1 * d)));
    t6.multiplyScalar(Math.sqrt(1 - cos * cos) * t.l1).addScaledVector(t5, cos * t.l1); // coude neuf, depuis l'épaule
    t4.copy(t5).multiplyScalar(d); // poignet neuf, depuis l'épaule
    // Bras.
    t1.copy(t2).sub(t0).normalize();
    t5.copy(t6).normalize();
    q3.setFromUnitVectors(t1, t5);
    t3.sub(t2).applyQuaternion(q3).normalize(); // avant-bras, une fois le bras tourné
    q1.premultiply(q3);
    q2.premultiply(q3);
    // Avant-bras.
    t4.sub(t6).normalize();
    q3.setFromUnitVectors(t3, t4);
    q2.premultiply(q3);
    // Retour aux rotations locales.
    q3.copy(q0).invert().multiply(q1).toArray(pose, a * 4);
    q3.copy(q1).invert().multiply(q2).toArray(pose, b * 4);
    q3.copy(q2).invert().multiply(q4).toArray(pose, c * 4);
  }

  /** Rend au buste l'orientation du geste, inclinée par la visée, quoi que fassent les jambes. `sa` tient encore le geste. */
  private upright(w: number): void {
    const [a, b, c] = this.spine;
    // Buste du geste, dans le repère du personnage.
    times(qa, 0, sa, a * 4, sa, b * 4);
    times(qa, 0, qa, 0, sa, c * 4);
    // Lacet de la torsion, puis hausse.
    const [cy, sy, cx, sx] = [Math.cos(this.twist / 2), Math.sin(this.twist / 2), Math.cos(this.lookPitch / 2), Math.sin(this.lookPitch / 2)];
    qa[8] = cy * sx;
    qa[9] = sy * cx;
    qa[10] = -sy * sx;
    qa[11] = cy * cx;
    times(qa, 0, qa, 8, qa, 0);
    // Moins le bassin et le dos tels que les mènent les jambes.
    times(qa, 4, this.pose, a * 4, this.pose, b * 4);
    qa[4]! *= -1;
    qa[5]! *= -1;
    qa[6]! *= -1;
    times(qa, 0, qa, 4, qa, 0);
    toward(this.pose, c * 4, qa, 0, w);
  }

  /**
   * Attente, marche, trot et course, mêlés selon la vitesse et la direction, pieds en phase. Le cycle avance avec le sol : la foulée est
   * celle que donnent vraiment les clips mêlés, le pied posé ne glisse pas.
   */
  private move(dt: number, forward: number, side: number, crouch: boolean): void {
    const { rig, n, pose } = this;
    const k = 1 - Math.exp(-dt / 0.045);
    this.ahead += (forward - this.ahead) * k;
    this.aside += (side - this.aside) * k;
    const v = Math.hypot(this.ahead, this.aside);
    this.t += dt;
    sample(rig.clips.get(crouch ? "crouch" : "idle")!, this.t, n, pose);
    // On part d'un pied déjà posé, qui pousse.
    if (v < 0.05) return void (this.gait = START);
    // Deux allures voisines : marche et trot, ou trot et course. Accroupi, il n'y en a qu'une.
    const quick = v > this.gaits.get("jog")![0]!.info.speed!;
    const slow = this.gaits.get(crouch ? "crouch_walk" : quick ? "jog" : "walk")!;
    const fast = this.gaits.get(quick ? "run" : "jog")!;
    const vs = slow[0]!.info.speed!;
    const mixed = crouch ? 0 : Math.max(0, Math.min(1, (v - vs) / (fast[0]!.info.speed! - vs)));
    // Deux directions voisines, à 45° l'une de l'autre.
    const turn = (Math.atan2(this.aside, this.ahead) / (Math.PI / 4) + 8) % 8;
    const one = Math.floor(turn) % 8;
    const two = (one + 1) % 8;
    const between = turn - Math.floor(turn);
    const start = Math.min(1, 0.25 + v / (crouch ? 1 : 1.5));
    // Somme des poids déjà posés : chaque clip prend sa part de ce qui reste.
    let sum = 1 - start;
    let [sx, sy] = [0, 0];
    for (let i = 0; i < 4; i++) {
      const w = start * (i & 1 ? between : 1 - between) * (i & 2 ? mixed : 1 - mixed);
      if (w < 0.01) continue;
      const c = (i & 2 ? fast : slow)[i & 1 ? two : one]!;
      sample(c, this.gait * c.info.duration, n, sa);
      sum += w;
      mix(pose, sa, w / sum, null, n);
      const long = c.info.speed! * c.info.duration * w;
      const a = ((i & 1 ? two : one) * Math.PI) / 4;
      (sx += Math.cos(a) * long), (sy += Math.sin(a) * long);
    }
    this.gait = (this.gait + (Math.hypot(forward, side) * dt) / Math.max(0.4, Math.hypot(sx, sy))) % 1;
  }

  /** Tourne un os sur place (repère du jeu : y en haut, z devant). */
  private turn(bone: number, yaw: number, pitch: number): void {
    const p = this.pose;
    const j = bone * 4;
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cx = Math.cos(pitch / 2), sx = Math.sin(pitch / 2);
    // q = lacet × tangage, puis pose × q.
    const bx = cy * sx, by = sy * cx, bz = -sy * sx, bw = cy * cx;
    const ax = p[j]!, ay = p[j + 1]!, az = p[j + 2]!, aw = p[j + 3]!;
    p[j] = aw * bx + ax * bw + ay * bz - az * by;
    p[j + 1] = aw * by - ax * bz + ay * bw + az * bx;
    p[j + 2] = aw * bz + ax * by - ay * bx + az * bw;
    p[j + 3] = aw * bw - ax * bx - ay * by - az * bz;
  }
}

interface Batch {
  mesh: THREE.InstancedMesh;
  row: THREE.InstancedBufferAttribute;
  lit: THREE.InstancedBufferAttribute;
  n: number;
}
const WHITE = new THREE.Color(1, 1, 1);
const bone = new THREE.Matrix4();

export class Figures implements SkinSource {
  readonly group = new THREE.Group();
  readonly texture: { value: THREE.DataTexture };
  private readonly data: Float32Array;
  private readonly world: Float32Array;
  private readonly inverse: Float32Array;
  private readonly depth: THREE.Material;
  private readonly batches = new Map<string, Batch>();
  /** Corps qui existent aussi d'un seul tenant avec leur arme. */
  readonly armed = new Set<string>();
  private readonly n: number;
  private readonly hips: number;

  constructor(private readonly rig: Rig, private readonly capacity: number) {
    this.n = rig.names.length;
    this.hips = rig.names.indexOf("bassin");
    this.data = new Float32Array(this.n * 3 * 4 * capacity);
    this.world = new Float32Array(this.n * 12 * capacity);
    this.texture = { value: new THREE.DataTexture(this.data, this.n * 3, capacity, THREE.RGBAFormat, THREE.FloatType) };
    this.depth = skinDepthMaterial(this);
    // Inverses des os au repos : une pose de repos calculée comme les autres, puis retournée.
    const rest = new Float32Array(this.n * 4 + 3);
    rest.set(rig.rest);
    for (let j = 0; j < 3; j++) rest[this.n * 4 + j] = rig.offset[this.hips * 3 + j]!;
    this.chain(rest, 0);
    this.inverse = new Float32Array(this.n * 12);
    for (let b = 0; b < this.n; b++) {
      const w = this.world.subarray(b * 12, b * 12 + 12);
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) this.inverse[b * 12 + r * 4 + c] = w[c * 4 + r]!;
        this.inverse[b * 12 + r * 4 + 3] = -(w[r]! * w[3]! + w[4 + r]! * w[7]! + w[8 + r]! * w[11]!);
      }
    }
  }

  /** Déclare un maillage de personnage ou d'accessoire. */
  add(name: string, geo: THREE.BufferGeometry, mat: THREE.Material, shadow = true): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, this.capacity);
    const row = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity), 1);
    row.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("row", row);
    const lit = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity).fill(1), 1);
    lit.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("allume", lit);
    mesh.name = name;
    mesh.setColorAt(0, WHITE);
    mesh.customDepthMaterial = this.depth;
    mesh.castShadow = mesh.receiveShadow = shadow;
    mesh.frustumCulled = false;
    mesh.count = 0;
    this.batches.set(name, { mesh, row, lit, n: 0 });
    this.group.add(mesh);
    return mesh;
  }

  has(name: string): boolean {
    return this.batches.has(name);
  }

  begin(): void {
    for (const b of this.batches.values()) b.n = 0;
  }

  /** Écrit la pose d'un personnage dans sa ligne. */
  put(slot: number, a: Animator): void {
    this.chain(a.pose, slot);
    const w = this.world;
    const inv = this.inverse;
    const base = slot * this.n * 12;
    for (let b = 0; b < this.n; b++) {
      const i = base + b * 12;
      const j = b * 12;
      for (let r = 0; r < 12; r += 4) {
        const x = w[i + r]!, y = w[i + r + 1]!, z = w[i + r + 2]!;
        this.data[i + r] = x * inv[j]! + y * inv[j + 4]! + z * inv[j + 8]!;
        this.data[i + r + 1] = x * inv[j + 1]! + y * inv[j + 5]! + z * inv[j + 9]!;
        this.data[i + r + 2] = x * inv[j + 2]! + y * inv[j + 6]! + z * inv[j + 10]!;
        this.data[i + r + 3] = x * inv[j + 3]! + y * inv[j + 7]! + z * inv[j + 11]! + w[i + r + 3]!;
      }
    }
  }

  /** Dessine un maillage avec la pose d'une ligne. `lit` : force de ses lueurs, si la matière sait les éteindre ; `vis` : fondu d'apparition. */
  show(name: string, slot: number, at: THREE.Matrix4, color: THREE.Color = WHITE, lit = 1, vis = 1): void {
    const b = this.batches.get(name);
    if (!b || b.n >= this.capacity) return;
    b.mesh.setMatrixAt(b.n, at);
    b.mesh.setColorAt(b.n, color);
    // La ligne de pose, et le fondu dans sa partie décimale.
    b.row.setX(b.n, slot + Math.max(0, Math.min(1, vis)) * 0.99);
    b.lit.setX(b.n, lit);
    b.n++;
  }

  end(): void {
    this.texture.value.needsUpdate = true;
    for (const b of this.batches.values()) {
      b.mesh.count = b.n;
      b.mesh.visible = b.n > 0;
      if (!b.n) continue;
      b.mesh.instanceMatrix.needsUpdate = b.row.needsUpdate = b.lit.needsUpdate = b.mesh.instanceColor!.needsUpdate = true;
    }
  }

  /** Point d'attache d'un modèle (bout d'une arme, d'une lampe), et sa direction, dans le repère du personnage. */
  point(slot: number, p: Anchor, at: THREE.Vector3, to: THREE.Vector3): void {
    this.bone(slot, p.bone, bone);
    at.copy(p.at).applyMatrix4(bone);
    to.copy(p.to).transformDirection(bone);
  }

  /** Matrice d'un os dans le repère du personnage : pour lui mettre un objet en main. */
  bone(slot: number, name: string, out: THREE.Matrix4): THREE.Matrix4 {
    const i = (slot * this.n + this.rig.names.indexOf(name)) * 12;
    const w = this.world;
    return out.set(w[i]!, w[i + 1]!, w[i + 2]!, w[i + 3]!, w[i + 4]!, w[i + 5]!, w[i + 6]!, w[i + 7]!, w[i + 8]!, w[i + 9]!, w[i + 10]!, w[i + 11]!, 0, 0, 0, 1);
  }

  /** Enchaîne les os : trois lignes de matrice par os, dans `world`. */
  private chain(pose: Float32Array, slot: number): void {
    const { n, world: w, rig } = this;
    const base = slot * n * 12;
    for (let b = 0; b < n; b++) {
      const q = b * 4;
      const x = pose[q]!, y = pose[q + 1]!, z = pose[q + 2]!, s = pose[q + 3]!;
      const hips = b === this.hips;
      const tx = hips ? pose[n * 4]! : rig.offset[b * 3]!, ty = hips ? pose[n * 4 + 1]! : rig.offset[b * 3 + 1]!, tz = hips ? pose[n * 4 + 2]! : rig.offset[b * 3 + 2]!;
      const m0 = 1 - 2 * (y * y + z * z), m1 = 2 * (x * y - z * s), m2 = 2 * (x * z + y * s);
      const m4 = 2 * (x * y + z * s), m5 = 1 - 2 * (x * x + z * z), m6 = 2 * (y * z - x * s);
      const m8 = 2 * (x * z - y * s), m9 = 2 * (y * z + x * s), m10 = 1 - 2 * (x * x + y * y);
      const i = base + b * 12;
      const p = rig.parent[b]!;
      if (p < 0) {
        w[i] = m0; w[i + 1] = m1; w[i + 2] = m2; w[i + 3] = tx;
        w[i + 4] = m4; w[i + 5] = m5; w[i + 6] = m6; w[i + 7] = ty;
        w[i + 8] = m8; w[i + 9] = m9; w[i + 10] = m10; w[i + 11] = tz;
        continue;
      }
      const j = base + p * 12;
      for (let r = 0; r < 12; r += 4) {
        const a = w[j + r]!, c = w[j + r + 1]!, d = w[j + r + 2]!;
        w[i + r] = a * m0 + c * m4 + d * m8;
        w[i + r + 1] = a * m1 + c * m5 + d * m9;
        w[i + r + 2] = a * m2 + c * m6 + d * m10;
        w[i + r + 3] = a * tx + c * ty + d * tz + w[j + r + 3]!;
      }
    }
  }

  dispose(): void {
    for (const b of this.batches.values()) {
      b.mesh.geometry.dispose();
      b.mesh.dispose();
    }
    this.depth.dispose();
    this.texture.value.dispose();
  }
}
