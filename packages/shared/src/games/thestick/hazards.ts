import { ARENA_H, ARENA_W, clocked, moving, type ArenaDef, type Cloud, type Mover, type Rect, type Solid } from "./arenas.js";

/*
 * Événements des arènes. Le serveur tire lequel, quand, et un nombre au hasard ; tout le reste (où est
 * la plateforme, où tombe le caillou) est une fonction pure du tick. Le client qui prédit et le serveur
 * calculent donc la même chose, et tout le monde voit le même événement.
 */

const TICK = 60;
const DT = 1 / TICK;
/** Chaque événement est annoncé une seconde et demie avant d'agir. */
export const WARN = 90;

export const Hz = { Vent: 1, Fil: 2, Tapis: 3, Engrenage: 4, Geyser: 5, Cailloux: 6, Emballe: 7, Envers: 8, Tonneau: 9, Noir: 10, Elephant: 11, Plume: 12, Pont: 13, Frein: 14, Neige: 15, Verglas: 16, Demolition: 17, Beton: 18, Chariot: 19, Lustre: 20, Oies: 21, Orage: 22, Poutre: 23 } as const;

export interface Hazard {
  kind: number;
  /** Tick de l'annonce. */
  from: number;
  /** Tirage du serveur (0 à 65535) : côté, plateforme, positions. */
  roll: number;
}

interface HazardDef {
  arena: string;
  /** Titre et conseil affichés pendant l'annonce. */
  name: string;
  tip: string;
  /** Durée d'action, après l'annonce (ticks). */
  active: number;
}

export const HAZARDS: Record<number, HazardDef> = {
  1: { arena: "toits", name: "Coup de vent", tip: "Reste au sol, ou laisse-toi porter.", active: 4 * TICK },
  2: { arena: "toits", name: "Un fil lâche", tip: "La plateforme qui tremble va tomber.", active: 5 * TICK },
  3: { arena: "usine", name: "Le tapis démarre", tip: "Le sol avance tout seul.", active: 6 * TICK },
  4: { arena: "usine", name: "Engrenage en fuite", tip: "Saute par-dessus.", active: 4 * TICK },
  5: { arena: "volcan", name: "Le volcan éternue", tip: "Quitte les colonnes de fumée.", active: 110 },
  6: { arena: "volcan", name: "Pluie de cailloux", tip: "Évite les ombres.", active: 4 * TICK },
  7: { arena: "roue", name: "La roue s'emballe", tip: "Accroche-toi.", active: 5 * TICK },
  8: { arena: "roue", name: "Marche arrière", tip: "La roue repart à l'envers.", active: 6 * TICK },
  9: { arena: "cave", name: "Tonneau géant", tip: "Il roule jusqu'au puits.", active: 3 * TICK },
  10: { arena: "cave", name: "Qui a éteint ?", tip: "On n'y voit plus rien.", active: 5 * TICK },
  11: { arena: "cirque", name: "L'éléphant est en retard", tip: "Laisse-le passer.", active: 8 * TICK },
  12: { arena: "cirque", name: "Poids plume", tip: "Plus rien ne pèse.", active: 6 * TICK },
  13: { arena: "train", name: "Pont bas", tip: "Descends sur le wagon plat.", active: 5.6 * TICK },
  14: { arena: "train", name: "Coup de frein", tip: "Tout part vers l'avant.", active: 200 },
  15: { arena: "pistes", name: "Boule de neige", tip: "Elle grossit en roulant.", active: 190 },
  16: { arena: "pistes", name: "Verglas", tip: "Plus rien n'accroche.", active: 6 * TICK },
  17: { arena: "ancien chantier", name: "Boule de démolition", tip: "Elle balaie le bas trois fois. Monte.", active: 330 },
  18: { arena: "chantier", name: "Béton frais", tip: "Le sol colle aux pieds.", active: 6 * TICK },
  19: { arena: "hotel", name: "Chariot à bagages", tip: "Il ressort par l'autre porte.", active: 5 * TICK },
  20: { arena: "hotel", name: "Le lustre", tip: "Ne reste pas dessous.", active: 270 },
  21: { arena: "nuages", name: "Vol d'oies", tip: "Elles frôlent le pont. Saute.", active: 5 * TICK },
  22: { arena: "nuages", name: "Orage", tip: "Quitte les nuages noirs.", active: 260 },
  23: { arena: "chantier", name: "Une poutre lâche", tip: "Lève la tête.", active: 3 * TICK },
};

