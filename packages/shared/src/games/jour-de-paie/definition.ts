import { defineGame, type GameEngine } from "../types.js";
import { GAME_TITLES } from "../titles.js";
import { applyMove, autoPlay, createGame, forfeit, shiftTime, tick, toView, upgradeState, waitingFor, type JEvent, type JState } from "./engine.js";
import { JourDePaieMoveSchema, type JourDePaieMove } from "./moves.js";
import { JOUR_DE_PAIE_FIELDS, JourDePaieSettingsSchema } from "./settings.js";

const engine: GameEngine<JState, JourDePaieMove, JEvent> = {
  moveSchema: JourDePaieMoveSchema,
  create: (players, settings, ctx) => createGame(players, settings, ctx),
  apply: applyMove,
  view: (s, pid) => toView(s, pid),
  forfeit,
  tick,
  shiftTime,
  waitingFor,
  autoPlay,
  isOver: (s) => s.ended !== null,
  upgrade: upgradeState,
};

/** Le plateau-calendrier, sur plusieurs mois. */
export const jourDePaieGame = defineGame({
  meta: {
    id: "jour-de-paie",
    name: GAME_TITLES["jour-de-paie"],
    tagline: "Trente et un jours de factures, de ventes et de coups de chance.",
    minPlayers: 2,
    kind: "board",
  },
  settings: JourDePaieSettingsSchema,
  fields: JOUR_DE_PAIE_FIELDS,
  engine,
});
