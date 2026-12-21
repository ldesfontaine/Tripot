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
  | { key: string; label: string; type: "enum"; options: { value: string; label: string }[]; hint?: string };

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
}

export interface GameDefinition<Id extends string = string, Settings extends z.ZodType = z.ZodType> {
  meta: GameMeta<Id>;
  /** Schéma strict des paramètres de partie, avec valeurs par défaut. */
  settings: Settings;
  fields: SettingField[];
  /** Absent tant que le jeu n'est pas jouable (le salon lance alors l'écran d'attente). */
  engine?: GameEngine<any, any, any>;
}

/** Aide au typage : conserve l'id littéral du jeu. */
export function defineGame<const Id extends string, S extends z.ZodType>(def: GameDefinition<Id, S>): GameDefinition<Id, S> {
  return def;
}
