import type { z } from "zod";
import { bernardsGame } from "./bernards/definition.js";
import { theStickGame } from "./thestick/definition.js";
import { jourDePaieGame } from "./jour-de-paie/definition.js";
import { monoflopGame } from "./monoflop/definition.js";

/**
 * Registre des jeux. Ajouter un jeu = créer games/<id>/definition.ts et l'ajouter ici.
 * Rien d'autre à toucher côté serveur (voir docs/ADDING_A_GAME.md).
 */
export const GAME_DEFS = [monoflopGame, jourDePaieGame, theStickGame, bernardsGame] as const;

export type GameDef = (typeof GAME_DEFS)[number];
export type GameId = GameDef["meta"]["id"];
export const GAME_IDS = GAME_DEFS.map((d) => d.meta.id) as [GameId, ...GameId[]];

export type GameSettings = { [D in GameDef as D["meta"]["id"]]: z.infer<D["settings"]> };

export function getGame(id: GameId): GameDef {
  return GAME_DEFS.find((d) => d.meta.id === id)!;
}
