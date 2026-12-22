import { ARENA_H, ARENA_W, type ArenaDef, type Rect, type Solid } from "./arenas.js";

/*
 * Événements des arènes. Le serveur tire lequel, quand, et un nombre au hasard ; tout le reste (où est
 * la plateforme, où tombe le caillou) est une fonction pure du tick. Le client qui prédit et le serveur
 * calculent donc la même chose, et tout le monde voit le même événement.
 */

const TICK = 60;
const DT = 1 / TICK;
/** Chaque événement est annoncé une seconde et demie avant d'agir. */
export const WARN = 90;

export const Hz = { Vent: 1, Fil: 2, Tapis: 3, Engrenage: 4, Geyser: 5, Cailloux: 6, Emballe: 7, Envers: 8, Tonneau: 9, Noir: 10, Elephant: 11, Plume: 12 } as const;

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

/** Le décor à ce tick : solides (roue, tapis, plateforme tombée), vent, gravité. */
export function envAt(a: ArenaDef, hz: Hazard | null, tick: number, wheel: number): Env {
  const { on } = hazardPhase(hz, tick);
  let base = still.get(a.id);
  if (!base) still.set(a.id, (base = { solids: a.solids, wind: 0, gravity: 1 }));
  let solids: readonly Solid[] = a.solids;
  if (a.wheel) {
    const before = gondolas(a, wheel - wheelRate(hz, tick - 1));
    solids = [...a.solids, ...gondolas(a, wheel).map((r, k): Solid => ({ ...r, thin: true, dx: r.x - before[k]!.x, dy: r.y - before[k]!.y }))];
  } else if (!on) return base;
  if (!on) return { solids, wind: 0, gravity: 1 };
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
    default:
      return { solids, wind: 0, gravity: 1 };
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
  if (hz.kind === Hz.Elephant) return { x: dir > 0 ? -200 + t * 4.2 : ARENA_W + 200 - t * 4.2, y: 650 - 105, r: 105, dir };
  return null;
}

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
  const roller = rollerAt(a, hz, tick);
  if (roller) {
    const s = roller.r * 0.82;
    const hit = hz.kind === Hz.Elephant ? { dmg: 5, base: 380, growth: 2, angle: 74 } : { dmg: 7, base: 400, growth: 4, angle: 62 };
    return [{ id: 0, x: roller.x - s, y: roller.y - s, w: s * 2, h: s * 2, dir: roller.dir, ...hit }];
  }
  if (hz.kind === Hz.Geyser) return geysers(hz).map((x, id) => ({ id, x: x - 42, y: -200, w: 84, h: ARENA_H + 200, dmg: 4, base: 900, growth: 2, angle: 86, dir: 0 }));
  if (hz.kind === Hz.Cailloux) return rocksAt(a, hz, tick).flatMap((r, id) => (r.left >= 0 && r.left < 60 ? [{ id, x: r.x - 20, y: r.y - 40, w: 40, h: 40, dmg: 6, base: 280, growth: 3, angle: 55, dir: 0 }] : []));
  return [];
}
