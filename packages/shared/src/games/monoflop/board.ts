/*
 * Plateau de MonoFlop : « Le Tour du Caillou », une boucle de 38 cases qui suit la vraie géographie
 * de la Nouvelle-Calédonie. On part de Tontouta, on remonte la côte ouest, on passe par les Îles,
 * on redescend par le Grand Sud et on finit par Nouméa et son lagon.
 * Lieux et tribus viennent du projet d'origine de Lucas ; prix et loyers sont calculés ici.
 */

export type TileKind = "airport" | "land" | "tribe" | "event" | "custom" | "tax" | "police" | "camp" | "plaza";
export type TaxKind = "cafat" | "tgc" | "sugar" | "ruamm";

export interface Tile {
  i: number;
  kind: TileKind;
  name: string;
  /** Région (indice dans REGIONS) pour les terrains. */
  region?: number;
  price?: number;
  /** Loyers par niveau : terrain nu, case, maison, villa, hôtel. */
  rents?: number[];
  /** Coût de chaque niveau (indice = niveau atteint ; 0 inutilisé). */
  costs?: number[];
  tax?: TaxKind;
}

export interface Region {
  name: string;
  color: number;
  /** Loyer de chaque niveau, en proportion du prix : chaque région a son caractère. */
  profile: readonly [number, number, number, number, number];
}

export const REGIONS: readonly Region[] = [
  // La Brousse rapporte tôt et plafonne vite ; les Baies ne paient vraiment qu'une fois bâties.
  // Un hôtel vaut au plus 2,2 fois le prix : un gros loyer fait mal, il ne finit pas la partie seul.
  { name: "La Brousse", color: 0x9c6b3f, profile: [0.16, 0.5, 0.95, 1.45, 2.0] },
  { name: "VKP", color: 0xb5382a, profile: [0.14, 0.46, 0.95, 1.55, 2.2] },
  { name: "Les Îles", color: 0xeab83f, profile: [0.13, 0.42, 0.9, 1.55, 2.2] },
  { name: "Le Grand Sud", color: 0x5b2f78, profile: [0.13, 0.4, 0.88, 1.55, 2.2] },
  { name: "Grand Nouméa", color: 0xe0568a, profile: [0.12, 0.38, 0.85, 1.5, 2.2] },
  { name: "Le Lagon", color: 0x3f5bd0, profile: [0.11, 0.34, 0.8, 1.5, 2.2] },
  { name: "Les Baies", color: 0xf07a3c, profile: [0.1, 0.3, 0.75, 1.5, 2.2] },
];

/** Niveaux de construction : le bâtiment se transforme, on n'aligne pas des maisonnettes. */
export const LEVEL_NAMES = ["terrain nu", "case", "maison", "villa", "hôtel"] as const;
export const MAX_LEVEL = LEVEL_NAMES.length - 1;
/** Coût d'un niveau, en proportion du prix du terrain. */
const LEVEL_COST = [0, 0.4, 0.5, 0.65, 0.85] as const;

const round = (n: number, step: number) => Math.round(n / step) * step;

type Spec = [kind: Exclude<TileKind, "land" | "tax">, name: string] | [kind: "land", name: string, region: number, price: number] | [kind: "tax", name: string, tax: TaxKind];

export const TRIBE_PRICE = 2100;

