import { PROPS } from "./props.js";
import { PROP_PARTS, stopsOf, type PropPart } from "./volumes.js";

/*
 * L'espace d'une map : des boîtes droites, certaines en rampe, et un sol à z = 0. Tout le reste s'en
 * déduit, à l'identique sur le serveur et chez les joueurs : collisions, étages, regards, chemins des robots.
 * x vers l'est, y vers le nord, z vers le haut.
 */

export interface Solid {
  x: number;
  y: number;
  hw: number;
  hd: number;
  z0: number;
  z1: number;
  /** Rampe montant vers +x (1), +y (2), -x (3), -y (4). */
  ramp?: 1 | 2 | 3 | 4;
  /**
   * On voit au travers (vitre, barreaux, garde-corps) : le regard, la lumière et les tirs passent, pas les corps. « verre » arrête aussi ce qu'on lance.
   * Un seul champ pour les deux : une forme d'objet de plus, et chaque rayon coûte moitié plus.
   */
  clear?: boolean | "verre";
  /** N'arrête que le regard et la lumière, pas les corps. */
  soft?: boolean;
  /** Ce que c'est, pour l'habiller. */
  look: string;
}

export interface Thing {
  k: number;
  x: number;
  y: number;
  z: number;
  dir: number;
}

/** Une échelle, sous un trou de plancher : l'axe du corps qui y monte, ses pieds en bas et en haut, et vers où il regarde en montant. */
export interface Ladder {
  x: number;
  y: number;
  z0: number;
  z1: number;
  dir: number;
}
/** De l'axe du corps au bord du trou, où l'échelle est fixée ; à portée de main : on la tient. */
export const LADDER = { edge: 0.355, grip: 0.5 } as const;
/** L'échelle que tient, ou pourrait tenir, un corps à cette place. */
export const ladderAt = (ladders: readonly Ladder[], b: { x: number; y: number; z: number }): Ladder | undefined =>
  ladders.find((l) => Math.abs(b.x - l.x) < LADDER.grip && Math.abs(b.y - l.y) < LADDER.grip && b.z > l.z0 - 0.1 && b.z < l.z1 + 0.06);

export const STEP = 0.42;
const CELL = 2;

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

/** Hauteur du dessus à cet endroit. */
export function topAt(s: Solid, x: number, y: number): number {
  if (!s.ramp) return s.z1;
  const t = s.ramp === 1 ? (x - s.x + s.hw) / (2 * s.hw) : s.ramp === 3 ? (s.x + s.hw - x) / (2 * s.hw) : s.ramp === 2 ? (y - s.y + s.hd) / (2 * s.hd) : (s.y + s.hd - y) / (2 * s.hd);
  return s.z0 + (s.z1 - s.z0) * clamp(t, 0, 1);
}

export interface Hit {
  /** Distance le long du rayon. */
  d: number;
}

export class Space {
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: number[][];
  /** Ce qui arrête regards, lumière et tirs : les mêmes meubles, découpés selon leur dessin (volumes.ts). Les corps gardent leurs boîtes. */
  private readonly stops: readonly Solid[];
  private readonly stopCells: number[][];
  private readonly stopStamp: Uint32Array;
  /** Décor qui va et vient (la rame à quai). */
  extra: readonly Solid[] = [];
  private stamp: Uint32Array;
  private run = 0;

  constructor(
    readonly w: number,
    readonly d: number,
    readonly solids: readonly Solid[],
    /** Où commence le lieu : sous zéro, un dehors s'étend à l'ouest et au sud des murs. */
    readonly x0 = 0,
    readonly y0 = 0,
  ) {
    this.cols = Math.ceil((w - x0) / CELL) + 1;
    this.rows = Math.ceil((d - y0) / CELL) + 1;
    this.cells = this.sorted(solids);
    this.stamp = new Uint32Array(solids.length);
    this.stops = stopsOf(solids).list;
    this.stopCells = this.sorted(this.stops);
    this.stopStamp = new Uint32Array(this.stops.length);
  }

