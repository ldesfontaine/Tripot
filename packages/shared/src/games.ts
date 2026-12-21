import { z } from "zod";
import { GAME_DEFS, GAME_IDS, getGame, type GameId, type GameSettings } from "./games/registry.js";
import type { GameMeta, SettingField } from "./games/types.js";

/* Façade du registre : catalogue, paramètres et validation, pour le cœur et l'UI du salon. */

export { GAME_IDS, getGame, type GameId, type GameSettings };
export type { GameMeta, SettingField };
export type AnySettings = GameSettings[GameId];

export const GameIdSchema = z.enum(GAME_IDS);

export const GAMES = Object.fromEntries(GAME_DEFS.map((d) => [d.meta.id, d.meta])) as Record<GameId, GameMeta<GameId>>;
export const SETTINGS_SCHEMAS = Object.fromEntries(GAME_DEFS.map((d) => [d.meta.id, d.settings])) as {
  [K in GameId]: Extract<(typeof GAME_DEFS)[number], { meta: { id: K } }>["settings"];
};
export const SETTINGS_FIELDS = Object.fromEntries(GAME_DEFS.map((d) => [d.meta.id, d.fields])) as Record<GameId, SettingField[]>;

/** Paramètres par défaut d'un jeu. */
export function defaultSettings<G extends GameId>(game: G): GameSettings[G] {
  return getGame(game).settings.parse({}) as GameSettings[G];
}

/** Valide des paramètres (fusionnés sur une base) pour un jeu donné. */
export function parseSettings<G extends GameId>(
  game: G,
  input: unknown,
  base?: GameSettings[G],
): { ok: true; value: GameSettings[G] } | { ok: false; error: string } {
  const merged = typeof input === "object" && input !== null ? { ...(base ?? {}), ...input } : input;
  const res = getGame(game).settings.safeParse(merged);
  if (!res.success) return { ok: false, error: res.error.issues[0]?.message ?? "paramètres invalides" };
  return { ok: true, value: res.data as GameSettings[G] };
}
