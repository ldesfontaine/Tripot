import { PROPS } from "./props.js";
import { Rng } from "./rng.js";

/*
 * La Basse-Ville, tirée d'une graine : trois quartiers empilés du canal (sud) au casino (nord), séparés
 * par des rangées de boutiques percées de passages. Le serveur et chaque joueur la construisent chez
 * eux à l'identique : rien n'est envoyé. x va vers l'est, y vers le nord, en mètres.
 */

export const HALF_W = 23;
/** Le quai, tout au sud : l'égout où les Bernards habitent. */
export const NEST = { x: 0, y: 0.5, r: 3.1 } as const;
export const QUAY_Y = -3.6;
/** Bas et haut de chaque quartier. */
export const ZONES = [
  [9, 33],
  [38, 61],
  [66, 89],
] as const;
/** Limite nord selon la nuit (0, 1, 2) : les barrages se lèvent un par un. */
export const LIMITS = [33.2, 61.2, 89] as const;
export const NORTH = 89;
export const ZONE_NAMES = ["le marché de nuit", "la place", "le casino"] as const;
export const zoneAt = (y: number): number => (y < 35.5 ? 0 : y < 63.5 ? 1 : 2);

export type ObstacleKind = "boutique" | "etal" | "table" | "bac" | "lampadaire" | "fontaine" | "laverie" | "salle" | "kiosque" | "banc" | "casino" | "caisses";

export interface Obstacle {
  id: number;
  k: ObstacleKind;
  x: number;
  y: number;
  /** Cercle si r > 0, sinon boîte alignée (demi-largeur, demi-profondeur). */
  r: number;
  hw: number;
  hd: number;
  /** Bloque la vue. */
  tall: boolean;
  /** S'écrase sous une coquille de taille 5 ou plus. */
  soft: boolean;
  /** Variante de décor. */
  v: number;
}

export type PoiKind = "flane" | "table" | "vitrine" | "banc" | "telephone";
export interface Poi {
  x: number;
  y: number;
  dir: number;
  k: PoiKind;
  zone: number;
}

export interface Lamp {
  /** Réverbère qui la porte : écrasé, il s'éteint. */
  post?: number;
  x: number;
  y: number;
  r: number;
  color: number;
}

export interface City {
  seed: number;
  obstacles: Obstacle[];
  pois: Poi[];
  lamps: Lamp[];
  /** Emplacements d'objets, par quartier. */
  spots: { x: number; y: number; dir: number }[][];
  /** Bouches d'égout des quartiers 2 et 3 : on y ressort depuis chez soi, les mains vides. */
  exits: { x: number; y: number }[];
  /** Passages dans chaque rangée de boutiques (centre en x). */
  gates: number[][];
  grid: Map<number, Obstacle[]>;
  blockers: Obstacle[];
}

const CELL = 4;
/** Marge d'inscription dans la grille : le plus gros rayon qui interroge le décor. */
const REACH = 2.2;
const key = (cx: number, cy: number) => (cx + 50) * 1000 + cy + 50;
const NEONS = [0xff4f7b, 0x36c8ff, 0xffb23e, 0xa46bff, 0xff7a3c, 0x5b8cff];

const distanceTo = (o: Obstacle, x: number, y: number): number =>
  o.r > 0 ? Math.hypot(x - o.x, y - o.y) - o.r : Math.hypot(Math.max(0, Math.abs(x - o.x) - o.hw), Math.max(0, Math.abs(y - o.y) - o.hd));

