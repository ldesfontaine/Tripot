import * as THREE from "three";
import { CLASSES, Cls, Prize, St, type ActorPose, type MapDef, type Scene } from "@tripot/shared/theheist";
import { assemble, ball, box, rod } from "../common/three/shapes.js";
import { Batch, part, pose } from "./objects.js";

/*
 * Ce qui se tient, se porte ou s'actionne : armes, cible, interrupteurs, disjoncteur. Formes simples en attendant
 * les modèles de l'atelier ; mêmes tailles, mêmes points d'attache.
 */

const steel = 0x3a3f47;
const long = (r: number, h: number, seg = 10): THREE.BufferGeometry => rod(r, h, seg).rotateX(Math.PI / 2);
/** Une arme pointe vers +Z, la poignée à l'origine. */
const WEAPONS: Record<number, () => THREE.BufferGeometry[]> = {
  [Cls.Tireur]: () => [part(box(0.055, 0.09, 0.5, 0.012), 0x2f4f78, [0, 0.03, 0.12]), part(long(0.018, 0.55), steel, [0, 0.05, 0.6]), part(box(0.05, 0.11, 0.2, 0.014), steel, [0, -0.01, -0.2]), part(long(0.03, 0.16), 0x1f2226, [0, -0.02, 0.5]), part(ball(0.026, 8), 0xfff0cc, [0, -0.02, 0.585], 0.9)],
  [Cls.Costaud]: () => [part(long(0.085, 0.5, 14), 0xc99334, [0, 0.03, 0.28]), part(long(0.1, 0.06, 14), steel, [0, 0.03, 0.54]), part(box(0.1, 0.16, 0.24, 0.02), steel, [0, 0.01, -0.04])],
  [Cls.Ombre]: () => [part(long(0.022, 0.46), 0x25282d, [0, 0, 0.24]), part(long(0.028, 0.12), 0x6b4a35, [0, 0, 0.02])],
  [Cls.Technicien]: () => [part(box(0.045, 0.07, 0.24, 0.012), 0x4d7a5e, [0, 0.04, 0.1]), part(box(0.04, 0.12, 0.05, 0.01), steel, [0, -0.03, 0.01]), part(long(0.012, 0.1), steel, [0, 0.05, 0.26])],
};
const PRIZES: Record<string, () => THREE.BufferGeometry[]> = {
  rue: () => [part(box(0.42, 0.3, 0.12, 0.03), 0x6e1423, [0, 0.15, 0]), part(box(0.3, 0.05, 0.13, 0.02), 0xe0ae4a, [0, 0.2, 0], 0.5), part(ball(0.045, 10), 0x7ce0c8, [0, 0.12, 0.07], 0.8)],
  casino: () => [part(box(0.44, 0.3, 0.26, 0.03), 0x8a5f3c, [0, 0.15, 0]), part(box(0.46, 0.05, 0.28, 0.015), 0xe0ae4a, [0, 0.3, 0], 0.35), part(rod(0.05, 0.08, 14), 0xb8322c, [-0.1, 0.36, 0]), part(rod(0.05, 0.12, 14), 0x2f8f6a, [0.03, 0.38, 0.03]), part(rod(0.05, 0.06, 14), 0xe9e1cf, [0.13, 0.35, -0.04])],
  metro: () => [part(box(0.48, 0.34, 0.14, 0.035), 0x23262b, [0, 0.17, 0]), part(box(0.5, 0.04, 0.15, 0.01), 0xb5bdc2, [0, 0.2, 0]), part(box(0.16, 0.03, 0.03, 0.01), 0xb5bdc2, [0, 0.36, 0]), part(ball(0.025, 8), 0x6fe08a, [0.12, 0.2, 0.08], 0.9)],
};

const m = new THREE.Matrix4();
const e = new THREE.Euler(0, 0, 0, "YXZ");
const q = new THREE.Quaternion();
const at = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);
const on = new THREE.Color(0xbfeac0);
const off = new THREE.Color(0xe8b27a);

