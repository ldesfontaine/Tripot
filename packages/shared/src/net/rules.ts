import type { NetEvent, InputCodec, Snapshot } from "./wire.js";
import type { Rows } from "./rows.js";

export interface Vec {
  x: number;
  y: number;
  z: number;
}
/** Un joueur ou un objet, tel qu'un instantané le montre. Vitesse par tick. `warp` change quand il a le droit de sauter. */
export interface Mover extends Vec {
  id: number;
  vx: number;
  vy: number;
  vz: number;
  warp: number;
}

/** Ce qu'il faut pour juger un geste. Tout est déjà borné par le module. */
export interface Moment<T> {
  /** Numéro de la commande chez ce joueur. */
  seq: number;
  /** Retard du geste, en ticks : pour un décor mobile. */
  late: number;
  /** Tick que montrait son écran : pour un jeu qui garde son propre historique. */
  view: number;
  /** La trace d'un autre joueur à ce tick ; null s'il n'y était pas. */
  seen(other: number): T | null;
}

/** Un pas prédit. */
export interface Step {
  seq: number;
  /** Tick que montre l'écran pour les autres : ce que le serveur ira relire pour juger ce geste. */
  view: number;
  /** Le pas est neuf, pas rejoué : c'est le moment des sons et des gestes. */
  live: boolean;
}

/**
 * Ce que chaque jeu fournit. W : le monde du serveur ; Me : mon personnage ; In : les commandes d'un tick ;
 * T : la trace d'un personnage, ce qu'il faut pour juger plus tard un coup porté sur lui (place, posture).
 */
export interface NetRules<W, Me extends Vec, In, T = Vec> {
  /** Un instantané tous les `every` ticks ; course normale, en unités par tick. */
  every: number;
  pace: number;
  /**
   * Le jeu refuse lui-même un coup sur qui est à l'abri. Un geste en retard se juge alors sur ce que le joueur voyait en le
   * faisant ; sinon, sur son retard habituel : un pic n'ouvre aucun droit de plus.
   */
  shelters?: boolean;
  /** Au-delà de cet écart, un autre joueur disparaît et reparaît à sa place au lieu d'y glisser. Une seconde de course par défaut. */
  glide?: number;
  /** Entre deux instantanés, au-delà de cette distance et de sa vitesse, un bond est voulu (porte, échange) même si `warp` ne change pas. */
  leap?: number;
  /**
   * On se bat à vue, il n'y a pas d'abri à gagner : un retard se rattrape plus vite et plus souvent (BRAWL). À ne pas mettre
   * dans un jeu où l'on traverse à découvert : couper juste avant de courir y rendrait presque intouchable.
   */
  brawl?: boolean;
  input: InputCodec<In> & {
    /** Ce qu'il fait quand on n'a plus de nouvelles : lâcher ses touches. null : il n'a encore rien envoyé. */
    rest(last: In | null): In;
    /** La même commande sans ce qui touche les autres (coup, tir, vol) : ce qui reste d'un geste trop vieux. */
    harmless(i: In): In;
    /** Une commande va être jetée : la suivante, avec l'appui unique qu'on ne refera pas (choisir son personnage). Sans danger pour les autres. */
    carry?(lost: In, next: In): In;
    /** Ce geste ne déplace personne : l'écarter ne ramène personne en arrière. */
    still?(input: In): boolean;
  };
  /** Serveur : un pas de ce joueur. */
  play(w: W, slot: number, i: In, when: Moment<T>): void;
  /** Serveur : le reste du monde avance d'un tick. */
  advance(w: W): void;
  /** Serveur : ce qu'il faudra savoir de lui, à ce tick, pour juger un coup ; null : absent. */
  trace?(w: W, slot: number): T | null;
  /** Ce que CE joueur a le droit de savoir, en entiers ; -1 : un observateur. Le module envoie les différences. */
  rows(w: W, slot: number): Rows;
  /** Ce qu'il doit voir ou entendre de ce tick ; appelée une fois par tick, et pour l'observateur (-1). */
  events?(w: W, slot: number): NetEvent[];
  /**
   * Client : lire une table, et rejouer un pas avec le même code que `play`. Tout l'état que lit `predict` doit y être. `i` est le même objet à chaque relecture :
   * un jeu peut y noter ce qui ne se décide qu'une fois.
   */
  me(rows: Rows, slot: number): Me;
  predict(me: Me, i: In, rows: Rows, step: Step): void;
  /** Client : une vérité plus récente est arrivée ; `done` : dernière commande que le serveur a jouée. Suivent les pas à refaire, puis `replayed`. */
  replay?(rows: Rows, tick: number, done: number): void;
  replayed?(): void;
  /** Ce qui bouge ; l'`id` d'un joueur est sa place. */
  movers(rows: Rows): Mover[];
  /** Client : la partie est portée par un ami, et non par le serveur ; cet instantané tient-il debout ? Voir carry/. */
  sane?(s: Snapshot, now: number): boolean;
}