  /** Les volumes de chaque case du lieu. */
  private sorted(solids: readonly Solid[]): number[][] {
    const cells: number[][] = Array.from({ length: this.cols * this.rows }, () => []);
    solids.forEach((s, i) => {
      for (let cx = this.col(s.x - s.hw); cx <= this.col(s.x + s.hw); cx++) for (let cy = this.row(s.y - s.hd); cy <= this.row(s.y + s.hd); cy++) cells[cy * this.cols + cx]!.push(i);
    });
    return cells;
  }

  private col(x: number): number {
    return clamp(Math.floor((x - this.x0) / CELL), 0, this.cols - 1);
  }
  private row(y: number): number {
    return clamp(Math.floor((y - this.y0) / CELL), 0, this.rows - 1);
  }

  /** Décor à moins de `r` mètres (sur le plan). */
  near(x: number, y: number, r: number, visit: (s: Solid) => void): void {
    const run = ++this.run;
    for (let cy = this.row(y - r); cy <= this.row(y + r); cy++)
      for (let cx = this.col(x - r); cx <= this.col(x + r); cx++)
        for (const i of this.cells[cy * this.cols + cx]!) {
          if (this.stamp[i] === run) continue;
          this.stamp[i] = run;
          const s = this.solids[i]!;
          if (Math.abs(x - s.x) < s.hw + r && Math.abs(y - s.y) < s.hd + r) visit(s);
        }
    for (const s of this.extra) if (Math.abs(x - s.x) < s.hw + r && Math.abs(y - s.y) < s.hd + r) visit(s);
  }

  /** Sol sous un corps : le plus haut appui qu'on atteint sans sauter. */
  groundAt(x: number, y: number, z: number, r: number, things?: readonly Thing[], skip = -1): number {
    let g = 0;
    const reach = r * 0.7;
    this.near(x, y, reach, (s) => {
      const t = s.soft ? 0 : topAt(s, clamp(x, s.x - s.hw, s.x + s.hw), clamp(y, s.y - s.hd, s.y + s.hd));
      if (t <= z + STEP && t > g) g = t;
    });
    if (things)
      for (let i = 0; i < things.length; i++) {
        const t = things[i]!;
        if (i === skip || t.k < 0) continue;
        const top = t.z + PROPS[t.k]!.h;
        if (top <= z + 0.12 && top > g && thingGap(t, x, y) < reach) g = top;
      }
    return g;
  }

  /** Plafond au-dessus d'un corps debout à `z`. */
  ceilingAt(x: number, y: number, z: number, r: number): number {
    let c = 99;
    this.near(x, y, r * 0.8, (s) => {
      if (!s.soft && s.z0 > z + 0.3 && s.z0 < c) c = s.z0;
    });
    return c;
  }

  /**
   * Premier obstacle d'un rayon, en distance ; `max` si rien. `sight` : les vitres laissent passer.
   * Balayage cellule par cellule : seules les boîtes traversées sont testées.
   */
  ray(ax: number, ay: number, az: number, bx: number, by: number, bz: number, sight: boolean | "jet"): number {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz) || 1e-9;
    let best = 1;
    // Le sol.
    if (bz < 0 && az > 0) best = Math.min(best, az / (az - bz));
    const test = (s: Solid): void => {
      if (sight && s.clear && (sight === true || s.clear === true)) return;
      let t0 = 0;
      let t1 = best;
      const z1 = s.ramp ? Math.max(s.z0, s.z1) : s.z1;
      for (let a = 0; a < 3; a++) {
        const o = a === 0 ? ax : a === 1 ? ay : az;
        const v = a === 0 ? dx : a === 1 ? dy : dz;
        const lo = a === 0 ? s.x - s.hw : a === 1 ? s.y - s.hd : s.z0;
        const hi = a === 0 ? s.x + s.hw : a === 1 ? s.y + s.hd : z1;
        if (Math.abs(v) < 1e-9) {
          if (o < lo || o > hi) return;
          continue;
        }
        let u = (lo - o) / v;
        let w = (hi - o) / v;
        if (u > w) [u, w] = [w, u];
        if (u > t0) t0 = u;
        if (w < t1) t1 = w;
        if (t0 > t1) return;
      }
      if (s.ramp) {
        // Dans la boîte, la hauteur au-dessus de la pente varie en ligne droite : on tombe pile où elle s'annule.
        const over = (t: number): number => az + dz * t - topAt(s, ax + dx * t, ay + dy * t);
        const [a, b] = [over(t0), over(t1)];
        if (a <= 0) best = Math.min(best, t0);
        else if (b <= 0) best = Math.min(best, t0 + ((t1 - t0) * a) / (a - b));
        return;
      }
      if (t0 < best) best = t0;
    };
    const run = ++this.run;
    const [solids, cells, stamp] = sight ? [this.stops, this.stopCells, this.stopStamp] : [this.solids, this.cells, this.stamp];
    let cx = this.col(ax);
    let cy = this.row(ay);
    const ex = this.col(bx);
    const ey = this.row(by);
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    let tx = dx ? (this.x0 + (sx > 0 ? cx + 1 : cx) * CELL - ax) / dx : Infinity;
    let ty = dy ? (this.y0 + (sy > 0 ? cy + 1 : cy) * CELL - ay) / dy : Infinity;
    for (let guard = 0; guard < 200; guard++) {
      for (const i of cells[cy * this.cols + cx]!) {
        if (stamp[i] === run) continue;
        stamp[i] = run;
        test(solids[i]!);
      }
      if ((cx === ex && cy === ey) || Math.min(tx, ty) > best) break;
      if (tx < ty) (cx += sx), (tx += Math.abs(CELL / dx));
      else (cy += sy), (ty += Math.abs(CELL / dy));
      if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) break;
    }
    for (const s of this.extra) test(s);
    return best * len;
  }

  sees(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    return this.ray(ax, ay, az, bx, by, bz, true) >= Math.hypot(bx - ax, by - ay, bz - az) - 1e-6;
  }
}

