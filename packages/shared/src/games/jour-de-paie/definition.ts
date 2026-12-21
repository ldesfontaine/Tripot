import { z } from "zod";
import { defineGame } from "../types.js";

const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);

/** Jalon 0.4 : pas encore de moteur, le salon affiche l'écran d'attente. */
export const jourDePaieGame = defineGame({
  meta: {
    id: "jour-de-paie",
    name: "Jour de paie",
    tagline: "Trente jours de factures, de paris et de coups de chance.",
    minPlayers: 2,
    kind: "board",
  },
  settings: z.strictObject({
    maxPlayers: int(2, 6, 6),
    months: int(1, 12, 3),
    startingCash: int(0, 20_000, 3000),
    payday: int(500, 10_000, 3500),
    lottery: z.boolean().default(true),
    bets: z.boolean().default(true),
  }),
  fields: [
    { key: "maxPlayers", label: "Joueurs max", type: "int", min: 2, max: 6, step: 1 },
    { key: "months", label: "Nombre de mois", type: "int", min: 1, max: 12, step: 1 },
    { key: "startingCash", label: "Argent de départ", type: "int", min: 0, max: 20_000, step: 500, unit: "¤" },
    { key: "payday", label: "Paie de fin de mois", type: "int", min: 500, max: 10_000, step: 250, unit: "¤" },
    { key: "lottery", label: "Tirage du dimanche", type: "bool" },
    { key: "bets", label: "Paris entre joueurs", type: "bool" },
  ],
});