export class Gear {
  readonly group = new THREE.Group();
  private readonly weapons: Batch[];
  private readonly prize: Batch;
  private readonly levers: THREE.InstancedMesh;

  constructor(private readonly def: MapDef, material: THREE.Material) {
    const add = (g: THREE.BufferGeometry[], n: number): Batch => {
      const b = new Batch(assemble(g.map((x) => (x.index ? x.toNonIndexed() : x))), material, n);
      this.group.add(b.mesh);
      return b;
    };
    this.weapons = CLASSES.map((c) => add(WEAPONS[c.id]!(), 10));
    this.prize = add(PRIZES[def.id]!(), 1);
    // Boîtiers muraux : un par interrupteur, puis le disjoncteur, plus grand. Le voyant prend la couleur de l'état.
    const lever = assemble([part(box(0.2, 0.28, 0.06, 0.015), 0xe4ded2, [0, 0, 0.03]), tinted(part(box(0.07, 0.14, 0.05, 0.012), 0xffffff, [0, 0, 0.075], 0.6))].map((x) => (x.index ? x.toNonIndexed() : x)));
    this.levers = new THREE.InstancedMesh(lever, material, def.switches.length + 1);
    [...def.switches, def.breaker].forEach((s, i) => {
      const big = i === def.switches.length;
      m.compose(at.set(s.x, s.z + (big ? 1.45 : 1.35), -s.y), q.setFromEuler(e.set(0, s.dir + Math.PI / 2, 0)), new THREE.Vector3(big ? 2.8 : 1, big ? 3 : 1, big ? 1.8 : 1));
      this.levers.setMatrixAt(i, m);
      this.levers.setColorAt(i, on);
    });
    this.levers.receiveShadow = true;
    this.group.add(this.levers);
  }

  /** `hand` : position de la main droite d'un personnage, dans le repère de l'image. */
  frame(s: Scene, hand: (p: ActorPose, out: THREE.Vector3) => THREE.Vector3, hide: number, near: (x: number, y: number, z: number) => boolean, time: number): void {
    for (const b of this.weapons) b.n = 0;
    this.prize.n = 0;
    for (const p of s.actors) {
      if (!p.seen || p.vis < 0.5 || p.k >= 0 || p.st === St.Down || p.st === St.Search || p.slot === hide || !near(p.x, p.y, p.z)) continue;
      this.weapons[p.cls]!.add(m.compose(hand(p, at), q.setFromEuler(e.set(-p.pitch, p.face + Math.PI / 2, 0)), ONE));
    }
    const { prize } = s;
    if (prize.st === Prize.Ground) this.prize.add(pose(m, prize.x, prize.y, prize.z + 0.06 + Math.sin(time * 3) * 0.03, time * 1.4));
    else if (prize.st === Prize.Carried) {
      const p = s.actors[prize.by];
      if (p?.seen && p.slot !== hide) this.prize.add(pose(m, p.x - Math.cos(p.face) * 0.36, p.y - Math.sin(p.face) * 0.36, p.z + (p.duck ? 0.55 : 1.0), p.face + Math.PI));
    }
    for (const b of this.weapons) b.end();
    this.prize.end();
    const { switches, lamps } = this.def;
    switches.forEach((w, i) => this.levers.setColorAt(i, lamps.some((l, n) => l.zone === w.zone && l.mains && s.light.lamps[n]) ? on : off));
    this.levers.setColorAt(switches.length, s.cut ? off : on);
    this.levers.instanceColor!.needsUpdate = true;
  }

  dispose(): void {
    for (const b of [...this.weapons, this.prize]) b.mesh.geometry.dispose(), b.mesh.dispose();
    this.levers.geometry.dispose();
    this.levers.dispose();
  }
}
/** Cette pièce prend la couleur de l'instance. */
function tinted(g: THREE.BufferGeometry): THREE.BufferGeometry {
  (g.attributes.tint!.array as Float32Array).fill(1);
  return g;
}
