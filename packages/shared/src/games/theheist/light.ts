import type { MapDef } from "./maps.js";
import type { Space } from "./space.js";

/*
 * Quelle lumière reçoit ce point ? Même calcul sur le serveur, qui décide qui se voit, et à l'image. Les lampes
 * fixes sont calculées d'avance par case et par hauteur ; torches et éclairs coûtent un cône et un rayon.
 * PROVISOIRE : la version définitive vient de la branche tripot-lumiere, avec la même signature.
 */

export interface Torch {
  slot: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  range: number;
  /** Cosinus du demi-angle. */
  cos: number;
  power: number;
}
/** Éclair de tir, fusée éclairante, cible qui brille. */
export interface Flash {
  x: number;
  y: number;
  z: number;
  r: number;
  power: number;
}
export interface LightState {
  /** Un octet par lampe de la map : 1 allumée. */
  lamps: Uint8Array;
  torches: readonly Torch[];
  flashes: readonly Flash[];
}

/** À partir d'ici, un corps se voit. */
export const LIT = 0.25;
const CELL = 0.5;
const TALL = 1;

export class LightField {
  /** Par case : indices de lampes et forces, à la suite. Rempli à la demande. */
  private readonly cells = new Map<number, Float32Array>();
  private readonly cols: number;

  constructor(
    private readonly def: MapDef,
    private readonly space: Space,
  ) {
    this.cols = Math.ceil(def.w / CELL) + 1;
  }

  /** Lumière reçue : 0 noir, 1 pleine lumière. */
  at(x: number, y: number, z: number, s: LightState): number {
    let sum = 0;
    const cell = this.cell(x, y, z);
    for (let i = 0; i < cell.length; i += 2) if (s.lamps[cell[i]!]) sum += cell[i + 1]!;
    for (const t of s.torches) sum += this.beam(t, x, y, z);
    for (const f of s.flashes) {
      const d = Math.hypot(f.x - x, f.y - y, f.z - z);
      if (d < f.r && this.space.ray(f.x, f.y, f.z, x, y, z, true) >= d - 0.05) sum += f.power * (1 - d / f.r);
    }
    return sum;
  }

  private beam(t: Torch, x: number, y: number, z: number): number {
    const dx = x - t.x;
    const dy = y - t.y;
    const dz = z - t.z;
    const d = Math.hypot(dx, dy, dz);
    if (d >= t.range || d < 1e-3) return 0;
    const cp = Math.cos(t.pitch);
    const c = (dx * Math.cos(t.yaw) * cp + dy * Math.sin(t.yaw) * cp + dz * Math.sin(t.pitch)) / d;
    if (c <= t.cos) return 0;
    if (this.space.ray(t.x, t.y, t.z, x, y, z, true) < d - 0.05) return 0;
    const edge = Math.min(1, (c - t.cos) / (1 - t.cos) / 0.35);
    return t.power * edge * Math.min(1, (1 - d / t.range) * 2.2);
  }

  private cell(x: number, y: number, z: number): Float32Array {
    const i = Math.floor(x / CELL);
    const j = Math.floor(y / CELL);
    const k = Math.floor(Math.max(0, z) / TALL);
    const key = (k * 512 + j) * this.cols + i;
    let c = this.cells.get(key);
    if (c) return c;
    const out: number[] = [];
    const [cx, cy, cz] = [(i + 0.5) * CELL, (j + 0.5) * CELL, (k + 0.5) * TALL];
    this.def.lamps.forEach((l, n) => {
      const d = Math.hypot(l.x - cx, l.y - cy, (l.z - cz) * 0.8);
      if (d >= l.r) return;
      const far = Math.hypot(l.x - cx, l.y - cy, l.z - cz);
      if (this.space.ray(cx, cy, cz, l.x, l.y, l.z, true) < far - 0.35) return;
      out.push(n, (1 - d / l.r) ** 1.4 * l.power);
    });
    this.cells.set(key, (c = new Float32Array(out)));
    return c;
  }
}
