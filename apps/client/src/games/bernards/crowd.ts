import * as THREE from "three";
import { Hk, Hs, PROPS, type HumanPose, type PropPose } from "@tripot/shared/bernards";
import { ball, box, rod, tube, turned } from "../common/three/shapes.js";
import { Batch, pose } from "./instances.js";
import { fuse, part } from "./models.js";

/*
 * Les gens. Un corps en quelques morceaux, partagés par toute la foule : une silhouette par métier
 * (le chapeau et le dos la donnent), et une pose par état. On doit comprendre ce qu'ils font de dos.
 */

const SKIN = [0xf0c8a4, 0xd9a07a, 0x9c6a4a, 0xf4d6bd, 0x7a4e38];
const COATS = [0xd98a4a, 0x7f9fd8, 0xc96a86, 0x9a86c8, 0xd8c08a, 0xc25a48, 0x6fa3b8];
const TROUSERS = [0x3b3350, 0x4a3a3a, 0x2f3a55, 0x54486a];

/** Couleur du manteau par métier ; undefined : au hasard. */
const UNIFORM: Partial<Record<number, number>> = { [Hk.Chic]: 0x4a2a5a, [Hk.Agent]: 0xff7a1f, [Hk.Vigile]: 0x2c3f7a, [Hk.Livreur]: 0x2fa7d8, [Hk.Scotche]: 0x8a8698 };

function torso(): THREE.BufferGeometry {
  return fuse([part(turned([[0, 0.62], [0.3, 0.62], [0.27, 0.9], [0.29, 1.2], [0.2, 1.38], [0.08, 1.42], [0, 1.42]], 14), 0xffffff, undefined, undefined, [0.78, 1, 1.05])]);
}
function head(): THREE.BufferGeometry {
  return fuse([
    part(ball(0.17, 14), 0xffffff, [0, 0.16, 0], undefined, [1, 1.12, 0.95]),
    part(ball(0.035, 8), 0xffffff, [0.17, 0.14, 0]),
    part(ball(0.022, 6), 0x1b1622, [0.155, 0.19, 0.06]),
    part(ball(0.022, 6), 0x1b1622, [0.155, 0.19, -0.06]),
  ]);
}
/** Membre : pivote en haut, pend vers le bas. */
function limb(length: number, r: number, end: number | null): THREE.BufferGeometry {
  const parts = [part(rod(r * 0.8, length, 8, r), 0xffffff, [0, -length / 2, 0])];
  if (end !== null) parts.push(part(box(0.27, 0.1, 0.14, 0.04), end, [0.06, -length - 0.02, 0]));
  else parts.push(part(ball(0.062, 8), 0xf0c8a4, [0, -length - 0.02, 0]));
  return fuse(parts);
}

