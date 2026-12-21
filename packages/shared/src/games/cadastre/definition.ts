import { defineGame, type GameEngine } from "../types.js";
import { applyMove, autoPlay, createGame, forfeit, tick, toView, waitingFor, type CEvent, type CState } from "./engine.js";
import { CadastreMoveSchema, type CadastreMove } from "./moves.js";
import { CADASTRE_FIELDS, CadastreSettingsSchema } from "./settings.js";

const engine: GameEngine<CState, CadastreMove, CEvent> = {
  moveSchema: CadastreMoveSchema,
  create: (players, settings, ctx) => createGame(players, settings, ctx),
  apply: applyMove,
  view: (s) => toView(s),
  tick,
  forfeit,
  shiftTime: (s, ms) => {
    const next = structuredClone(s);
    next.startedAt += ms;
    if (next.stage.k === "auction") next.stage.deadline += ms;
    return next;
  },
  waitingFor,
  autoPlay,
  isOver: (s) => s.ended !== null,
};

export const cadastreGame = defineGame({
  meta: {
    id: "cadastre",
    name: "Cadastre",
    tagline: "Achète la ville rue par rue, ruine tes potes.",
    minPlayers: 2,
    kind: "board",
  },
  settings: CadastreSettingsSchema,
  fields: CADASTRE_FIELDS,
  engine,
});
