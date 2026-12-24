import type { MapDef } from "./maps.js";
import type { MapId } from "./props.js";
import type { Solid, Space } from "./space.js";
import { stopsOf } from "./volumes.js";

/*
 * Quelle lumière reçoit ce point ? Un seul modèle, pour le serveur, qui décide qui se voit, et pour l'image.
 *
 *  - Lampes fixes : chacune a sa grille d'octets, tous les 25 cm et sur une douzaine de hauteurs, calculée une fois
 *    par lieu. Murs et sols arrêtent la lumière ; un peu de rebond adoucit les ombres sans passer les murs.
 *    Le serveur lit ces grilles ; la carte graphique additionne les mêmes octets. L'écran et la règle ne peuvent
 *    donc pas se contredire, et allumer ou éteindre ne recalcule rien.
 *  - Torches et éclairs : un cône ou une distance, puis un rayon. L'image reprend les mêmes formules (`fall`, `cone`).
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

/** Côté d'une case (m). */
export const CELL = 0.25;
/** Lumière la plus forte qu'une grille sache écrire. Racine carrée : les faibles lueurs gardent leur finesse. */
export const TOP = 2;
/** Part du rebond. */
const BOUNCE = 0.2;
const BINS = 1;

const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Affaiblissement d'une lampe ou d'un éclair, à `d` mètres pour une portée `r`. */
export const fall = (d: number, r: number): number => {
  const q = 1 - (d * d) / (r * r);
  return q <= 0 ? 0 : q * q;
};
/** Force d'une torche : `c`, cosinus de l'angle à l'axe. Elle porte loin, puis s'éteint vite. */
export const cone = (c: number, cos: number, d: number, range: number): number => {
  const e = (c - cos) / (1 - cos);
  const q = 1 - (d / range) ** 4;
  return e <= 0 || q <= 0 ? 0 : smooth(e / 0.35) * (0.75 + 0.25 * e * e) * q * q;
};

/**
 * Hauteurs d'une grille : `n0` tranches au rez-de-chaussée depuis `z0`, tous les `h0` ; puis `n1` à l'étage. Aucune ne
 * tombe dans un plancher : la lumière du dessous ne bave pas au-dessus.
 */
export interface Slices {
  z0: number;
  h0: number;
  n0: number;
  z1: number;
  h1: number;
  n1: number;
}
const between = (z0: number, top0: number, n0: number, z1: number, top1: number, n1: number): Slices => ({ z0, h0: (top0 - z0) / (n0 - 1), n0, z1, h1: (top1 - z1) / (n1 - 1), n1 });
export const SLICES: Record<MapId, Slices> = {
  rue: between(0.12, 3.1, 7, 3.52, 6.4, 5),
  casino: between(0.12, 3.3, 7, 3.72, 7, 6),
  metro: between(0.12, 4.5, 9, 5.22, 8.2, 5),
};
export const sliceZ = (s: Slices, k: number): number => (k < s.n0 ? s.z0 + k * s.h0 : s.z1 + (k - s.n0) * s.h1);
/** Tranche d'une hauteur, avec sa partie décimale. */
export function sliceOf(s: Slices, z: number): number {
  const top = s.z0 + (s.n0 - 1) * s.h0;
  if (z <= s.z0) return 0;
  if (z <= top) return (z - s.z0) / s.h0;
  if (z < s.z1) return s.n0 - 1 + (z - top) / (s.z1 - top);
  return Math.min(s.n0 + s.n1 - 1, s.n0 + (z - s.z1) / s.h1);
}

/** Ce qui arrête la lumière, à plat dans des tableaux : un rayon n'alloue rien. */
export class Walls {
  /** Six bornes, puis la pente : z ≤ a + b·x + c·y. */
  private readonly box: Float64Array;
  private readonly ramp: Uint8Array;
  private readonly stamp: Uint32Array;
  private run = 0;
  private readonly first: Int32Array;
  private readonly list: Int32Array;
  private readonly cols: number;
  private readonly rows: number;
  readonly n: number;
  /** Volume qui a arrêté le dernier rayon, ou -1. */
  by = -1;

  /** Pour chaque volume, le meuble dont il est une tranche ; son propre rang sinon. */
  private readonly owner: Int32Array;