export function makeCity(seed: number): City {
  const rng = new Rng(seed | 0);
  const obstacles: Obstacle[] = [];
  const pois: Poi[] = [];
  const lamps: Lamp[] = [];
  const spots: City["spots"] = [[], [], []];
  const gates: number[][] = [];

  const circle = (k: ObstacleKind, x: number, y: number, r: number, tall: boolean, soft: boolean) =>
    void obstacles.push({ id: obstacles.length, k, x, y, r, hw: r, hd: r, tall, soft, v: rng.int(1000) });
  const block = (k: ObstacleKind, x: number, y: number, hw: number, hd: number, tall: boolean, soft: boolean) =>
    void obstacles.push({ id: obstacles.length, k, x, y, r: 0, hw, hd, tall, soft, v: rng.int(1000) });
  const gap = (x: number, y: number) => obstacles.reduce((m, o) => Math.min(m, distanceTo(o, x, y)), 99);
  const lamp = (x: number, y: number, r: number, color = rng.pick(NEONS)) => void lamps.push({ x, y, r, color });
  const poi = (k: PoiKind, x: number, y: number, dir: number, zone: number) => {
    if (Math.abs(x) < HALF_W - 0.8 && gap(x, y) > 0.45) pois.push({ k, x, y, dir, zone });
  };
  /** Pose quelque chose de rayon `size` dans un quartier, à `clear` mètres au moins du reste. */
  const place = (zone: number, size: number, clear: number, put: (x: number, y: number) => void) => {
    const [lo, hi] = ZONES[zone]!;
    for (let t = 0; t < 40; t++) {
      const x = rng.range(-HALF_W + size + 1.2, HALF_W - size - 1.2);
      const y = rng.range(lo + size + 1.5, hi - size - 1.5);
      if (gap(x, y) < size + clear) continue;
      return put(x, y);
    }
  };

  // Rangées de boutiques : trois passages, dont un presque en face de l'égout.
  for (const [row, y] of [[0, 35.6], [1, 63.6]] as const) {
    const g = [-15 + rng.range(-2.5, 2.5), rng.range(-3, 3), 15 + rng.range(-2.5, 2.5)];
    gates.push(g);
    let x = -HALF_W - 1;
    for (const c of [...g, HALF_W + 1 + 2.4]) {
      const end = c - 2.4;
      const n = Math.max(1, Math.round((end - x) / 6));
      const w = (end - x) / n;
      for (let i = 0; i < n; i++) {
        const cx = x + w * (i + 0.5);
        block("boutique", cx, y, w / 2, 1.9, true, false);
        lamp(cx, y - 2.6, 4.6);
        lamp(cx, y + 2.6, 4.2);
        poi("vitrine", cx, y - 2.7, Math.PI / 2, row);
        poi("vitrine", cx, y + 2.7, -Math.PI / 2, row + 1);
      }
      x = c + 2.4;
    }
  }

  // Quartier 1 : le marché. Des étals en travées irrégulières.
  for (let i = 0; i < 7; i++) {
    const x = -15.5 + (i % 4) * 10.3 + (i >= 4 ? 5 : 0) + rng.range(-1.6, 1.6);
    const y = (i < 4 ? 16.5 : 25.5) + rng.range(-2, 2);
    if (Math.abs(x) > HALF_W - 3) continue;
    block("etal", x, y, 1.7, 0.85, true, true);
    lamp(x, y - 0.6, 5, rng.pick([0xffb23e, 0xff8a3c, 0xffc870]));
    poi("vitrine", x + rng.range(-1, 1), y - 1.6, Math.PI / 2, 0);
    poi("vitrine", x + rng.range(-1, 1), y + 1.6, -Math.PI / 2, 0);
  }
  // Quartier 2 : la place. La fontaine, la laverie, la salle d'arcade.
  const fx = rng.range(-3, 3);
  const fy = 49 + rng.range(-1.5, 1.5);
  circle("fontaine", fx, fy, 2.5, false, false);
  lamp(fx, fy, 6, 0x36c8ff);
  const flip = rng.chance(0.5) ? 1 : -1;
  for (const [k, side, color] of [["laverie", -flip, 0x7fd6ff], ["salle", flip, 0xff4f7b]] as const) {
    const x = side * rng.range(14, 16.5);
    const y = 50 + rng.range(-4, 4);
    block(k, x, y, 3.6, 2.4, true, false);
    lamp(x, y - 3.4, 6.5, color);
    lamp(x, y + 3.2, 4, color);
    for (const dx of [-2, 0, 2]) poi("vitrine", x + dx, y - 3.2, Math.PI / 2, 1);
  }
  // Quartier 3 : le parvis. Le casino ferme la ville ; un kiosque et une fontaine l'annoncent.
  block("casino", 0, 91.5, HALF_W, 2.5, true, false);
  for (const [i, x] of [-15, -5, 5, 15].entries()) {
    lamp(x, 87, 6.5, i % 2 ? 0xffb23e : 0xff4f7b);
    poi("vitrine", x, 87.6, Math.PI / 2, 2);
  }
  const side = rng.pick([-1, 1]);
  const gx = side * rng.range(7.5, 10.5);
  const gy = 78 + rng.range(-2, 2);
  circle("fontaine", gx, gy, 2.5, false, false);
  lamp(gx, gy, 6, 0xffb23e);
  block("kiosque", -side * rng.range(9, 14), 77 + rng.range(-3, 3), 2, 1.5, true, true);

  for (let zone = 0; zone < 3; zone++) {
    const [tables, tubs, posts, crates] = ([[5, 5, 5, 4], [6, 6, 6, 5], [4, 7, 7, 4]] as const)[zone]!;
    for (let i = 0; i < tables; i++)
      place(zone, 0.85, 1.5, (x, y) => {
        circle("table", x, y, 0.75, false, true);
        const a = rng.range(0, 6.28);
        for (const d of [0, Math.PI]) poi("table", x + Math.cos(a + d) * 1.35, y + Math.sin(a + d) * 1.35, a + d + Math.PI, zone);
      });
    for (let i = 0; i < tubs; i++) place(zone, 1.2, 1.6, (x, y) => block("bac", x, y, 1.25, 0.6, true, true));
    for (let i = 0; i < posts; i++)
      place(zone, 0.3, 1.6, (x, y) => {
        circle("lampadaire", x, y, 0.2, false, true);
        lamp(x, y, 6.2, zone === 1 ? 0xbfd4ff : 0xffd49a);
        lamps.at(-1)!.post = obstacles.length - 1;
        if (rng.chance(0.6)) poi("telephone", x + 0.9, y - 0.5, rng.range(0, 6.28), zone);
      });
    for (let i = 0; i < crates; i++) place(zone, 0.9, 1.7, (x, y) => block("caisses", x, y, 0.8, 0.7, true, true));
    for (let i = 0; i < 4; i++)
      place(zone, 1, 1.6, (x, y) => {
        block("banc", x, y, 1, 0.35, false, true);
        poi("banc", x, y - 0.75, -Math.PI / 2, zone);
      });
    for (let i = 0; i < 14; i++) place(zone, 0.5, 0.4, (x, y) => poi(rng.chance(0.4) ? "telephone" : "flane", x, y, rng.range(0, 6.28), zone));
  }

  const exits = [1, 2].map((zone) => {
    // Au plus dégagé, dans le bas du quartier.
    let best = { x: 0, y: ZONES[zone]![0] + 4, room: -1 };
    for (let t = 0; t < 60; t++) {
      const x = rng.range(-9, 9);
      const y = rng.range(ZONES[zone]![0] + 3, ZONES[zone]![0] + 8);
      const room = gap(x, y);
      if (room > best.room) best = { x, y, room };
    }
    return { x: best.x, y: best.y };
  });

  // Emplacements d'objets : contre un décor de préférence (un objet a une raison d'être là), sinon en plein passage.
  for (let zone = 0; zone < 3; zone++) {
    const list = spots[zone]!;
    const [lo, hi] = ZONES[zone]!;
    const near = rng.shuffle(obstacles.filter((o) => zoneAt(o.y) === zone && !["lampadaire", "boutique", "casino"].includes(o.k)));
    for (let i = 0; i < 260 && list.length < 44; i++) {
      const o = near[i % near.length]!;
      const a = rng.range(0, 6.28);
      const wall = rng.chance(0.62);
      const x = wall ? o.x + Math.cos(a) * (o.hw + 1.15) : rng.range(-HALF_W + 1.5, HALF_W - 1.5);
      const y = wall ? o.y + Math.sin(a) * (o.hd + 1.15) : rng.range(lo + 1, hi - 1);
      if (Math.abs(x) < HALF_W - 1.4 && y > lo && y < hi && gap(x, y) > 0.75 && exits.every((e) => Math.hypot(e.x - x, e.y - y) > 3) && list.every((s) => Math.hypot(s.x - x, s.y - y) > 1.9)) list.push({ x, y, dir: -Math.PI / 2 + rng.range(-0.75, 0.75) });
    }
  }
  for (const x of [-7, 7]) {
    circle("lampadaire", x, 5.5, 0.2, false, true);
    lamp(x, 5.5, 6, 0xffb23e);
    lamps.at(-1)!.post = obstacles.length - 1;
  }
  // La planque, et les façades des côtés qui débordent sur la rue.
  lamp(0, 1.5, 6, 0xff8a4a);
  for (const e of exits) lamp(e.x, e.y, 3, 0xff8a4a);
  for (let y = 4; y < NORTH; y += 9) {
    lamp(-HALF_W - 1, y + ((y * 7) % 5), 5.4, [0xff4f7b, 0x36c8ff, 0xffb23e][(y * 3) % 3]!);
    lamp(HALF_W + 1, y + ((y * 11) % 5), 5.4, [0x5b8cff, 0xffb23e, 0xa46bff][(y * 5) % 3]!);
  }

  const grid = new Map<number, Obstacle[]>();
  for (const o of obstacles)
    for (let cx = Math.floor((o.x - o.hw - REACH) / CELL); cx <= Math.floor((o.x + o.hw + REACH) / CELL); cx++)
      for (let cy = Math.floor((o.y - o.hd - REACH) / CELL); cy <= Math.floor((o.y + o.hd + REACH) / CELL); cy++) {
        const k = key(cx, cy);
        const list = grid.get(k);
        if (list) list.push(o);
        else grid.set(k, [o]);
      }
  return { seed, obstacles, pois, lamps, spots, exits, gates, grid, blockers: obstacles.filter((o) => o.tall) };
}

