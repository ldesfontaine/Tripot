import pack from "./cartes.json";
import { named } from "./names.js";


/*
 * Pack de cartes original de Lucas (cartes.json). `notes` et `regle` décrivent exactement ce que
 * fait le moteur : ce qui se jouait « en vrai » (chanter, négocier…) passe par des dés ou des votes.
 */

export interface MailCard {
  type: "facture" | "pub" | "amende" | "cadeau" | "demande_argent" | "deplacement";
  titre: string;
  texte: string;
  effet: { montant: number; notes?: string };
}
export interface DealCard {
  titre: string;
  texte: string;
  prix_achat: number;
  prix_revente: number;
  notes?: string;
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
  jour_suggere: number;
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

/** Effet d'une lettre en une phrase. */
export function mailRule(c: MailCard): string {
  if (c.effet.notes) return c.effet.notes;
  const m = c.effet.montant;
  if (c.type === "facture") return `${-m} à payer le jour de paye.`;
  return m > 0 ? `Recevez ${m}.` : `Payez ${-m}.`;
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