export const hazardsOf = (arena: string): number[] => Object.keys(HAZARDS).map(Number).filter((k) => HAZARDS[k]!.arena === arena);

/** Où en est l'événement : ticks depuis l'annonce ; `on` quand il agit. */
export function hazardPhase(hz: Hazard | null, tick: number): { t: number; on: boolean; over: boolean } {
  if (!hz) return { t: -1, on: false, over: true };
  const t = tick - hz.from;
  const end = WARN + HAZARDS[hz.kind]!.active;
  return { t, on: t >= WARN && t < end, over: t >= end };
}

/** Nombre stable tiré de `roll` (0 inclus à 1 exclu). */
function pick(hz: Hazard, k: number): number {
  let t = Math.imul(hz.roll + 1 + k * 7919, 0x9e3779b1) >>> 0;
  t = Math.imul(t ^ (t >>> 15), 0x85ebca6b) >>> 0;
  return ((t ^ (t >>> 13)) >>> 0) / 4294967296;
}
/** Sens de l'événement : +1 vers la droite. */
export const hazardSide = (hz: Hazard): 1 | -1 => (hz.roll & 1 ? 1 : -1);

// --- Ce que l'événement fait au décor -------------------------------------------------------------

export interface Env {
  solids: readonly Solid[];
  /** Poussée du vent (px/s²). */
  wind: number;
  gravity: number;
  /** Y a-t-il de la glace ? Et partout, même sur le bois (verglas) ? */
  ice?: "sol" | "partout";
  /** Béton frais : on y marche et on y saute mal. */
  sticky?: boolean;
  doors?: ArenaDef["doors"];
  /** Chaînes tendues à ce tick, du haut vers le bas ; `dx` : déplacement du bas depuis le tick d'avant. */
  ropes?: readonly Rope[];
}

export interface Rope {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  dx: number;
}

/** Les deux chaînes d'une poutrelle suspendue : elles se rapprochent vers le haut. */
export function ropesOf(m: Extract<Mover, { kind: "swing" }>, s: { x: number; y: number; w: number; dx?: number }): Rope[] {
  return [s.x + 26, s.x + s.w - 26].map((x) => ({ x0: m.x + (x - s.x - s.w / 2) * 0.7, y0: m.y, x1: x, y1: s.y, dx: s.dx ?? 0 }));
}

/** Où est une plateforme mobile quand le compteur vaut `phase`. */
export function moverAt(m: Mover, phase: number): Rect {
  const turn = ((phase + m.offset) / m.period) * Math.PI * 2;
  if (m.kind === "lift") return { x: m.x, y: m.y + Math.sin(turn) * m.travel, w: m.w, h: 14 };
  if (m.kind === "swing") {
    const a = Math.sin(turn) * m.swing;
    return { x: m.x + Math.sin(a) * m.length - m.w / 2, y: m.y + Math.cos(a) * m.length, w: m.w, h: 14 };
  }
  const span = m.to - m.from;
  const k = (((phase + m.offset) / m.period) % 1 + 1) % 1;
  return { x: m.from + k * span, y: m.y, w: m.w, h: 14 };
}

/** Le nuage se défait pendant ce temps, encore solide, avant de disparaître (ticks). */
export const FADING = 80;
/** Épaisseur du nuage : 1 plein, vers 0 il se défait, négatif : absent (et -1 juste avant de se reformer). */
export function cloudAt(c: Cloud, tick: number): number {
  const t = (((tick + c.offset) % c.period) + c.period) % c.period;
  if (t < c.on) return Math.min(1, (c.on - t) / FADING, 0.35 + t / 30);
  return -(t - c.on) / (c.period - c.on);
}

/** Lustre de l'hôtel : il pend au-dessus du hall, tombe, puis remonte au treuil. Déplacement en y et s'il blesse. */
export const LUSTRE = { x: 690, y: 300, w: 220, floor: 700 } as const;
export function lustreAt(hz: Hazard | null, tick: number): { y: number; falling: boolean } {
  const { t, on } = hazardPhase(hz, tick);
  if (!on || hz!.kind !== Hz.Lustre) return { y: LUSTRE.y, falling: false };
  const k = t - WARN;
  const drop = LUSTRE.floor - LUSTRE.y;
  const fall = 0.5 * k * k;
  if (fall < drop) return { y: LUSTRE.y + fall, falling: true };
  const up = (k - 130) / 135;
  return { y: up <= 0 ? LUSTRE.floor : LUSTRE.floor - drop * Math.min(1, up), falling: false };
}