  constructor(w: number, d: number, solids: readonly Solid[], owner?: readonly number[]) {
    const kept = solids.map((_, i) => i).filter((i) => !solids[i]!.clear);
    const own = kept.map((i) => solids[i]!);
    this.owner = Int32Array.from(owner ? kept.map((i) => owner[i]!) : own.keys());
    this.n = own.length;
    this.cols = Math.ceil(w / BINS);
    this.rows = Math.ceil(d / BINS);
    this.box = new Float64Array(own.length * 9);
    this.ramp = new Uint8Array(own.length);
    this.stamp = new Uint32Array(own.length);
    const bins: number[][] = Array.from({ length: this.cols * this.rows }, () => []);
    own.forEach((s, i) => {
      write(s, this.box, i * 9);
      this.ramp[i] = s.ramp ?? 0;
      const col = (x: number): number => Math.max(0, Math.min(this.cols - 1, Math.floor(x / BINS)));
      const row = (y: number): number => Math.max(0, Math.min(this.rows - 1, Math.floor(y / BINS)));
      for (let c = col(s.x - s.hw); c <= col(s.x + s.hw); c++) for (let r = row(s.y - s.hd); r <= row(s.y + s.hd); r++) bins[r * this.cols + c]!.push(i);
    });
    this.first = new Int32Array(bins.length + 1);
    bins.forEach((b, i) => (this.first[i + 1] = this.first[i]! + b.length));
    this.list = Int32Array.from(bins.flat());
  }

  /** Volume qui contient ce point, ou -1. */
  around(x: number, y: number, z: number): number {
    for (let i = 0; i < this.n; i++) if (inside(this.box, i * 9, this.ramp[i]!, x, y, z)) return i;
    return -1;
  }

  /** Le meuble dont ce volume est une tranche. */
  owned(i: number): number {
    return i < 0 ? -1 : this.owner[i]!;
  }

  /** Ce volume-là se dresse-t-il entre ces deux points ? */
  stops(i: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    return crosses(this.box, i * 9, this.ramp[i]!, ax, ay, az, bx - ax, by - ay, bz - az);
  }

  /** Quelque chose se dresse-t-il entre ces deux points ? `skip` : meuble à ignorer, toutes ses tranches (le mât d'un lampadaire). */
  blocks(ax: number, ay: number, az: number, bx: number, by: number, bz: number, skip = -1): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const { cols, rows, first, list, stamp, box, ramp, owner } = this;
    const run = ++this.run;
    let cx = Math.floor(ax / BINS);
    let cy = Math.floor(ay / BINS);
    const ex = Math.floor(bx / BINS);
    const ey = Math.floor(by / BINS);
    const sx = dx > 0 ? 1 : -1;
    const sy = dy > 0 ? 1 : -1;
    const ux = dx ? Math.abs(BINS / dx) : Infinity;
    const uy = dy ? Math.abs(BINS / dy) : Infinity;
    let tx = dx ? ((sx > 0 ? cx + 1 : cx) * BINS - ax) / dx : Infinity;
    let ty = dy ? ((sy > 0 ? cy + 1 : cy) * BINS - ay) / dy : Infinity;
    for (let left = Math.abs(ex - cx) + Math.abs(ey - cy); left >= 0; left--) {
      if (cx >= 0 && cy >= 0 && cx < cols && cy < rows) {
        const c = cy * cols + cx;
        for (let e = first[c]!; e < first[c + 1]!; e++) {
          const i = list[e]!;
          if (stamp[i] === run || owner[i] === skip) continue;
          stamp[i] = run;
          if (crosses(box, i * 9, ramp[i]!, ax, ay, az, dx, dy, dz)) return (this.by = i), true;
        }
      }
      if (tx < ty) (cx += sx), (tx += ux);
      else (cy += sy), (ty += uy);
    }
    return false;
  }
}

function write(s: Solid, box: Float64Array, o: number): void {
  const [x0, x1, y0, y1] = [s.x - s.hw, s.x + s.hw, s.y - s.hd, s.y + s.hd];
  box[o] = x0;
  box[o + 1] = x1;
  box[o + 2] = y0;
  box[o + 3] = y1;
  box[o + 4] = s.z0;
  box[o + 5] = s.z1;
  if (!s.ramp) return;
  const up = s.z1 - s.z0;
  const bx = s.ramp === 1 ? up / (x1 - x0) : s.ramp === 3 ? -up / (x1 - x0) : 0;
  const by = s.ramp === 2 ? up / (y1 - y0) : s.ramp === 4 ? -up / (y1 - y0) : 0;
  box[o + 6] = s.z0 - bx * (s.ramp === 1 ? x0 : x1) - by * (s.ramp === 2 ? y0 : y1);
  box[o + 7] = bx;
  box[o + 8] = by;
}
const inside = (b: Float64Array, o: number, ramp: number, x: number, y: number, z: number): boolean =>
  x > b[o]! && x < b[o + 1]! && y > b[o + 2]! && y < b[o + 3]! && z > b[o + 4]! && z < b[o + 5]! && (!ramp || z < b[o + 6]! + b[o + 7]! * x + b[o + 8]! * y);

