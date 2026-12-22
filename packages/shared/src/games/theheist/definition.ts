import { z } from "zod";
import { GAME_TITLES } from "../titles.js";
import { defineGame, type RealtimeEngine } from "../types.js";
import { warmMaps } from "./maps.js";
import { HeistHost } from "./net.js";
import { Phase, titlesOf, type HeistSettings, type RoundResult } from "./sim.js";

const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);

export const HeistSettingsSchema = z.strictObject({
  maxPlayers: int(1, 6, 6),
  // Le casino d'abord : le seul lieu fini pour l'essai.
  map: z.enum(["hasard", "rue", "casino", "metro"]).default("casino"),
  rounds: int(1, 6, 4),
  roundSec: int(60, 300, 180),
  robots: z.enum(["aucun", "peu", "plus"]).default("peu"),
});

export interface HeistView {
  round: number;
  rounds: number;
  /** Joueurs puis robots, par place. Rien ici ne dit où quelqu'un se cache. */
  players: { id: string; slot: number; name: string; color: number; team: number; bot: boolean; patrol: boolean; away: boolean; points: number }[];
  results: RoundResult[];
  ended: { titles: string[] } | null;
}

const realtime: RealtimeEngine<HeistHost> = {
  tickRate: 60,
  prepare: warmMaps,
  create: (players, settings, ctx) => new HeistHost(players, settings as HeistSettings, ctx.rng(2 ** 31)),
  input: (h, pid, data) => h.input(pid, data),
  step: (h) => ({ viewChanged: h.step() }),
  snapshotFor: (h, pid) => (h.fresh ? h.snapshotFor(pid) : null),
  view: (h): HeistView => {
    const w = h.world;
    return {
      round: w.round,
      rounds: w.settings.rounds,
      players: w.actors.map((a) => ({ id: a.id, slot: a.slot, name: a.name, color: a.color, team: a.team, bot: a.slot >= w.humans, patrol: a.patrol, away: a.away, points: a.points })),
      results: w.results,
      ended: w.phase === Phase.Over ? { titles: titlesOf(w.actors) } : null,
    };
  },
  forfeit: (h, pid) => h.forfeit(pid),
  isOver: (h) => h.world.phase === Phase.Over,
};

export const theHeistGame = defineGame({
  meta: { id: "theheist", name: GAME_TITLES.theheist, tagline: "Des voleurs dans le noir, des vigiles avec une lampe, une seule cible.", minPlayers: 1, kind: "realtime" },
  settings: HeistSettingsSchema,
  fields: [
    { key: "maxPlayers", label: "Joueurs max", type: "int", min: 1, max: 6, step: 1 },
    { key: "map", label: "Lieu", type: "enum", options: [{ value: "hasard", label: "Au hasard" }, { value: "rue", label: "Rue" }, { value: "casino", label: "Casino" }, { value: "metro", label: "Métro" }] },
    { key: "rounds", label: "Manches", type: "int", min: 1, max: 6, step: 1 },
    { key: "roundSec", label: "Durée d'une manche", type: "int", min: 60, max: 300, step: 30, unit: "s" },
    {
      key: "robots", label: "Gardes robots", type: "enum",
      options: [
        { value: "aucun", label: "Aucun", hint: "Rien que des joueurs. Seul, un adversaire robot quand même." },
        { value: "peu", label: "Peu", hint: "Une ronde lente à partir de cinq joueurs." },
        { value: "plus", label: "Plus", hint: "Une ronde de plus." },
      ],
    },
  ],
  realtime,
});