/** Vitesse de la roue à ce tick (1 = normale) : toujours entière, pour que serveur et client comptent pareil. */
export function wheelRate(hz: Hazard | null, tick: number): number {
  if (!hazardPhase(hz, tick).on) return 1;
  return hz!.kind === Hz.Emballe ? 4 : hz!.kind === Hz.Envers ? -2 : 1;
}

/** Avance ou recule le compteur de la roue d'un tick connu vers un autre. */
export function wheelAt(hz: Hazard | null, knownTick: number, known: number, tick: number): number {
  let phase = known;
  for (let t = knownTick; t < tick; t++) phase += wheelRate(hz, t);
  for (let t = knownTick - 1; t >= tick; t--) phase -= wheelRate(hz, t);
  return phase;
}

function gondolas(a: ArenaDef, phase: number): Rect[] {
  const w = a.wheel!;
  const turn = (phase * DT * Math.PI * 2) / w.turnSec;
  return Array.from({ length: w.count }, (_, k) => {
    const ang = turn + (k * Math.PI * 2) / w.count;
    return { x: w.x + Math.cos(ang) * w.r - w.w / 2, y: w.y + Math.sin(ang) * w.r, w: w.w, h: 14 };
  });
}

/** Plateforme fine qui tombe (Les Toits). */
export const fallingSolid = (a: ArenaDef, hz: Hazard): number => {
  const list = a.solids.flatMap((s, i) => (s.thin ? [i] : []));
  return list[hz.roll % list.length]!;
};

const still = new Map<string, Env>();

/**
 * Derniers décors calculés. Rejouer vingt pas après chaque paquet redemande vingt fois les mêmes ticks :
 * à arène, événement et compteur égaux, la réponse est la même, autant la garder.
 */
interface Kept {
  a: ArenaDef;
  tick: number;
  wheel: number;
  kind: number;
  from: number;
  roll: number;
  env: Env;
}
const KEPT = 128;
const kept: (Kept | undefined)[] = Array.from({ length: KEPT });

/** Le décor à ce tick : solides (roue, tapis, plateforme tombée), vent, gravité. À ne pas modifier : il est partagé. */
export function envAt(a: ArenaDef, hz: Hazard | null, tick: number, wheel: number): Env {
  const i = ((tick % KEPT) + KEPT) % KEPT;
  const k = kept[i];
  const [kind, from, roll] = hz ? [hz.kind, hz.from, hz.roll] : [0, 0, 0];
  if (k && k.a === a && k.tick === tick && k.wheel === wheel && k.kind === kind && k.from === from && k.roll === roll) return k.env;
  const env = compute(a, hz, tick, wheel);
  kept[i] = { a, tick, wheel, kind, from, roll, env };
  return env;
}