/** Le segment traverse-t-il ce volume ? Une rampe est une boîte coupée par un plan. */
function crosses(b: Float64Array, o: number, ramp: number, ax: number, ay: number, az: number, dx: number, dy: number, dz: number): boolean {
  let t0 = 0;
  let t1 = 1;
  if (dx > 1e-9 || dx < -1e-9) {
    const u = (b[o]! - ax) / dx;
    const w = (b[o + 1]! - ax) / dx;
    t0 = Math.max(t0, Math.min(u, w));
    t1 = Math.min(t1, Math.max(u, w));
  } else if (ax < b[o]! || ax > b[o + 1]!) return false;
  if (dy > 1e-9 || dy < -1e-9) {
    const u = (b[o + 2]! - ay) / dy;
    const w = (b[o + 3]! - ay) / dy;
    t0 = Math.max(t0, Math.min(u, w));
    t1 = Math.min(t1, Math.max(u, w));
  } else if (ay < b[o + 2]! || ay > b[o + 3]!) return false;
  if (t0 > t1) return false;
  if (dz > 1e-9 || dz < -1e-9) {
    const u = (b[o + 4]! - az) / dz;
    const w = (b[o + 5]! - az) / dz;
    t0 = Math.max(t0, Math.min(u, w));
    t1 = Math.min(t1, Math.max(u, w));
  } else if (az < b[o + 4]! || az > b[o + 5]!) return false;
  if (ramp) {
    const h = az - b[o + 6]! - b[o + 7]! * ax - b[o + 8]! * ay;
    const v = dz - b[o + 7]! * dx - b[o + 8]! * dy;
    if (v > 1e-9) t1 = Math.min(t1, -h / v);
    else if (v < -1e-9) t0 = Math.max(t0, -h / v);
    else if (h > 0) return false;
  }
  return t0 < t1;
}

/** Grille d'une lampe : des octets, rangés tranche par tranche, dans l'emprise de sa portée. */
export interface LampGrid {
  /** Première case, et taille. */
  x0: number;
  y0: number;
  w: number;
  h: number;
  /** Première tranche, et nombre. */
  k0: number;
  n: number;
  data: Uint8Array;
}
export interface Baked {
  cols: number;
  rows: number;
  slices: Slices;
  layers: number;
  grids: LampGrid[];
  walls: Walls;
  /** Par case et par tranche : 1 dans un volume plein. */
  solid: Uint8Array;
}

/** Octet vers lumière. */
export const LEVEL = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2 * TOP);
const byteOf = (e: number): number => (e <= 0 ? 0 : Math.min(255, Math.round(Math.sqrt(e / TOP) * 255)));

const baked = new WeakMap<MapDef, Baked>();
const baking = new WeakMap<MapDef, Generator<void, Baked>>();
/** Avance le calcul des grilles d'un lieu, tant que `more` le permet. Vrai quand il est prêt. */
export function bakeField(def: MapDef, more: () => boolean = () => true): boolean {
  if (baked.has(def)) return true;
  let g = baking.get(def);
  if (!g) baking.set(def, (g = grids(def)));
  do {
    const r = g.next();
    if (r.done) return baked.set(def, r.value), baking.delete(def), true;
  } while (more());
  return false;
}
/** Les grilles d'un lieu, pour l'image. */
export function gridsOf(def: MapDef): Baked {
  bakeField(def);
  return baked.get(def)!;
}