const HATS: Record<number, () => THREE.BufferGeometry> = {
  // Passant : cheveux et écharpe.
  [Hk.Passant]: () => fuse([part(ball(0.185, 12), 0x3a2630, [-0.025, 0.21, 0], undefined, [1, 0.95, 1]), part(new THREE.TorusGeometry(0.13, 0.05, 6, 14), 0xf5b53d, [0, -0.02, 0], [Math.PI / 2, 0, 0])]),
  [Hk.Chic]: () => fuse([part(rod(0.29, 0.03, 20), 0x1f1826, [0, 0.29, 0]), part(rod(0.17, 0.3, 18, 0.19), 0x1f1826, [0, 0.44, 0]), part(rod(0.175, 0.06, 18), 0xd9a13e, [0, 0.33, 0]), part(new THREE.TorusGeometry(0.13, 0.045, 6, 14), 0xfbf6ee, [0, -0.02, 0], [Math.PI / 2, 0, 0])]),
  [Hk.Agent]: () => fuse([part(ball(0.19, 12), 0xffc23e, [0, 0.24, 0], undefined, [1, 0.75, 1]), part(box(0.2, 0.025, 0.26, 0.01), 0xffc23e, [0.2, 0.22, 0]), part(new THREE.TorusGeometry(0.295, 0.035, 6, 18), 0xfff6c0, [0, -0.52, 0], [Math.PI / 2, 0, 0], [0.82, 1, 1], 1.0), part(new THREE.TorusGeometry(0.29, 0.035, 6, 18), 0xfff6c0, [0, -0.3, 0], [Math.PI / 2, 0, 0], [0.82, 1, 1], 1.0)]),
  [Hk.Fetard]: () => fuse([part(ball(0.185, 12), 0x6a3a22, [-0.03, 0.2, 0]), part(new THREE.ConeGeometry(0.13, 0.36, 14), 0xff4f8a, [0, 0.5, 0], [0, 0, -0.15]), part(ball(0.05, 8), 0xffc23e, [0.03, 0.69, 0], undefined, undefined, 1.2), part(new THREE.TorusGeometry(0.15, 0.04, 6, 14), 0x5ad1ff, [0, -0.02, 0], [Math.PI / 2, 0, 0], undefined, 0.5)]),
  [Hk.Livreur]: () => fuse([part(ball(0.2, 14), 0xffffff, [0, 0.21, 0], undefined, [1.05, 0.95, 1]), part(box(0.5, 0.55, 0.55, 0.05), 0x2fa7d8, [-0.42, -0.35, 0]), part(box(0.02, 0.2, 0.5, 0.01), 0xfff6c0, [-0.68, -0.35, 0], undefined, undefined, 0.9)]),
  [Hk.Vigile]: () => fuse([part(rod(0.2, 0.12, 16, 0.22), 0x1c2850, [0, 0.31, 0]), part(box(0.2, 0.02, 0.28, 0.01), 0x10182f, [0.2, 0.25, 0], [0, 0, -0.2]), part(ball(0.035, 6), 0xffc23e, [0.2, 0.33, 0], undefined, undefined, 1.2), part(new THREE.TorusGeometry(0.28, 0.03, 6, 18), 0xffc23e, [0, -0.62, 0], [Math.PI / 2, 0, 0], [0.82, 1, 1])]),
  [Hk.Scotche]: () => fuse([part(ball(0.215, 12), 0x8a8698, [-0.05, 0.17, 0]), part(new THREE.TorusGeometry(0.15, 0.06, 6, 14), 0x8a8698, [-0.03, -0.01, 0], [Math.PI / 2, 0, 0])]),
};

function dogBody(): THREE.BufferGeometry {
  return fuse([
    part(turned([[0, -0.42], [0.16, -0.36], [0.19, 0], [0.22, 0.3], [0, 0.42]], 12), 0xc98a4a, [0, 0.46, 0], [0, 0, -Math.PI / 2]),
    part(ball(0.17, 12), 0xc98a4a, [0.5, 0.68, 0]),
    part(box(0.22, 0.12, 0.13, 0.05), 0xf3e6cf, [0.66, 0.64, 0]),
    part(ball(0.035, 6), 0x1b1622, [0.77, 0.68, 0]),
    part(ball(0.025, 6), 0x1b1622, [0.63, 0.74, 0.07]),
    part(ball(0.025, 6), 0x1b1622, [0.63, 0.74, -0.07]),
    part(box(0.05, 0.2, 0.1, 0.02), 0x8a5530, [0.44, 0.74, 0.16], [0.4, 0, 0]),
    part(box(0.05, 0.2, 0.1, 0.02), 0x8a5530, [0.44, 0.74, -0.16], [-0.4, 0, 0]),
    part(new THREE.TorusGeometry(0.14, 0.03, 6, 14), 0xe23b2a, [0.38, 0.6, 0], [0, Math.PI / 2, 0.5]),
    part(tube([[-0.4, 0.55, 0], [-0.55, 0.75, 0], [-0.5, 0.95, 0]], (t) => 0.05 * (1 - t * 0.6), 8, 6), 0xc98a4a),
  ]);
}

interface Memory {
  st: number;
  since: number;
  x: number;
  y: number;
  gait: number;
}

const m = new THREE.Matrix4();
const root = new THREE.Matrix4();
const local = new THREE.Matrix4();

