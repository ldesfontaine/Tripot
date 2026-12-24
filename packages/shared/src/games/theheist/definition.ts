import { z } from "zod";
import { GAME_TITLES } from "../titles.js";
import { defineGame, type RealtimeEngine } from "../types.js";
import { warmMaps } from "./maps.js";
import { HeistHost } from "./net.js";
import { RYTHME } from "./rythme.js";
import { Phase, titlesOf, type HeistSettings, type RoundResult } from "./sim.js";

const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);

/** Durée d'une manche (s), au plus court et au plus long. Sous quatre minutes, attendre ne sert plus à rien. */
const ROUND_MIN = Math.min(240, RYTHME.duree);
export const ROUND_MAX = Math.max(900, RYTHME.duree);

const Settings = z.strictObject({
  maxPlayers: int(2, 6, 6),
  // Le casino d'abord : le seul lieu fini pour l'essai.
  map: z.enum(["hasard", "rue", "casino", "metro"]).default("casino"),
  rounds: int(1, 6, 4),
  roundSec: int(ROUND_MIN, ROUND_MAX, RYTHME.duree),
});
/** Une salle enregistrée du temps des deux règles d'objets, ou des robots, garde ses autres réglages : ces choix-là n'existent plus, et l'on joue à deux au moins. */
export const HeistSettingsSchema = z.preprocess((v) => {
  if (typeof v !== "object" || v === null) return v;
  const { objets: _o, robots: _r, ...rest } = v as Record<string, unknown>;
  // Du temps des manches de trois minutes : celle-là prend la durée d'aujourd'hui.
  if (typeof rest.roundSec === "number" && rest.roundSec < ROUND_MIN) delete rest.roundSec;
  return rest.maxPlayers === 1 ? { ...rest, maxPlayers: 2 } : rest;
}, Settings);

export interface HeistView {
  round: number;
  rounds: number;
  /** Les joueurs, par place. Rien ici ne dit où quelqu'un se cache. */
  players: { id: string; slot: number; name: string; color: number; team: number; away: boolean; points: number }[];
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
      players: w.actors.map((a) => ({ id: a.id, slot: a.slot, name: a.name, color: a.color, team: a.team, away: a.away, points: a.points })),
      results: w.results,
      ended: w.phase === Phase.Over ? { titles: titlesOf(w.actors) } : null,
    };
  },
  forfeit: (h, pid) => h.forfeit(pid),
  rename: (h, pid, name) => h.world.actors.forEach((a) => a.id === pid && (a.name = name)),
  isOver: (h) => h.over,
};

export const theHeistGame = defineGame({
  meta: { id: "theheist", name: GAME_TITLES.theheist, tagline: "Des voleurs dans le noir, des vigiles avec une lampe.", minPlayers: 2, kind: "realtime" },
  settings: HeistSettingsSchema,
  fields: [
    { key: "maxPlayers", label: "Joueurs max", type: "int", min: 2, max: 6, step: 1 },
    { key: "map", label: "Lieu", type: "enum", options: [{ value: "hasard", label: "Au hasard" }, { value: "rue", label: "Rue" }, { value: "casino", label: "Casino" }, { value: "metro", label: "Métro" }] },
    { key: "rounds", label: "Manches", type: "int", min: 1, max: 6, step: 1 },
    { key: "roundSec", label: "Durée d'une manche", type: "int", min: ROUND_MIN, max: ROUND_MAX, step: 60, unit: "s" },
  ],
  realtime,
});