/** Quelques rangées d'une lampe à la fois : autour d'une milliseconde entre deux pauses. */
function* grids(def: MapDef): Generator<void, Baked> {
  const slices = SLICES[def.id];
  const layers = slices.n0 + slices.n1;
  const cols = Math.ceil(def.w / CELL);
  const rows = Math.ceil(def.d / CELL);
  const plane = cols * rows;
  const { list: stops, owner } = stopsOf(def.solids);
  const walls = new Walls(def.w, def.d, stops, owner);
  const whole = new Walls(def.w, def.d, def.solids, def.solids.map((_, i) => i));
  const zs = Array.from({ length: layers }, (_, k) => sliceZ(slices, k));
  // Cases pleines, et cloisons entre deux cases voisines : le rebond ne les passe pas.
  const solid = new Uint8Array(plane * layers);
  const shutX = new Uint8Array(plane * layers);
  const shutY = new Uint8Array(plane * layers);
  const shutZ = new Uint8Array(plane * layers);
  const one = new Float64Array(9);
  const lo = (v: number): number => Math.max(0, Math.ceil(v / CELL - 0.5));
  const hi = (v: number, n: number): number => Math.min(n - 1, Math.floor(v / CELL - 0.5));
  for (const s of stops) {
    if (s.clear) continue;
    write(s, one, 0);
    const [i0, i1, j0, j1] = [lo(one[0]!), hi(one[1]!, cols), lo(one[2]!), hi(one[3]!, rows)];
    for (let k = 0; k < layers; k++) {
      const z = zs[k]!;
      if (z > s.z0 && z < s.z1) {
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!s.ramp || inside(one, 0, s.ramp, (i + 0.5) * CELL, (j + 0.5) * CELL, z)) solid[k * plane + j * cols + i] = 1;
        if (s.ramp) continue;
        for (let j = j0; j <= j1; j++) for (let i = Math.max(0, i0 - 1); i <= Math.min(cols - 1, i1); i++) shutX[k * plane + j * cols + i] = 1;
        for (let j = Math.max(0, j0 - 1); j <= Math.min(rows - 1, j1); j++) for (let i = i0; i <= i1; i++) shutY[k * plane + j * cols + i] = 1;
      }
      if (!s.ramp && k + 1 < layers && s.z0 < zs[k + 1]! && s.z1 > z) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) shutZ[k * plane + j * cols + i] = 1;
    }
  }
  yield;

  const most = Math.max(1, ...def.lamps.map((l) => (Math.ceil((2 * l.r) / CELL) + 2) ** 2 * layers));
  const direct = new Float32Array(most);
  const near = new Float32Array(most);
  const out: LampGrid[] = [];
  for (const l of def.lamps) {
    const [x0, x1, y0, y1] = [lo(l.x - l.r), hi(l.x + l.r, cols), lo(l.y - l.r), hi(l.y + l.r, rows)];
    const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
    let k0 = 0;
    while (k0 < layers && l.z - zs[k0]! >= l.r) k0++;
    let k1 = layers - 1;
    while (k1 > k0 && zs[k1]! - l.z >= l.r) k1--;
    const n = k1 - k0 + 1;
    const flat = w * h;
    // Le meuble entier qui porte la lampe : son pied ne lui fait pas d'ombre.
    const mast = whole.owned(whole.around(l.x, l.y, l.z));
    const at = (i: number, j: number, k: number): number => (k + k0) * plane + (j + y0) * cols + i + x0;
    for (let k = 0; k < n; k++) {
      const z = zs[k + k0]!;
      const base = k * flat;
      for (let j = 0; j < h; j++) {
        if (j % 12 === 11) yield;
        const y = (j + y0 + 0.5) * CELL;
        for (let i = 0; i < w; i++) {
          const x = (i + x0 + 0.5) * CELL;
          const q = 1 - ((x - l.x) ** 2 + (y - l.y) ** 2 + (z - l.z) ** 2) / (l.r * l.r);
          direct[base + j * w + i] = q <= 0 || solid[at(i, j, k)] || walls.blocks(l.x, l.y, l.z, x, y, z, mast) ? 0 : q * q * l.power;
        }
      }
      yield;
      // Au bord d'une ombre, quatre rayons de plus : la lampe a une taille, la case aussi.
      near.set(direct.subarray(base, base + flat));
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          const c = j * w + i;
          if (solid[at(i, j, k)]) continue;
          const lit = near[c]! > 0;
          if (!((i > 0 && near[c - 1]! > 0 !== lit && !solid[at(i - 1, j, k)]) || (i < w - 1 && near[c + 1]! > 0 !== lit && !solid[at(i + 1, j, k)]) || (j > 0 && near[c - w]! > 0 !== lit && !solid[at(i, j - 1, k)]) || (j < h - 1 && near[c + w]! > 0 !== lit && !solid[at(i, j + 1, k)]))) continue;
          const x = (i + x0 + 0.5) * CELL;
          const y = (j + y0 + 0.5) * CELL;
          const e = fall(Math.hypot(x - l.x, y - l.y, z - l.z), l.r) * l.power;
          if (!e) continue;
          let seen = lit ? 1 : 0;
          for (let r = 0; r < 4; r++) {
            const u = r & 1 ? 1 : -1;
            const v = r & 2 ? 1 : -1;
            if (!walls.blocks(l.x - v * 0.12, l.y + u * 0.12, l.z, x + u * CELL * 0.3, y + v * CELL * 0.3, z, mast)) seen++;
          }
          direct[base + c] = (e * seen) / 5;
        }
      yield;
    }
    // Rebond : la lumière s'étale d'un mètre ou deux, d'un voisin ouvert à l'autre.
    const size = flat * n;
    near.set(direct.subarray(0, size));
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < n; k++) for (let j = 0; j < h; j++) spread(near, (k * h + j) * w, 1, w, 0.82, shutX, at(0, j, k), 1);
      for (let k = 0; k < n; k++) for (let i = 0; i < w; i++) spread(near, k * flat + i, w, h, 0.82, shutY, at(i, 0, k), cols);
      yield;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) spread(near, j * w + i, flat, n, 0.65, shutZ, at(i, j, 0), plane);
      yield;
    }
    for (let c = 0; c < size; c++) direct[c]! += near[c]! * BOUNCE;
    // Dans un volume : la plus faible lumière voisine. Le côté sombre d'un mur ne s'éclaire pas par l'autre.
    const data = new Uint8Array(size);
    for (let k = 0; k < n; k++)
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          let e = direct[k * flat + j * w + i]!;
          if (solid[at(i, j, k)]) {
            e = Infinity;
            for (let b = Math.max(0, j - 1); b <= Math.min(h - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(w - 1, i + 1); a++) if (!solid[at(a, b, k)]) e = Math.min(e, direct[k * flat + b * w + a]!);
            if (e === Infinity) e = 0;
          }
          data[k * flat + j * w + i] = byteOf(e);
        }
    out.push({ x0, y0, w, h, k0, n, data });
    yield;
  }
  return { cols, rows, slices, layers, grids: out, walls, solid };
}

