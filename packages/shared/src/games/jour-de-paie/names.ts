/* Noms des cases et des types de cartes : ceux de l'édition en francs, d'après sa notice de 1996. */
interface Names {
  start: string;
  mail: string;
  /** Case, puis paquet, puis nom commun au singulier et au pluriel (féminin). */
  deal: string;
  dealDeck: string;
  aDeal: string;
  deals: string;
  sell: string;
  lottery: string;
  /** La carte à garder pour le 30. */
  ticket: string;
  dice: string;
  ballot: string;
  clock: string;
  need: string;
  payday: string;
}

export const NAMES: Names = {
  start: "Départ",
  mail: "Jour de courrier",
  deal: "Transactions",
  dealDeck: "Transaction",
  aDeal: "transaction",
  deals: "transactions",
  sell: "Faites vos ventes",
  lottery: "Billets gagnants",
  ticket: "Billet de loterie",
  dice: "Partie de dé",
  ballot: "Caisse électorale",
  clock: "Changement d'heure",
  need: "En cas de besoin",
  payday: "Jour de paye",
};
