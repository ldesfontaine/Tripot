import { ARENA_H, ARENA_W, clocked, moving, type ArenaDef, type Cloud, type Mover, type Rect, type Solid } from "./arenas.js";

/*
 * Événements. N'importe lequel peut survenir dans n'importe quel lieu. Le serveur tire lequel, quand, et
 * un nombre au hasard ; tout le reste (quelle plateforme, de quel côté, à quelle hauteur) est une fonction
 * pure du tick. Le client qui prédit et le serveur calculent donc la même chose, et tout le monde voit le
 * même événement.
 */

const TICK = 60;
const DT = 1 / TICK;
/** Chaque événement est annoncé une seconde avant d'agir, par un signe dans le décor. */
export const WARN = 60;

export const Hz = { Vent: 1, Eboulement: 2, Averse: 3, Noir: 4, Plume: 5, Verglas: 6, Rebond: 7, Traverse: 8, Ralenti: 9 } as const;

export interface Hazard {
  kind: number;
  /** Tick de l'annonce. */
  from: number;
  /** Tirage du serveur (0 à 65535) : côté, plateforme, positions. */
  roll: number;
}

interface HazardDef {
  name: string;
  /** Durée d'action, après l'annonce (ticks). */
  active: number;
}

export const HAZARDS: Record<number, HazardDef> = {
  1: { name: "Coup de vent", active: 210 },
  2: { name: "Une plateforme s'écroule", active: 300 },
  3: { name: "Il pleut des objets", active: 130 },
  4: { name: "Panne de lumière", active: 270 },
  5: { name: "Plus rien ne pèse", active: 270 },
  6: { name: "Verglas", active: 300 },
  7: { name: "Le sol rebondit", active: 260 },
  8: { name: "Une poutre traverse", active: 230 },
  9: { name: "Au ralenti", active: 200 },
};
export const HAZARD_KINDS = Object.keys(HAZARDS).map(Number);

/** Où en est l'événement : ticks depuis l'annonce ; `on` quand il agit. */
export function hazardPhase(hz: Hazard | null, tick: number): { t: number; on: boolean; over: boolean } {
  if (!hz) return { t: -1, on: false, over: true };
  const t = tick - hz.from;
  const end = WARN + HAZARDS[hz.kind]!.active;
  return { t, on: t >= WARN && t < end, over: t >= end };
}

/** Sens de l'événement : +1 vers la droite. */
export const hazardSide = (hz: Hazard): 1 | -1 => (hz.roll & 1 ? 1 : -1);

// --- Le décor à un tick donné ----------------------------------------------------------------------