/** Dernier décor touché par `resolve`, et de quel côté : pour glisser vers le bord au lieu de buter. */
export const contact: { o: Obstacle | null; nx: number; ny: number } = { o: null, nx: 0, ny: 0 };

const NONE: Obstacle[] = [];
export const around = (city: City, x: number, y: number): Obstacle[] => city.grid.get(key(Math.floor(x / CELL), Math.floor(y / CELL))) ?? NONE;

/**
 * Pousse un cercle hors du décor. `broken` : décor déjà écrasé. `crush` : appelé pour chaque décor
 * fragile touché ; s'il répond oui, le cercle passe au travers. `under` : assez petit pour filer
 * sous les tables et les bancs, et contourner un réverbère sans y penser. Retourne vrai s'il a touché quelque chose.
 */
export function resolve(city: City, p: { x: number; y: number }, r: number, limit: number, broken: Uint8Array, crush?: (o: Obstacle) => boolean, under = false): boolean {
  let hit = false;
  contact.o = null;
  for (const o of around(city, p.x, p.y)) {
    if (broken[o.id] || (under && (o.k === "table" || o.k === "banc" || o.k === "lampadaire"))) continue;
    const qx = p.x - o.x;
    const qy = p.y - o.y;
    let dx = qx;
    let dy = qy;
    if (o.r === 0) {
      dx -= Math.max(-o.hw, Math.min(o.hw, qx));
      dy -= Math.max(-o.hd, Math.min(o.hd, qy));
    }
    const d = Math.hypot(dx, dy);
    let push = o.r + r - d;
    if (push <= 0) continue;
    if (o.soft && crush?.(o)) continue;
    if (d > 1e-6) {
      dx /= d;
      dy /= d;
    } else if (o.hw - Math.abs(qx) < o.hd - Math.abs(qy)) {
      // Centre dans la boîte : sortie par le côté le plus proche.
      dx = Math.sign(qx) || 1;
      dy = 0;
      push = o.hw - Math.abs(qx) + r;
    } else {
      dx = 0;
      dy = Math.sign(qy) || 1;
      push = o.hd - Math.abs(qy) + r;
    }
    p.x += dx * push;
    p.y += dy * push;
    contact.o = o;
    contact.nx = dx;
    contact.ny = dy;
    hit = true;
  }
  const x = Math.max(-HALF_W + r, Math.min(HALF_W - r, p.x));
  const y = Math.max(QUAY_Y + r, Math.min(limit - r, p.y));
  if (x !== p.x || y !== p.y) hit = true;
  p.x = x;
  p.y = y;
  return hit;
}

