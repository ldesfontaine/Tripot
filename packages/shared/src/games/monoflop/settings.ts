import { z } from "zod";
import type { SettingField } from "../types.js";

const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);

export const MonoFlopSettingsSchema = z.strictObject({
  maxPlayers: int(2, 6, 6),
  startingCash: int(2000, 50_000, 15_000),
  /** Prime à chaque retour à Tontouta. */
  lapBonus: int(0, 5000, 1500),
  auctions: z.boolean().default(true),
  /** Acheter un terrain avec une case ou une maison déjà bâtie (projet d'origine). */
  buyBuilt: z.boolean().default(true),
  /** Construire en s'arrêtant sur son terrain, même sans la région complète (projet d'origine). */
  buildOnLanding: z.boolean().default(true),
  /** Région complète : loyers +50 % et construction depuis n'importe où. */
  regionBonus: z.boolean().default(true),
  /** Taxes et amendes (et rien d'autre) remplissent la cagnotte de la Place des Cocotiers. */
  jackpot: z.boolean().default(true),
  /** Joueur qui quitte une partie en cours : tour automatique (défaut) ou faillite immédiate. */
  leaveMode: z.enum(["auto", "bankrupt"]).default("auto"),
  /** 0 = illimité : la partie peut alors durer toute la nuit. */
  maxRounds: int(0, 500, 30),
  timeLimitMin: int(0, 600, 0),
  /** Tour joué automatiquement (prudemment) pour un joueur absent après ce délai. 0 = jamais. */
  afkSec: int(0, 600, 90),
  /** Même chose pour un joueur connecté mais inactif (prévenu 30 s avant). 0 = jamais. */
  idleSec: int(0, 1800, 180),
});

export type MonoFlopSettings = z.infer<typeof MonoFlopSettingsSchema>;

export const MONOFLOP_FIELDS: SettingField[] = [
  { key: "maxPlayers", label: "Joueurs max", type: "int", min: 2, max: 6, step: 1 },
  { key: "startingCash", label: "Argent de départ", type: "int", min: 2000, max: 50_000, step: 1000, unit: "F" },
  { key: "lapBonus", label: "Prime de retour à Tontouta", type: "int", min: 0, max: 5000, step: 250, unit: "F" },
  { key: "auctions", label: "Enchères si personne n'achète", type: "bool", hint: "Sans enchères, un terrain refusé reste libre et peut bloquer une région." },
  { key: "buyBuilt", label: "Acheter un terrain déjà bâti", type: "bool", hint: "À l'achat, on peut payer d'un coup la case ou la maison." },
  { key: "buildOnLanding", label: "Construire en s'arrêtant chez soi", type: "bool", hint: "On améliore le terrain où l'on s'arrête, sans avoir toute la région." },
  { key: "regionBonus", label: "Région complète : loyers +50 %", type: "bool", hint: "Et l'on peut y construire à tout moment, depuis n'importe où." },
  { key: "jackpot", label: "Cagnotte de la Place des Cocotiers", type: "bool", hint: "Taxes et amendes s'y accumulent ; qui s'y arrête rafle tout." },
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
  { key: "maxRounds", label: "Limite de tours", type: "int", min: 0, max: 500, step: 5, zeroLabel: "aucune" },
  { key: "timeLimitMin", label: "Limite de temps", type: "int", min: 0, max: 600, step: 15, unit: "min", zeroLabel: "aucune" },
  { key: "afkSec", label: "Tour automatique d'un absent après", type: "int", min: 0, max: 600, step: 15, unit: "s", zeroLabel: "jamais" },
  { key: "idleSec", label: "Tour automatique d'un joueur inactif après", type: "int", min: 0, max: 1800, step: 30, unit: "s", zeroLabel: "jamais", hint: "Il est prévenu 30 secondes avant. Ses tours suivants passent en 10 s, jusqu'à ce qu'il rejoue." },
];
