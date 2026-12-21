import { BOARD, QUARTIERS, type Tile } from "./board.js";
import { CABLE_RENTS, UTILITY_MULT } from "./board.js";
import { CAILLOU_CABLE_RENTS, CAILLOU_CARDS, CAILLOU_QUARTIERS, CAILLOU_TILES } from "./caillou.js";
import { CARDS, type Card, type Deck } from "./cards.js";

/** Plateaux disponibles : même mécanique, noms, cartes et ambiance différents. */
export const BOARD_IDS = ["bizarres", "caillou"] as const;
export type BoardId = (typeof BOARD_IDS)[number];

export interface BoardTheme {
  id: BoardId;
  name: string;
  tagline: string;
  tiles: Tile[];
  quartiers: readonly { name: string; color: number }[];
  cards: Record<Deck, Card[]>;
  deckNames: Record<Deck, string>;
  currency: string;
  cableRents: number[];
  utilityMult: number[];
  /** Nom générique des cases « gare » de ce plateau. */
  cableName: string;
  house: string;
  houses: string;
  hotel: string;
  /** Couleurs du plateau 3D. */
  palette: { board: number; tile: number; edge: number; ink: number; accent: number };
}

export const THEMES: Record<BoardId, BoardTheme> = {
  bizarres: {
    id: "bizarres",
    name: "Bourg-les-Bizarres",
    tagline: "Une ville administrée par des pigeons.",
    tiles: BOARD,
    quartiers: QUARTIERS,
    cards: CARDS,
    deckNames: { rumeur: "Rumeur", arrete: "Arrêté municipal" },
    currency: "¤",
    cableRents: CABLE_RENTS,
    utilityMult: UTILITY_MULT,
    cableName: "téléphérique",
    house: "cabane",
    houses: "cabanes",
    hotel: "tour",
    palette: { board: 0xe6d6bc, tile: 0xf4ead8, edge: 0xb79c78, ink: 0x2a1f33, accent: 0x69407b },
  },
  caillou: {
    id: "caillou",
    name: "Le Caillou",
    tagline: "La Nouvelle-Calédonie, de Poya à la Baie des Citrons.",
    tiles: CAILLOU_TILES,
    quartiers: CAILLOU_QUARTIERS,
    cards: CAILLOU_CARDS,
    deckNames: { rumeur: "Evenement de la vie", arrete: "Coutume" },
    currency: "F",
    cableRents: CAILLOU_CABLE_RENTS,
    utilityMult: UTILITY_MULT,
    cableName: "tribu",
    house: "maison",
    houses: "maisons",
    hotel: "hôtel",
    palette: { board: 0xeadfc8, tile: 0xf7efdf, edge: 0xa98d68, ink: 0x2a1f33, accent: 0xd96542 },
  },
};

export function theme(id: string | undefined): BoardTheme {
  return THEMES[(id as BoardId) ?? "bizarres"] ?? THEMES.bizarres;
}

export function groupTilesOf(boardId: string | undefined, group: number): number[] {
  return theme(boardId).tiles.filter((t) => t.group === group).map((t) => t.i);
}

export function isBuyable(boardId: string | undefined, i: number): boolean {
  return theme(boardId).tiles[i]?.price !== undefined;
}

export function mortgageOf(boardId: string | undefined, i: number): number {
  return Math.floor((theme(boardId).tiles[i]?.price ?? 0) / 2);
}

export function unmortgageOf(boardId: string | undefined, i: number): number {
  return Math.ceil(mortgageOf(boardId, i) * 1.1);
}