/** Éclairage au sol, de 0 (ombre) à 1 (sous une lampe) : ce que l'écran montre est ce que les gardes voient. */
export function lightAt(city: City, x: number, y: number, broken: Uint8Array): number {
  let sum = 0;
  for (const l of city.lamps) {
    if (l.post !== undefined && broken[l.post]) continue;
    const d = Math.hypot(x - l.x, y - l.y) / l.r;
    if (d < 1) sum += (1 - d) * 1.25;
  }
  return Math.min(1, sum);
}
/** En dessous, on est dans l'ombre. */
export const SHADE = 0.3;

/** Un segment croise-t-il ce décor ? */
function crosses(o: Obstacle, ax: number, ay: number, dx: number, dy: number): boolean {
  if (o.r > 0) {
    const t = Math.max(0, Math.min(1, ((o.x - ax) * dx + (o.y - ay) * dy) / (dx * dx + dy * dy || 1e-9)));
    return (ax + dx * t - o.x) ** 2 + (ay + dy * t - o.y) ** 2 < o.r * o.r;
  }
  let t0 = 0;
  let t1 = 1;
  for (let axis = 0; axis < 2; axis++) {
    const p = axis ? ay - o.y : ax - o.x;
    const d = axis ? dy : dx;
    const h = axis ? o.hd : o.hw;
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(p) > h) return false;
      continue;
    }
    const a = (-h - p) / d;
    const b = (h - p) / d;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
    if (t0 > t1) return false;
  }
  return true;
}

