import * as THREE from "three";
import { CrabSt, PROPS, crabRadius, type CrabPose, type PropPose } from "@tripot/shared/bernards";
import { ball, rod, tube, turned } from "../common/three/shapes.js";
import { Batch, pose } from "./instances.js";
import { fuse, part } from "./models.js";

/*
 * Les Bernards. Sous un objet, on ne voit que ce qui dépasse : six pattes, deux pinces, deux yeux.
 * Rentrés, plus rien, sauf un œil de temps en temps, pour leurs copains seulement.
 */

const m = new THREE.Matrix4();
const root = new THREE.Matrix4();
const local = new THREE.Matrix4();

/** Patte repliée : hanche à l'origine, pointe au sol à un rayon de distance, vers +X. */
const legGeo = () => fuse([part(tube([[0, 0.12, 0], [0.42, 0.62, 0], [0.8, 0.42, 0]], (t) => 0.115 - t * 0.03, 10, 7), 0xffffff), part(tube([[0.8, 0.42, 0], [0.98, 0.12, 0], [1.02, -0.32, 0]], (t) => 0.085 * (1 - t * 0.85), 8, 6), 0xf3d9c0)]);
const clawGeo = () =>
  fuse([
    part(tube([[0, 0, 0], [0.35, 0.16, 0], [0.62, 0.1, 0]], () => 0.12, 8, 7), 0xffffff),
    part(ball(0.27, 12), 0xffffff, [0.86, 0.12, 0], undefined, [1.15, 0.82, 0.62]),
    part(tube([[1.0, 0.26, 0], [1.3, 0.34, 0], [1.46, 0.16, 0]], (t) => 0.1 * (1 - t * 0.8), 8, 6), 0xffffff),
    part(tube([[1.0, 0.0, 0], [1.24, -0.04, 0], [1.4, 0.08, 0]], (t) => 0.08 * (1 - t * 0.8), 8, 6), 0xf3d9c0),
  ]);
const eyeGeo = () => fuse([part(rod(0.05, 0.42, 7, 0.06), 0xffffff, [0, 0.21, 0]), part(ball(0.14, 12), 0xfffaf0, [0, 0.5, 0], undefined, undefined, 0.35), part(ball(0.078, 10), 0x15101c, [0.09, 0.52, 0])]);
const carapaceGeo = () => fuse([part(ball(0.56, 16), 0xffffff, [0.28, 0.44, 0], undefined, [1.05, 0.72, 0.95]), part(ball(0.3, 12), 0xffffff, [0.72, 0.4, 0], undefined, [0.9, 0.7, 1.1])]);
/** Ce que la coquille cache d'habitude : un petit ventre rose en tortillon. */
const bellyGeo = () =>
  fuse([
    part(ball(0.44, 14), 0xffc2b0, [-0.2, 0.5, 0], undefined, [1, 0.9, 0.95]),
    part(ball(0.33, 12), 0xffb4a4, [-0.62, 0.62, 0.05]),
    part(ball(0.23, 10), 0xffa898, [-0.86, 0.86, -0.05]),
    part(ball(0.14, 8), 0xff9c8e, [-0.78, 1.08, -0.02]),
    part(turned([[0.36, 0], [0.4, 0.05], [0.36, 0.1]], 16, false), 0xffd2c4, [-0.36, 0.5, 0], [0, 0, Math.PI / 2]),
  ]);

/** Le vol finit dans l'eau, puis sur le quai : part du trajet, et où est l'eau. */
const WATER = 0.72;
const CANAL_Y = -6.4;

interface Memory {
  wet?: boolean;
  x: number;
  y: number;
  gait: number;
  /** Ressort de la coquille : inclinaison et tassement. */
  px: number;
  pz: number;
  vx: number;
  vz: number;
  sink: number;
  sinkV: number;
  sx: number;
  sy: number;
  scale: number;
}

export interface ShellPose {
  matrix: THREE.Matrix4;
  /** Hauteur du dessus de l'objet. */
  top: number;
}

export class Crabs {
  readonly group = new THREE.Group();
  private readonly leg: Batch;
  private readonly claw: Batch;
  private readonly eye: Batch;
  private readonly carapace: Batch;
  private readonly belly: Batch;
  private readonly all: Batch[];
  private readonly memory: Memory[] = [];
  private readonly colors: THREE.Color[];
  /** Pose calculée des objets portés, lue par le dessin des coquilles. */
  readonly shells = new Map<number, THREE.Matrix4>();
  /** Un crabe vient de toucher l'eau. */
  onPlouf: (slot: number, x: number, z: number) => void = () => {};
  /** Où est chaque crabe à l'écran (vol plané compris), et sa hauteur. */
  readonly at: THREE.Vector3[] = [];

