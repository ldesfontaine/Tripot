import { z } from "zod";
import type { SettingField } from "../types.js";

const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);

/** Règles classiques par défaut ; les règles maison sont des options. */
export const CadastreSettingsSchema = z.strictObject({
  maxPlayers: int(2, 6, 6),
  startingCash: int(500, 10_000, 1500),
  laneSalary: int(0, 1000, 200),
  auctions: z.boolean().default(true),
  evenBuilding: z.boolean().default(true),
  // Règles maison.
  /** Taxes et amendes alimentent une cagnotte récupérée sur le Square des Pigeons. */
  squareJackpot: z.boolean().default(false),
  /** S'arrêter pile sur l'Hôtel de Ville double la prime. */
  exactStartBonus: z.boolean().default(false),
  /** Les loyers sont perçus même depuis la Fourrière (classique : oui). */
  jailRent: z.boolean().default(true),
  /** 0 = illimité. */
  maxRounds: int(0, 500, 0),
  /** 0 = illimité. */
  timeLimitMin: int(0, 600, 0),
  /** Tour joué automatiquement (prudemment) pour un joueur absent après ce délai. 0 = jamais. */
  afkSec: int(0, 600, 90),
});

export type CadastreSettings = z.infer<typeof CadastreSettingsSchema>;

export const CADASTRE_FIELDS: SettingField[] = [
  { key: "maxPlayers", label: "Joueurs max", type: "int", min: 2, max: 6, step: 1 },
  { key: "startingCash", label: "Argent de départ", type: "int", min: 500, max: 10_000, step: 100, unit: "¤" },
  { key: "laneSalary", label: "Prime au passage de l'Hôtel de Ville", type: "int", min: 0, max: 1000, step: 50, unit: "¤" },
  { key: "auctions", label: "Enchères si refus d'achat", type: "bool" },
  { key: "evenBuilding", label: "Construction équilibrée", type: "bool" },
  { key: "squareJackpot", label: "Maison : cagnotte du Square (taxes et amendes)", type: "bool" },
  { key: "exactStartBonus", label: "Maison : prime doublée si arrêt pile sur l'Hôtel de Ville", type: "bool" },
  { key: "jailRent", label: "Loyers perçus depuis la Fourrière", type: "bool" },
  { key: "maxRounds", label: "Limite de tours", type: "int", min: 0, max: 500, step: 5, zeroLabel: "illimitée" },
  { key: "timeLimitMin", label: "Limite de temps", type: "int", min: 0, max: 600, step: 15, unit: "min", zeroLabel: "aucune" },
  { key: "afkSec", label: "Tour automatique d'un absent après", type: "int", min: 0, max: 600, step: 15, unit: "s", zeroLabel: "jamais" },
];
