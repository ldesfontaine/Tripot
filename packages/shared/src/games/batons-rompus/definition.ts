import { z } from "zod";
import { defineGame } from "../types.js";

const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);

/** Jalon 0.3 : temps réel, moteur à venir (canal binaire). */
export const batonsRompusGame = defineGame({
  meta: {
    id: "batons-rompus",
    name: "Bâtons Rompus",
    tagline: "Bagarre de bonshommes bâtons. Aucune dignité.",
    minPlayers: 2,
    kind: "realtime",
  },
  settings: z.strictObject({
    maxPlayers: int(2, 6, 6),
    lives: int(1, 9, 3),
    roundSec: int(60, 600, 180),
    powerUps: z.boolean().default(true),
    arena: z.enum(["toits", "usine", "volcan"]).default("toits"),
  }),
  fields: [
    { key: "maxPlayers", label: "Joueurs max", type: "int", min: 2, max: 6, step: 1 },
    { key: "lives", label: "Vies", type: "int", min: 1, max: 9, step: 1 },
    { key: "roundSec", label: "Durée de manche", type: "int", min: 60, max: 600, step: 30, unit: "s" },
    { key: "powerUps", label: "Bonus aléatoires", type: "bool" },
    {
      key: "arena",
      label: "Arène",
      type: "enum",
      options: [
        { value: "toits", label: "Les Toits" },
        { value: "usine", label: "L'Usine" },
        { value: "volcan", label: "Le Volcan" },
      ],
    },
  ],
});