export class Crowd {
  readonly group = new THREE.Group();
  private readonly torso: Batch;
  private readonly head: Batch;
  private readonly arm: Batch;
  private readonly leg: Batch;
  private readonly hats = new Map<number, Batch>();
  private readonly dog: Batch;
  private readonly paw: Batch;
  private readonly phone: Batch;
  private readonly torch: Batch;
  private readonly all: Batch[];
  /** Pièces dont l'ombre se remarque à peine : sans ombre au cran bas. */
  readonly details: THREE.Object3D[];
  private readonly memory: Memory[] = [];
  private readonly skins = SKIN.map((c) => new THREE.Color(c));
  private readonly coats = COATS.map((c) => new THREE.Color(c));
  private readonly trousers = TROUSERS.map((c) => new THREE.Color(c));
  private readonly uniforms = new Map<number, THREE.Color>();
  /** Hauteur du sommet du crâne, pour poser les bulles. */
  readonly top: number[] = [];

  constructor(mat: THREE.Material, max: number) {
    this.torso = new Batch(torso(), mat, max);
    this.head = new Batch(head(), mat, max);
    this.arm = new Batch(limb(0.5, 0.075, null), mat, max * 2);
    this.leg = new Batch(limb(0.6, 0.095, 0x2a2030), mat, max * 2);
    for (const [k, make] of Object.entries(HATS)) this.hats.set(Number(k), new Batch(make(), mat, max));
    this.dog = new Batch(dogBody(), mat, 4);
    this.paw = new Batch(limb(0.3, 0.05, null), mat, 16);
    this.phone = new Batch(fuse([part(box(0.02, 0.17, 0.09, 0.008), 0x1b1622), part(new THREE.PlaneGeometry(0.075, 0.15), 0xbfe6ff, [-0.012, 0, 0], [0, -Math.PI / 2, 0], undefined, 2.4)]), mat, max);
    this.torch = new Batch(fuse([part(rod(0.03, 0.2, 8), 0x1b1622, [0, 0, 0], [0, 0, Math.PI / 2]), part(ball(0.05, 8), 0xfff3c8, [0.11, 0, 0], undefined, [0.5, 1, 1], 3.5)]), mat, max);
    for (const [k, c] of Object.entries(UNIFORM)) this.uniforms.set(Number(k), new THREE.Color(c));
    this.all = [this.torso, this.head, this.arm, this.leg, ...this.hats.values(), this.dog, this.paw, this.phone, this.torch];
    this.details = [this.arm, this.leg, this.paw, this.phone, this.torch, ...this.hats.values()].map((b) => b.mesh);
    this.group.add(...this.all.map((b) => b.mesh));
  }

  update(humans: readonly HumanPose[], props: readonly PropPose[], now: number, near: (x: number, y: number) => boolean): void {
    for (const b of this.all) b.begin();
    const t = now / 1000;
    humans.forEach((h, i) => {
      const mem = (this.memory[i] ??= { st: -1, since: now, x: h.x, y: h.y, gait: i });
      if (mem.st !== h.st) {
        mem.st = h.st;
        mem.since = now;
      }
      const step = Math.min(0.5, Math.hypot(h.x - mem.x, h.y - mem.y));
      mem.gait += step * 3.1;
      mem.x = h.x;
      mem.y = h.y;
      this.top[i] = 1.95;
      if (h.st === Hs.Gone || h.st === Hs.Cabin || !near(h.x, h.y)) return;
      if (h.k === Hk.Chien) this.drawDog(h, mem, step, t);
      else this.drawHuman(h, i, mem, step, t, now, props);
    });
    for (const b of this.all) b.end();
  }

  private drawDog(h: HumanPose, mem: Memory, step: number, t: number): void {
    const down = h.st === Hs.Down || h.st === Hs.Hop;
    const bark = h.st === Hs.Follow ? Math.max(0, Math.sin(t * 9)) * 0.1 : 0;
    pose(root, h.x, bark + (down ? 0.05 : 0), -h.y, h.dir, bark, down ? 1.4 : 0);
    this.dog.add(root);
    const swing = step > 0.004 ? 0.7 : 0;
    [[0.24, 0.12], [0.24, -0.12], [-0.28, 0.12], [-0.28, -0.12]].forEach(([x, z], k) => {
      pose(local, x!, 0.34, z!, 0, Math.sin(mem.gait * 1.6 + (k % 3 ? Math.PI : 0)) * swing);
      this.paw.add(m.multiplyMatrices(root, local));
    });
  }

