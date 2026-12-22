import { defineGame, type GameEngine } from "../types.js";
import { GAME_TITLES } from "../titles.js";
import { applyMove, autoPlay, createGame, forfeit, shiftTime, tick, toView, waitingFor, type MEvent, type MState } from "./engine.js";
import { MonoFlopMoveSchema, type MonoFlopMove } from "./moves.js";
import { MONOFLOP_FIELDS, MonoFlopSettingsSchema } from "./settings.js";

const engine: GameEngine<MState, MonoFlopMove, MEvent> = {
  moveSchema: MonoFlopMoveSchema,
  create: (players, settings, ctx) => createGame(players, settings, ctx),
  apply: applyMove,
  view: (s) => toView(s),
  tick,
  forfeit,
  shiftTime,
  waitingFor,
  autoPlay,
  isOver: (s) => s.ended !== null,
  // L'ancien plateau (avant 0.6) n'a pas d'équivalent : sa partie ne peut pas reprendre.
  upgrade: (s) => (s.v === 2 ? s : null),
};

export const monoflopGame = defineGame({
  meta: {
    id: "monoflop",
    name: GAME_TITLES.monoflop,
    tagline: "Le tour du Caillou, terrain par terrain. Tes potes paient le loyer.",
    minPlayers: 2,
    kind: "board",
  },
  settings: MonoFlopSettingsSchema,
  fields: MONOFLOP_FIELDS,
  engine,
});