const line = new Float32Array(512);
/** Lisse une rangée dans les deux sens ; une cloison remet le compte à zéro. */
function spread(v: Float32Array, o: number, step: number, n: number, a: number, shut: Uint8Array, so: number, ss: number): void {
  let f = v[o]!;
  line[0] = f;
  for (let i = 1; i < n; i++) {
    const s = v[o + i * step]!;
    line[i] = f = shut[so + (i - 1) * ss] ? s : f * a + s * (1 - a);
  }
  f = v[o + (n - 1) * step]!;
  for (let i = n - 1; i >= 0; i--) {
    const s = v[o + i * step]!;
    f = i === n - 1 || shut[so + i * ss] ? s : f * a + s * (1 - a);
    v[o + i * step] = (line[i]! + f - s * (1 - a)) / (1 + a);
  }
}

export class LightField {
  private readonly b: Baked;
  private readonly extra = new Float64Array(9);

  constructor(
    def: MapDef,
    private readonly space: Space,
  ) {
    this.b = gridsOf(def);
  }

  /** Lumière reçue : 0 noir, 1 pleine lumière, au-delà permis. */
  at(x: number, y: number, z: number, s: LightState): number {
    let sum = this.lamps(x, y, z, s.lamps);
    for (let i = 0; i < s.torches.length; i++) sum += this.beam(s.torches[i]!, x, y, z);
    for (let i = 0; i < s.flashes.length; i++) sum += this.glow(s.flashes[i]!, x, y, z);
    return sum;
  }

  /** Place de la torche qui éclaire le plus ce point, si elle domine le reste ; -1 sinon. */
  source(x: number, y: number, z: number, s: LightState): number {
    let rest = this.lamps(x, y, z, s.lamps);
    for (let i = 0; i < s.flashes.length; i++) rest += this.glow(s.flashes[i]!, x, y, z);
    let best = 0;
    let slot = -1;
    for (let i = 0; i < s.torches.length; i++) {
      const e = this.beam(s.torches[i]!, x, y, z);
      if (e > best) (best = e), (slot = s.torches[i]!.slot);
    }
    return best > rest ? slot : -1;
  }

