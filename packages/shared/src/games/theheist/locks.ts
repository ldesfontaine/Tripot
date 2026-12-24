import { St, Team, TICK_RATE, eyeOf } from "./body.js";
import { Cls, classesOf } from "./classes.js";
import { RYTHME } from "./rythme.js";
import { Prize, type Actor, type World } from "./sim.js";

/*
 * Les serrures : celle d'une vitrine, celle d'une sortie. Une seule règle pour toutes. Trois voyants, qu'un voleur allume en forçant ; le dernier allumé,
 * elle s'ouvre. Mais un vigile qui reste à côté les allume aussi, avec son badge, l'un après l'autre et jamais tous : il voit la serrure céder devant lui,
 * et comprend qu'il ne faut pas rester. Il s'en va, elle se referme.
 *
 * Les vitrines vides suivent la même règle : un voyant allumé dit qu'un vigile est resté là, pas que l'objet y est.
 */

export const LEDS = 3;
export interface Lock {
  /** Ce que les voleurs en ont forcé, de 0 à 1. Le travail fait reste fait. */
  work: number;
  /** Présence des vigiles (ticks), tous ensemble : se relayer ne la remet pas à zéro. */
  near: number;
}
export const newLock = (): Lock => ({ work: 0, near: 0 });

/** Voyants dus au seul badge. */
const badged = (l: Lock): number => (RYTHME.badge ? Math.min(RYTHME.badge.max, Math.floor(l.near / (RYTHME.badge.voyant * TICK_RATE))) : 0);
/** Où en est cette serrure, de 0 à 1 : elle s'ouvre à 1. */
export const openness = (l: Lock): number => Math.min(1, l.work + badged(l) / LEDS);
export const ledsOf = (l: Lock): number => Math.floor(openness(l) * LEDS + 1e-6);

/** Forcer sans bruit : d'où on l'entend encore (m), et à quelle allure. Sinon, d'où l'on entend forcer, même d'un autre étage. */
export const HUSH = { heard: 7, pace: 0.85 } as const;
export const FORCED = 22;
/** Un pas de travail à `hands` paires de mains, pour chacune. Deux, pas plus : au-delà, on se gêne. Vrai quand la serrure s'ouvre. */
export function force(l: Lock, cls: number, hands: number, hush: boolean, eased = 1): boolean {
  const ticks = RYTHME.forcer * TICK_RATE * (cls === Cls.Technicien ? 7 / 9 : 1);
  l.work = Math.min(1, l.work + (eased * (hush ? HUSH.pace : 1) * Math.min(1, 2 / hands)) / ticks);
  return openness(l) >= 1 - 1e-6;
}

export interface Spot3 {
  x: number;
  y: number;
  z: number;
  dir: number;
}
/** Devant une serrure, à hauteur de regard, des deux côtés d'une vitrine : ce qu'il faut voir pour la voir. */
export const facesOf = (l: Spot3): { x: number; y: number; z: number }[] => [1, -1].map((k) => ({ x: l.x + Math.cos(l.dir) * 0.45 * k, y: l.y + Math.sin(l.dir) * 0.45 * k, z: l.z + 1.25 }));

/** La course du vigile le plus rapide (m/s). */
const PACE = Math.max(...classesOf(Team.Guard).map((c) => c.run));
/** Là où se tient qui la force, à hauteur de poitrine. */
const handsOf = (l: Spot3): { x: number; y: number; z: number }[] => [1, -1].map((k) => ({ x: l.x + Math.cos(l.dir) * 0.85 * k, y: l.y + Math.sin(l.dir) * 0.85 * k, z: l.z + 1.2 }));
/**
 * Ce vigile garde-t-il cette serrure ? Tout près, ou s'il a sous les yeux, assez près, la serrure ou les mains de qui la forcerait : se mettre un pas plus
 * loin, ou derrière un pilier d'où l'on voit venir, ne change rien.
 */
export function guards(w: World, g: Actor, l: Spot3): boolean {
  const b = g.body;
  if (!RYTHME.badge || g.team !== Team.Guard || g.gone || b.st === St.Down || Math.abs(b.z - l.z) > 1.8) return false;
  const d = Math.hypot(b.x - l.x, b.y - l.y);
  return d < 4 || (d <= RYTHME.badge.portee * PACE && [...facesOf(l), ...handsOf(l)].some((p) => w.space.sees(b.x, b.y, eyeOf(b), p.x, p.y, p.z)));
}

/** Les serrures en jeu : les vitrines qui n'ont pas été vidées, puis, dès le vol, les sorties qui ne sont pas ouvertes. */
export function locksOf(w: World): { lock: Lock; at: Spot3 }[] {
  return [...w.prizes.filter((p) => p.st === Prize.Home).map((p) => ({ lock: p as Lock, at: w.def.pool[p.at]! })), ...(w.fled ? w.bolts.map((lock, i) => ({ lock, at: w.def.exits[i]!, i })).filter(({ i }) => i !== w.exit) : [])];
}
/** Dix fois par seconde : ce que la présence des vigiles fait aux serrures. */
const EVERY = 6;
export function watchLocks(w: World): void {
  if (!RYTHME.badge || w.tick % EVERY) return;
  const { voyant, oubli, max } = RYTHME.badge;
  for (const { lock, at } of locksOf(w)) {
    const held = w.actors.some((g) => guards(w, g, at));
    lock.near = Math.max(0, Math.min(max * voyant * TICK_RATE, lock.near + (held ? EVERY : (-EVERY * voyant) / oubli)));
  }
}