/** Distance (sur le plan) d'un point au bord d'un objet ; négative à l'intérieur. */
export function thingGap(t: Thing, x: number, y: number): number {
  const def = PROPS[t.k]!;
  const dx = x - t.x;
  const dy = y - t.y;
  if (def.round) return Math.hypot(dx, dy) - def.hw;
  // Repère de l'objet : avant = dir, largeur en travers.
  const c = Math.cos(t.dir);
  const s = Math.sin(t.dir);
  const f = Math.abs(dx * c + dy * s) - def.hd;
  const l = Math.abs(-dx * s + dy * c) - def.hw;
  return f > 0 && l > 0 ? Math.hypot(f, l) : Math.max(f, l);
}

/** Précision des places et des angles envoyés aux joueurs. */
export const LOW = 64;
export const ANG = 128 / Math.PI;
/** L'objet, posé où les joueurs le verront : le serveur et leur prédiction butent sur le même. */
export const onGrid = (t: Thing): Thing => {
  const at = (v: number): number => Math.round(v * LOW) / LOW;
  return { ...t, x: at(t.x), y: at(t.y), z: at(t.z), dir: Math.round(Math.atan2(Math.sin(t.dir), Math.cos(t.dir)) * ANG) / ANG };
};

/** Pousse un cercle hors d'un objet. Vrai s'il le touchait. */
export function pushFromThing(t: Thing, p: { x: number; y: number }, r: number): boolean {
  const def = PROPS[t.k]!;
  const dx = p.x - t.x;
  const dy = p.y - t.y;
  if (Math.abs(dx) > 1.6 + r || Math.abs(dy) > 1.6 + r) return false;
  if (def.round) {
    const d = Math.hypot(dx, dy);
    const push = def.hw + r - d;
    if (push <= 0) return false;
    p.x += (d > 1e-6 ? dx / d : 1) * push;
    p.y += (d > 1e-6 ? dy / d : 0) * push;
    return true;
  }
  const c = Math.cos(t.dir);
  const s = Math.sin(t.dir);
  const f = dx * c + dy * s;
  const l = -dx * s + dy * c;
  const nf = f - clamp(f, -def.hd, def.hd);
  const nl = l - clamp(l, -def.hw, def.hw);
  let of = 0;
  let ol = 0;
  if (nf || nl) {
    const d = Math.hypot(nf, nl);
    if (d >= r) return false;
    of = (nf / d) * (r - d);
    ol = (nl / d) * (r - d);
  } else if (def.hd - Math.abs(f) < def.hw - Math.abs(l)) of = (Math.sign(f) || 1) * (def.hd - Math.abs(f) + r);
  else ol = (Math.sign(l) || 1) * (def.hw - Math.abs(l) + r);
  p.x += of * c - ol * s;
  p.y += of * s + ol * c;
  return true;
}

