/*
 * Plateau de MonoFlop : « Le Tour du Caillou », une boucle de 38 cases qui suit la vraie géographie
 * de la Nouvelle-Calédonie. On part de Tontouta, on remonte la côte ouest, on passe par les Îles,
 * on redescend par le Grand Sud et on finit par Nouméa et son lagon.
 * Lieux, tribus et prix viennent du projet d'origine ; loyers, maisons, hôtels, hypothèques et amende sont ceux du
 * vrai jeu, en dixièmes d'anciens francs (docs/etudes/regles-monoflop.md).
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
  /** Loyers par niveau : terrain nu, une à quatre maisons, hôtel. */
  rents?: number[];
  /** Coût de chaque niveau (indice = niveau atteint ; 0 inutilisé). */
  costs?: number[];
  tax?: TaxKind;
}

export interface Region {
  name: string;
  color: number;
  /** Prix d'une maison, et de l'hôtel : le même dans toute la région. */
  house: number;
}

export const REGIONS: readonly Region[] = [
  { name: "La Brousse", color: 0x9c6b3f, house: 500 },
  { name: "VKP", color: 0xb5382a, house: 1000 },
  { name: "Les Îles", color: 0xeab83f, house: 1000 },
  { name: "Le Grand Sud", color: 0x5b2f78, house: 1500 },
  { name: "Grand Nouméa", color: 0xe0568a, house: 1500 },
  { name: "Le Lagon", color: 0x3f5bd0, house: 2000 },
  { name: "Les Baies", color: 0xf07a3c, house: 2000 },
];

/** Quatre maisons, puis un hôtel qui les remplace. */
export const LEVEL_NAMES = ["terrain nu", "1 maison", "2 maisons", "3 maisons", "4 maisons", "hôtel"] as const;
export const MAX_LEVEL = LEVEL_NAMES.length - 1;
/**
 * L'argent d'une boîte d'avant 2008 : 15 140 $, dix francs pour un dollar comme le départ, la prime et les maisons.
 * La distribution en sort ; la caisse garde le reste.
 */
export const BOX_MONEY = 151_400;
/** Ce que la banque possède en début de partie. */
export const HOUSES = 32;
export const HOTELS = 12;

/** Les 22 titres du vrai jeu, du moins cher au plus cher : terrain nu, une à quatre maisons, hôtel. */
const DEEDS: readonly number[][] = [
  [20, 100, 300, 900, 1600, 2500], [40, 200, 600, 1800, 3200, 4500], [60, 300, 900, 2700, 4000, 5500], [60, 300, 900, 2700, 4000, 5500],
  [80, 400, 1000, 3000, 4500, 6000], [100, 500, 1500, 4500, 6250, 7500], [100, 500, 1500, 4500, 6250, 7500],
  [120, 600, 1800, 5000, 7000, 9000], [140, 700, 2000, 5500, 7500, 9500], [140, 700, 2000, 5500, 7500, 9500],
  [160, 800, 2200, 6000, 8000, 10_000], [180, 900, 2500, 7000, 8750, 10_500], [180, 900, 2500, 7000, 8750, 10_500],
  [200, 1000, 3000, 7500, 9250, 11_000], [220, 1100, 3300, 8000, 9750, 11_500], [220, 1100, 3300, 8000, 9750, 11_500],
  [240, 1200, 3600, 8500, 10_250, 12_000], [260, 1300, 3900, 9000, 11_000, 12_750], [260, 1300, 3900, 9000, 11_000, 12_750], [280, 1500, 4500, 10_000, 12_000, 14_000],
  [350, 1750, 5000, 11_000, 13_000, 15_000], [500, 2000, 6000, 14_000, 17_000, 20_000],
];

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

/** Rang d'un terrain par son prix : il porte le titre du même rang dans le vrai jeu. */
const rank = (price: number): number => SPECS.filter((s) => s[0] === "land" && s[3] < price).length;

export const TILES: readonly Tile[] = SPECS.map((s, i): Tile => {
  if (s[0] === "land") {
    const [kind, name, region, price] = s;
    return { i, kind, name, region, price, rents: DEEDS[rank(price)]!, costs: LEVEL_NAMES.map((_, k) => (k ? REGIONS[region]!.house : 0)) };
  }
  if (s[0] === "tax") return { i, kind: "tax", name: s[1], tax: s[2] };
  return { i, kind: s[0], name: s[1], ...(s[0] === "tribe" ? { price: TRIBE_PRICE } : {}) };
});

export const SIZE = TILES.length;
export const CAMP = TILES.findIndex((t) => t.kind === "camp");
export const CURRENCY = "F";

/** Amende pour sortir du Camp Est, et tours qu'on peut y passer à tenter un double. */
export const FINE = 500;
export const NIGHTS = 3;
/** Le double de trop : il mène au Camp Est. */
export const DOUBLES = 3;
export const SUGAR_TAX = 650;
export const RUAMM = 250;
export const CAFAT_PER_TILE = 150;
export const CAFAT_MIN = 300;
/** Part de l'argent liquide donnée en coutume, par tribu du propriétaire. */
export const TRIBE_SHARE = 0.04;
export const TRIBE_MIN = 100;
/** Région complète, terrain encore nu : loyer doublé. */
export const REGION_BONUS = 2;

export const AUCTION_MS = 20_000;
export const AUCTION_EXTEND_MS = 8_000;
/** Biens d'un joueur ruiné, et dernière maison : une dizaine de ventes se suivent, ou un joueur attend pour bâtir. */
export const QUICK_AUCTION_MS = 12_000;
export const QUICK_EXTEND_MS = 6_000;
/** Mise à prix quelconque : la plus petite coupure, et autant pour surenchérir. */
export const BID_STEP = 10;

export const regionTiles = (region: number): number[] => TILES.filter((t) => t.region === region).map((t) => t.i);
export const isBuyable = (i: number): boolean => TILES[i]?.price !== undefined;

/** Coût de construction du niveau `level` (1 à 5). */
export const levelCost = (t: Tile, level: number): number => t.costs?.[level] ?? 0;
/** Valeur de tout ce qui est bâti jusqu'à ce niveau. */
export const builtValue = (t: Tile, level: number): number => (t.costs ?? []).slice(1, level + 1).reduce((a, c) => a + c, 0);
/** La banque reprend une maison ou un hôtel à moitié prix. */
export const resaleOf = (t: Tile, level: number): number => levelCost(t, level) / 2;
/** Hypothèque : la banque prête la moitié du prix ; pour la lever, on rend cette somme plus 10 %. */
export const pledgeOf = (i: number): number => (TILES[i]?.price ?? 0) / 2;
export const interestOf = (i: number): number => Math.ceil(pledgeOf(i) / 10);
export const redeemOf = (i: number): number => pledgeOf(i) + interestOf(i);
