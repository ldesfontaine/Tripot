import { PROPS } from "./props.js";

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
  /** On voit au travers (vitre, garde-corps), sans passer. */
  clear?: boolean;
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
  /** Décor qui va et vient (la rame à quai). */
  extra: readonly Solid[] = [];
  private stamp: Uint32Array;
  private run = 0;

  constructor(
    readonly w: number,
    readonly d: number,
    readonly solids: readonly Solid[],
  ) {
    this.cols = Math.ceil(w / CELL) + 1;
    this.rows = Math.ceil(d / CELL) + 1;
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
    this.stamp = new Uint32Array(solids.length);
    solids.forEach((s, i) => {
      for (let cx = this.col(s.x - s.hw); cx <= this.col(s.x + s.hw); cx++) for (let cy = this.row(s.y - s.hd); cy <= this.row(s.y + s.hd); cy++) this.cells[cy * this.cols + cx]!.push(i);
    });
  }

  private col(x: number): number {
    return clamp(Math.floor(x / CELL), 0, this.cols - 1);
  }
  private row(y: number): number {
    return clamp(Math.floor(y / CELL), 0, this.rows - 1);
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
  ray(ax: number, ay: number, az: number, bx: number, by: number, bz: number, sight: boolean): number {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz) || 1e-9;
    let best = 1;
    // Le sol.
    if (bz < 0 && az > 0) best = Math.min(best, az / (az - bz));
    const test = (s: Solid): void => {
      if (sight && s.clear) return;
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
        // La boîte englobante est touchée : on avance dedans jusqu'à passer sous la pente.
        for (let k = 0; k <= 8; k++) {
          const t = t0 + ((t1 - t0) * k) / 8;
          if (az + dz * t <= topAt(s, ax + dx * t, ay + dy * t)) {
            best = Math.min(best, t);
            return;
          }
        }
        return;
      }
      if (t0 < best) best = t0;
    };
    const run = ++this.run;
    let cx = this.col(ax);
    let cy = this.row(ay);
    const ex = this.col(bx);
    const ey = this.row(by);
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    let tx = dx ? ((sx > 0 ? cx + 1 : cx) * CELL - ax) / dx : Infinity;
    let ty = dy ? ((sy > 0 ? cy + 1 : cy) * CELL - ay) / dy : Infinity;
    for (let guard = 0; guard < 200; guard++) {
      for (const i of this.cells[cy * this.cols + cx]!) {
        if (this.stamp[i] === run) continue;
        this.stamp[i] = run;
        test(this.solids[i]!);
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
  const c = def.round ? 1 : Math.cos(t.dir);
  const s = def.round ? 0 : Math.sin(t.dir);
  const px = ax - t.x;
  const py = ay - t.y;
  const o = [px * c + py * s, -px * s + py * c, az - t.z];
  const v = [ux * c + uy * s, -ux * s + uy * c, uz];
  const lo = [-(def.round ? def.hw : def.hd) - fat, -def.hw - fat, -fat];
  const hi = [(def.round ? def.hw : def.hd) + fat, def.hw + fat, def.h + fat];
  let t0 = 0;
  let t1 = Infinity;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(v[a]!) < 1e-9) {
      if (o[a]! < lo[a]! || o[a]! > hi[a]!) return Infinity;
      continue;
    }
    let u = (lo[a]! - o[a]!) / v[a]!;
    let w = (hi[a]! - o[a]!) / v[a]!;
    if (u > w) [u, w] = [w, u];
    t0 = Math.max(t0, u);
    t1 = Math.min(t1, w);
    if (t0 > t1) return Infinity;
  }
  return t0;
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

  constructor(readonly space: Space, start: { x: number; y: number; z: number }) {
    this.cols = Math.ceil(space.w / NAV);
    this.rows = Math.ceil(space.d / NAV);
    this.byCell = new Int32Array(this.cols * this.rows).fill(-1);
    for (let cy = 0; cy < this.rows; cy++)
      for (let cx = 0; cx < this.cols; cx++) {
        const x = (cx + 0.5) * NAV;
        const y = (cy + 0.5) * NAV;
        const tops = [0];
        space.near(x, y, 0.05, (s) => {
          // On ne marche pas sur la tranche d'une cloison.
          if (Math.min(s.hw, s.hd) < 0.2) return;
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
    this.first = new Int32Array(count + 1);
    const to: number[] = [];
    const toll: number[] = [];
    for (let i = 0; i < count; i++) {
      this.first[i] = to.length;
      const n = this.nodes[i]!;
      const cx = Math.floor(n.x / NAV);
      const cy = Math.floor(n.y / NAV);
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
          to.push(j), toll.push(1 + (up > HOP ? 4 : up > 0 ? 1.5 : 0.6));
        }
      }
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
    if (x < r || y < r || x > this.space.w - r || y > this.space.d - r) return false;
    let ok = true;
    this.space.near(x, y, r, (s) => {
      if (!ok || s.z0 >= z + h || s.z1 <= z + STEP) return;
      const px = clamp(x, s.x - s.hw, s.x + s.hw);
      const py = clamp(y, s.y - s.hd, s.y + s.hd);
      if (Math.hypot(px - x, py - y) < r && topAt(s, px, py) > z + STEP) ok = false;
    });
    return ok;
  }

  private link(a: NavNode, b: NavNode, diagonal: boolean): number {
    const up = b.z - a.z;
    if (up > HOP || up < -DROP || (diagonal && Math.abs(up) > STEP)) return 0;
    // Un pas de côté à mi-chemin ne doit pas couper un angle.
    if (diagonal && !this.free((a.x + b.x) / 2, (a.y + b.y) / 2, Math.max(a.z, b.z), WIDE - 0.04, a.low || b.low ? FLAT : TALL)) return 0;
    if ((a.low || b.low) && Math.abs(up) > STEP) return 0;
    return Math.hypot(b.x - a.x, b.y - a.y) + (up > STEP ? 1.5 : up < -STEP ? 0.6 : 0) + (b.low ? 0.6 : 0);
  }

  /** Nœud le plus proche d'un point. */
  at(x: number, y: number, z: number): number {
    let best = -1;
    let score = Infinity;
    const cx = Math.floor(x / NAV);
    const cy = Math.floor(y / NAV);
    for (let r = 0; r <= 6 && best < 0; r++)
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
