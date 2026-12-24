import type { z } from "zod";

/*
 * Contrat commun des jeux. Un jeu = un module isolé (dossier games/<id>/) qui exporte une
 * GameDefinition, enregistrée dans games/registry.ts. Le cœur (lobby, serveur, protocole)
 * ne connaît que cette interface.
 */

export interface GameMeta<Id extends string = string> {
  id: Id;
  name: string;
  tagline: string;
  minPlayers: number;
  kind: "board" | "realtime";
}

/** Description d'un paramètre pour l'UI du salon (les bornes réelles sont dans le schéma zod). */
export type SettingField =
  | { key: string; label: string; type: "int"; min: number; max: number; step: number; unit?: string; zeroLabel?: string; hint?: string }
  | { key: string; label: string; type: "bool"; hint?: string }
  | { key: string; label: string; type: "enum"; options: { value: string; label: string; hint?: string }[]; hint?: string };

export interface GamePlayer {
  id: string;
  name: string;
  color: number;
}

export interface GameCtx {
  /** Entier uniforme dans [0, n) — CSPRNG côté serveur. */
  rng: (n: number) => number;
  now: number;
}

export type ApplyResult<S, E> = { ok: true; state: S; events: E[] } | { ok: false; error: string };

/**
 * Moteur de règles d'un jeu tour par tour. Fonctions pures : jamais d'E/S, jamais de hasard
 * hors de ctx.rng, l'état reçu n'est jamais modifié (retourner un nouvel état).
 */
export interface GameEngine<S = unknown, M = unknown, E = unknown> {
  /** Schéma zod strict des coups (forme). La légalité est vérifiée par apply(). */
  moveSchema: z.ZodType<M>;
  create(players: GamePlayer[], settings: never, ctx: GameCtx): S;
  apply(state: S, playerId: string, move: M, ctx: GameCtx): ApplyResult<S, E>;
  /** Vue envoyée à un joueur (retirer ici toute information cachée). */
  view(state: S, playerId: string): unknown;
  /** Échéances (enchères, chronos). null = rien n'a changé. */
  tick?(state: S, ctx: GameCtx): { state: S; events: E[] } | null;
  /** Un joueur quitte la partie. */
  forfeit?(state: S, playerId: string, ctx: GameCtx): { state: S; events: E[] } | null;
  /** Décale les échéances après une pause de `ms` millisecondes. */
  shiftTime?(state: S, ms: number): S;
  /** Joueurs dont la partie attend une décision (pour le tour automatique des absents). */
  waitingFor?(state: S): string[];
  /** Coup prudent joué à la place d'un joueur absent. null = rien à faire. */
  autoPlay?(state: S, playerId: string, ctx: GameCtx): { state: S; events: E[] } | null;
  isOver(state: S): boolean;
  /** Met à niveau une partie sauvegardée par une version précédente. null = irrécupérable, retour au salon. */
  upgrade?(state: S): S | null;
}

/**
 * Moteur temps réel (pas fixe). L'état est mutable pour tenir 60 Hz sans copies ; il vit en
 * mémoire uniquement (un match interrompu par un redémarrage repart au salon).
 */
export interface RealtimeEngine<H = unknown> {
  tickRate: number;
  /** Calculs longs à faire au démarrage du serveur plutôt que pendant une partie. */
  prepare?(): void;
  create(players: GamePlayer[], settings: never, ctx: GameCtx): H;
  /** Paquet binaire d'un joueur. false = invalide (sanction côté serveur). */
  input(h: H, playerId: string, data: Uint8Array): boolean;
  /** Avance d'un tick. viewChanged = la vue JSON (scores, fin) doit être rediffusée. */
  step(h: H): { viewChanged: boolean };
  /** Paquet binaire à envoyer à ce joueur pour ce tick (null = rien). */
  snapshotFor(h: H, playerId: string): Uint8Array | null;
  view(h: H, playerId: string): unknown;
  forfeit?(h: H, playerId: string): void;
  /** Ce joueur porte un autre nom (son compte a été supprimé). */
  rename?(h: H, playerId: string, name: string): void;
  isOver(h: H): boolean;
}

interface GameBase<Id extends string, Settings extends z.ZodType> {
  meta: GameMeta<Id>;
  /** Schéma strict des paramètres de partie, avec valeurs par défaut. */
  settings: Settings;
  fields: SettingField[];
  /** Vérifie qu'on peut lancer avec ces paramètres et ce nombre de joueurs (message d'erreur sinon). */
  canStart?(settings: never, players: number): string | null;
}

/** Un jeu a exactement un moteur : tour par tour (`engine`) ou temps réel (`realtime`). */
export type GameDefinition<Id extends string = string, Settings extends z.ZodType = z.ZodType> = GameBase<Id, Settings> &
  ({ engine: GameEngine<any, any, any>; realtime?: undefined } | { realtime: RealtimeEngine<any>; engine?: undefined });

/** Aide au typage : conserve l'id littéral du jeu. */
export function defineGame<const Id extends string, S extends z.ZodType>(def: GameDefinition<Id, S>): GameDefinition<Id, S> {
  return def;
}