  private drawHuman(h: HumanPose, i: number, mem: Memory, step: number, t: number, now: number, props: readonly PropPose[]): void {
    const age = (now - mem.since) / 1000;
    const moving = step > 0.003;
    const phase = mem.gait;
    // Pose par défaut : marche ou attente.
    let y = moving ? Math.abs(Math.sin(phase)) * 0.045 : Math.sin(t * 1.7 + i) * 0.008;
    let lean = moving ? 0.08 : 0;
    let roll = 0;
    let yaw = h.dir;
    let nod = 0;
    let look = moving ? 0 : Math.sin(t * 0.7 + i * 2.1) * 0.35;
    let legL = moving ? Math.sin(phase) * 0.62 : 0;
    let legR = -legL;
    let armL = moving ? -legL * 0.85 : 0.05;
    let armR = moving ? legL * 0.85 : 0.05;
    let spread = 0.14;
    let phone = h.k === Hk.Scotche && (h.st <= Hs.Sit || h.st === Hs.Sleep);
    let torch = h.k === Hk.Vigile && h.st !== Hs.Down && h.st !== Hs.Dance;
    let hidden = 0;
    const seat = h.prop >= 0 ? props[h.prop] : undefined;

    switch (h.st) {
      case Hs.Idle:
      case Hs.Watch:
        if (h.st === Hs.Idle && i % 3 === 0 && h.k === Hk.Passant) phone = true;
        break;
      case Hs.Sit: {
        const def = seat ? PROPS[seat.k]! : null;
        y = (def ? { chaise: 0.49, glaciere: 0.58, wc: 0.62 }[def.id] ?? def.h * 0.62 : 0.5) - 0.62 + (seat && seat.worn >= 0 ? 0.16 + Math.abs(Math.sin(t * 9)) * 0.03 : 0);
        legL = -1.35 + Math.sin(t * 2 + i) * 0.06;
        legR = -1.35;
        if (h.k !== Hk.Fetard) phone = true;
        nod = 0.35;
        look = 0;
        break;
      }
      case Hs.Doubt:
        lean = 0.16;
        nod = 0.1;
        look = Math.sin(t * 3) * 0.1;
        roll = 0.05;
        armR = -2.3;
        break;
      case Hs.Inspect:
        if (!moving) {
          lean = 0.62 + Math.sin(t * 2.2) * 0.06;
          armL = -0.5;
          armR = -0.9 + Math.sin(t * 5) * 0.18;
        }
        break;
      case Hs.Chase:
        lean = 0.3;
        legL *= 1.5;
        legR *= 1.5;
        armL = -1.55 + Math.sin(phase * 1.3) * 0.25;
        armR = -1.55 - Math.sin(phase * 1.3) * 0.25;
        break;
      case Hs.Grab: {
        const wind = Math.min(1, age / 0.42);
        if (wind < 1) {
          lean = -0.28 * wind;
          armL = armR = -2.9 * wind;
          legL = -0.35;
          legR = 0.35;
        } else {
          lean = 1.15;
          y = -0.28;
          armL = armR = -2.75;
          legL = legR = 0.55;
        }
        torch = false;
        break;
      }
      case Hs.Carry:
        armL = armR = -1.25;
        lean = -0.12;
        spread = 0.05;
        torch = false;
        break;
      case Hs.Dance: {
        const b = t * 7.5 + i;
        y = Math.abs(Math.sin(b)) * 0.14;
        yaw += Math.sin(b * 0.5) * 0.7;
        roll = Math.sin(b) * 0.16;
        armL = -2.5 + Math.sin(b * 2) * 0.5;
        armR = -2.5 - Math.sin(b * 2) * 0.5;
        legL = Math.sin(b) * 0.4;
        legR = -legL;
        spread = 0.35;
        phone = torch = false;
        break;
      }
      case Hs.Down: {
        // À plat ventre, les pieds qui battent, puis il se relève.
        const k = Math.min(1, age / 0.22);
        lean = 1.5 * k;
        y = -0.42 * k + Math.sin(Math.min(1, age / 0.3) * Math.PI) * 0.25;
        armL = armR = -2.7 * k;
        legL = age < 1.2 ? Math.sin(t * 16) * 0.35 * k : 0;
        legR = -legL;
        spread = 0.5;
        phone = torch = false;
        break;
      }
      case Hs.Hop:
        y = Math.abs(Math.sin(t * 10)) * 0.26;
        yaw += Math.sin(t * 5) * 0.6;
        legR = -1.9;
        armL = armR = -0.9;
        lean = 0.25;
        phone = torch = false;
        break;
      case Hs.Flee:
        lean = 0.15;
        legL *= 1.6;
        legR *= 1.6;
        armL = -2.9 + Math.sin(t * 18) * 0.35;
        armR = -2.9 - Math.sin(t * 18) * 0.35;
        spread = 0.4;
        break;
      case Hs.Sleep: {
        const roof = seat && PROPS[seat.k]!.id === "taxi";
        y = roof ? 1.12 : 0.36;
        if (seat && seat.worn >= 0) y += 0.2 + Math.abs(Math.sin(t * 9)) * 0.03;
        roll = 0;
        yaw = h.dir + Math.PI / 2;
        lean = -1.5;
        armL = -0.3;
        armR = -2.6;
        legL = 0.1;
        legR = -0.35;
        hidden = 0.75;
        phone = false;
        break;
      }
      case Hs.Charm:
        armL = -1.45;
        armR = -1.45 + Math.sin(t * 2 + i) * 0.1;
        roll = Math.sin(t * 2.4 + i) * 0.13;
        nod = -0.1;
        look = 0;
        phone = torch = false;
        break;
      case Hs.Kick:
        if (!moving || age > 0.2) legR = -1.1 * Math.max(0, Math.sin(age * 6));
        break;
      case Hs.Follow:
        armL = -1.3;
        armR = -1.3;
        spread = 0.75;
        roll = Math.sin(t * 5) * 0.14;
        break;
      case Hs.Guest: {
        const b = t * 5 + i * 1.7;
        y = Math.abs(Math.sin(b)) * 0.1;
        armL = -2.7;
        armR = -2.7 + Math.sin(b * 2) * 0.4;
        spread = 0.3;
        phone = torch = false;
        break;
      }
      case Hs.Blind:
        armL = armR = -2.45;
        spread = -0.12;
        roll = Math.sin(t * 6 + i) * 0.16;
        lean = 0.1;
        yaw += Math.sin(t * 1.5 + i) * 0.5;
        phone = torch = false;
        break;
    }
    if (h.k === Hk.Fetard && (h.st === Hs.Walk || h.st === Hs.Idle)) roll += Math.sin(t * 2.1 + i) * 0.14;
    if (phone) {
      armR = -1.25;
      nod = Math.max(nod, 0.42);
      look = 0;
    } else if (torch) armR = -1.35;

    // Allongé : on pivote autour du bassin plutôt que des pieds.
    const cx = hidden ? Math.cos(yaw) * hidden : 0;
    const cz = hidden ? -Math.sin(yaw) * hidden : 0;
    pose(root, h.x + cx, y, -h.y + cz, yaw, lean, roll);
    const coat = this.uniforms.get(h.k) ?? this.coats[(i * 5 + 2) % this.coats.length]!;
    const skin = this.skins[(i * 3) % this.skins.length]!;
    const trouser = this.trousers[i % this.trousers.length]!;
    this.torso.add(root, coat);
    pose(local, 0.02, 1.4, 0, look, nod);
    m.multiplyMatrices(root, local);
    this.head.add(m, skin);
    this.hats.get(h.k)?.add(m);
    this.top[i] = Math.max(0.7, m.elements[13]! + 0.5);
    for (const side of [1, -1]) {
      const swing = side > 0 ? armL : armR;
      pose(local, 0, 1.3, side * 0.28, 0, swing, side * -spread);
      m.multiplyMatrices(root, local);
      this.arm.add(m, coat);
      if (side < 0 && (phone || torch)) {
        pose(local, phone ? 0.03 : 0.05, -0.54, phone ? 0.1 : 0, 0, phone ? 1.1 : 1.35);
        const hand = m.multiply(local);
        (phone ? this.phone : this.torch).add(hand);
      }
      pose(local, 0, 0.66, side * 0.12, 0, side > 0 ? legL : legR);
      this.leg.add(m.multiplyMatrices(root, local), trouser);
    }
  }

  dispose(): void {
    for (const b of this.all) b.dispose();
  }
}
