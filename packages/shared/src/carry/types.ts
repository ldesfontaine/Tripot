import type { Snapshot } from "../net/wire.js";
import type { GameCtx, GameDefinition, GamePlayer } from "../games/types.js";

/*
 * Une partie portée par un ami. Son navigateur fait tourner le jeu à la place du serveur, qui garde la salle, les droits
 * et le chat, et qui seul dit qui porte. Ici : ce que chaque jeu fournit pour voyager, et comment on relit ce qui vient d'un
 * ami. Rien n'y est cru : tout est borné, au moindre écart c'est jeté. Plan : docs/etudes/ami-hote-plan.md.
 */

/** Une copie : faite pendant quel passage de main, après combien de pas de celui-ci, et la partie. La plus avancée l'emporte. */
export interface Copy {
  term: number;
  at: number;
  state: unknown;
}

/** Relit l'enveloppe d'une copie reçue ; l'état, lui, passe ensuite par `restore`. */
export function readCopy(v: unknown): Copy | null {
  const c = v as Partial<Copy> | null;
  return typeof c === "object" && c !== null && Number.isSafeInteger(c.term) && Number.isSafeInteger(c.at) && "state" in c ? { term: c.term!, at: c.at!, state: c.state } : null;
}
export const fresher = (a: Copy | null, b: Copy | null): Copy | null => (!a || (b && (b.term > a.term || (b.term === a.term && b.at > a.at))) ? b : a);

export interface Carriable<S = any> {
  def: GameDefinition;
  /** De quoi continuer la partie ailleurs, en JSON. */
  save(state: S): unknown;
  /** Reprend une copie : null au moindre écart. Pseudos, places et réglages viennent de la salle, jamais de la copie. */
  restore(copy: unknown, seats: readonly GamePlayer[], settings: unknown, ctx: GameCtx): S | null;
  /** La vue telle qu'elle part : sans ce que `view` refait à l'arrivée. C'est le premier message d'un canal neuf, et les gros y partent par à-coups. */
  slim?(view: unknown): unknown;
  /** La vue reçue d'un ami, refaite avec ce que la salle sait ; null : à jeter. */
  view(received: unknown, seats: readonly GamePlayer[], settings: unknown): unknown;
  /** Plateau : les événements reçus avec une vue, s'ils se tiennent ; null : à jeter. */
  events?(received: unknown, seats: readonly GamePlayer[]): unknown[] | null;
  /** Calculs longs qu'un remplaçant fait d'avance. */
  warm?(seats: number, settings: unknown): void;
  /** Temps réel : cet instantané reçu d'un ami tient-il debout ? */
  sane?(s: Snapshot, seats: number): boolean;
}