function compute(a: ArenaDef, hz: Hazard | null, tick: number, wheel: number): Env {
  const { on } = hazardPhase(hz, tick);
  let base = still.get(a.id);
  if (!base) still.set(a.id, (base = { solids: a.solids, wind: 0, gravity: 1, ...(a.solids.some((s) => s.ice) ? { ice: "sol" as const } : {}), ...(a.doors ? { doors: a.doors } : {}) }));
  const alive = moving(a) || a.clouds;
  if (!alive && !on) return base;
  let solids: readonly Solid[] = a.solids;
  const ropes: Rope[] = [];
  // Ordre fixe : décor immobile, plateformes mobiles, nuages. Le client compare les listes d'un tick à l'autre.
  if (alive) {
    const list = [...a.solids];
    if (clocked(a)) {
      const past = wheel - wheelRate(hz, tick - 1);
      if (a.wheel) {
        const before = gondolas(a, past);
        for (const [k, r] of gondolas(a, wheel).entries()) list.push({ ...r, thin: true, dx: r.x - before[k]!.x, dy: r.y - before[k]!.y });
      }
      for (const m of a.movers ?? []) {
        const r = moverAt(m, wheel);
        const before = moverAt(m, past);
        const dx = r.x - before.x;
        // Le siège revenu au départ n'emporte personne avec lui.
        const s = { ...r, thin: true, dx: Math.abs(dx) > 60 ? 0 : dx, dy: r.y - before.y };
        list.push(s);
        if (m.kind === "swing") ropes.push(...ropesOf(m, s));
      }
    }
    if (a.lustre) {
      const y = lustreAt(hz, tick).y;
      list.push({ x: LUSTRE.x, y, w: LUSTRE.w, h: 14, thin: true, dx: 0, dy: y - lustreAt(hz, tick - 1).y });
    }
    for (const c of a.clouds ?? []) if (cloudAt(c, tick) > 0) list.push({ x: c.x, y: c.y, w: c.w, h: c.h, thin: true });
    solids = list;
    if (ropes.length) base = { ...base, ropes };
  }
  if (!on) return { ...base, solids };
  switch (hz!.kind) {
    case Hz.Vent:
      return { solids, wind: hazardSide(hz!) * 2100, gravity: 1 };
    case Hz.Fil: {
      const gone = fallingSolid(a, hz!);
      return { solids: solids.filter((_, i) => i !== gone), wind: 0, gravity: 1 };
    }
    case Hz.Tapis:
      return { solids: solids.map((s, i) => (i === 0 ? { ...s, slide: hazardSide(hz!) * 190 } : s)), wind: 0, gravity: 1 };
    case Hz.Plume:
      return { solids, wind: 0, gravity: 0.5 };
    case Hz.Frein: {
      // Il se calme sur la fin, et le ballast ralentit avec le train.
      const k = Math.min(1, (WARN + HAZARDS[Hz.Frein]!.active - tick + hz!.from) / 60);
      return { ...base, solids: solids.map((s) => (s.drag ? { ...s, drag: s.drag * (1 - 0.5 * k) } : { ...s, slide: 170 * k })), wind: 1000 * k };
    }
    case Hz.Verglas:
      return { ...base, solids, ice: "partout" };
    case Hz.Beton:
      return { ...base, solids, sticky: true };
    default:
      return { ...base, solids };
  }
}

// --- Ce que l'événement fait aux joueurs -------------------------------------------------------------

export interface Danger extends Rect {
  /** Chaque danger touche un joueur une seule fois. */
  id: number;
  dmg: number;
  base: number;
  growth: number;
  angle: number;
  /** Sens de la projection ; 0 : on s'en écarte. */
  dir: number;
}

/** Hauteur du sol sous x (pour ce qui roule). */
const floorUnder = (a: ArenaDef, x: number): number => Math.min(...a.solids.filter((s) => !s.thin && !s.bounce && s.w > 100 && x >= s.x && x <= s.x + s.w).map((s) => s.y), ARENA_H + 400);

/** Trajet de ce qui traverse : centre, rayon, et depuis combien de ticks il est parti. */
export function rollerAt(a: ArenaDef, hz: Hazard, tick: number): { x: number; y: number; r: number; dir: 1 | -1 } | null {
  const t = tick - hz.from - WARN;
  const dir = hazardSide(hz);
  if (hz.kind === Hz.Engrenage) {
    const r = 62;
    const x = dir > 0 ? -120 + t * 7.6 : ARENA_W + 120 - t * 7.6;
    const ground = x < 200 || x > 1400 ? 600 : floorUnder(a, x);
    // Il monte et descend les marches en douceur.
    const near = [-60, -30, 0, 30, 60].map((d) => (x + d < 200 || x + d > 1400 ? 600 : floorUnder(a, x + d)));
    return { x, y: (near.reduce((s, y) => s + y, 0) / near.length + ground) / 2 - r, r, dir };
  }
  if (hz.kind === Hz.Tonneau) {
    const r = 56;
    // Du mur jusqu'au puits, puis il y tombe.
    const run = 540 / 7;
    const x0 = dir > 0 ? 110 : 1490;
    const fall = Math.max(0, t - run);
    return { x: x0 + dir * t * 7, y: 700 - r + fall * fall * 0.36, r, dir };
  }
  if (hz.kind === Hz.Neige) {
    // Une boule qui ramasse tout : petite au départ, énorme à l'arrivée.
    const k = Math.min(1, Math.max(0, t) / 190);
    const r = 30 + 74 * k;
    const x = dir > 0 ? -60 + t * 9.4 : ARENA_W + 60 - t * 9.4;
    const near = [-70, -35, 0, 35, 70].map((d) => (x + d < 170 || x + d > 1430 ? 630 : Math.min(720, floorUnder(a, x + d))));
    return { x, y: near.reduce((s, y) => s + y, 0) / near.length - r, r, dir };
  }
  if (hz.kind === Hz.Chariot) {
    // Il traverse le hall, sort par une porte et rentre par l'autre ; au-dessus des trous, il vole.
    const lap = 1530 - 70;
    const run = Math.max(0, t) * 9.8;
    const x = dir > 0 ? 70 + (run % lap) : 1530 - (run % lap);
    return { x, y: 720 - 50, r: 50, dir };
  }
  if (hz.kind === Hz.Demolition) {
    const p = ballAt(hz, tick);
    return { x: p.x, y: p.y, r: BALL_R, dir: p.dir };
  }
  if (hz.kind === Hz.Elephant) return { x: dir > 0 ? -200 + t * 4.2 : ARENA_W + 200 - t * 4.2, y: 650 - 105, r: 105, dir };
  return null;
}

