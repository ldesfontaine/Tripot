import { BONUS, DEALS, JourDePaie, MAIL, MALUS } from "@tripot/shared";
import type { Art, CardFace } from "../common/card-art.js";

/* Le dessin et le montant de chaque carte de Jour de paie. */

/** Dans l'ordre du pack : un dessin par carte. */
const MAIL_ART: Art[] = [
  // Factures
  ...(["ampoule", "wifi", "maison", "bouclier", "robinet", "poubelle", "telephone", "gamelle", "barbecue", "parking", "vitesse", "musique", "livre", "boules", "papier", "robinet", "maison", "frigo", "anneaux", "guitare", "camion", "valise"] as const),
  // Médecin, puis garage
  ...(["soin", "dent", "thermometre", "haltere", "lunettes", "photo", "bouteille", "gamelle", "thermometre"] as const),
  ...(["voiture", "roue", "voiture", "ampoule", "outil", "musique", "voiture", "bouteille", "parking"] as const),
  // Assurances, billets, « En cas de besoin »
  ...Array<Art>(6).fill("bouclier"),
  ...(["ticket", "ticket", "ticket", "gateau", "ticket", "pain", "chat", "cadeau"] as const),
  ...Array<Art>(5).fill("de"),
  // Cartes postales, puis publicités
  ...(["route", "poisson", "case", "camion", "valise", "enveloppe", "gateau", "chat", "photo", "enveloppe", "cle"] as const),
  ...(["poele", "plante", "pizza", "lit", "ticket", "haltere", "lunettes", "outil", "enveloppe", "maison"] as const),
];
const DEAL_ART: Art[] = ["fer", "voilier", "camion", "caravane", "oeuf", "guitare", "pizza", "montre", "barbecue", "canape", "timbre", "casque", "vinyle", "velo", "tasse", "lave"];
const MALUS_ART: Art[] = ["reveil", "lavelinge", "thermometre", "cle", "frigo", "telephone", "roue", "outil", "verre", "soleil", "cadenas", "carton", "thermometre", "ballon", "poubelle", "imprimante", "tasse", "lunettes", "voiture", "camion", "cadeau", "chat", "assiette", "bougie", "dent"];
const BONUS_ART: Art[] = ["billet", "canape", "cadeau", "verre", "ticket", "soleil", "bouclier", "chat", "assiette", "billet", "gateau", "papier", "billet", "bocal", "de"];

export interface MailFace extends CardFace {
  /** Sorte de courrier : facture, publicité… */
  sort?: string;
}

const SORT: Record<(typeof MAIL)[number]["type"], string> = { facture: "Facture", medecin: "Médecin", garage: "Garage", "assurance-medecin": "Assurance maladie", "assurance-garage": "Assurance auto", loterie: "Billet de loterie", besoin: "À garder", postale: "Carte postale", publicite: "Publicité" };

const signed = (n: number): string => `${n > 0 ? "+" : "−"}${JourDePaie.money(Math.abs(n))}`;

/** Ce qu'une carte montre en plus de son texte. Un mini-jeu, tiré du même paquet, n'a qu'un dé. */
export function faceOf(deck: JourDePaie.Deck, title: string): MailFace {
  if (deck === "courrier") {
    const i = MAIL.findIndex((c) => c.titre === title);
    const c = MAIL[i];
    if (!c) return { art: "papier" };
    const base = { art: MAIL_ART[i]!, sort: SORT[c.type] };
    if (c.montant === undefined) return base;
    if (c.type === "loterie") return { ...base, amount: { text: signed(c.montant), good: true, note: "en t'arrêtant sur le 30" } };
    const cover = c.type.startsWith("assurance");
    return { ...base, amount: { text: signed(-c.montant), good: false, note: cover ? "de prime, le 31" : "le jour de paye" }, plain: c.type === "facture" };
  }
  if (deck === "affaires") {
    const i = DEALS.findIndex((c) => c.titre === title);
    const c = DEALS[i];
    return c ? { art: DEAL_ART[i]!, amount: { text: JourDePaie.money(c.prix_achat), good: true, note: `à l'achat, valeur réelle ${JourDePaie.money(c.prix_revente)}` } } : { art: "ticket" };
  }
  const pile = deck === "malus" ? MALUS : BONUS;
  const i = pile.findIndex((c) => c.titre === title);
  const c = pile[i];
  if (!c) return { art: "de" };
  const f = c.effet;
  if (f.pret_banque) return { art: BONUS_ART[i]!, amount: { text: signed(f.pret_banque), good: true, note: "prêtés, sans intérêt" } };
  const each = f.prendre_aux_autres ?? -(f.donner_aux_autres ?? 0);
  const n = f.montant || each;
  return { art: (deck === "malus" ? MALUS_ART : BONUS_ART)[i]!, ...(n ? { amount: { text: signed(n), good: n > 0, note: f.montant ? "tout de suite" : "par autre joueur" }, plain: Object.values(f).filter(Boolean).length === 1 && !!f.montant } : {}) };
}

export const ART_COUNTS = { courrier: MAIL_ART.length, affaires: DEAL_ART.length, malus: MALUS_ART.length, bonus: BONUS_ART.length };