  constructor(mat: THREE.Material, colors: number[]) {
    const n = Math.max(1, colors.length);
    this.colors = colors.map((c) => new THREE.Color(c));
    // Les petits du village empruntent les mêmes pièces.
    this.leg = new Batch(legGeo(), mat, n * 6 + 90);
    this.claw = new Batch(clawGeo(), mat, n * 2 + 30);
    this.eye = new Batch(eyeGeo(), mat, n * 2 + 60);
    this.carapace = new Batch(carapaceGeo(), mat, n + 15);
    this.belly = new Batch(bellyGeo(), mat, n + 15);
    this.all = [this.leg, this.claw, this.eye, this.carapace, this.belly];
    this.group.add(...this.all.map((b) => b.mesh));
  }

  begin(): void {
    for (const b of this.all) b.begin();
    this.shells.clear();
  }
  end(): void {
    for (const b of this.all) b.end();
  }

  draw(crabs: readonly CrabPose[], props: readonly PropPose[], level: number, dt: number, now: number, mySlot: number): void {
    const t = now / 1000;
    const crowd = new Map<number, number>();
    for (const c of crabs) {
      const mem = (this.memory[c.slot] ??= { x: c.x, y: c.y, gait: 0, px: 0, pz: 0, vx: 0, vz: 0, sink: 0, sinkV: 0, sx: 0, sy: 0, scale: 1 });
      const at = (this.at[c.slot] ??= new THREE.Vector3());
      const jump = Math.hypot(c.x - mem.x, c.y - mem.y) > 3;
      const vx = jump || dt <= 0 ? 0 : (c.x - mem.x) / dt;
      const vy = jump || dt <= 0 ? 0 : (c.y - mem.y) / dt;
      const speed = Math.hypot(vx, vy);
      mem.gait += Math.min(speed, 14) * dt * 5.2;
      mem.x = c.x;
      mem.y = c.y;
      const r = crabRadius(level);
      const color = this.colors[c.slot]!;

      if (c.fly >= 0) {
        // Vol plané : une cloche, des vrilles, et le canal au bout.
        const wet = c.flyTo.y < 0;
        const end = wet ? WATER : 1;
        const k = Math.min(1, c.fly / end);
        const ty = wet ? CANAL_Y : c.flyTo.y;
        let x = c.flyFrom.x + (c.flyTo.x - c.flyFrom.x) * k;
        let y = c.flyFrom.y + (ty - c.flyFrom.y) * k;
        const d = Math.hypot(c.flyTo.x - c.flyFrom.x, ty - c.flyFrom.y);
        let h = 1.4 * (1 - k) + Math.sin(k * Math.PI) * (3 + d * 0.16) - (wet ? k * 1.1 : 0);
        if (wet && c.fly >= WATER) {
          // Un temps sous l'eau, puis il saute sur le quai et s'ébroue.
          const t2 = Math.max(0, (c.fly - WATER - 0.08) / (1 - WATER - 0.08));
          x = c.flyTo.x;
          y = CANAL_Y + (c.flyTo.y - CANAL_Y) * t2;
          h = -1.6 + t2 * 1.9 + Math.sin(t2 * Math.PI) * 1.5;
          if (!mem.wet) this.onPlouf(c.slot, x, -CANAL_Y);
          mem.wet = true;
        } else mem.wet = false;
        at.set(x, h, -y);
        this.body(x, h, -y, c.face + k * 9, k * 21, k * 13, r * 1.15, color, t * 30, 1, 1);
        continue;
      }
      const def = c.shell >= 0 && props[c.shell] ? PROPS[props[c.shell]!.k]! : null;
      if (!def) {
        at.set(c.x, r * 1.6, -c.y);
        const squash = c.duck ? 0.55 : 1;
        // De travers, comme il se doit : le corps regarde un peu à côté de sa route.
        this.body(c.x, 0.32 * r * squash, -c.y, c.face + (speed > 0.5 ? 0.9 : 0.35), 0, 0, r, color, mem.gait * 1.5, squash, c.signal > 0 ? 1 + Math.sin(t * 22) * 0.5 : 0);
        continue;
      }

      const bearer = crowd.get(c.shell) ?? 0;
      crowd.set(c.shell, bearer + 1);
      const still = c.duck || c.away || speed < 0.25;
      const hiding = !!c.duck || c.away || c.st === CrabSt.Carried;
      const lift = hiding ? 0 : 0.1 + def.size * 0.045 + r * 0.25;
      if (bearer === 0) {
        // La coquille ballotte : un ressort entraîné par les à-coups.
        const ax = (vx - mem.sx) / Math.max(dt, 0.008);
        const ay = (vy - mem.sy) / Math.max(dt, 0.008);
        mem.sx = vx;
        mem.sy = vy;
        const loose = 0.012 / (0.6 + def.size * 0.2);
        const kick = (a: number) => Math.max(-60, Math.min(60, a)) * loose;
        // Petits pas : à dix images par seconde, un ressort raide calculé d'un coup s'envole.
        const steps = Math.max(1, Math.ceil(dt / 0.008));
        const h = dt / steps;
        for (let i = 0; i < steps; i++) {
          mem.vx += (-mem.px * 130 - mem.vx * 9 - kick(ax) * 40) * h;
          mem.vz += (-mem.pz * 130 - mem.vz * 9 - kick(ay) * 40) * h;
          mem.px = Math.max(-0.5, Math.min(0.5, mem.px + mem.vx * h));
          mem.pz = Math.max(-0.5, Math.min(0.5, mem.pz + mem.vz * h));
          mem.sinkV += ((lift - mem.sink) * 420 - mem.sinkV * (hiding ? 26 : 20)) * h;
          mem.sink = Math.max(0, Math.min(1.2, mem.sink + mem.sinkV * h));
        }
        const bob = still ? 0 : Math.abs(Math.sin(mem.gait * 1.5)) * 0.035 * (1 + def.size * 0.2);
        const sway = still ? 0 : Math.sin(mem.gait * 1.5) * 0.055;
        const spin = c.boostK === 2 && c.boost > 0 ? t * 26 : 0;
        const yaw = props[c.shell]!.dir + spin;
        // Inclinaison dans le repère du monde, puis lacet.
        const tilt = pose(new THREE.Matrix4(), c.x, mem.sink + bob, -c.y, 0, mem.px + sway * 0.4, -mem.pz + sway);
        tilt.multiply(pose(local, 0, 0, 0, yaw));
        this.shells.set(c.shell, tilt);
        at.set(c.x, def.h + mem.sink, -c.y);
      } else at.set(c.x, def.h + 0.3, -c.y);
      if (hiding) {
        // Un œil dehors, toutes les quelques secondes.
        const peek = Math.max(0, Math.sin(t * 0.9 + c.slot * 2)) > 0.86 && !c.away;
        if (peek || c.slot === mySlot) this.eyes(c.x, 0.02, -c.y, -Math.PI / 2, def.r * 0.98, r * (peek ? 0.95 : 0.6), color);
        continue;
      }
      // Ce qui dépasse, sur le pourtour de l'objet.
      const reach = def.r * 0.72;
      const size = Math.max(r * 0.95, def.r * 0.42);
      const a0 = c.face + bearer * 2.1;
      for (let k = 0; k < 6; k++) {
        const side = k < 3 ? 1 : -1;
        const a = a0 + side * (0.85 + (k % 3) * 0.55);
        const wave = Math.sin(mem.gait * 1.5 + (k % 2) * Math.PI + (k % 3));
        pose(m, c.x + Math.cos(a) * reach, mem.sink * 0.55 + Math.max(0, wave) * size * 0.32, -c.y - Math.sin(a) * reach, a + wave * 0.28, 0, 0, size * 0.72, size * 0.8, size);
        this.leg.add(m, color);
      }
      for (const side of [1, -1]) {
        const a = a0 + side * 0.42;
        const wave = c.signal > 0 ? -1.2 + Math.sin(t * 22) * 0.4 : Math.sin(t * 5 + side) * 0.08;
        pose(m, c.x + Math.cos(a) * reach, mem.sink + size * 0.12, -c.y - Math.sin(a) * reach, a - side * 0.35, wave, 0, size * 0.72);
        this.claw.add(m, color);
      }
      this.eyes(c.x, mem.sink * 0.9 + size * 0.1, -c.y, a0, def.r * 0.86, size, color);
    }
  }