  /**
   * Lumière du fond derrière un corps, vu de cet œil : un corps sombre se découpe sur un mur éclairé. Au-delà de `far`
   * mètres derrière lui, plus rien ne le découpe.
   */
  behind(ex: number, ey: number, ez: number, x: number, y: number, z: number, s: LightState, far = 12): number {
    const d = Math.hypot(x - ex, y - ey, z - ez) || 1e-6;
    const [ux, uy, uz] = [(x - ex) / d, (y - ey) / d, (z - ez) / d];
    const run = this.space.ray(x, y, z, x + ux * far, y + uy * far, z + uz * far, true);
    if (run >= far - 0.01) return 0;
    const b = run - 0.3;
    return this.at(x + ux * b, y + uy * b, z + uz * b, s);
  }

  /** Lampes fixes : lecture des grilles, entre huit cases. */
  private lamps(x: number, y: number, z: number, on: Uint8Array): number {
    const { grids, cols, rows, slices, layers } = this.b;
    const u = Math.max(0, Math.min(cols - 1.001, x / CELL - 0.5));
    const v = Math.max(0, Math.min(rows - 1.001, y / CELL - 0.5));
    const t = Math.min(layers - 1.001, sliceOf(slices, z));
    const i = Math.floor(u);
    const j = Math.floor(v);
    const k = Math.floor(t);
    const fx = u - i;
    const fy = v - j;
    const fz = t - k;
    let sum = 0;
    for (let n = 0; n < grids.length; n++) {
      if (!on[n]) continue;
      const g = grids[n]!;
      const a = i - g.x0;
      const b = j - g.y0;
      if (a < 0 || b < 0 || a >= g.w - 1 || b >= g.h - 1) continue;
      const flat = g.w * g.h;
      const o = b * g.w + a;
      const c = k - g.k0;
      if (c >= 0 && c < g.n) sum += (1 - fz) * square(g.data, c * flat + o, g.w, fx, fy);
      if (c >= -1 && c < g.n - 1) sum += fz * square(g.data, (c + 1) * flat + o, g.w, fx, fy);
    }
    return sum;
  }

  /** Ce que donne une seule lampe, allumée ou non. */
  lampAt(n: number, x: number, y: number, z: number): number {
    const g = this.b.grids[n]!;
    const i = Math.floor(x / CELL) - g.x0;
    const j = Math.floor(y / CELL) - g.y0;
    const k = Math.round(sliceOf(this.b.slices, z)) - g.k0;
    return i < 0 || j < 0 || k < 0 || i >= g.w || j >= g.h || k >= g.n ? 0 : LEVEL[g.data[(k * g.h + j) * g.w + i]!]!;
  }

  private beam(t: Torch, x: number, y: number, z: number): number {
    const dx = x - t.x;
    const dy = y - t.y;
    const dz = z - t.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d >= t.range) return 0;
    if (d < 0.05) return t.power;
    const cp = Math.cos(t.pitch);
    const e = cone((dx * Math.cos(t.yaw) * cp + dy * Math.sin(t.yaw) * cp + dz * Math.sin(t.pitch)) / d, t.cos, d, t.range);
    return e > 0 && !this.shadowed(t.x, t.y, t.z, x, y, z) ? e * t.power : 0;
  }

  private glow(f: Flash, x: number, y: number, z: number): number {
    const d2 = (f.x - x) ** 2 + (f.y - y) ** 2 + (f.z - z) ** 2;
    if (d2 >= f.r * f.r || this.shadowed(f.x, f.y, f.z, x, y, z)) return 0;
    const q = 1 - d2 / (f.r * f.r);
    return q * q * f.power;
  }

  /** Portes fermées et rame de la partie qu'on éclaire : le calcul est partagé, pas elles. */
  moving: readonly Solid[] | null = null;
  /** Un mur, ou la rame à quai, entre une source mobile et ce point ? */
  shadowed(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    if (this.b.walls.blocks(ax, ay, az, bx, by, bz)) return true;
    const more = this.moving ?? this.space.extra;
    for (let i = 0; i < more.length; i++) {
      const s = more[i]!;
      if (s.clear) continue;
      write(s, this.extra, 0);
      if (crosses(this.extra, 0, s.ramp ?? 0, ax, ay, az, bx - ax, by - ay, bz - az)) return true;
    }
    return false;
  }
}

/** Entre quatre cases d'une tranche. */
function square(d: Uint8Array, o: number, w: number, fx: number, fy: number): number {
  return (1 - fy) * ((1 - fx) * LEVEL[d[o]!]! + fx * LEVEL[d[o + 1]!]!) + fy * ((1 - fx) * LEVEL[d[o + w]!]! + fx * LEVEL[d[o + w + 1]!]!);
}