/** Entrée d'un rayon dans un objet, en distance ; Infinity s'il passe à côté. `fat` : tolérance de visée. */
export function rayThing(t: Thing, ax: number, ay: number, az: number, ux: number, uy: number, uz: number, fat: number): number {
  const def = PROPS[t.k]!;
  const [px, py, pz] = [ax - t.x, ay - t.y, az - t.z];
  // Trop loin de la ligne : le plus gros objet tient dans 1,20 m autour de son pied.
  if (Math.abs(px * uy - py * ux) > (1.2 + fat) * Math.hypot(ux, uy)) return Infinity;
  // Repère de l'objet : largeur en travers de `dir`, l'avant vers les y négatifs, comme son modèle.
  const c = Math.cos(t.dir);
  const s = Math.sin(t.dir);
  const o = [py * c - px * s, -px * c - py * s, pz];
  const v = [uy * c - ux * s, -ux * c - uy * s, uz];
  let best = Infinity;
  for (const p of PROP_PARTS[def.id] ?? [def.round ? ([def.hw, 0, def.h] as const) : ([-def.hw, def.hw, -def.hd, def.hd, 0, def.h] as const)]) best = Math.min(best, rayPart(p, o, v, fat));
  return best;
}
/** Un rayon contre une boîte droite, ou un cylindre debout. */
function rayPart(p: PropPart, o: readonly number[], v: readonly number[], fat: number): number {
  let t0 = 0;
  let t1 = Infinity;
  const slab = (a: number, lo: number, hi: number): void => {
    if (Math.abs(v[a]!) < 1e-9) return void (o[a]! < lo || o[a]! > hi ? (t1 = -1) : 0);
    const u = (lo - o[a]!) / v[a]!;
    const w = (hi - o[a]!) / v[a]!;
    t0 = Math.max(t0, Math.min(u, w));
    t1 = Math.min(t1, Math.max(u, w));
  };
  if (p.length === 6) {
    slab(0, p[0] - fat, p[1] + fat);
    slab(1, p[2] - fat, p[3] + fat);
    slab(2, p[4] - fat, p[5] + fat);
  } else {
    slab(2, p[1] - fat, p[2] + fat);
    const r = p[0] + fat;
    const a = v[0]! ** 2 + v[1]! ** 2;
    const b = o[0]! * v[0]! + o[1]! * v[1]!;
    const k = o[0]! ** 2 + o[1]! ** 2 - r * r;
    if (a < 1e-12) return k > 0 || t0 > t1 ? Infinity : t0;
    const d = b * b - a * k;
    if (d < 0) return Infinity;
    t0 = Math.max(t0, (-b - Math.sqrt(d)) / a);
    t1 = Math.min(t1, (-b + Math.sqrt(d)) / a);
  }
  return t0 > t1 ? Infinity : t0;
}

// --- Chemins des robots ------------------------------------------------------------------------------

const NAV = 0.5;
const TALL = 1.72;
const WIDE = 0.34;
/** À plat ventre. */
const FLAT = 0.98;
/** Hauteur qu'on enjambe, qu'on grimpe à la force des bras, et chute sans hésiter. */
const HOP = 1.12;
const CLIMB = 2.1;
const DROP = 3.8;

export interface NavNode {
  x: number;
  y: number;
  z: number;
  /** Distance au mur le plus proche (m), plafonnée. */
  room: number;
  /** On n'y tient qu'à plat ventre : conduit, dessous de scène. Les vigiles n'y vont pas. */
  low: boolean;
}
/** Un corps baissé, en montant sur un rebord. */
const CROUCH = 1.1;

