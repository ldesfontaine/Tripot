import { z } from "zod";
import type { SettingField } from "../types.js";

const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);

/**
 * Référence : le jeu tel que codé dans le projet d'origine de Lucas (plateau du Caillou, achat
 * avec maisons, construction en s'arrêtant sur son terrain, pas de loyer doublé ni de
 * construction équilibrée). Les règles classiques comblent ce que ce projet ne codait pas
 * (enchères, hypothèques, échanges, prison, doubles) et restent disponibles en option.
 */
export const MonoFlopSettingsSchema = z.strictObject({
  /** Plateau : Bourg-les-Bizarres (défaut) ou Le Caillou (Nouvelle-Calédonie). */
  board: z.enum(["caillou", "bizarres"]).default("caillou"),
  maxPlayers: int(2, 6, 6),
  startingCash: int(500, 20_000, 1500),
  laneSalary: int(0, 1000, 200),
  auctions: z.boolean().default(true),
  evenBuilding: z.boolean().default(false),
  /** Classique : loyer nu doublé quand on possède tout le quartier (absent du projet d'origine). */
  groupDoubleRent: z.boolean().default(false),
  /** Classique : construire n'importe quand sur un quartier complet. */
  groupBuilding: z.boolean().default(false),
  // Règles maison.
  /** Taxes et amendes alimentent une cagnotte récupérée sur le Square des Pigeons. */
  squareJackpot: z.boolean().default(false),
  /** S'arrêter pile sur l'Hôtel de Ville double la prime. */
  exactStartBonus: z.boolean().default(false),
  /** Les loyers sont perçus même depuis la Fourrière (classique : oui). */
  jailRent: z.boolean().default(true),
  /** Règle du projet d'origine : acheter un terrain avec 1 ou 2 maisons d'un coup. */
  buyWithHouses: z.boolean().default(true),
  /** Règle du projet d'origine : construire sur son terrain en s'y arrêtant, sans avoir tout le quartier. */
  buildOnLanding: z.boolean().default(true),
  /** Joueur qui quitte une partie en cours : tour automatique (défaut) ou faillite immédiate. */
  leaveMode: z.enum(["auto", "bankrupt"]).default("auto"),
  /** 0 = illimité. */
  maxRounds: int(0, 500, 0),
  /** 0 = illimité. */
  timeLimitMin: int(0, 600, 0),
  /** Tour joué automatiquement (prudemment) pour un joueur absent après ce délai. 0 = jamais. */
  afkSec: int(0, 600, 90),
});

export type MonoFlopSettings = z.infer<typeof MonoFlopSettingsSchema>;

export const MONOFLOP_FIELDS: SettingField[] = [
  {
    key: "board",
    label: "Plateau",
    type: "enum",
    options: [
      { value: "caillou", label: "Le Caillou" },
      { value: "bizarres", label: "Bourg-les-Bizarres" },
    ],
    hint: "Le Caillou : le plateau calédonien de votre ancien projet. Bourg-les-Bizarres : ville absurde, structure classique avec deux usines.",
  },
  { key: "maxPlayers", label: "Joueurs max", type: "int", min: 2, max: 6, step: 1 },
  { key: "startingCash", label: "Argent de départ", type: "int", min: 500, max: 20_000, step: 100 },
  { key: "laneSalary", label: "Prime au passage du départ", type: "int", min: 0, max: 1000, step: 50 },
  { key: "auctions", label: "Enchères si refus d'achat", type: "bool" },
  { key: "groupBuilding", label: "Classique : construire sur un quartier complet", type: "bool" },
  { key: "groupDoubleRent", label: "Classique : loyer doublé sur quartier complet", type: "bool" },
  { key: "evenBuilding", label: "Classique : construction équilibrée", type: "bool" },
  { key: "squareJackpot", label: "Maison : cagnotte au parc (taxes et amendes)", type: "bool" },
  { key: "exactStartBonus", label: "Maison : prime doublée si arrêt pile sur le départ", type: "bool" },
  { key: "jailRent", label: "Loyers perçus depuis la prison", type: "bool" },
  { key: "buyWithHouses", label: "Acheter avec 1 ou 2 maisons d'un coup", type: "bool", hint: "Règle de votre ancien projet : à l'achat, on peut poser directement des maisons." },
  { key: "buildOnLanding", label: "Construire en s'arrêtant sur son terrain", type: "bool", hint: "Règle de votre ancien projet : on améliore la case sur laquelle on s'arrête, sans quartier complet." },
  {
    key: "leaveMode",
    label: "Si un joueur quitte la partie",
    type: "enum",
    options: [
      { value: "auto", label: "Tour auto" },
      { value: "bankrupt", label: "Faillite" },
    ],
    hint: "Tour auto : la partie joue prudemment pour lui. Faillite : ses biens retournent à la banque.",
  },
  { key: "maxRounds", label: "Limite de tours", type: "int", min: 0, max: 500, step: 5, zeroLabel: "illimitée" },
  { key: "timeLimitMin", label: "Limite de temps", type: "int", min: 0, max: 600, step: 15, unit: "min", zeroLabel: "aucune" },
  { key: "afkSec", label: "Tour automatique d'un absent après", type: "int", min: 0, max: 600, step: 15, unit: "s", zeroLabel: "jamais" },
];
