/* Noms des cases et des types de cartes : ceux de la grande boîte en euros. */
export const NAMES = {
  start: "Départ",
  mail: "Courrier",
  deal: "Acquisition",
  /** Nom commun, féminin. */
  aDeal: "acquisition",
  deals: "acquisitions",
  sell: "Vendez !",
  news: "Quoi de neuf ?",
  event: "Évènement",
  contest: "Concours",
  outing: "Sortie en famille",
  ballot: "Caisse électorale",
  birthday: "Bon anniversaire !",
  diy: "Bricolage",
  shopping: "Shopping !",
  clock: "Changement d'heure",
  lottery: "Loterie",
  need: "Besoin d'argent ?",
  payday: "Jour de paye",
} as const;

export const money = (n: number): string => `${Math.round(n).toLocaleString("fr-FR")} €`;
