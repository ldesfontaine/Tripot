import * as THREE from "three";
import { Gate, shutOf, type GateDef, type GateKind } from "@tripot/shared/theheist";
import { assemble, box } from "../common/three/shapes.js";
import { Batch, model, part } from "./objects.js";

/*
 * Portes, grilles et volets, dans l'état où le joueur les connaît. Des formes simples tant que les modèles de l'atelier
 * n'arrivent pas. Le battant tourne ou glisse en un dixième de seconde ; les règles, elles, ne l'attendent jamais.
 */

const FILES: Record<GateKind, string> = { porte: "porte", grille: "grille_aeration", volet: "passe_plat" };
/** Fichiers à charger d'avance. */
export const passageModels = (): string[] => Object.values(FILES);

const flat = (g: THREE.BufferGeometry): THREE.BufferGeometry => (g.index ? g.toNonIndexed() : g);
const SWING = 1.75;

function plain(kind: GateKind, locked: boolean): THREE.BufferGeometry {
  if (kind === "porte") {
    // Le gond est à l'origine : le battant part vers +X.
    return assemble([
      flat(part(box(1.6, 2.36, 0.06, 0.01), 0x4a2620, [0.8, 1.19, 0])),
      ...[0.62, 1.72].flatMap((y) => [1, -1].map((s) => flat(part(box(1.2, 0.86, 0.02, 0.005), 0x613229, [0.8, y, s * 0.035])))),
      ...[1, -1].map((s) => flat(part(box(0.05, 0.05, 0.1, 0.01), 0xc49a4a, [1.44, 1.05, s * 0.07]))),
      ...(locked ? [1, -1].map((s) => flat(part(box(0.1, 0.1, 0.03, 0.01), 0xe0402e, [1.44, 1.3, s * 0.045], 0.9))) : []),
    ]);
  }
  if (kind === "grille") return assemble([flat(part(box(1, 0.06, 0.05, 0.008), 0x7f868c, [0, 0.03, 0])), flat(part(box(1, 0.06, 0.05, 0.008), 0x7f868c, [0, 0.99, 0])), ...[-0.47, 0.47].map((x) => flat(part(box(0.06, 1.02, 0.05, 0.008), 0x7f868c, [x, 0.51, 0]))), ...Array.from({ length: 9 }, (_, i) => flat(part(box(0.9, 0.055, 0.02, 0.004), 0x656c72, [0, 0.13 + i * 0.095, 0])))]);
  return assemble([...Array.from({ length: 8 }, (_, i) => flat(part(box(1.4, 0.115, 0.035, 0.008), 0x8a5a34, [0, 0.065 + i * 0.125, 0])))]);
}

export class Passages {
  readonly group = new THREE.Group();
  /** Fermé, et verrouillé pour les portes : deux maillages par sorte. */
  private readonly batches = new Map<GateKind, readonly [Batch, Batch]>();
  /** Ouverture de chacun, de 0 à 1, et son état montré. */
  private readonly open: Float32Array;
  private readonly shown: Int8Array;
  private readonly m = new THREE.Matrix4();
  private readonly turn = new THREE.Matrix4();
  private gone = false;

  constructor(private readonly gates: readonly GateDef[], material: THREE.Material) {
    this.open = new Float32Array(gates.length).fill(-1);
    this.shown = new Int8Array(gates.length).fill(-1);
    for (const kind of new Set(gates.map((g) => g.kind))) {
      const n = gates.filter((g) => g.kind === kind).length;
      const pair = [new Batch(plain(kind, false), material, n), new Batch(plain(kind, true), material, n)] as const;
      for (const b of pair) this.group.add(b.mesh);
      this.batches.set(kind, pair);
      if (kind !== "porte") void this.dress(kind, pair[0]);
    }
  }
  private async dress(kind: GateKind, b: Batch): Promise<void> {
    const geo = (await model(FILES[kind]))?.get(kind === "volet" ? "volet" : "battant");
    if (!geo) return;
    if (this.gone) geo.dispose();
    else b.mesh.geometry.dispose(), (b.mesh.geometry = geo);
  }

  /** `st` : l'état que le joueur connaît. */
  frame(st: ArrayLike<number>, sec: number): void {
    let moving = false;
    for (let i = 0; i < this.gates.length; i++) {
      const to = shutOf(st[i]!) ? 0 : 1;
      if (this.open[i]! < 0) (this.open[i] = to), (moving = true);
      else if (this.open[i] !== to) (this.open[i] = to > this.open[i]! ? Math.min(1, this.open[i]! + sec * 8) : Math.max(0, this.open[i]! - sec * 8)), (moving = true);
      if (this.shown[i] !== st[i]) (this.shown[i] = st[i]!), (moving = true);
    }
    if (!moving) return;
    for (const pair of this.batches.values()) for (const b of pair) b.n = 0;
    this.gates.forEach((g, i) => {
      const t = this.open[i]!;
      const pair = this.batches.get(g.kind)!;
      if (g.kind === "volet" && this.shown[i] === Gate.Broken) return;
      const m = this.m.makeRotationY(g.along === "x" ? 0 : Math.PI / 2);
      if (g.kind === "porte") {
        // Gond à une extrémité du passage, dans l'épaisseur du mur.
        m.multiply(this.turn.makeTranslation(-g.w / 2, 0, 0)).multiply(this.turn.makeRotationY(t * SWING));
      } else if (g.kind === "grille") m.multiply(this.turn.makeTranslation(t * 0.92, 0, t * 0.24)).multiply(this.turn.makeRotationX(-t * 0.22));
      else m.multiply(this.turn.makeTranslation(0, t * 0.93, 0)).multiply(this.turn.makeScale(1, 1 - t * 0.86, 1));
      m.premultiply(this.turn.makeTranslation(g.x, g.z0, -g.y));
      pair[this.shown[i] === Gate.Locked ? 1 : 0].add(m);
    });
    for (const pair of this.batches.values()) for (const b of pair) b.end();
  }

  dispose(): void {
    this.gone = true;
    for (const pair of this.batches.values()) for (const b of pair) b.mesh.geometry.dispose(), b.mesh.dispose();
  }
}