/** Graphe de marche : cases de 50 cm, sur tous les étages. Tableaux plats : une recherche n'alloue presque rien. */
export class Nav {
  readonly nodes: NavNode[] = [];
  private readonly byCell: Int32Array;
  private readonly next: number[] = [];
  private readonly cols: number;
  private readonly rows: number;
  /** Arêtes du nœud n : de first[n] à first[n + 1]. */
  private readonly first: Int32Array;
  private readonly to: Int32Array;
  private readonly toll: Float32Array;
  private readonly cost: Float32Array;
  private readonly from: Int32Array;
  private readonly seen: Uint32Array;
  private readonly done: Uint32Array;
  private readonly heapN: Int32Array;
  private readonly heapP: Float32Array;
  private run = 0;
  /** Nœuds reliés au reste de la map. */
  readonly open: number[] = [];

  /** `ways` : portes qu'on ne passe que dans un sens, leur ouverture étant murée dans `space`. */
  constructor(readonly space: Space, start: { x: number; y: number; z: number }, ladders: readonly Ladder[] = [], ways: readonly { x: number; y: number; z0: number; dir?: number }[] = []) {
    this.cols = Math.ceil((space.w - space.x0) / NAV);
    this.rows = Math.ceil((space.d - space.y0) / NAV);
    this.byCell = new Int32Array(this.cols * this.rows).fill(-1);
    for (let cy = 0; cy < this.rows; cy++)
      for (let cx = 0; cx < this.cols; cx++) {
        const x = space.x0 + (cx + 0.5) * NAV;
        const y = space.y0 + (cy + 0.5) * NAV;
        const tops = [0];
        space.near(x, y, 0.05, (s) => {
          // On ne marche pas sur la tranche d'une cloison, et l'on ne grimpe pas sur une vitrine.
          if (Math.min(s.hw, s.hd) < 0.2 || s.look === "vitrine") return;
          const t = Math.round(topAt(s, x, y) * 100) / 100;
          if (!tops.includes(t)) tops.push(t);
        });
        for (const z of tops.sort((a, b) => a - b)) {
          const low = !this.free(x, y, z, WIDE);
          if (low && !this.free(x, y, z, WIDE, FLAT)) continue;
          const n = this.nodes.push({ x, y, z, room: 0, low }) - 1;
          this.next.push(this.byCell[cy * this.cols + cx]!);
          this.byCell[cy * this.cols + cx] = n;
        }
      }
    const count = this.nodes.length;
    // Une échelle relie une case au pied et une case au-delà du bord : en les visant, on marche vers elle, puis on s'en éloigne.
    const rungs = ladders
      .map((l) => [this.at(l.x - Math.cos(l.dir) * 0.75, l.y - Math.sin(l.dir) * 0.75, l.z0), this.at(l.x + Math.cos(l.dir) * 0.95, l.y + Math.sin(l.dir) * 0.95, l.z1)] as const)
      .filter(([low, high]) => low >= 0 && high >= 0);
    const doors = ways
      .map((g) => [-1, 1].map((k) => this.at(g.x + k * Math.round(Math.cos(g.dir ?? 0)), g.y + k * Math.round(Math.sin(g.dir ?? 0)), g.z0)) as [number, number])
      .filter(([out, inn]) => out >= 0 && inn >= 0);
    this.first = new Int32Array(count + 1);
    const to: number[] = [];
    const toll: number[] = [];
    for (let i = 0; i < count; i++) {
      this.first[i] = to.length;
      const n = this.nodes[i]!;
      const cx = Math.floor((n.x - space.x0) / NAV);
      const cy = Math.floor((n.y - space.y0) / NAV);
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) {
          if ((!dx && !dy) || cx + dx < 0 || cx + dx >= this.cols || cy + dy < 0 || cy + dy >= this.rows) continue;
          for (let j = this.byCell[(cy + dy) * this.cols + cx + dx]!; j >= 0; j = this.next[j]!) {
            const c = this.link(n, this.nodes[j]!, dx !== 0 && dy !== 0);
            if (c > 0) to.push(j), toll.push(c);
          }
        }
      // Un rebord mange la case qui le touche : on franchit d'une case à la suivante, tout droit.
      if (!n.low) for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]] as const) {
        if (cx + dx < 0 || cx + dx >= this.cols || cy + dy < 0 || cy + dy >= this.rows) continue;
        for (let j = this.byCell[(cy + dy) * this.cols + cx + dx]!; j >= 0; j = this.next[j]!) {
          const m = this.nodes[j]!;
          const up = m.z - n.z;
          if (m.low || Math.abs(up) <= STEP || up > CLIMB || up < -DROP) continue;
          const z = Math.max(n.z, m.z) + STEP + 0.05;
          if (space.ray(n.x, n.y, z, m.x, m.y, z, false) < 0.99 || space.ray(n.x, n.y, z + 1, m.x, m.y, z + 1, false) < 0.99) continue;
          if (!this.shaft(n, m)) continue;
          to.push(j), toll.push(1 + (up > HOP ? 4 : up > 0 ? 1.5 : 0.6) + this.under(n, m, up));
        }
      }
      for (const [low, high] of rungs) {
        // Trois mètres soixante d'échelle, ou une trappe de visite d'un mètre.
        const tall = this.nodes[high]!.z - this.nodes[low]!.z;
        if (i === low) to.push(high), toll.push(1 + tall * 2);
        if (i === high) to.push(low), toll.push(1 + tall * 1.4);
      }
      for (const [out, inn] of doors) if (i === out) to.push(inn), toll.push(2);
    }
    this.first[count] = to.length;
    this.to = Int32Array.from(to);
    this.toll = Float32Array.from(toll);
    for (const n of this.nodes)
      for (let r = 0.5; r <= 1.75; r += 0.25)
        if (this.free(n.x, n.y, n.z, r, n.low ? FLAT : TALL)) n.room = r;
        else break;
    this.cost = new Float32Array(count);
    this.from = new Int32Array(count);
    this.seen = new Uint32Array(count);
    this.done = new Uint32Array(count);
    this.heapN = new Int32Array(count * 9);
    this.heapP = new Float32Array(count * 9);
    const reached = this.reach(this.at(start.x, start.y, start.z));
    for (let i = 0; i < count; i++) if (reached[i] && !this.nodes[i]!.low) this.open.push(i);
  }

  /** Un corps de cette taille tient-il là ? */
  private free(x: number, y: number, z: number, r: number, h = TALL): boolean {
    if (x < this.space.x0 + r || y < this.space.y0 + r || x > this.space.w - r || y > this.space.d - r) return false;
    let ok = true;
    this.space.near(x, y, r, (s) => {
      if (!ok || s.z0 >= z + h || s.z1 <= z + STEP) return;
      const px = clamp(x, s.x - s.hw, s.x + s.hw);
      const py = clamp(y, s.y - s.hd, s.y + s.hd);
      if (Math.hypot(px - x, py - y) < r && topAt(s, px, py) > z + STEP) ok = false;
    });
    return ok;
  }

  /** Rien au-dessus du plus bas des deux, jusqu'à la tête d'un corps baissé à la hauteur de l'autre : on ne tombe pas à travers un plancher, on ne saute pas sous une planche. */
  private shaft(a: NavNode, b: NavNode): boolean {
    const [low, high] = a.z < b.z ? [a, b] : [b, a];
    return this.space.ray(low.x, low.y, low.z + STEP, low.x, low.y, high.z + CROUCH, false) >= high.z - low.z + CROUCH - STEP - 0.01;
  }
  /** Monter sur une dalle sous laquelle on rampe : on y file dessous plus souvent qu'on n'y grimpe. La rampe ou l'échelle d'à côté vaut mieux. */
  private under(a: NavNode, b: NavNode, up: number): number {
    return up > STEP && this.free(b.x, b.y, a.z, WIDE, FLAT) ? 5 : 0;
  }
  private link(a: NavNode, b: NavNode, diagonal: boolean): number {
    const up = b.z - a.z;
    if (up > HOP || up < -DROP || (diagonal && Math.abs(up) > STEP)) return 0;
    // Un pas de côté à mi-chemin ne doit pas couper un angle.
    if (diagonal && !this.free((a.x + b.x) / 2, (a.y + b.y) / 2, Math.max(a.z, b.z), WIDE - 0.04, a.low || b.low ? FLAT : TALL)) return 0;
    if ((a.low || b.low) && Math.abs(up) > STEP) return 0;
    if (Math.abs(up) > STEP && !this.shaft(a, b)) return 0;
    return Math.hypot(b.x - a.x, b.y - a.y) + (up > STEP ? 1.5 : up < -STEP ? 0.6 : 0) + (b.low ? 0.6 : 0) + this.under(a, b, up);
  }

  /** Nœud le plus proche d'un point. */
  at(x: number, y: number, z: number): number {
    let best = -1;
    let score = Infinity;
    const cx = Math.floor((x - this.space.x0) / NAV);
    const cy = Math.floor((y - this.space.y0) / NAV);
    // Une case de l'étage du dessous, juste sous les pieds, ne vaut pas sa voisine du bon étage.
    for (let r = 0; r <= 6 && (best < 0 || (r < 3 && Math.abs(this.nodes[best]!.z - z) > 0.95)); r++)
      for (let dx = -r; dx <= r; dx++)
        for (let dy = -r; dy <= r; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || cx + dx < 0 || cy + dy < 0 || cx + dx >= this.cols || cy + dy >= this.rows) continue;
          for (let n = this.byCell[(cy + dy) * this.cols + cx + dx]!; n >= 0; n = this.next[n]!) {
            const p = this.nodes[n]!;
            const s = Math.hypot(p.x - x, p.y - y) + Math.abs(p.z - z) * 2;
            if (Math.abs(p.z - z) < 1.4 && s < score) (best = n), (score = s);
          }
        }
    return best;
  }

  /** Chemin de nœud à nœud (A*), sans le départ ; null si rien. `heavy` : surcoût d'un nœud (objets, danger). */
  path(a: number, b: number, heavy?: (n: number) => number): number[] | null {
    if (a < 0 || b < 0) return null;
    if (a === b) return [b];
    const run = ++this.run;
    const { nodes, cost, seen, done, from, heapN, heapP } = this;
    const gx = nodes[b]!.x;
    const gy = nodes[b]!.y;
    let size = 0;
    const push = (p: number, n: number): void => {
      let i = size++;
      while (i > 0) {
        const j = (i - 1) >> 1;
        if (heapP[j]! <= p) break;
        heapP[i] = heapP[j]!;
        heapN[i] = heapN[j]!;
        i = j;
      }
      heapP[i] = p;
      heapN[i] = n;
    };
    seen[a] = run;
    cost[a] = 0;
    from[a] = -1;
    push(0, a);
    while (size) {
      const n = heapN[0]!;
      const lp = heapP[--size]!;
      const ln = heapN[size]!;
      let i = 0;
      for (;;) {
        let j = i * 2 + 1;
        if (j >= size) break;
        if (j + 1 < size && heapP[j + 1]! < heapP[j]!) j++;
        if (heapP[j]! >= lp) break;
        heapP[i] = heapP[j]!;
        heapN[i] = heapN[j]!;
        i = j;
      }
      heapP[i] = lp;
      heapN[i] = ln;
      if (n === b) break;
      if (done[n] === run) continue;
      done[n] = run;
      const base = cost[n]!;
      for (let e = this.first[n]!; e < this.first[n + 1]!; e++) {
        const m = this.to[e]!;
        if (done[m] === run) continue;
        const c = base + this.toll[e]! + (heavy ? heavy(m) : 0);
        if (seen[m] === run && c >= cost[m]!) continue;
        seen[m] = run;
        cost[m] = c;
        from[m] = n;
        const q = nodes[m]!;
        // Un peu gourmand : un chemin presque le meilleur suffit, trouvé bien plus vite.
        push(c + 1.25 * Math.hypot(q.x - gx, q.y - gy), m);
      }
    }
    if (seen[b] !== run) return null;
    const out: number[] = [];
    for (let n = b; n !== a && n >= 0; n = from[n]!) out.push(n);
    return out.reverse();
  }

  /** Tout ce qu'on atteint à pied depuis ce nœud. */
  reach(a: number): Uint8Array {
    const seen = new Uint8Array(this.nodes.length);
    if (a < 0) return seen;
    const todo = [a];
    seen[a] = 1;
    while (todo.length) {
      const n = todo.pop()!;
      for (let e = this.first[n]!; e < this.first[n + 1]!; e++) if (!seen[this.to[e]!]) (seen[this.to[e]!] = 1), todo.push(this.to[e]!);
    }
    return seen;
  }
  /** Nombre de voisins : un cul-de-sac en a peu. */
  degree(n: number): number {
    return this.first[n + 1]! - this.first[n]!;
  }
}
