import pack from "./cartes.json";
import { named } from "./names.js";


/*
 * Les cartes (cartes.json). Leurs sortes sont celles de la notice de 1996, leurs textes sont les nôtres, repris du pack de
 * Lucas quand c'est possible. 16 transactions et 80 lettres, comme l'original. Les évènements servent aux règles maison.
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
export interface LuckEffect {
  montant?: number;
  passer_tour?: number;
  reculer?: number;
  avancer?: number;
  donner_aux_autres?: number;
  prendre_aux_autres?: number;
  annuler_facture?: number;
  pret_banque?: number;
  rejouer?: number;
}
export interface LuckCard {
  titre: string;
  texte: string;
  effet: LuckEffect;
}
export interface SpecialDay {
  kind: string;
  nom: string;
  regle: string;
}
export interface MiniGame {
  nom: string;
  regle: string;
}

/** Le pack, ses noms de cases et de cartes remplis. */
const cartes = JSON.parse(named(JSON.stringify(pack))) as typeof pack;

export const MAIL: MailCard[] = cartes.courrier as MailCard[];
export const DEALS: DealCard[] = cartes.affaires as DealCard[];
export const MALUS: LuckCard[] = cartes.malus as LuckCard[];
export const BONUS: LuckCard[] = cartes.bonus as LuckCard[];
export const SPECIALS: SpecialDay[] = cartes.cases_speciales as SpecialDay[];
export const MINI_GAMES: MiniGame[] = cartes.mini_jeux as MiniGame[];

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

/** Effet d'une carte malus ou bonus en une phrase : ce que le joueur lit est ce que le moteur fait. */
export function luckRule(f: LuckEffect): string {
  const cases = (n: number) => `${n} case${n > 1 ? "s" : ""}`;
  const out: string[] = [];
  if (f.montant) out.push(f.montant > 0 ? `recevez ${f.montant}` : `payez ${-f.montant}`);
  if (f.donner_aux_autres) out.push(`donnez ${f.donner_aux_autres} à chaque autre joueur`);
  if (f.prendre_aux_autres) out.push(`recevez ${f.prendre_aux_autres} de chaque autre joueur`);
  if (f.passer_tour) out.push(f.passer_tour > 1 ? `passez ${f.passer_tour} tours` : "passez votre prochain tour");
  if (f.reculer) out.push(`reculez de ${cases(f.reculer)} sans jouer la case d'arrivée`);
  if (f.avancer) out.push(`avancez de ${cases(f.avancer)}`);
  if (f.annuler_facture) out.push("votre plus grosse facture en attente est annulée (à défaut, la prochaine)");
  if (f.pret_banque) out.push(`la banque vous prête ${f.pret_banque} à taux zéro, à déduire du score final`);
  if (f.rejouer) out.push("rejouez juste après ce tour");
  const s = out.join(", ");
  return s ? `${s[0]!.toUpperCase()}${s.slice(1)}.` : "Aucun effet.";
}
