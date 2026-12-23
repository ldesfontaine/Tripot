import cartes from "./cartes.json";

/*
 * Les cartes (cartes.json). Leurs sortes sont celles de la notice de 1996, leurs textes sont les nôtres, repris du pack de
 * l'auteur quand c'est possible. 16 transactions et 80 lettres, comme l'original.
 */

export type MailType = "facture" | "medecin" | "garage" | "assurance-medecin" | "assurance-garage" | "loterie" | "besoin" | "postale" | "publicite";

export interface MailCard {
  type: MailType;
  titre: string;
  texte: string;
  /** Ce qu'on doit (facture), ce que coûte l'assurance (prime), ou ce que rapporte le billet. */
  montant?: number;
}
export interface DealCard {
  titre: string;
  texte: string;
  prix_achat: number;
  prix_revente: number;
}
export const MAIL = cartes.courrier as MailCard[];
export const DEALS: DealCard[] = cartes.affaires;

/** Ce que la banque verse, en plus, à la vente d'une transaction : 10 % du prix d'achat. */
export const commission = (card: number): number => DEALS[card]!.prix_achat / 10;

/** Effet d'une lettre en une phrase. */
export function mailRule(c: MailCard): string {
  switch (c.type) {
    case "facture":
      return `${c.montant} à payer le jour de paye.`;
    case "medecin":
      return `${c.montant} à payer le jour de paye, sauf avec une assurance maladie.`;
    case "garage":
      return `${c.montant} à payer le jour de paye, sauf avec une assurance auto.`;
    case "assurance-medecin":
      return `Prends-la ou laisse-la. Prime de ${c.montant}, une seule fois, le jour de paye. Elle annule toutes tes factures de médecin.`;
    case "assurance-garage":
      return `Prends-la ou laisse-la. Prime de ${c.montant}, une seule fois, le jour de paye. Elle annule toutes tes factures de garage.`;
    case "loterie":
      return `Vaut ${c.montant} si tu t'arrêtes sur le 30. Perdu le 31.`;
    case "besoin":
      return "Garde-la. Un jour de dettes, mise moins de 600 et lance le dé : 5 ou 6, la banque te paie dix fois ta mise. Sinon, elle va à la cagnotte.";
    case "postale":
    case "publicite":
      return "";
  }
}
