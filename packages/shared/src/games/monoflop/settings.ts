import { z } from "zod";
import type { SettingField } from "../types.js";

const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);

/** Réglages disparus avec les règles classiques : une salle ou une partie sauvegardée peut encore les porter. */
const GONE = ["buyBuilt", "buildOnLanding", "regionBonus", "bankLimit"];
export const dropGone = (o: unknown): unknown => (typeof o === "object" && o !== null ? Object.fromEntries(Object.entries(o).filter(([k]) => !GONE.includes(k))) : o);

const Schema = z.strictObject({
  maxPlayers: int(2, 6, 6),
  startingCash: int(2000, 50_000, 15_000),
  /** Prime à chaque retour à Tontouta. */
  lapBonus: int(0, 5000, 2000),
  auctions: z.boolean().default(true),
  /** box : la caisse a l'argent d'une boîte, moins la distribution. unlimited : la règle écrite, jamais de faillite. */
  bankMode: z.enum(["box", "custom", "unlimited"]).default("box"),
  /** La caisse au début, avec « Montant libre ». */
  bankCash: int(0, 500_000, 50_000),
  /** Variante maison : taxes et amendes (et rien d'autre) remplissent la cagnotte de la Place des Cocotiers. */
  jackpot: z.boolean().default(false),
  /** Joueur qui quitte une partie en cours : tour automatique (défaut) ou faillite immédiate. */
  leaveMode: z.enum(["auto", "bankrupt"]).default("auto"),
  /** 0 = illimité, la vraie règle : la partie finit quand il ne reste qu'un joueur. */
  maxRounds: int(0, 500, 0),
  timeLimitMin: int(0, 600, 0),
  /** Tour joué automatiquement (prudemment) pour un joueur absent après ce délai. 0 = jamais. */
  afkSec: int(0, 600, 90),
  /** Même chose pour un joueur connecté mais inactif (prévenu 30 s avant). 0 = jamais. */
  idleSec: int(0, 1800, 180),
});
export const MonoFlopSettingsSchema = z.preprocess(dropGone, Schema);

export type MonoFlopSettings = z.infer<typeof MonoFlopSettingsSchema>;

export const MONOFLOP_FIELDS: SettingField[] = [
  { key: "maxPlayers", label: "Joueurs max", type: "int", min: 2, max: 6, step: 1 },
  { key: "startingCash", label: "Argent de départ", type: "int", min: 2000, max: 50_000, step: 1000, unit: "F" },
  { key: "lapBonus", label: "Prime de retour à Tontouta", type: "int", min: 0, max: 5000, step: 250, unit: "F" },
  { key: "auctions", label: "Enchères si personne n'achète", type: "bool", hint: "La vraie règle. Sans enchères, un terrain refusé reste libre et peut bloquer une région." },
  { key: "jackpot", label: "Cagnotte de la Place des Cocotiers", type: "bool", hint: "Variante maison : taxes et amendes s'y accumulent ; qui s'y arrête rafle tout." },
  {
    key: "bankMode",
    label: "Argent de la banque",
    type: "enum",
    options: [
      { value: "box", label: "Comme la boîte" },
      { value: "custom", label: "Montant libre" },
      { value: "unlimited", label: "Illimitée" },
    ],
    hint: "Comme la boîte : 151 400 F moins l'argent de départ distribué. Caisse vide, la banque ne paie plus.",
  },
  { key: "bankCash", label: "Montant libre de la banque", type: "int", min: 0, max: 500_000, step: 5000, unit: "F", hint: "Ne sert qu'avec « Montant libre »." },
  {
    key: "leaveMode",
    label: "Si un joueur quitte la partie",
    type: "enum",
    options: [
      { value: "auto", label: "Tour auto" },
      { value: "bankrupt", label: "Faillite" },
    ],
    hint: "Tour auto : la partie joue prudemment pour lui. Faillite : ses biens sont vendus aux enchères.",
  },
  { key: "maxRounds", label: "Limite de tours", type: "int", min: 0, max: 500, step: 5, zeroLabel: "aucune", hint: "Les premières maisons sortent vers le tour 11 à six, 18 à deux." },
  { key: "timeLimitMin", label: "Limite de temps", type: "int", min: 0, max: 600, step: 15, unit: "min", zeroLabel: "aucune" },
  { key: "afkSec", label: "Tour automatique d'un absent après", type: "int", min: 0, max: 600, step: 15, unit: "s", zeroLabel: "jamais" },
  { key: "idleSec", label: "Tour automatique d'un joueur inactif après", type: "int", min: 0, max: 1800, step: 30, unit: "s", zeroLabel: "jamais", hint: "Il est prévenu 30 secondes avant. Ses tours suivants passent en 10 s, jusqu'à ce qu'il rejoue." },
];