const SPECS: Spec[] = [
  ["airport", "Aéroport Tontouta"],
  ["land", "Tomo", 0, 950],
  ["land", "Boulouparis", 0, 1100],
  ["custom", "Coutume"],
  ["tribe", "Tribu de St-Paul"],
  ["land", "Poya Sud", 0, 1150],
  ["land", "Poya Nord", 0, 1250],
  ["tax", "TGC 22 %", "tgc"],
  ["land", "Pouembout", 1, 1500],
  ["land", "Koné", 1, 1700],
  ["event", "Événement de la vie"],
  ["land", "Voh", 1, 1550],
  ["police", "Gendarmerie Nationale"],
  ["tribe", "Tribu de St-Joseph"],
  ["land", "Ouvéa", 2, 2050],
  ["tax", "Cotisation Cafat", "cafat"],
  ["land", "Lifou", 2, 1950],
  ["land", "Maré", 2, 1850],
  ["custom", "Coutume"],
  ["tax", "Ruamm", "ruamm"],
  ["land", "Yaté", 3, 2300],
  ["tribe", "Tribu de St-Louis"],
  ["land", "Goro", 3, 2450],
  ["land", "Prony", 3, 2650],
  ["camp", "Camp Est"],
  ["land", "Dumbéa sur Mer", 4, 2900],
  ["land", "Koutio", 4, 3050],
  ["land", "Auteuil", 4, 3250],
  ["event", "Événement de la vie"],
  ["plaza", "Place des Cocotiers"],
  ["land", "Anse Vata", 6, 4300],
  ["land", "Baie des Citrons", 6, 4700],
  ["tax", "Taxe sur le sucre", "sugar"],
  ["land", "Îlot Canard", 5, 3400],
  ["land", "Îlot Maître", 5, 3700],
  ["tribe", "Tribu de St-Laurent"],
  ["land", "Îlot Amédée", 5, 3850],
  ["land", "Port Ouenghi", 5, 3500],
];

export const TILES: readonly Tile[] = SPECS.map((s, i): Tile => {
  if (s[0] === "land") {
    const [kind, name, region, price] = s;
    return { i, kind, name, region, price, rents: REGIONS[region]!.profile.map((k) => round(price * k, 10)), costs: LEVEL_COST.map((k) => round(price * k, 50)) };
  }
  if (s[0] === "tax") return { i, kind: "tax", name: s[1], tax: s[2] };
  return { i, kind: s[0], name: s[1], ...(s[0] === "tribe" ? { price: TRIBE_PRICE } : {}) };
});

export const SIZE = TILES.length;
export const CAMP = TILES.findIndex((t) => t.kind === "camp");
export const CURRENCY = "F";

/** Caution au Camp Est selon le nombre de nuits déjà passées : elle baisse, puis on sort gratis. */
export const BAIL = [900, 600, 300] as const;
/** Total des dés à atteindre pour sortir pour bonne conduite, selon le nombre de nuits. */
export const PAROLE = [9, 7, 2] as const;
export const SUGAR_TAX = 650;
export const RUAMM = 250;
export const CAFAT_PER_TILE = 150;
export const CAFAT_MIN = 300;
export const FINE = 600;
/** Bonne pêche : un double rapporte ce montant par point. */
export const DOUBLE_BONUS = 50;
/** Part de l'argent liquide donnée en coutume, par tribu du propriétaire. */
export const TRIBE_SHARE = 0.04;
export const TRIBE_MIN = 100;
/** Région complète, terrain encore nu : loyer doublé. */
export const REGION_BONUS = 2;

export const AUCTION_MS = 20_000;
export const AUCTION_EXTEND_MS = 8_000;
/** Mise minimale d'une enchère, en proportion du prix catalogue. */
export const AUCTION_FLOOR = 0.1;
/** Surenchère minimale, en proportion du prix catalogue : une enchère se joue en quelques mises. */
export const AUCTION_STEP = 0.05;

export const regionTiles = (region: number): number[] => TILES.filter((t) => t.region === region).map((t) => t.i);
export const isBuyable = (i: number): boolean => TILES[i]?.price !== undefined;

/** Coût de construction du niveau `level` (1 à 4). */
export const levelCost = (t: Tile, level: number): number => t.costs?.[level] ?? 0;
/** Valeur de tout ce qui est bâti jusqu'à ce niveau. */
export const builtValue = (t: Tile, level: number): number => (t.costs ?? []).slice(1, level + 1).reduce((a, c) => a + c, 0);
/** La banque reprend un niveau à 60 % de son coût. */
export const resaleOf = (t: Tile, level: number): number => round(levelCost(t, level) * 0.6, 10);
export const minBid = (i: number): number => round((TILES[i]?.price ?? 0) * AUCTION_FLOOR, 10);
export const bidStep = (i: number): number => round((TILES[i]?.price ?? 0) * AUCTION_STEP, 10);
/** Mise en gage : la banque avance 60 % du prix ; pour récupérer le bien, il faut en rendre 75 %. */
export const pledgeOf = (i: number): number => round((TILES[i]?.price ?? 0) * 0.6, 10);
export const redeemOf = (i: number): number => round((TILES[i]?.price ?? 0) * 0.75, 10);