/** Boule de démolition : un pendule accroché bien plus haut que l'écran. */
export const BALL_R = 66;
export const BALL = { x: 800, y: -620, length: 1235, swing: 0.98, half: 110 } as const;
export function ballAt(hz: Hazard, tick: number): { x: number; y: number; dir: 1 | -1; pass: number } {
  const t = Math.max(0, tick - hz.from - WARN);
  const side = hazardSide(hz);
  // Elle part d'un bout, passe trois fois au milieu et s'en va.
  const a = -Math.cos((t / BALL.half) * Math.PI) * BALL.swing * side;
  const pass = Math.min(2, Math.floor(t / BALL.half));
  return { x: BALL.x + Math.sin(a) * BALL.length, y: BALL.y + Math.cos(a) * BALL.length, dir: (pass % 2 ? -side : side) as 1 | -1, pass };
}

/** Pont bas : une poutre à hauteur de tête sur les toits, qui vient de l'avant, trois fois. */
export const BRIDGE = { y: 436, h: 96, w: 84, every: 96, speed: 17 } as const;
export const bridges = (hz: Hazard, tick: number): number[] => [0, 1, 2].map((k) => ARENA_W + 240 - (tick - hz.from - WARN - k * BRIDGE.every) * BRIDGE.speed);

export interface Goose {
  x: number;
  y: number;
}
/** Cinq oies en triangle ; elles repassent plus bas. */
export function geese(hz: Hazard, tick: number): Goose[] {
  const t = tick - hz.from - WARN;
  const dir = hazardSide(hz);
  const lead = 420 + pick(hz, 1) * 170;
  return [0, 1, 2, 3, 4].map((k) => {
    const row = Math.ceil(k / 2);
    const along = -140 - row * 92 + t * 7.4;
    return { x: dir > 0 ? along : ARENA_W - along, y: lead + (k % 2 ? -1 : 1) * row * 62 + Math.sin((t + k * 20) / 13) * 7 };
  });
}

/** Orage : trois nuages noircissent puis prennent la foudre, l'un après l'autre. */
export function strikes(a: ArenaDef, hz: Hazard): { cloud: number; at: number }[] {
  const n = a.clouds!.length;
  const first = Math.floor(pick(hz, 1) * n);
  // Trois nuages, jamais deux fois le même, dans un sens ou dans l'autre.
  const step = pick(hz, 2) < 0.5 ? 1 : n - 1;
  const out: { cloud: number; at: number }[] = [];
  for (let k = 0; k < 3; k++) {
    const at = WARN + 40 + k * 75;
    // Un nuage présent, de l'annonce à l'éclair : la foudre ne tombe pas de nulle part.
    for (let q = 0; q < n; q++) {
      const cloud = (first + (k + q) * step) % n;
      const c = a.clouds![cloud]!;
      if (out.some((o) => o.cloud === cloud) || cloudAt(c, hz.from + at) <= 0 || cloudAt(c, hz.from + at - 75) <= 0) continue;
      out.push({ cloud, at });
      break;
    }
  }
  return out;
}
/** Durée de l'éclair (ticks). */
export const FLASH = 12;

