import { z } from "zod";

/**
 * Catalogue des jeux. Noms, thèmes et contenus 100 % originaux :
 * seules les mécaniques générales de genres connus sont reprises.
 */
export const GAME_IDS = ["cadastre", "bout-du-mois", "batons-rompus"] as const;
export type GameId = (typeof GAME_IDS)[number];
export const GameIdSchema = z.enum(GAME_IDS);

const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);

export const CadastreSettingsSchema = z.strictObject({
  maxPlayers: int(2, 8, 6),
  startingCash: int(500, 10_000, 1500),
  laneSalary: int(0, 1000, 200),
  /** Taxes et amendes alimentent une cagnotte récupérée sur la case « Square ». */
  squareJackpot: z.boolean().default(false),
  auctions: z.boolean().default(true),
  evenBuilding: z.boolean().default(true),
  /** 0 = illimité. */
  maxRounds: int(0, 500, 0),
  /** 0 = illimité. */
  timeLimitMin: int(0, 240, 0),
});

export const BoutDuMoisSettingsSchema = z.strictObject({
  maxPlayers: int(2, 6, 6),
  months: int(1, 12, 3),
  startingCash: int(0, 20_000, 3000),
  payday: int(500, 10_000, 3500),
  lottery: z.boolean().default(true),
  bets: z.boolean().default(true),
});

export const BatonsRompusSettingsSchema = z.strictObject({
  maxPlayers: int(2, 8, 6),
  lives: int(1, 9, 3),
  roundSec: int(60, 600, 180),
  powerUps: z.boolean().default(true),
  arena: z.enum(["toits", "usine", "volcan"]).default("toits"),
});

export const SETTINGS_SCHEMAS = {
  cadastre: CadastreSettingsSchema,
  "bout-du-mois": BoutDuMoisSettingsSchema,
  "batons-rompus": BatonsRompusSettingsSchema,
} as const;

export type GameSettings = {
  cadastre: z.infer<typeof CadastreSettingsSchema>;
  "bout-du-mois": z.infer<typeof BoutDuMoisSettingsSchema>;
  "batons-rompus": z.infer<typeof BatonsRompusSettingsSchema>;
};
export type AnySettings = GameSettings[GameId];

export interface GameMeta {
  id: GameId;
  name: string;
  tagline: string;
  minPlayers: number;
  kind: "board" | "realtime";
}

export const GAMES: Record<GameId, GameMeta> = {
  cadastre: {
    id: "cadastre",
    name: "Cadastre",
    tagline: "Achète la ville rue par rue, ruine tes potes.",
    minPlayers: 2,
    kind: "board",
  },
  "bout-du-mois": {
    id: "bout-du-mois",
    name: "Bout du Mois",
    tagline: "Trente jours de factures, de paris et de coups de chance.",
    minPlayers: 2,
    kind: "board",
  },
  "batons-rompus": {
    id: "batons-rompus",
    name: "Bâtons Rompus",
    tagline: "Bagarre de bonshommes bâtons. Aucune dignité.",
    minPlayers: 2,
    kind: "realtime",
  },
};

/** Paramètres par défaut d'un jeu. */
export function defaultSettings<G extends GameId>(game: G): GameSettings[G] {
  return SETTINGS_SCHEMAS[game].parse({}) as GameSettings[G];
}

/** Valide des paramètres (fusionnés sur une base) pour un jeu donné. */
export function parseSettings<G extends GameId>(
  game: G,
  input: unknown,
  base?: GameSettings[G],
): { ok: true; value: GameSettings[G] } | { ok: false; error: string } {
  const merged = typeof input === "object" && input !== null ? { ...(base ?? {}), ...input } : input;
  const res = SETTINGS_SCHEMAS[game].safeParse(merged);
  if (!res.success) return { ok: false, error: res.error.issues[0]?.message ?? "paramètres invalides" };
  return { ok: true, value: res.data as GameSettings[G] };
}

/** Description des champs de paramètres pour l'UI (les bornes réelles sont dans les schémas zod). */
export type SettingField =
  | { key: string; label: string; type: "int"; min: number; max: number; step: number; unit?: string; zeroLabel?: string }
  | { key: string; label: string; type: "bool" }
  | { key: string; label: string; type: "enum"; options: { value: string; label: string }[] };

export const SETTINGS_FIELDS: Record<GameId, SettingField[]> = {
  cadastre: [
    { key: "maxPlayers", label: "Joueurs max", type: "int", min: 2, max: 8, step: 1 },
    { key: "startingCash", label: "Argent de départ", type: "int", min: 500, max: 10_000, step: 100, unit: "¤" },
    { key: "laneSalary", label: "Prime au passage de l'Hôtel de Ville", type: "int", min: 0, max: 1000, step: 50, unit: "¤" },
    { key: "squareJackpot", label: "Cagnotte du Square", type: "bool" },
    { key: "auctions", label: "Enchères si refus d'achat", type: "bool" },
    { key: "evenBuilding", label: "Construction équilibrée", type: "bool" },
    { key: "maxRounds", label: "Limite de tours", type: "int", min: 0, max: 500, step: 5, zeroLabel: "illimitée" },
    { key: "timeLimitMin", label: "Limite de temps", type: "int", min: 0, max: 240, step: 5, unit: "min", zeroLabel: "aucune" },
  ],
  "bout-du-mois": [
    { key: "maxPlayers", label: "Joueurs max", type: "int", min: 2, max: 6, step: 1 },
    { key: "months", label: "Nombre de mois", type: "int", min: 1, max: 12, step: 1 },
    { key: "startingCash", label: "Argent de départ", type: "int", min: 0, max: 20_000, step: 500, unit: "¤" },
    { key: "payday", label: "Paie de fin de mois", type: "int", min: 500, max: 10_000, step: 250, unit: "¤" },
    { key: "lottery", label: "Tirage du dimanche", type: "bool" },
    { key: "bets", label: "Paris entre joueurs", type: "bool" },
  ],
  "batons-rompus": [
    { key: "maxPlayers", label: "Joueurs max", type: "int", min: 2, max: 8, step: 1 },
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
};
