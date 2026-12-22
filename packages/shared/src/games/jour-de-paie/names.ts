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
  /** Vendre une affaire, puis en vendre autant qu'on veut. */
  sell: string;
  sellAll: string;
  news: string;
  event: string;
  anEvent: string;
  lottery: string;
  dice: string;
  ballot: string;
  payday: string;
}

/** Édition en francs : les noms que donnent ensemble trois sources. */
export const FRANCS: Names = {
  start: "Départ",
  mail: "Jour de courrier",
  deal: "Transactions",
  dealDeck: "Transaction",
  aDeal: "transaction",
  deals: "transactions",
  sell: "Faites vos ventes",
  sellAll: "Vendez !",
  news: "Quoi de neuf ?",
  event: "Évènement",
  anEvent: "évènement",
  lottery: "Loterie",
  dice: "Partie de dé",
  ballot: "Caisse électorale",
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
  sellAll: "Faites vos ventes",
};

export const NAMES: Names = FRANCS;

/** Remplit les noms laissés en blanc dans un texte du pack : « une {aDeal} vous tente ». */
export const named = (text: string): string => text.replace(/\{(\w+)\}/g, (_, k: string) => NAMES[k as keyof Names]);
