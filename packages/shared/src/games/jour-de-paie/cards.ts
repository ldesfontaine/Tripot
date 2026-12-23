import cartes from "./cartes.json";
import { money } from "./names.js";

/*
 * Les cartes (cartes.json) : 23 acquisitions, 50 lettres et 23 évènements, comme la grande boîte en euros. Leurs sortes et leurs
 * effets sont ceux de la notice, leurs textes sont les nôtres. Les montants lus sur des photos sont repris, les autres restent
 * dans la même fourchette (docs/JOUR-DE-PAIE.md).
 */

export type MailType = "facture" | "medecin" | "garage" | "assurance-medecin" | "assurance-garage" | "besoin" | "postale" | "publicite";

export interface MailCard {
  type: MailType;
  titre: string;
  texte: string;
  /** Ce qu'on doit (facture), ou ce que coûte l'assurance (prime). */
  montant?: number;
}
export interface DealCard {
  titre: string;
  texte: string;
  prix_achat: number;
  prix_revente: number;
  /** Versée par la banque, à la vente, au plus haut dé de la table. */
  commission: number;
}
/** Un évènement : on reçoit de la banque (positif), ou on cotise pour la cagnotte (négatif). */
export interface NewsCard {
  titre: string;
  texte: string;
  montant: number;
}
export const MAIL = cartes.courrier as MailCard[];
export const DEALS: DealCard[] = cartes.affaires;
export const NEWS: NewsCard[] = cartes.nouvelles;

export const newsRule = (c: NewsCard): string => (c.montant > 0 ? `Reçois ${money(c.montant)}.` : `Mets ${money(-c.montant)} dans la cagnotte.`);

/** Effet d'une lettre en une phrase. */
export function mailRule(c: MailCard): string {
  const sum = money(c.montant ?? 0);
  switch (c.type) {
    case "facture":
      return `${sum} à payer le jour de paye.`;
    case "medecin":
      return `${sum} à payer le jour de paye, sauf avec une assurance maladie.`;
    case "garage":
      return `${sum} à payer le jour de paye, sauf avec une assurance auto.`;
    case "assurance-medecin":
      return `Prends-la ou laisse-la. Prime de ${sum}, une seule fois, le jour de paye. Elle annule toutes tes factures de médecin.`;
    case "assurance-garage":
      return `Prends-la ou laisse-la. Prime de ${sum}, une seule fois, le jour de paye. Elle annule toutes tes factures de garage.`;
    case "besoin":
      return `Garde-la. Quand tu veux, mise moins de ${money(300)} et lance le dé : sur 5 ou 6, la banque te paie dix fois ta mise. Sinon, elle va à la cagnotte.`;
    case "postale":
    case "publicite":
      return "";
  }
}
