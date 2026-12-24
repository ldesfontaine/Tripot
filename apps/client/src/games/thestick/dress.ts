import { ARENA_H, ARENA_W, type ArenaDef, type Solid } from "@tripot/shared";
import { mixed, type Brush } from "./brush.js";
import type { Tone } from "./flat.js";

/*
 * L'habit d'un terrain tiré à la graine. Sa forme vient du combat ; son ambiance, sa lumière, la matière de
 * ses masses, son repère et ses premiers plans viennent d'ici, et changent avec la graine. Règle de lecture :
 * une tranche vive, on y marche ; des fissures ou des joints, ça casse ; pas de tranche, on s'y cogne.
 */

/** Hasard fixe, tiré du texte du terrain. */
export function seeded(id: string): (k: number) => number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0;
  return (k) => {
    let t = (h + Math.imul(k + 1, 0x9e3779b1)) >>> 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** L'heure qu'il est : la même ambiance n'a pas toujours la même lumière. */
export const HOURS: readonly (readonly [color: number, sky: number, haze: number])[] = [
  [0x000000, 0, 0],
  [0x2a2f47, 0.36, 0.42],
  [0x7f4500, 0.16, 0.34],
  [0x5d5952, 0.13, 0.2],
  [0x4a2630, 0.3, 0.22],
];

export interface Frame {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** De l'air autour du terrain : de quoi voir un saut, une chute, un rattrapage. Au-delà, une pastille au bord dit où l'on est. */
const AIR = { side: 100, above: 160, below: 80 };

/** Tout ce qui se foule, plates-formes mobiles comprises. */
function frameOf(a: ArenaDef): Frame {
  const walk: { x: number; y: number; w: number }[] = a.solids.filter((s) => s.y > 0 && s.y < 1000 && !s.drag);
  for (const m of a.movers ?? []) {
    if (m.kind === "tilt") walk.push({ x: m.x, y: m.y - Math.abs(m.lean), w: m.w }, { x: m.x, y: m.y + Math.abs(m.lean), w: m.w });
    else if (m.kind === "lift") walk.push({ x: m.x, y: m.y - m.travel, w: m.w }, { x: m.x, y: m.y + m.travel, w: m.w });
  }
  if (a.wheel) walk.push({ x: a.wheel.x - a.wheel.r, y: a.wheel.y - a.wheel.r, w: a.wheel.r * 2 }, { x: a.wheel.x, y: a.wheel.y + a.wheel.r, w: 0 });
  return {
    left: Math.min(...walk.map((s) => s.x)) - AIR.side,
    right: Math.max(...walk.map((s) => s.x + s.w)) + AIR.side,
    top: Math.min(...walk.map((s) => s.y)) - AIR.above,
    bottom: Math.max(...walk.map((s) => s.y)) + AIR.below,
  };
}

/** Le plan le plus large, et de combien on peut s'en approcher. */
const WIDE = { w: 1660, h: 930, x: ARENA_W / 2, y: ARENA_H / 2 - 30 };
const CLOSEST = 1.45;

/** Où se place la caméra dans une fenêtre de cette taille : milieu, et pixels par unité du monde. Elle ne bouge plus de la manche. */
export function aimAt(f: Frame, width: number, height: number): { x: number; y: number; z: number } {
  const far = Math.min(width / WIDE.w, height / WIDE.h);
  const z = Math.max(far, Math.min(far * CLOSEST, width / (f.right - f.left), height / (f.bottom - f.top)));
  /** Centré sur le terrain, sans montrer plus loin que le plan large. */
  const within = (mid: number, half: number, wide: number, room: number) => (half >= room ? wide : Math.max(wide - room + half, Math.min(wide + room - half, mid)));
  return {
    x: within((f.left + f.right) / 2, width / z / 2, WIDE.x, width / far / 2),
    y: within((f.top + f.bottom) / 2, height / z / 2, WIDE.y, height / far / 2),
    z,
  };
}

export interface Look {
  tone: Tone;
  /** Source de lumière derrière la scène. */
  sun: { x: number; y: number; r: number };
  /** Décalage du fond : on n'en voit pas toujours le même morceau. */
  slip: number;
  /** Cadre : ce qu'il faut garder à l'écran. */
  frame: Frame;
  /** Rangs des solides où l'on ne marche pas : plafonds, murs, dents du plafond. */
  bare: ReadonlySet<number>;
  hills: { x0: number; y0: number; x1: number; y1: number }[];
  /** Où planter le repère : le pied, et de quel côté il penche. */
  mark: { x: number; y: number; dir: number } | null;
  chance: (k: number) => number;
}

const looks = new WeakMap<ArenaDef, Look>();

export function lookOf(a: ArenaDef, base: Tone): Look {
  let l = looks.get(a);
  if (!l) looks.set(a, (l = a.family ? compose(a, base) : plain(a, base)));
  return l;
}

const plain = (a: ArenaDef, tone: Tone): Look => ({ tone, sun: { x: 860, y: 430, r: 900 }, slip: 0, frame: frameOf(a), bare: new Set(), hills: [], mark: null, chance: seeded(a.id) });

function compose(a: ArenaDef, base: Tone): Look {
  const chance = seeded(a.id);
  const [tint, k, kh] = HOURS[Math.floor(chance(1) * HOURS.length)]!;
  const at = (c: number, q = k) => mixed(c, tint, q);
  const tone: Tone = { ...base, sky: at(base.sky), far: at(base.far), mid: at(base.mid), near: at(base.near), haze: at(base.haze, kh) };
  // Pentes : les marches qui se suivent dans le même sens font un seul trait.
  const hills: Look["hills"] = [];
  let from: Solid | null = null;
  let last: Solid | null = null;
  const steps = a.solids.filter((s) => s.hill).sort((p, q) => p.x - q.x);
  const end = () => {
    if (!from || !last) return;
    const half = from === last ? 0 : (last.y - from.y) / Math.max(1, (last.x - from.x) / from.w) / 2;
    hills.push({ x0: from.x, y0: from.y - half, x1: last.x + last.w, y1: last.y + half });
  };
  let way = 0;
  for (const s of steps) {
    const turn = last ? Math.sign(s.y - last.y) : 0;
    if (last && Math.abs(last.x + last.w - s.x) < 4 && Math.abs(s.y - last.y) < 19 && (!way || turn === way)) way ||= turn;
    else {
      end();
      from = s;
      way = 0;
    }
    last = s;
  }
  end();
  // Le repère : au bout d'un sol large, loin des autres sols.
  const room = a.solids.filter((s, i) => !s.thin && !s.bounce && !s.hill && !s.slide && s.y > 260 && s.w >= 120 && !a.fragile?.includes(i) && !a.solids.some((o) => o !== s && o.y < s.y - 10 && o.y + o.h > s.y - 190 && o.x < s.x + s.w && o.x + o.w > s.x));
  // Jamais derrière quelqu'un au départ : on s'y perdrait.
  const posts = room.flatMap((s) => [-1, 1].map((dir) => ({ x: Math.round(dir < 0 ? s.x + 58 : s.x + s.w - 58), y: s.y, dir }))).filter((m) => !a.spawns.some((o) => Math.abs(o.x - m.x) < 95 && Math.abs(o.y - m.y) < 60));
  const mark = posts.length ? posts[Math.floor(chance(2) * posts.length)]! : null;
  return {
    tone,
    sun: { x: 420 + chance(4) * 800, y: 260 + chance(5) * 330, r: 760 + chance(6) * 340 },
    slip: (chance(7) - 0.5) * 760,
    frame: frameOf(a),
    bare: new Set(a.solids.flatMap((s, k) => (!s.thin && !s.hill && (s.y < 0 || (s.w <= 60 && s.h > s.w && (s.h <= 170 || s.y < 320)) || a.solids.some((o) => o !== s && !o.thin && o.y < s.y - 2 && o.y + o.h >= s.y && o.x <= s.x && o.x + o.w >= s.x + s.w)) ? [k] : []))),
    hills,
    mark,
    chance,
  };
}

/** Pente lisse : le corps, puis la tranche vive qui suit le sol. */
export function slopes(b: Brush, l: Look): void {
  const t = l.tone;
  for (const h of l.hills) {
    b.points([h.x0, h.y0 + 2, h.x1, h.y1 + 2, h.x1, 1300, h.x0, 1300]).fill(t.body);
    b.points([h.x0 - 1, h.y0, h.x1 + 1, h.y1, h.x1 + 1, h.y1 + 17, h.x0 - 1, h.y0 + 17]).fill(t.edge);
  }
}

/** Tapis roulant : des chevrons qui filent dans le sens où il emmène. */
export function treads(b: Brush, s: Solid, t: Tone, tick: number): void {
  const v = s.slide!;
  const gap = 46;
  const run = (((tick * v) / 60) % gap + gap) % gap;
  b.rect(s.x, s.y, s.w, 13, t.body).rect(s.x, s.y, s.w, 3.5, t.edge);
  for (let x = s.x - gap + run; x < s.x + s.w - 6; x += gap) {
    if (x < s.x + 6) continue;
    const d = Math.sign(v) * 8;
    b.move(x, s.y + 7).line(x + d, s.y + 14).line(x, s.y + 21).stroke(4.5, t.edge);
  }
  for (const x of [s.x + 12, s.x + s.w - 12]) b.disc(x, s.y + s.h / 2 + 6, Math.min(12, s.h / 2 - 2), t.mark);
}

/** La matière d'une grande masse, à peine plus claire que son corps. */
export function grain(b: Brush, s: Solid, t: Tone, place: string, chance: (k: number) => number, seed: number): void {
  if (s.thin || s.w < 60 || s.h < 80) return;
  const [x, y, w] = [s.x, s.y + 40, s.w];
  const roof = s.y < 0;
  const top = roof ? Math.max(0, s.y) : y;
  const bottom = roof ? s.y + s.h - 14 : Math.min(s.y + s.h - 12, 960);
  const m = t.mark;
  if (bottom - top < 30) return;
  switch (place) {
    case "toits":
    case "hotel":
      // Des briques, par plaques.
      for (let r = 0; r < (bottom - top) / 26; r++) for (let k = 0; k < w / 58; k++) if (chance(seed * 97 + r * 31 + k) > 0.68) b.rect(Math.min(x + w - 50, x + 8 + k * 58 + (r % 2) * 26), top + r * 26, 42, 17, m);
      return;
    case "chantier":
    case "train":
      // Une charpente : des croix entre deux montants.
      for (let q = top; q < bottom - 20; q += 118) {
        const h = Math.min(108, bottom - q);
        for (let k = 0; k < Math.floor(w / 118); k++) b.move(x + 12 + k * 118, q).line(x + 108 + k * 118, q + h).stroke(6, m).move(x + 108 + k * 118, q).line(x + 12 + k * 118, q + h).stroke(6, m);
        b.rect(x + 8, q - 5, w - 16, 5, m);
      }
      return;
    case "usine":
      // Des tôles rivetées.
      for (let k = 1; k < w / 96; k++) b.rect(x + k * 96 - 2, top, 4, bottom - top, m);
      for (let q = top + 16; q < bottom; q += 84) for (let k = 0; k < w / 48 - 0.5; k++) b.disc(x + 24 + k * 48, q, 3.6, m);
      return;
    case "volcan":
      // Des orgues de basalte.
      for (let k = 0; k < w / 34; k++) b.rect(x + 6 + k * 34, top + chance(seed * 13 + k) * 90, 5, bottom - top, m);
      return;
    case "cirque":
      // Des planches, en long.
      for (let q = top; q < bottom; q += 34) b.rect(x + 8, q, w - 16, 4, m).rect(x + 14 + chance(seed + q) * (w - 40), q, 5, 34, m);
      return;
    case "pistes":
      // Des glaçons sous la neige.
      for (let k = 0; k < w / 30 - 1; k++) b.points([x + 10 + k * 30, s.y + 16, x + 28 + k * 30, s.y + 16, x + 19 + k * 30, s.y + 30 + chance(seed * 7 + k) * 44]).fill(mixed(t.edge, t.sky, 0.25));
      for (let k = 0; k < w / 90; k++) b.move(x + 20 + k * 90, top + 40 + chance(seed + k) * 60).line(x + 60 + k * 90, top + 90 + chance(seed + k) * 60).stroke(4, m);
      return;
    case "nuages":
      // De la terre et des racines : un morceau de monde arraché.
      for (let k = 0; k < w / 70; k++) b.disc(x + 26 + chance(seed * 5 + k) * (w - 52), top + chance(seed * 3 + k + 40) * Math.min(220, bottom - top), 7 + chance(k) * 12, m);
      return;
    default:
      // Des strates.
      for (let q = top + 10, k = 0; q < bottom; q += 44, k++) b.rect(x + 10 + chance(seed + k) * w * 0.3, q, w * (0.3 + chance(seed + k + 9) * 0.35), 5, m);
  }
}

/** Ce qui tient en l'air tient à quelque chose : des chaînes, ou des poteaux dans la brume. */
export function props(b: Brush, a: ArenaDef, l: Look, place: string): void {
  const t = l.tone;
  const hung = place === "chantier" || place === "usine" || place === "cirque" || place === "hotel";
  a.solids.forEach((s, k) => {
    if (s.hill || s.bounce || s.h > 300 || s.y < 0 || s.w < 60) return;
    if (a.fragile?.includes(k)) {
      // Une dalle qui casse ne repose sur rien.
      return;
    }
    if (hung) for (const x of [s.x + 14, s.x + s.w - 14]) b.move(x, s.y).line(x, -520).stroke(4, t.near);
    else if (s.thin) for (const x of [s.x + 16, s.x + s.w - 16]) b.rect(x - 2.5, s.y + 10, 5, 900, t.mid);
    else b.rect(s.x + s.w * 0.3, s.y + s.h, s.w * 0.4, 900, t.near);
  });
}

/** Le repère de l'ambiance : une grande forme vive, qui ne monte jamais à hauteur des têtes sans s'éteindre. */
export function landmark(b: Brush, l: Look, place: string, tick: number): void {
  const m = l.mark;
  if (!m) return;
  const { tone: t } = l;
  const { x, y, dir: d } = m;
  const dull = mixed(t.edge, t.near, 0.62);
  const wave = (k: number) => Math.sin(tick / 9 - k * 0.8) * 7;
  switch (place) {
    case "chantier":
      b.rect(x - 5, y - 150, 10, 152, dull).disc(x, y - 200, 62, t.edge).at(x, y - 200, 0, 1, 1).rect(d > 0 ? -38 : -14, -8, 52, 16, t.body).points(d > 0 ? [8, -24, 42, 0, 8, 24] : [-8, -24, -42, 0, -8, 24]).fill(t.body).home();
      return;
    case "toits":
      for (const q of [-34, 0, 34]) b.rect(x + q - 4, y - 130, 8, 132, dull);
      b.rect(x - 56, y - 230, 112, 102, t.edge).points([x - 66, y - 228, x, y - 282, x + 66, y - 228]).fill(t.edge).rect(x - 56, y - 196, 112, 7, t.body);
      return;
    case "usine":
      b.rect(x - 34, y - 128, 68, 130, dull).rect(x - 34, y - 214, 68, 88, t.edge).rect(x - 44, y - 230, 88, 20, t.edge).rect(x - 34, y - 176, 68, 10, t.body);
      for (let k = 0; k < 3; k++) {
        const q = (tick / 260 + k / 3) % 1;
        b.disc(x + q * 70 * d, y - 250 - q * 200, 13 + q * 30, t.edge, 0.5 * (1 - q));
      }
      return;
    case "volcan":
      // Des orgues de basalte dressées : de la roche, rien qui brûle.
      for (const [q, h] of [[-46, 96], [-18, 168], [12, 214], [40, 130]] as const) b.points([x + q - 14, y + 2, x + q - 14, y - h, x + q, y - h - 14, x + q + 13, y - h + 4, x + q + 13, y + 2]).fill(mixed(t.edge, t.near, 0.74));
      return;
    case "cave":
      b.points([x - 38, y + 2, x - 38, y - 118, x - 14, y - 158, x - 14, y - 214, x + 14, y - 214, x + 14, y - 158, x + 38, y - 118, x + 38, y + 2]).fill(dull).rect(x - 38, y - 92, 76, 50, t.body);
      return;
    case "cirque":
      b.rect(x - 7, y - 330, 14, 332, dull);
      for (let k = 0; k < 7; k++) b.points([x - 7, y - 40 - k * 44, x + 7, y - 54 - k * 44, x + 7, y - 34 - k * 44, x - 7, y - 20 - k * 44]).fill(t.body);
      b.start().line(x, y - 332).line(x + d * 60, y - 318 + wave(1)).line(x + d * 112, y - 300 + wave(2)).line(x, y - 276).close().fill(t.edge);
      return;
    case "train":
      b.rect(x - 4, y - 190, 8, 192, dull);
      b.start().line(x, y - 188).line(x + d * 60, y - 182 + wave(1)).line(x + d * 126, y - 190 + wave(2)).line(x + d * 108, y - 160 + wave(2)).line(x + d * 128, y - 128 + wave(2)).line(x + d * 60, y - 122 + wave(1)).line(x, y - 128).close().fill(t.edge);
      return;
    case "pistes":
      {
      const snow = mixed(t.edge, t.sky, 0.42);
      b.disc(x, y - 34, 37, snow).disc(x, y - 88, 26, snow).disc(x, y - 127, 18, snow).points([x + d * 2, y - 130, x + d * 28, y - 124, x + d * 2, y - 120]).fill(t.body).disc(x + d * 6, y - 132, 2.6, t.body);
      return;
    }
    case "hotel":
      b.rect(x - 5, y - 190, 10, 192, dull).rect(x - 30, y - 6, 60, 8, dull).points([x - 26, y - 262, x + 26, y - 262, x + 52, y - 190, x - 52, y - 190]).fill(t.edge).halo(x, y - 180, 120, t.edge, 0.45);
      return;
    case "roue":
      b.rect(x - 4, y - 150, 8, 152, dull);
      b.ring(x, y - 210, 62, 9, t.edge);
      for (let k = 0; k < 6; k++) {
        const q = tick / 130 + k * 1.047;
        b.move(x, y - 210).line(x + Math.cos(q) * 62, y - 210 + Math.sin(q) * 62).stroke(4, t.edge).disc(x + Math.cos(q) * 62, y - 210 + Math.sin(q) * 62, 9, t.edge);
      }
      return;
    case "nuages": {
      const up = Math.sin(tick / 50) * 8;
      b.move(x - 5, y).line(x - 20, y - 210 + up).stroke(2.6, t.body).move(x + 5, y).line(x + 20, y - 210 + up).stroke(2.6, t.body);
      const cloth = mixed(t.edge, t.near, 0.3);
      b.oval(x, y - 290 + up, 72, 84, cloth).oval(x, y - 290 + up, 24, 83, mixed(cloth, 0xffffff, 0.08));
    }
  }
}

/** Premier plan : quelques ombres au bord du cadre, sous le combat. Elles donnent la profondeur, sans rien cacher. */
export function front(b: Brush, a: ArenaDef, l: Look, place: string, tick: number): void {
  if (!a.family) return;
  const { chance } = l;
  const f = { x: (l.frame.left + l.frame.right) / 2, y: 0 };
  const hw = (l.frame.right - l.frame.left) / 2 + 60;
  const ink = mixed(l.tone.body, 0x000000, 0.35);
  const foot = l.frame.bottom + 60;
  b.home();
  for (const q of [-1, 1]) {
    const x = f.x + q * hw * (0.86 + chance(20 + q) * 0.12);
    const s = 0.8 + chance(22 + q) * 0.5;
    const free = !a.solids.some((o) => !o.hill && o.y < foot - 60 && o.y > 0 && o.x < x + 150 && o.x + o.w > x - 150);
    if (!free) continue;
    if (place === "pistes" || place === "volcan" || place === "roue") b.points([x - 150 * s, foot, x - 30 * s, foot - 150 * s, x + 40 * s, foot - 105 * s, x + 160 * s, foot]).fill(ink);
    else if (place === "nuages") for (let k = 0; k < 4; k++) b.disc(x + (k - 1.5) * 80, foot + 10 + Math.sin(tick / 70 + k) * 5, 76 * s, ink);
    else if (place === "cirque") for (let k = 0; k < 4; k++) b.disc(x + (k - 1.5) * 66, foot - 34 + (k % 2) * 16, 34, ink).rect(x + (k - 1.5) * 66 - 40, foot - 14, 80, 90, ink);
    else b.rect(x - 90 * s, foot - 96 * s, 60 * s, 200, ink).rect(x - 40 * s, foot - 62 * s, 130 * s, 200, ink).rect(x + 60 * s, foot - 120 * s, 16, 200, ink);
  }
}
