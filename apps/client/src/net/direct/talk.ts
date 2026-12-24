import type { GameId, GamePlayer } from "@tripot/shared";

/* Ce que la page et l'ouvrier du porteur se disent. */

export type ToWorker =
  /** Porter. `copies` : les copies connues, la plus avancée l'emporte ; `gone` : partis depuis le lancement. */
  | { t: "run"; term: number; game: GameId; seats: GamePlayer[]; settings: unknown; copies: { term: number; bytes: Uint8Array }[]; paused: boolean; gone: string[]; next: string; here: string[]; clock: number; known: Record<string, number> }
  /** Le canal d'un joueur ; moi, je passe par la page. */
  | { t: "open"; id: string; term: number; channel: RTCDataChannel }
  | { t: "me"; id: string; game: GameId; seats: number; settings: unknown }
  /** Mes gestes, ou mon coup, tels qu'un autre joueur les enverrait. */
  | { t: "mine"; data: Uint8Array | string }
  /** Qui est connecté, et l'écart entre l'heure du serveur et celle de la machine (ms) : plateaux seulement. */
  | { t: "here"; ids: string[]; clock: number }
  | { t: "pause"; on: boolean }
  | { t: "gone"; id: string }
  | { t: "next"; id: string }
  /** Ne plus porter. `to` : à qui va la dernière copie ("" : au serveur) ; absent : la partie est finie pour tous. */
  | { t: "stop"; to?: string };

export type FromWorker =
  | { t: "ready"; term: number }
  /** Aucune copie n'est lisible : je ne peux pas porter. */
  | { t: "unable"; term: number }
  | { t: "frame"; bytes: Uint8Array<ArrayBuffer> }
  /** Plateau : pour ma propre page, inutile de comprimer. */
  | { t: "news"; kind: number; text: string }
  | { t: "copy"; term: number; bytes: Uint8Array; final: boolean; over: boolean }
  /** Relevé, toutes les deux secondes : part d'un cœur, octets envoyés par seconde, pas joués. */
  | { t: "load"; busy: number; up: number; ticks: number };
