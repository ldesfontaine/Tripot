import { z } from "zod";
import { defineGame, type RealtimeEngine } from "../types.js";
import { GAME_TITLES } from "../titles.js";
import { BrHost } from "./net.js";
import { ARENAS, ARENA_IDS, arenaOf, sealOf, type ArenaDef } from "./arenas.js";
import { HANDMADE } from "./drawing.js";
import { FAMILIES, FAMILY_IDS } from "./terrain.js";
import { TICK_RATE, type BrSettings } from "./sim.js";

const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);

export const TheStickSettingsSchema = z.strictObject({
  /** ffa : chacun pour soi (2 à 4) · duel : 1v1 · teams : 2v2 (sans tir ami). */
  mode: z.enum(["ffa", "duel", "teams"]).default("ffa"),
  maxPlayers: int(2, 4, 4),
  /** Manches à gagner. Une vie par manche et une autre arène à chaque fois : le match va vite. */
  rounds: int(1, 15, 5),
  lives: int(1, 9, 1),
  roundSec: int(30, 600, 60),
  items: z.boolean().default(true),
  /** Événements au hasard (vent, panne de lumière, pluie d'objets…). Un ancien réglage oui ou non reste compris. */
  events: z.preprocess((v) => (v === true ? "normal" : v === false ? "aucun" : v), z.enum(["aucun", "normal", "beaucoup"])).default("normal"),
  arena: z.enum(["hasard", ...FAMILY_IDS, ...ARENA_IDS] as [string, ...string[]]).default("hasard"),
});
export type TheStickSettings = z.infer<typeof TheStickSettingsSchema>;

export interface StickView {
  arena: string;
  /** Empreinte du terrain, et son plan : la page construit le sien, et prend celui-ci si les deux diffèrent. */
  seal: string;
  ground: ArenaDef;
  mode: TheStickSettings["mode"];
  roundSec: number;
  players: { id: string; slot: number; name: string; color: number; team: number }[];
  /** Manche en cours, manches gagnées par chacun, et combien il en faut. */
  round: number;
  wins: number[];
  goal: number;
  /** Gagnant de la manche qui vient de finir (-1 : on joue). */
  last: number;
  /** Comment le dernier est tombé : par qui (-1 : tout seul), avec quoi (voir HAZARD_SRC). */
  how: { by: number; src: number };
  ended: { winner: number; team: number; ranking: number[]; kos: number[]; lives: number[] } | null;
}

/** Les réglages de la salle, tels que le match les lit. */
export function matchOf(s: TheStickSettings): BrSettings {
  const terrains = s.arena === "hasard" ? "" : FAMILIES[s.arena] ? s.arena : undefined;
  return { mode: s.mode, lives: s.lives, roundSec: s.roundSec, items: s.items, events: s.events, rounds: s.rounds, arena: s.arena, ...(terrains === undefined ? {} : { terrains }) };
}

const realtime: RealtimeEngine<BrHost> = {
  tickRate: TICK_RATE,
  create: (players, settings, ctx) => new BrHost(players, matchOf(settings), ctx.rng(2 ** 31)),
  input: (h, pid, data) => h.input(pid, data),
  step: (h) => (h.step(), { viewChanged: h.turned }),
  snapshotFor: (h, pid) => (h.hasFreshSnapshot ? h.snapshotFor(pid) : null),
  view: (h): StickView => {
    const w = h.world;
    return {
      arena: w.arena,
      seal: sealOf(arenaOf(w)),
      ground: arenaOf(w),
      mode: w.settings.mode,
      roundSec: w.settings.roundSec,
      players: w.fighters.map((f) => ({ id: f.id, slot: f.slot, name: f.name, color: f.color, team: f.team })),
      round: h.round,
      wins: [...h.wins],
      goal: w.settings.rounds ?? 1,
      last: w.ended ? w.ended.winner : -1,
      how: h.how,
      ended: h.over && w.ended ? { ...w.ended, kos: w.fighters.map((f) => f.kos), lives: w.fighters.map((f) => f.lives) } : null,
    };
  },
  forfeit: (h, pid) => h.forfeit(pid),
  rename: (h, pid, name) => h.world.fighters.forEach((f) => f.id === pid && (f.name = name)),
  isOver: (h) => h.done,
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
    { key: "rounds", label: "Manches à gagner", type: "int", min: 1, max: 15, step: 1 },
    { key: "lives", label: "Vies par manche", type: "int", min: 1, max: 9, step: 1 },
    { key: "roundSec", label: "Durée d'une manche, au plus", type: "int", min: 30, max: 600, step: 30, unit: "s" },
    { key: "items", label: "Objets à ramasser", type: "bool", hint: "Épée, grappin, canon, poisson, enclume… quatorze en tout, chacun avec son défaut." },
    {
      key: "events",
      label: "Événements",
      type: "enum",
      options: [
        { value: "aucun", label: "Aucun" },
        { value: "normal", label: "Quelques-uns" },
        { value: "beaucoup", label: "Beaucoup" },
      ],
      hint: "Coup de vent, panne de lumière, pluie d'objets, tout au ralenti… Le décor prévient une seconde avant.",
    },
    {
      key: "arena",
      label: "Terrain",
      type: "enum",
      options: [{ value: "hasard", label: "Au hasard" }, ...[...Object.values(FAMILIES), ...HANDMADE.map((id) => ARENAS[id]!)].map((a) => ({ value: a.id, label: a.name, hint: a.hint }))],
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
