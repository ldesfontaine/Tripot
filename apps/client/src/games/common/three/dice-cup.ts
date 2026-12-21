import * as THREE from "three";
import { sfx } from "../../../sound.js";
import { DIE, DIE_HZ, makeDie, simulateDie, type DieRun } from "./dice.js";

export type TweenFn = (ms: number, step: (k: number) => void) => Promise<void>;

/** Piste des dés : centre, demi-largeurs et hauteur de la surface. */
export interface DiceZone {
  x: number;
  z: number;
  half: number;
  halfX?: number;
  top: number;
}

/** Un ou deux dés : repos, secousse dans la main, puis lancer physique vers les valeurs du serveur. */
export class DiceCup {
  private readonly dice: ReturnType<typeof makeDie>[];
  private t = 0;
  shaking = false;

  constructor(parent: THREE.Object3D, count: number, private readonly zone: DiceZone) {
    this.dice = Array.from({ length: count }, makeDie);
    this.dice.forEach((d, k) => {
      parent.add(d.group);
      d.group.position.set(zone.x + this.side(k) * 0.38, zone.top + DIE / 2, zone.z);
    });
  }

  private side(k: number): number {
    return this.dice.length === 1 ? 0 : k ? 1 : -1;
  }

  /** Lancer optimiste : les dés s'agitent dès le clic, le temps de l'aller-retour réseau. */
  shake(): void {
    if (this.shaking) return;
    this.shaking = true;
    this.t = 0;
    sfx.dice();
  }

  update(dt: number): void {
    if (!this.shaking) return;
    this.t += dt;
    const { x, z, top } = this.zone;
    this.dice.forEach((d, k) => {
      d.group.visible = true;
      d.group.position.set(x + this.side(k) * 0.32 + Math.sin(this.t * 27 + k) * 0.07, top + 0.95 + Math.abs(Math.sin(this.t * 15 + k)) * 0.16, z + 0.4);
      d.group.rotation.set(this.t * 8 + k, this.t * 6.5, this.t * 10 + k);
    });
  }

  async throwTo(values: number[], tween: TweenFn): Promise<void> {
    this.shaking = false;
    const { x, z, top, half, halfX = half } = this.zone;
    const runs: DieRun[] = [];
    values.slice(0, this.dice.length).forEach((v, k) => {
      const side = this.side(k) * 0.4;
      runs.push(
        simulateDie(v, {
          top: top + 0.01,
          bound: half,
          boundX: halfX,
          center: { x, z },
          start: new THREE.Vector3(x + halfX + 0.7 + side * 0.4, top + 1.5, z + half * 0.6 + side),
          vel: new THREE.Vector3(-4 - Math.random(), 1.4, -1.6 - Math.random() * 0.8),
        }, runs),
      );
    });
    this.dice.forEach((d, k) => {
      d.group.visible = k < runs.length;
      if (runs[k]) d.mesh.quaternion.copy(runs[k]!.fix);
    });
    const frames = Math.max(...runs.map((r) => r.frames.length));
    const heard = new Set<number>();
    await tween((frames / DIE_HZ) * 1000, (q) => {
      const f = q * (frames - 1);
      runs.forEach((run, k) => {
        const i = Math.min(run.frames.length - 1, Math.floor(f));
        const a = run.frames[i]!;
        const b = run.frames[Math.min(run.frames.length - 1, i + 1)]!;
        const g = this.dice[k]!.group;
        g.position.lerpVectors(a.p, b.p, f - Math.floor(f));
        g.quaternion.slerpQuaternions(a.q, b.q, f - Math.floor(f));
        run.hits.forEach((h, n) => {
          const key = k * 1000 + n;
          if (h.frame > f || heard.has(key)) return;
          heard.add(key);
          sfx.knock(h.force);
        });
      });
    });
  }
}
