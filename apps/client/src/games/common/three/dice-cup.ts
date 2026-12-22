import * as THREE from "three";
import { sfx } from "../../../sound.js";
import { gentle } from "../prefs.js";
import { Contacts } from "./contact.js";
import { DIE, DIE_HZ, bestThrow, dieGeometry, dieMaterial, poseDie, type DieRun } from "./dice.js";
import { pieceMaterial } from "./pieces.js";
import { ease, lerp, smoothstep, span } from "./ease.js";

export type TweenFn = (ms: number, step: (k: number) => void) => Promise<void>;

/** Piste des dés : centre, demi-largeurs et hauteur de la surface. */
export interface DiceZone {
  x: number;
  z: number;
  half: number;
  halfX?: number;
  top: number;
}

interface Die {
  /** `group` porte la trajectoire, `mesh` la rotation qui amène la bonne face en haut. */
  group: THREE.Group;
  mesh: THREE.Mesh;
  /** Place d'où il a été ramassé. */
  from: THREE.Vector3;
}

/** Temps pour ramasser les dés, et secousse la plus courte avant de lancer (s). */
const GATHER = 0.3;
const SHORTEST = 0.62;
/** Un cliquetis de dés par tranche de secousse (s). */
const RATTLE = 0.42;

/**
 * Un ou deux dés : au repos, ramassés puis secoués dans la main, enfin lancés pour de vrai vers les
 * valeurs du serveur. Le lancer part de là où la main les tient : aucune coupure.
 */
export class DiceCup {
  private readonly dice: Die[];
  private readonly contacts: Contacts;
  private readonly group = new THREE.Group();
  private readonly hand: THREE.Vector3;
  private readonly spin = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  private t = 0;
  private heard = 0;
  shaking = false;

  constructor(parent: THREE.Object3D, count: number, private readonly zone: DiceZone, model?: THREE.BufferGeometry) {
    const geo = model ?? dieGeometry();
    const mat = model ? pieceMaterial(0.3, 0.8) : dieMaterial();
    this.contacts = new Contacts(parent, count);
    this.hand = new THREE.Vector3(zone.x + (zone.halfX ?? zone.half) + 0.45, zone.top + 1.15, zone.z + zone.half * 0.6 + 0.2);
    this.dice = Array.from({ length: count }, (_, k) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = mesh.receiveShadow = true;
      const group = new THREE.Group();
      group.add(mesh);
      group.position.set(zone.x + this.side(k, count) * 0.38, zone.top + DIE / 2, zone.z);
      this.group.add(group);
      return { group, mesh, from: group.position.clone() };
    });
    parent.add(this.group);
    this.ground();
  }

  /** À confier aux ombres mobiles. */
  get mover(): THREE.Object3D {
    return this.group;
  }

  private side(k: number, n = this.dice.length): number {
    return n === 1 ? 0 : k ? 1 : -1;
  }

  private ground(): void {
    const { top } = this.zone;
    this.dice.forEach((d, k) => (d.group.visible ? this.contacts.put(k, d.group.position.x, top, d.group.position.z, DIE * 0.86, d.group.position.y - top - DIE / 2) : this.contacts.hide(k)));
  }

  /** Lancer optimiste : les dés s'agitent dès le clic, le temps de l'aller-retour réseau. */
  shake(): void {
    if (this.shaking || gentle()) return;
    this.shaking = true;
    this.t = this.heard = 0;
    for (const d of this.dice) {
      d.group.visible = true;
      d.from.copy(d.group.position);
    }
  }

  /** Lancer refusé : la main repose les dés. */
  drop(): void {
    if (!this.shaking) return;
    this.shaking = false;
    this.dice.forEach((d) => {
      d.group.position.copy(d.from);
      d.group.quaternion.identity();
    });
    this.ground();
  }

  /** Rend vrai tant que les dés sont en main. */
  update(dt: number): boolean {
    if (!this.shaking) return false;
    this.t += dt;
    const { t, hand } = this;
    const held = smoothstep(0, GATHER, t);
    if (t > this.heard) {
      this.heard += RATTLE;
      sfx.dice();
    }
    this.dice.forEach((d, k) => {
      // Un va-et-vient de poignet, lourd, les deux dés se renvoyant l'un l'autre.
      const beat = t * 21 + k * 2.2;
      const x = hand.x + this.side(k) * 0.3 + Math.sin(beat) * 0.1;
      const y = hand.y + Math.abs(Math.sin(beat * 0.5)) * 0.2;
      const z = hand.z + Math.cos(beat * 0.8) * 0.07;
      d.group.position.set(lerp(d.from.x, x, held), lerp(d.from.y, y, ease.out(held)) + Math.sin(held * Math.PI) * 0.25, lerp(d.from.z, z, held));
      this.axis.set(Math.sin(beat * 0.31 + k), 0.55, Math.cos(beat * 0.27 + k)).normalize();
      d.group.quaternion.premultiply(this.spin.setFromAxisAngle(this.axis, dt * 11 * held)).normalize();
    });
    this.ground();
    return true;
  }

  async throwTo(values: number[], tween: TweenFn): Promise<void> {
    const { x, z, top, half, halfX = half } = this.zone;
    // Les dés d'un autre joueur se ramassent d'abord ; les miens sont déjà en main.
    if (!this.shaking) this.shake();
    if (this.shaking && this.t < SHORTEST) await tween((SHORTEST - this.t) * 1000, () => {});
    this.shaking = false;
    const runs: DieRun[] = [];
    values.slice(0, this.dice.length).forEach((v, k) => {
      const d = this.dice[k]!;
      runs.push(
        bestThrow(v, {
          top: top + 0.01,
          bound: half,
          boundX: halfX,
          center: { x, z },
          start: d.group.position,
          turn: d.group.quaternion,
          vel: new THREE.Vector3(-4 - Math.random(), 1.6, -1.6 - Math.random() * 0.8),
        }, runs),
      );
    });
    this.dice.forEach((d, k) => {
      d.group.visible = k < runs.length;
      if (runs[k]) d.mesh.quaternion.copy(runs[k]!.fix);
    });
    const steps = Math.max(...runs.map((r) => r.steps));
    const next = runs.map(() => 0);
    await tween(gentle() ? 1 : (steps / DIE_HZ) * 1000, (q) => {
      const at = q * (steps - 1);
      runs.forEach((run, k) => {
        const { group } = this.dice[k]!;
        poseDie(run, at, group.position, group.quaternion);
        while (next[k]! < run.hits.length && run.hits[next[k]!]!.frame <= at) sfx.knock(run.hits[next[k]!++]!.force);
      });
      this.ground();
    });
    // Le résultat se signale d'un petit sursaut.
    const rest = top + DIE / 2 + 0.01;
    await tween(360, (q) => {
      const up = Math.sin(span(q, 0.1, 1) * Math.PI);
      runs.forEach((_, k) => {
        const { group } = this.dice[k]!;
        group.position.y = rest + up * 0.16;
        group.scale.setScalar(1 + up * 0.08);
      });
      this.ground();
    });
  }
}