export function lineOfSight(city: City, ax: number, ay: number, bx: number, by: number, broken: Uint8Array): boolean {
  const x0 = Math.min(ax, bx);
  const x1 = Math.max(ax, bx);
  const y0 = Math.min(ay, by);
  const y1 = Math.max(ay, by);
  for (const o of city.blockers) {
    if (broken[o.id] || o.x + o.hw < x0 || o.x - o.hw > x1 || o.y + o.hd < y0 || o.y - o.hd > y1) continue;
    if (crosses(o, ax, ay, bx - ax, by - ay)) return false;
  }
  return true;
}

// --- Chemins ------------------------------------------------------------------------------------

const Y0 = Math.floor(QUAY_Y);
const COLS = HALF_W * 2;
const ROWS = NORTH - Y0 + 1;

/** Cases d'un mètre où l'on passe avec `margin` mètres de rayon ; `crush` : le décor fragile ne compte pas. */
export function walkable(city: City, broken: Uint8Array, margin = 0.42, crush = false): Uint8Array {
  const g = new Uint8Array(COLS * ROWS).fill(1);
  for (const o of city.obstacles) {
    if (broken[o.id] || (crush && o.soft)) continue;
    for (let cx = Math.max(0, Math.floor(o.x - o.hw - 2 + HALF_W)); cx <= Math.min(COLS - 1, o.x + o.hw + 2 + HALF_W); cx++)
      for (let cy = Math.max(0, Math.floor(o.y - o.hd - 2 - Y0)); cy <= Math.min(ROWS - 1, o.y + o.hd + 2 - Y0); cy++)
        if (distanceTo(o, cx - HALF_W + 0.5, cy + Y0 + 0.5) < margin) g[cy * COLS + cx] = 0;
  }
  return g;
}

/** Peut-on aller tout droit de l'un à l'autre sur cette grille ? */
export function straight(grid: Uint8Array, ax: number, ay: number, bx: number, by: number): boolean {
  const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 0.35);
  for (let i = 1; i <= n; i++) {
    const cx = Math.floor(ax + ((bx - ax) * i) / n + HALF_W);
    const cy = Math.floor(ay + ((by - ay) * i) / n - Y0);
    if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS || !grid[cy * COLS + cx]) return false;
  }
  return true;
}

/** Marque un disque comme infranchissable sur une grille. */
export function blockDisc(grid: Uint8Array, x: number, y: number, r: number): void {
  for (let cx = Math.max(0, Math.floor(x - r + HALF_W)); cx <= Math.min(COLS - 1, x + r + HALF_W); cx++)
    for (let cy = Math.max(0, Math.floor(y - r - Y0)); cy <= Math.min(ROWS - 1, y + r - Y0); cy++) if (Math.hypot(cx - HALF_W + 0.5 - x, cy + Y0 + 0.5 - y) < r) grid[cy * COLS + cx] = 0;
}

