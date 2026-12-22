import { NAMES } from "./names.js";
import { z } from "zod";
import type { SettingField } from "../types.js";

const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);

export const JourDePaieSettingsSchema = z.strictObject({
  maxPlayers: int(2, 6, 6),
  months: int(1, 12, 3),
  startingCash: int(0, 20_000, 1500),
  payday: int(500, 10_000, 2000),
  /** Intérêts mensuels des prêts bancaires (%). */
  loanRate: int(0, 30, 10),
  /** Tours restants pour les autres quand un joueur a fini. 0 = pas de limite. */
  lastTurns: int(0, 20, 3),
  lottery: z.boolean().default(true),
  bets: z.boolean().default(true),
  miniGames: z.boolean().default(true),
  afkSec: int(0, 600, 90),
  /** Même chose pour un joueur connecté mais inactif (prévenu 30 s avant). 0 = jamais. */
  idleSec: int(0, 1800, 180),
  leaveMode: z.enum(["auto", "bankrupt"]).default("auto"),
});
export type JourDePaieSettings = z.infer<typeof JourDePaieSettingsSchema>;

export const JOUR_DE_PAIE_FIELDS: SettingField[] = [
  { key: "maxPlayers", label: "Joueurs max", type: "int", min: 2, max: 6, step: 1 },
  { key: "months", label: "Nombre de mois", type: "int", min: 1, max: 12, step: 1 },
  { key: "startingCash", label: "Argent de départ", type: "int", min: 0, max: 20_000, step: 500, unit: "¤" },
  { key: "payday", label: "Salaire de fin de mois", type: "int", min: 500, max: 10_000, step: 250, unit: "¤" },
  { key: "loanRate", label: "Intérêts des prêts par mois", type: "int", min: 0, max: 30, step: 5, unit: "%" },
  { key: "lastTurns", label: "Tours restants quand un joueur a fini", type: "int", min: 0, max: 20, step: 1, zeroLabel: "sans limite", hint: "Ensuite, la fin du mois tombe d'un coup pour les retardataires." },
  { key: "lottery", label: NAMES.lottery, type: "bool" },
  { key: "bets", label: NAMES.dice, type: "bool" },
  { key: "miniGames", label: "Mini-jeux entre joueurs", type: "bool" },
  { key: "afkSec", label: "Tour automatique d'un absent après", type: "int", min: 0, max: 600, step: 15, unit: "s", zeroLabel: "jamais" },
  { key: "idleSec", label: "Tour automatique d'un joueur inactif après", type: "int", min: 0, max: 1800, step: 30, unit: "s", zeroLabel: "jamais", hint: "Il est prévenu 30 secondes avant. Ses tours suivants passent en 10 s, jusqu'à ce qu'il rejoue." },
  {
    key: "leaveMode",
    label: "Si un joueur quitte la partie",
    type: "enum",
    options: [
      { value: "auto", label: "Tour auto" },
      { value: "bankrupt", label: "Abandon" },
    ],
    hint: "Tour auto : la partie joue prudemment pour lui. Abandon : il est classé dernier.",
  },
];
