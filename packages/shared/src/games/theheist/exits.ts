import { TICK_RATE, type Task } from "./body.js";
import { newLock, type Lock } from "./locks.js";
import type { MapDef } from "./maps.js";
import { RYTHME } from "./rythme.js";
import type { World } from "./sim.js";

/*
 * Les sorties : trois par lieu, connues de tous, fermées. Le premier vol lance une minute ; au bout, elles se forcent, et les voleurs ouvrent celle qu'ils
 * veulent. Une seule est ouverte à la fois : en ouvrir une autre referme la première. Tout le monde apprend laquelle à l'instant où elle s'ouvre.
 *
 * Avant, personne ne peut la deviner dans un message : elle n'est pas encore choisie. Le reste du jeu ne passe que par ces fonctions.
 */

/** L'état des sorties d'une manche, gardé avec le monde. */
export interface Exits {
  /** Pas du premier vol de la manche, 0 s'il n'a pas eu lieu. */
  fled: number;
  /** Tick à partir duquel elles se forcent. */
  openAt: number;
  /** Celle qui est ouverte, -1 si aucune. */
  exit: number;
  /** Leurs serrures. */
  bolts: Lock[];
}
/** Autant de sorties dans chaque lieu, en petite comme en grande zone. */
export const EXITS = 3;
export const noExit = (): Exits => ({ fled: 0, openAt: 0, exit: -1, bolts: Array.from({ length: EXITS }, newLock) });

/** Un objet vient d'être volé : la minute commence, une seule fois par manche. */
export function theft(w: World): void {
  if (w.fled) return;
  w.fled = w.tick;
  w.openAt = w.tick + RYTHME.disparaitre * TICK_RATE;
}
/** Se forcent-elles en ce moment ? */
export const yields = (w: Exits & { tick: number }): boolean => w.fled > 0 && w.tick >= w.openAt;
/** Cette sortie s'ouvre ; celle qui l'était se referme, serrure neuve. */
export function openExit(w: World, i: number): void {
  if (w.exit >= 0 && w.exit !== i) w.bolts[w.exit] = newLock();
  w.exit = i;
  w.dirty = true;
}
/** Par où l'on passe en ce moment. */
export const exitsOf = (w: World): number[] => (w.exit < 0 ? [] : [w.exit]);
/** Secondes avant qu'elles se forcent ; 0 tant que rien n'est volé, et ensuite. */
export const shutFor = (w: World): number => (w.fled ? Math.max(0, Math.ceil((w.openAt - w.tick) / TICK_RATE)) : 0);
/** Le temps qu'il faut au moins laisser aux voleurs après un vol (ticks) : la minute, puis de quoi forcer et sortir. */
export const getaway = (w: World): number => 50 * TICK_RATE + Math.max(0, w.openAt - w.tick);

/** Ce que chaque camp peut faire de ses mains devant une sortie. La même règle chez les joueurs. */
export const exitTasks = (def: MapDef, exit: number, open: boolean, thief: boolean): Task[] => def.exits.map((e, i) => ({ x: e.x, y: e.y, z: e.z, dir: e.dir, two: true, exit: i, full: thief && open && i !== exit }));

/** Tout ce que les joueurs en savent, en un nombre : celle qui est ouverte, si le vol a eu lieu, les secondes qui restent. */
export const exitCode = (w: World): number => w.exit + 1 + (w.fled ? 4 : 0) + shutFor(w) * 8;
export const readExits = (code: number): { exit: number; fled: boolean; shut: number } => ({ exit: (code & 3) - 1, fled: (code & 4) !== 0, shut: code >> 3 });
/** Le plus grand code possible, pour relire ce qu'envoie un ami qui porte la partie. */
export const EXIT_MAX = EXITS + 4 + 8 * RYTHME.disparaitre;
