/*
 * Plateau de MonoFlop : ville imaginaire de Bourg-les-Bizarres. Noms, prix et textes originaux.
 * Les prix et loyers sont calculés par formule (pas de table recopiée d'un jeu existant).
 */

export type TileKind = "start" | "street" | "cable" | "utility" | "tax" | "rumeur" | "arrete" | "jail" | "square" | "gotojail";

export interface Tile {
  i: number;
  kind: TileKind;
  name: string;
  /** Quartier (0-7) pour les rues. */
  group?: number;
  price?: number;
  /** Loyers par niveau : [nu, 1..n-1 maisons, hôtel]. Le dernier niveau est l'« hôtel ». */
  rents?: number[];
  houseCost?: number;
  /** Coût de chaque niveau (index = niveau atteint), si différent de houseCost. */
  levelCosts?: number[];
  tax?: number;
}

export const QUARTIERS = [
  { name: "Les Bas-Fonds Douillets", color: 0x8a5a44 },
  { name: "Le Quartier Mauve", color: 0xb999c7 },
  { name: "Les Hauts-de-Fuchsia", color: 0xc2417a },
  { name: "Le Faubourg Orange", color: 0xd96542 },
  { name: "La Butte Écarlate", color: 0xb8323a },
  { name: "Le Plateau Doré", color: 0xe8b04a },
  { name: "Les Jardins Pervenche", color: 0x8c9cff },
  { name: "Les Cimes Violettes", color: 0x6a3fa0 },
] as const;

const round10 = (n: number) => Math.round(n / 10) * 10;
const RENT_MULT = [1, 5, 15, 40, 55, 70];

export function street(i: number, group: number, name: string): Tile {
  const price = round10(50 + 9 * i);
  const base = Math.max(4, Math.round(price * 0.08));
  return {
    i,
    kind: "street",
    name,
    group,
    price,
    rents: RENT_MULT.map((m, k) => (k === 0 ? base : round10(base * m))),
    houseCost: 50 * (Math.floor(i / 10) + 1),
  };
}

export const T = (i: number, kind: TileKind, name: string, extra: Partial<Tile> = {}): Tile => ({ i, kind, name, ...extra });

export const CABLE_PRICE = 180;
export const CABLE_RENTS = [20, 45, 90, 180];
export const UTILITY_PRICE = 150;
export const UTILITY_MULT = [5, 12];
export const JAIL_FINE = 60;
export const JAIL_INDEX = 10;
export const HOUSE_SUPPLY = 32;
export const HOTEL_SUPPLY = 12;
export const AUCTION_MS = 10_000;
export const AUCTION_EXTEND_MS = 6_000;

export const BOARD: Tile[] = [
  T(0, "start", "Hôtel de Ville"),
  street(1, 0, "Impasse des Chaussettes Orphelines"),
  T(2, "arrete", "Arrêté municipal"),
  street(3, 0, "Ruelle du Parapluie Retourné"),
  T(4, "tax", "Taxe sur les Moustaches", { tax: 150 }),
  T(5, "cable", "Téléphérique du Nord", { price: CABLE_PRICE }),
  street(6, 1, "Rue du Grille-Pain Hanté"),
  T(7, "rumeur", "Rumeur"),
  street(8, 1, "Passage des Escargots Pressés"),
  street(9, 1, "Allée du Hamster Philosophe"),
  T(10, "jail", "Fourrière"),
  street(11, 2, "Boulevard des Moufles"),
  T(12, "utility", "Usine à Brouillard", { price: UTILITY_PRICE }),
  street(13, 2, "Quai des Canards Mélancoliques"),
  street(14, 2, "Rue de la Tartine Beurrée"),
  T(15, "cable", "Téléphérique de l'Est", { price: CABLE_PRICE }),
  street(16, 3, "Place du Bigoudi"),
  T(17, "arrete", "Arrêté municipal"),
  street(18, 3, "Avenue du Yodel"),
  street(19, 3, "Cours des Pantoufles"),
  T(20, "square", "Square des Pigeons"),
  street(21, 4, "Rue du Flamant Insomniaque"),
  T(22, "rumeur", "Rumeur"),
  street(23, 4, "Boulevard du Ukulélé"),
  street(24, 4, "Place des Bretelles"),
  T(25, "cable", "Téléphérique du Sud", { price: CABLE_PRICE }),
  street(26, 5, "Avenue du Croissant Cosmique"),
  street(27, 5, "Quai des Licornes Fiscales"),
  T(28, "utility", "Centrale à Ronronnement", { price: UTILITY_PRICE }),
  street(29, 5, "Rue du Monocle"),
  T(30, "gotojail", "Rafle des Pigeons"),
  street(31, 6, "Esplanade du Soufflé"),
  street(32, 6, "Promenade des Majordomes"),
  T(33, "arrete", "Arrêté municipal"),
  street(34, 6, "Avenue des Lustres"),
  T(35, "cable", "Téléphérique de l'Ouest", { price: CABLE_PRICE }),
  T(36, "rumeur", "Rumeur"),
  street(37, 7, "Belvédère du Caviar Tiède"),
  T(38, "tax", "Amende pour Excès de Sieste", { tax: 90 }),
  street(39, 7, "Colline des Milliardaires Distraits"),
];

/** Compatibilité : cases du plateau par défaut. */
export const BUYABLE = new Set(BOARD.filter((t) => t.price !== undefined).map((t) => t.i));

/* Fonctions du plateau par défaut (Bourg-les-Bizarres). Pour un plateau précis : themes.ts. */
export function groupTiles(group: number): number[] {
  return BOARD.filter((t) => t.group === group).map((t) => t.i);
}

export function tilesOfKind(kind: TileKind): number[] {
  return BOARD.filter((t) => t.kind === kind).map((t) => t.i);
}

export function mortgageValue(i: number): number {
  return Math.floor((BOARD[i]?.price ?? 0) / 2);
}

/** Levée d'hypothèque : valeur + 10 % d'intérêts. */
export function unmortgageCost(i: number): number {
  return Math.ceil(mortgageValue(i) * 1.1);
}

/** Niveau maximal d'une rue (le dernier niveau est l'hôtel). */
export function maxLevel(t: Tile): number {
  return (t.rents?.length ?? 6) - 1;
}

/** Coût pour atteindre le niveau `level` (1 = première maison). */
export function levelCost(t: Tile, level: number): number {
  return t.levelCosts?.[level] ?? t.houseCost ?? 0;
}

/** Valeur cumulée des constructions jusqu'au niveau `houses`. */
export function buildingsValue(t: Tile, houses: number): number {
  let v = 0;
  for (let k = 1; k <= houses; k++) v += levelCost(t, k);
  return v;
}
