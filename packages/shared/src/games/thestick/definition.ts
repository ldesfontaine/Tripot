import { z } from "zod";
import { defineGame, type RealtimeEngine } from "../types.js";
import { GAME_TITLES } from "../titles.js";
import { BrHost } from "./net.js";
import { ARENAS, ARENA_IDS } from "./arenas.js";
import { TICK_RATE } from "./sim.js";

const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);

export const TheStickSettingsSchema = z.strictObject({
  /** ffa : chacun pour soi (2 à 4) · duel : 1v1 · teams : 2v2 (sans tir ami). */
  mode: z.enum(["ffa", "duel", "teams"]).default("ffa"),
  maxPlayers: int(2, 4, 4),
  lives: int(1, 9, 3),
  roundSec: int(60, 600, 180),
  items: z.boolean().default(true),
  /** Événements propres à chaque arène (vent, engrenage, éléphant…). */
  events: z.boolean().default(true),
  arena: z.enum(["hasard", ...(ARENA_IDS as [string, ...string[]])]).default("hasard"),
});
export type TheStickSettings = z.infer<typeof TheStickSettingsSchema>;

export interface StickView {
  arena: string;
  mode: TheStickSettings["mode"];
  roundSec: number;
  players: { id: string; slot: number; name: string; color: number; team: number }[];
  ended: { winner: number; team: number; ranking: number[]; kos: number[]; lives: number[] } | null;
}

const realtime: RealtimeEngine<BrHost> = {
  tickRate: TICK_RATE,
  create: (players, settings, ctx) => {
    const s = settings as TheStickSettings;
    const arena = s.arena === "hasard" ? ARENA_IDS[ctx.rng(ARENA_IDS.length)]! : s.arena;
    return new BrHost(players, { mode: s.mode, lives: s.lives, roundSec: s.roundSec, items: s.items, events: s.events, arena }, ctx.rng(2 ** 31));
  },
  input: (h, pid, data) => h.input(pid, data),
  step: (h) => ({ viewChanged: h.step().some((e) => e.e === "end") }),
  snapshotFor: (h, pid) => (h.hasFreshSnapshot ? h.snapshotFor(pid) : null),
  view: (h): StickView => {
    const w = h.world;
    return {
      arena: w.arena,
      mode: w.settings.mode,
      roundSec: w.settings.roundSec,
      players: w.fighters.map((f) => ({ id: f.id, slot: f.slot, name: f.name, color: f.color, team: f.team })),
      ended: w.ended ? { ...w.ended, kos: w.fighters.map((f) => f.kos), lives: w.fighters.map((f) => f.lives) } : null,
    };
  },
  forfeit: (h, pid) => h.forfeit(pid),
  isOver: (h) => h.world.ended !== null,
};

/** Jalon 0.4 : brawler 2D de profil, stickmen, objets à la con, netcode tolérant à la latence. */
export const theStickGame = defineGame({
  meta: {
    id: "thestick",
    name: GAME_TITLES.thestick,
    tagline: "Baston de stickmen. Aucune dignité, beaucoup de bananes.",
    minPlayers: 2,
    kind: "realtime",
  },
  settings: TheStickSettingsSchema,
  fields: [
    {
      key: "mode",
      label: "Mode",
      type: "enum",
      options: [
        { value: "ffa", label: "Chacun pour soi" },
        { value: "duel", label: "1 contre 1" },
        { value: "teams", label: "2 contre 2" },
      ],
      hint: "2 contre 2 : équipes par ordre d'arrivée (1 et 3 contre 2 et 4), pas de coups entre coéquipiers.",
    },
    { key: "maxPlayers", label: "Joueurs max", type: "int", min: 2, max: 4, step: 1 },
    { key: "lives", label: "Vies", type: "int", min: 1, max: 9, step: 1 },
    { key: "roundSec", label: "Durée de manche", type: "int", min: 60, max: 600, step: 30, unit: "s" },
    { key: "items", label: "Objets à ramasser", type: "bool", hint: "Épée, banane, parapluie, enclume… treize en tout, chacun avec son défaut." },
    { key: "events", label: "Événements de l'arène", type: "bool", hint: "Annoncés une seconde et demie avant, courts, et toujours évitables." },
    {
      key: "arena",
      label: "Arène",
      type: "enum",
      options: [{ value: "hasard", label: "Au hasard" }, ...Object.values(ARENAS).map((a) => ({ value: a.id, label: a.name, hint: a.hint }))],
    },
  ],
  realtime,
  canStart: (settings, players) => {
    const s = settings as TheStickSettings;
    if (s.mode === "duel" && players !== 2) return "Le mode 1 contre 1 se joue à 2 exactement.";
    if (s.mode === "teams" && players !== 4) return "Le mode 2 contre 2 se joue à 4 exactement.";
    return null;
  },
});