const cost = new Float32Array(COLS * ROWS);
const from = new Int32Array(COLS * ROWS);
const stamp = new Int32Array(COLS * ROWS);
let run = 0;
const NEIGHBOURS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]] as const;

export interface Point {
  x: number;
  y: number;
}

/** A* sur la grille ; retourne une liste de points (sans le départ), vide si rien à faire. */
export function findPath(grid: Uint8Array, ax: number, ay: number, bx: number, by: number, limit: number): Point[] {
  const maxRow = Math.min(ROWS - 1, Math.floor(limit - Y0) - 1);
  const cell = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(COLS - 1, Math.floor(x + HALF_W)));
    const cy = Math.max(0, Math.min(maxRow, Math.floor(y - Y0)));
    if (grid[cy * COLS + cx]) return cy * COLS + cx;
    for (let r = 1; r < 5; r++)
      for (let dx = -r; dx <= r; dx++)
        for (let dy = -r; dy <= r; dy++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx >= 0 && ny >= 0 && nx < COLS && ny <= maxRow && grid[ny * COLS + nx]) return ny * COLS + nx;
        }
    return cy * COLS + cx;
  };
  const start = cell(ax, ay);
  const goal = cell(bx, by);
  if (start === goal) return [{ x: bx, y: by }];
  run++;
  const heap: number[] = [];
  const prio: number[] = [];
  const gx = goal % COLS;
  const gy = (goal / COLS) | 0;
  const h = (c: number) => Math.hypot((c % COLS) - gx, ((c / COLS) | 0) - gy);
  const push = (c: number, p: number) => {
    let i = heap.length;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (prio[j]! <= p) break;
      heap[i] = heap[j]!;
      prio[i] = prio[j]!;
      i = j;
    }
    heap[i] = c;
    prio[i] = p;
  };
  const pop = (): number => {
    const top = heap[0]!;
    const c = heap.pop()!;
    const p = prio.pop()!;
    const n = heap.length;
    if (n) {
      let i = 0;
      for (;;) {
        let j = i * 2 + 1;
        if (j >= n) break;
        if (j + 1 < n && prio[j + 1]! < prio[j]!) j++;
        if (prio[j]! >= p) break;
        heap[i] = heap[j]!;
        prio[i] = prio[j]!;
        i = j;
      }
      heap[i] = c;
      prio[i] = p;
    }
    return top;
  };
  stamp[start] = run;
  cost[start] = 0;
  push(start, h(start));
  let found = false;
  while (heap.length) {
    const c = pop();
    if (c === goal) {
      found = true;
      break;
    }
    const cx = c % COLS;
    const cy = (c / COLS) | 0;
    for (const [dx, dy, w] of NEIGHBOURS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny > maxRow) continue;
      const n = ny * COLS + nx;
      if (!grid[n] || (dx && dy && (!grid[cy * COLS + nx] || !grid[ny * COLS + cx]))) continue;
      const g = cost[c]! + w;
      if (stamp[n] === run && g >= cost[n]!) continue;
      stamp[n] = run;
      cost[n] = g;
      from[n] = c;
      push(n, g + h(n));
    }
  }
  if (!found) return [];
  const out: Point[] = [];
  for (let c = goal; c !== start; c = from[c]!) out.push({ x: (c % COLS) - HALF_W + 0.5, y: ((c / COLS) | 0) + Y0 + 0.5 });
  out.reverse();
  if (grid[cell(bx, by)] && Math.hypot(out.at(-1)!.x - bx, out.at(-1)!.y - by) < 1) out[out.length - 1] = { x: bx, y: by };
  return out;
}

// --- Objets d'une nuit ----------------------------------------------------------------------------

export interface PropSpawn {
  k: number;
  x: number;
  y: number;
  dir: number;
}