  private eyes(x: number, y: number, z: number, a: number, reach: number, size: number, color: THREE.Color): void {
    for (const side of [1, -1]) {
      const b = a + side * 0.2;
      pose(m, x + Math.cos(b) * reach, y, z - Math.sin(b) * reach, a, 0.35, side * 0.25, size * 0.95);
      this.eye.add(m, color);
    }
  }

  /** Un crabe entier, tout nu. */
  body(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, r: number, color: THREE.Color, gait: number, squash: number, wave: number): void {
    pose(root, x, y, z, yaw, pitch, roll, r * 1.15, r * 1.15 * squash, r * 1.15);
    this.carapace.add(root, color);
    this.belly.add(root);
    for (let k = 0; k < 6; k++) {
      const side = k < 3 ? 1 : -1;
      const w = Math.sin(gait + (k % 2) * Math.PI + (k % 3));
      pose(local, 0.25 - (k % 3) * 0.24, 0.3 + Math.max(0, w) * 0.18, side * 0.4 * -1, side * (1.25 + ((k % 3) - 1) * 0.42) + w * 0.25, 0, 0, 0.92);
      this.leg.add(m.multiplyMatrices(root, local), color);
    }
    for (const side of [1, -1]) {
      pose(local, 0.72, 0.42, side * -0.42, side * 0.45, wave ? -0.9 * wave : 0.05, 0, side > 0 ? 0.95 : 0.7);
      this.claw.add(m.multiplyMatrices(root, local), color);
      pose(local, 0.78, 0.62, side * -0.2, 0, 0.1, side * 0.25, 0.85);
      this.eye.add(m.multiplyMatrices(root, local), color);
    }
  }

  /** Coup d'arrêt visuel : la coquille s'écrase et rebondit (installation, choc). */
  thump(slot: number, force: number): void {
    const mem = this.memory[slot];
    if (!mem) return;
    mem.sinkV -= force;
    mem.vx += (Math.random() - 0.5) * force;
    mem.vz += (Math.random() - 0.5) * force;
  }

  dispose(): void {
    for (const b of this.all) b.dispose();
  }
}
