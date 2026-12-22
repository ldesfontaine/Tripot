import { z } from "zod";
import { GAME_TITLES } from "../titles.js";
import { defineGame, type RealtimeEngine } from "../types.js";
import { MUES } from "./mues.js";
import { BernardsHost } from "./net.js";
import { Phase, titlesOf, type BernardsSettings, type Loot } from "./sim.js";

const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);

export const BernardsSettingsSchema = z.strictObject({
  maxPlayers: int(1, 6, 6),
  nights: int(2, 4, 3),
  nightSec: int(60, 420, 300),
  crowd: z.enum(["distraits", "normaux", "mefiants"]).default("normaux"),
});

export interface BernardsView {
  seed: number;
  night: number;
  nights: number;
  nightSec: number;
  players: { id: string; slot: number; name: string; color: number; away: boolean; mues: number[] }[];
  /** Tout ce qui a été rapporté, dans l'ordre : c'est ce qui s'entasse à la planque. */
  loot: Loot[];
  /** Entre deux nuits : mes trois améliorations, et qui a déjà choisi. */
  offers: number[];
  picks: number[];
  results: { gained: number; goal: number }[];
  ended: { total: number; titles: string[]; families: number[] } | null;
}

const realtime: RealtimeEngine<BernardsHost> = {
  tickRate: 60,
  create: (players, settings, ctx) => new BernardsHost(players, settings as BernardsSettings, ctx.rng(2 ** 31)),
  input: (h, pid, data) => h.input(pid, data),
  step: (h) => ({ viewChanged: h.step() }),
  snapshotFor: (h, pid) => (h.fresh ? h.snapshotFor(pid) : null),
  view: (h, pid): BernardsView => {
    const w = h.world;
    const me = w.crabs.findIndex((c) => c.id === pid);
    return {
      seed: w.seed,
      night: w.night,
      nights: w.settings.nights,
      nightSec: w.settings.nightSec,
      players: w.crabs.map((c) => ({ id: c.id, slot: c.slot, name: c.name, color: c.color, away: c.away, mues: MUES.map((_, k) => k).filter((k) => c.mues & (1 << k)) })),
      loot: w.loot,
      offers: w.phase === Phase.Moult && me >= 0 ? w.offers[me]! : [],
      picks: w.picks,
      results: w.results,
      ended: w.phase === Phase.Over ? { total: w.total, titles: titlesOf(w.crabs), families: w.crabs.map((c) => c.tally.families) } : null,
    };
  },
  forfeit: (h, pid) => h.forfeit(pid),
  isOver: (h) => h.world.phase === Phase.Over,
};

export const bernardsGame = defineGame({
  meta: {
    id: "bernards",
    name: GAME_TITLES.bernards,
    tagline: "Vole tout ce que tu peux porter. Ne te fais pas repérer.",
    minPlayers: 1,
    kind: "realtime",
  },
  settings: BernardsSettingsSchema,
  fields: [
    { key: "maxPlayers", label: "Joueurs max", type: "int", min: 1, max: 6, step: 1 },
    { key: "nights", label: "Nuits", type: "int", min: 2, max: 4, step: 1 },
    { key: "nightSec", label: "Durée d'une nuit", type: "int", min: 60, max: 420, step: 30, unit: "s" },
    {
      key: "crowd",
      label: "Vigilance",
      type: "enum",
      options: [
        { value: "distraits", label: "Faible" },
        { value: "normaux", label: "Normale" },
        { value: "mefiants", label: "Forte" },
      ],
    },
  ],
  realtime,
});