/** Colonnes du volcan : deux, jamais du même côté. */
export const geysers = (hz: Hazard): number[] => [300 + pick(hz, 1) * 330, 970 + pick(hz, 2) * 330];

export interface Rock {
  x: number;
  y: number;
  /** Où il va s'écraser, pour dessiner son ombre dès l'annonce. */
  floor: number;
  /** Ticks avant l'impact. */
  left: number;
}

const ROCKS = 8;
/** Cailloux : chacun a sa colonne et son moment ; tous finissent avant la fin de l'événement. */
export function rocksAt(a: ArenaDef, hz: Hazard, tick: number): Rock[] {
  const t = tick - hz.from;
  return Array.from({ length: ROCKS }, (_, k) => {
    const x = 260 + ((k + pick(hz, k)) / ROCKS) * 1080;
    const hit = WARN + 20 + Math.round((((k * 5) % ROCKS) + pick(hz, 20 + k)) * 24);
    const tops = a.solids.filter((s) => x >= s.x && x <= s.x + s.w).map((s) => s.y);
    const floor = tops.length ? Math.min(...tops) : ARENA_H + 200;
    const left = hit - t;
    return { x, y: floor - left * 15, floor, left };
  });
}

/** Zones dangereuses à ce tick. Vide pendant l'annonce : tout se voit venir. */
export function dangersAt(a: ArenaDef, hz: Hazard | null, tick: number): Danger[] {
  if (!hz || !hazardPhase(hz, tick).on) return [];
  if (hz.kind === Hz.Demolition) {
    // Chaque passage compte : on peut être touché de nouveau au retour.
    const p = ballAt(hz, tick);
    const s = BALL_R * 0.82;
    return [{ id: p.pass, x: p.x - s, y: p.y - s, w: s * 2, h: s * 2, dir: p.dir, dmg: 10, base: 520, growth: 4, angle: 40 }];
  }
  const roller = rollerAt(a, hz, tick);
  if (roller) {
    const s = roller.r * 0.82;
    const hit = hz.kind === Hz.Elephant ? { dmg: 5, base: 380, growth: 2, angle: 74 } : { dmg: 7, base: 400, growth: 4, angle: 62 };
    return [{ id: 0, x: roller.x - s, y: roller.y - s, w: s * 2, h: s * 2, dir: roller.dir, ...hit }];
  }
  if (hz.kind === Hz.Geyser) return geysers(hz).map((x, id) => ({ id, x: x - 42, y: -200, w: 84, h: ARENA_H + 200, dmg: 4, base: 900, growth: 2, angle: 86, dir: 0 }));
  if (hz.kind === Hz.Pont) return bridges(hz, tick).map((x, id) => ({ id, x: x - BRIDGE.w / 2, y: BRIDGE.y, w: BRIDGE.w, h: BRIDGE.h, dmg: 7, base: 330, growth: 2, angle: 50, dir: -1 }));
  if (hz.kind === Hz.Lustre) {
    const l = lustreAt(hz, tick);
    return l.falling ? [{ id: 0, x: LUSTRE.x + 12, y: l.y, w: LUSTRE.w - 24, h: 84, dmg: 12, base: 480, growth: 4, angle: 58, dir: 0 }] : [];
  }
  if (hz.kind === Hz.Oies) return geese(hz, tick).map((o, id) => ({ id, x: o.x - 30, y: o.y - 17, w: 60, h: 34, dmg: 4, base: 330, growth: 3, angle: 42, dir: hazardSide(hz) }));
  if (hz.kind === Hz.Orage)
    return strikes(a, hz).flatMap(({ cloud, at }, id) => {
      const t = tick - hz.from - at;
      const c = a.clouds![cloud]!;
      return t >= 0 && t < FLASH ? [{ id, x: c.x + 8, y: c.y - 96, w: c.w - 16, h: 104, dmg: 9, base: 560, growth: 4, angle: 80, dir: 0 }] : [];
    });
  if (hz.kind === Hz.Cailloux) return rocksAt(a, hz, tick).flatMap((r, id) => (r.left >= 0 && r.left < 60 ? [{ id, x: r.x - 20, y: r.y - 40, w: 40, h: 40, dmg: 6, base: 280, growth: 3, angle: 55, dir: 0 }] : []));
  return [];
}
