/*
 * Noms des cases et des types de cartes. Deux listes complètes, d'après deux éditions du jeu de société ; celle
 * qui sert est choisie à la dernière ligne, et tout suit : plateau, paquets, cartes, règles, journal.
 * Sources et trous comblés : docs/JOUR-DE-PAIE.md.
 */
interface Names {
  start: string;
  mail: string;
  /** Case, puis paquet, puis nom commun au singulier et au pluriel (féminin). */
  deal: string;
  dealDeck: string;
  aDeal: string;
  deals: string;
  sell: string;
  news: string;
  event: string;
  anEvent: string;
  lottery: string;
  /** La carte à garder pour le 30. */
  ticket: string;
  dice: string;
  ballot: string;
  clock: string;
  need: string;
  payday: string;
}

/** Édition en francs, d'après sa notice de 1996. */
export const FRANCS: Names = {
  start: "Départ",
  mail: "Jour de courrier",
  deal: "Transactions",
  dealDeck: "Transaction",
  aDeal: "transaction",
  deals: "transactions",
  sell: "Faites vos ventes",
  news: "Quoi de neuf ?",
  event: "Évènement",
  anEvent: "évènement",
  lottery: "Billets gagnants",
  ticket: "Billet de loterie",
  dice: "Partie de dé",
  ballot: "Caisse électorale",
  clock: "Changement d'heure",
  need: "En cas de besoin",
  payday: "Jour de paye",
};

/** Édition de 2014, d'après sa notice. */
export const NOTICE_2014: Names = {
  ...FRANCS,
  mail: "Courrier",
  deal: "Acquisition",
  dealDeck: "Acquisition",
  aDeal: "acquisition",
  deals: "acquisitions",
  sell: "Vendez !",
  lottery: "Loterie",
  need: "Besoin d'argent ?",
};

export const NAMES: Names = FRANCS;

/** Remplit les noms laissés en blanc dans un texte du pack : « une {aDeal} vous tente ». */
export const named = (text: string): string => text.replace(/\{(\w+)\}/g, (_, k: string) => NAMES[k as keyof Names]);