export interface Env {
  solids: readonly Solid[];
  /** Poussée du vent (px/s²). */
  wind: number;
  gravity: number;
  /** Y a-t-il de la glace ? Et partout, même sur le bois (verglas) ? */
  ice?: "sol" | "partout";
  /** Vitesse du temps (1 : normale), et si les comptes de ticks avancent à ce tick-ci. */
  pace: number;
  beat: boolean;
  /** Tout sol renvoie en l'air. */
  hop?: boolean;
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

/** Les deux chaînes d'une plateforme suspendue : elles se rapprochent vers le haut. */
export function ropesOf(m: Extract<Mover, { kind: "swing" }>, s: { x: number; y: number; w: number; dx?: number }): Rope[] {
  return [s.x + 26, s.x + s.w - 26].map((x) => ({ x0: m.x + (x - s.x - s.w / 2) * 0.7, y0: m.y, x1: x, y1: s.y, dx: s.dx ?? 0 }));
}

/** Où est une plateforme mobile quand le compteur vaut `phase`. */
export function moverAt(m: Mover, phase: number): Rect {
  if (m.kind === "tilt") return { x: m.x, y: m.y + m.lean * Math.sin(((phase + m.offset) / m.period) * Math.PI * 2), w: m.w, h: 36 };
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

/** Le temps au ralenti : deux ticks sur cinq comptent. */
const SLOW = 0.4;
const beats = (tick: number): boolean => Math.floor((tick + 1) * SLOW) !== Math.floor(tick * SLOW);
const slowed = (hz: Hazard | null, tick: number): boolean => hz?.kind === Hz.Ralenti && hazardPhase(hz, tick).on;

/** De combien avance le compteur du lieu à ce tick : toujours un entier, pour que serveur et client comptent pareil. */
export const wheelRate = (hz: Hazard | null, tick: number): number => (slowed(hz, tick) && !beats(tick) ? 0 : 1);

/** Avance ou recule le compteur d'un tick connu vers un autre. */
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

/** Celle qui s'écroule : jamais la plus grande, il reste toujours où se battre. */
export function falling(a: ArenaDef, hz: Hazard): number {
  const wide = Math.max(...a.solids.filter((s) => !s.drag).map((s) => s.w));
  const list = a.solids.flatMap((s, i) => (s.drag || s.bounce || s.h > 300 || a.fragile?.includes(i) || (s.w === wide && a.solids.filter((o) => o.w === wide).length === 1) ? [] : [i]));
  return list.length ? list[(hz.roll >> 1) % list.length]! : -1;
}
/** De combien elle est descendue : elle tombe, puis remonte à sa place. */
export function fallOf(hz: Hazard, tick: number): number {
  const { t, on } = hazardPhase(hz, tick);
  if (!on) return 0;
  const k = t - WARN;
  const left = HAZARDS[hz.kind]!.active - k;
  return left < 70 ? 620 * (left / 70) ** 2 : Math.min(1400, 0.55 * k * k);
}

const still = new WeakMap<ArenaDef, Env>();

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
  cracks: readonly number[];
  env: Env;
}

/** Une dalle fragile : fissurée à ce tick, elle casse au bout de CRACK, et revient après GONE. */
export const CRACK = 72;
export const GONE = 300;
const WHOLE: readonly number[] = [];
const same = (a: readonly number[], b: readonly number[]): boolean => a === b || (a.length === b.length && a.every((v, k) => v === b[k]));
export const broken = (crack: number | undefined, tick: number): boolean => !!crack && tick >= crack + CRACK && tick < crack + CRACK + GONE;

const KEPT = 128;
const kept: (Kept | undefined)[] = Array.from({ length: KEPT });

/** Le décor à ce tick : solides, vent, gravité, vitesse du temps. À ne pas modifier : il est partagé. */
export function envAt(a: ArenaDef, hz: Hazard | null, tick: number, wheel: number, cracks: readonly number[] = WHOLE): Env {
  const i = ((tick % KEPT) + KEPT) % KEPT;
  const k = kept[i];
  const [kind, from, roll] = hz ? [hz.kind, hz.from, hz.roll] : [0, 0, 0];
  if (k && k.a === a && k.tick === tick && k.wheel === wheel && k.kind === kind && k.from === from && k.roll === roll && same(k.cracks, cracks)) return k.env;
  let env = shape(a, hz, tick, wheel);
  // Cassée, une dalle garde sa place dans la liste, loin sous l'écran : les rangs ne bougent pas.
  if (a.fragile && cracks.some((c) => broken(c, tick))) env = { ...env, solids: env.solids.map((s, q) => (broken(cracks[a.fragile!.indexOf(q)], tick) ? { ...s, y: 6000 } : s)) };
  kept[i] = { a, tick, wheel, kind, from, roll, cracks: a.fragile ? [...cracks] : WHOLE, env };
  return env;
}

function shape(a: ArenaDef, hz: Hazard | null, tick: number, wheel: number): Env {
  const { t, on } = hazardPhase(hz, tick);
  let base = still.get(a);
  if (!base) still.set(a, (base = { solids: a.solids, wind: 0, gravity: 1, pace: 1, beat: true, ...(a.solids.some((s) => s.ice) ? { ice: "sol" as const } : {}), ...(a.doors ? { doors: a.doors } : {}) }));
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
        const s = { ...r, ...(m.kind === "tilt" ? { hill: true } : { thin: true }), dx: Math.abs(dx) > 60 ? 0 : dx, dy: r.y - before.y };
        list.push(s);
        if (m.kind === "swing") ropes.push(...ropesOf(m, s));
      }
    }
    for (const c of a.clouds ?? []) if (cloudAt(c, tick) > 0) list.push({ x: c.x, y: c.y, w: c.w, h: c.h, thin: true });
    solids = list;
  }
  const env: Env = { ...base, solids, ...(ropes.length ? { ropes } : {}) };
  if (!on) return env;
  switch (hz!.kind) {
    case Hz.Vent: {
      // Il monte et retombe : pas de mur invisible.
      const k = Math.min(1, (t - WARN) / 24, (WARN + HAZARDS[hz!.kind]!.active - t) / 24);
      env.wind = hazardSide(hz!) * 1900 * k;
      break;
    }
    case Hz.Eboulement: {
      const i = falling(a, hz!);
      const [y, was] = [fallOf(hz!, tick), fallOf(hz!, tick - 1)];
      env.solids = solids.map((s, k) => (k === i ? { ...s, y: s.y + y, dy: y - was } : s));
      break;
    }
    case Hz.Plume:
      env.gravity = 0.4;
      break;
    case Hz.Verglas:
      env.ice = "partout";
      break;
    case Hz.Rebond:
      env.hop = true;
      break;
    case Hz.Ralenti:
      env.pace = SLOW;
      env.beat = beats(tick);
  }
  return env;
}

// --- Ce qui blesse ------------------------------------------------------------------------------------

export interface Danger extends Rect {
  id: number;
  dmg: number;
  base: number;
  growth: number;
  angle: number;
  /** Sens de l'éjection ; 0 : à l'opposé du danger. */
  dir: number;
}

/** La poutre géante : pendue à deux chaînes, elle traverse à hauteur d'homme. On saute par-dessus, ou on monte. */
export const BEAM = { w: 260, h: 30 } as const;
export function beamAt(a: ArenaDef, hz: Hazard, tick: number): { x: number; y: number; dir: 1 | -1 } {
  const { t } = hazardPhase(hz, tick);
  const floor = a.solids.reduce((p, s) => (!s.drag && !s.bounce && s.w > p.w ? s : p), { w: 0, y: ARENA_H * 0.75 });
  const dir = hazardSide(hz);
  const k = (t - WARN) * 9.4 - BEAM.w - 130;
  return { x: dir > 0 ? k : ARENA_W - k - BEAM.w, y: floor.y - 58, dir };
}

export function dangersAt(a: ArenaDef, hz: Hazard | null, tick: number): Danger[] {
  if (hz?.kind !== Hz.Traverse || !hazardPhase(hz, tick).on) return [];
  const b = beamAt(a, hz, tick);
  return [{ id: 0, x: b.x, y: b.y, w: BEAM.w, h: BEAM.h, dmg: 9, base: 520, growth: 6, angle: 34, dir: b.dir }];
}