/** Tailles présentes par quartier (poids, indice = taille). */
const SIZE_WEIGHTS = [
  [0, 9, 7, 3, 1, 0, 0],
  [0, 2, 6, 7, 5, 1, 0],
  [0, 1, 3, 5, 7, 4, 0],
] as const;
/** Tailles garanties : à chaque nuit de quoi grandir, et de quoi rêver. */
const SURE = [[1, 1, 1, 2, 2, 3], [4, 4, 5], [6, 6, 5, 5, 5]] as const;
/** Objets par quartier : le dernier ouvert est le plus garni. */
const COUNT_NEW = 21;
const COUNT_OLD = 12;
export const MAX_PROPS = 96;

/** Assez de place pour poser un objet de ce rayon ? */
export const roomy = (city: City, x: number, y: number, r: number): boolean => city.obstacles.every((o) => distanceTo(o, x, y) > r - 0.25);

/** Les objets de la nuit, à l'identique partout. D'une partie à l'autre, le catalogue change. */
export function spawnProps(city: City, night: number, players: number, bonus: boolean): PropSpawn[] {
  const pick = new Rng(city.seed ^ 0x51ab);
  // Quelques objets absents de cette partie : la prochaine en montrera d'autres.
  const banned = new Set<number>();
  const ofSize = (size: number): number[] => PROPS.map((_, k) => k).filter((k) => PROPS[k]!.size === size);
  for (let size = 1; size <= 4; size++) for (const k of pick.shuffle(ofSize(size)).slice(0, size === 1 ? 1 : 2)) banned.add(k);

  const rng = new Rng((city.seed ^ (night * 7919 + 13)) | 0);
  const out: PropSpawn[] = [];
  const bags = new Map<number, number[]>();
  const draw = (size: number): number => {
    let bag = bags.get(size);
    if (!bag?.length) bags.set(size, (bag = rng.shuffle(ofSize(size).filter((k) => !banned.has(k)))));
    return bag.pop()!;
  };
  const zones = Math.min(night, 2);
  for (let zone = 0; zone <= zones; zone++) {
    const slots = rng.shuffle([...city.spots[zone]!]);
    const n = Math.min(slots.length, Math.round((zone === zones ? COUNT_NEW : COUNT_OLD) * (bonus ? 1.35 : 1) + players * 2));
    const sure: readonly number[] = zone === zones ? SURE[zone]! : [];
    for (let i = 0; i < n && out.length < MAX_PROPS; i++) {
      const size = sure[i] ?? rng.weighted(SIZE_WEIGHTS[zone]!);
      const k = draw(size);
      const r = PROPS[k]!.r;
      // Un gros objet a besoin de place : le premier emplacement assez dégagé.
      const at = slots.findIndex((s) => roomy(city, s.x, s.y, r) && out.every((o) => Math.hypot(o.x - s.x, o.y - s.y) > r + PROPS[o.k]!.r + 0.35));
      if (at < 0) continue;
      const s = slots.splice(at, 1)[0]!;
      out.push({ k, x: s.x, y: s.y, dir: s.dir });
    }
  }
  // Première minute : deux petits objets juste devant l'égout.
  if (night === 0) {
    out[0] = { ...out[0]!, x: rng.range(-3, 3), y: 7.6 };
    out[1] = { ...out[1]!, x: rng.pick([-9, 9]), y: 7.2 };
  }
  return out;
}

/** Jusqu'où porte un regard dans cette direction, au plus `range` : pour dessiner les cônes tels qu'ils comptent. */
export function clearRay(city: City, x: number, y: number, dir: number, range: number, broken: Uint8Array): number {
  const dx = Math.cos(dir) * range;
  const dy = Math.sin(dir) * range;
  let best = 1;
  for (const o of city.blockers) {
    if (broken[o.id] || Math.abs(o.x - x) > range + o.hw || Math.abs(o.y - y) > range + o.hd) continue;
    let t0 = 0;
    let t1 = best;
    for (let axis = 0; axis < 2; axis++) {
      const p = axis ? y - o.y : x - o.x;
      const d = axis ? dy : dx;
      const h = axis ? o.hd : o.hw;
      if (Math.abs(d) < 1e-9) {
        if (Math.abs(p) > h) t1 = -1;
        continue;
      }
      const a = (-h - p) / d;
      const b = (h - p) / d;
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    if (t0 < t1 && t0 < best) best = t0;
  }
  return best * range;
}
