import { BONUS, DEALS, JourDePaie, MAIL, MALUS } from "@tripot/shared";
import type { Art, CardFace } from "../common/card-art.js";

/* Le dessin et le montant de chaque carte de Jour de paie. */

/** Dans l'ordre du pack : un dessin par carte. */
const MAIL_ART: Art[] = ["ampoule", "wifi", "maison", "bouclier", "robinet", "poubelle", "telephone", "gamelle", "barbecue", "voiture", "poele", "plante", "pizza", "lit", "ticket", "haltere", "parking", "vitesse", "musique", "poubelle", "feu", "livre", "gateau", "soin", "papier", "bocal", "ticket", "billet", "ticket", "verre", "camion", "verre", "ballon", "boules", "anneaux", "carton", "train", "voiture", "valise"];
const DEAL_ART: Art[] = ["velo", "pain", "tasse", "vinyle", "raquette", "trottinette", "canape", "montre", "oeuf", "lapin", "barbecue", "timbre", "assiette", "lave", "poisson", "casque", "outil", "guitare", "rouleau", "pizza"];
const MALUS_ART: Art[] = ["reveil", "lavelinge", "thermometre", "cle", "frigo", "telephone", "roue", "outil", "verre", "soleil", "cadenas", "carton", "thermometre", "ballon", "poubelle", "imprimante", "tasse", "lunettes", "voiture", "camion", "cadeau", "chat", "assiette", "bougie", "dent"];
const BONUS_ART: Art[] = ["billet", "canape", "cadeau", "verre", "ticket", "soleil", "bouclier", "chat", "assiette", "billet", "gateau", "papier", "billet", "bocal", "de"];

export interface MailFace extends CardFace {
  /** Sorte de courrier : facture, publicité… */
  sort?: string;
}

const SORT: Record<(typeof MAIL)[number]["type"], string> = { facture: "Facture", pub: "Publicité", amende: "Amende", cadeau: "Bonne nouvelle", demande_argent: "On vous demande", deplacement: "En route" };

const signed = (n: number): string => `${n > 0 ? "+" : "−"}${JourDePaie.money(Math.abs(n))}`;

/** Ce qu'une carte montre en plus de son texte. Un mini-jeu, tiré du même paquet, n'a qu'un dé. */
export function faceOf(deck: JourDePaie.Deck, title: string): MailFace {
  if (deck === "courrier") {
    const i = MAIL.findIndex((c) => c.titre === title);
    const c = MAIL[i];
    if (!c) return { art: "papier" };
    // Le beau-frère laisse le choix : 50 ou 200, la phrase le dit.
    const n = c.titre === "Beau-frère en difficulté" ? 0 : c.effet.montant;
    return { art: MAIL_ART[i]!, sort: SORT[c.type], ...(n ? { amount: { text: signed(n), good: n > 0, note: c.type === "facture" ? "le jour de paye" : "tout de suite" }, plain: !c.effet.notes } : {}) };
  }
  if (deck === "affaires") {
    const i = DEALS.findIndex((c) => c.titre === title);
    const c = DEALS[i];
    return c ? { art: DEAL_ART[i]!, amount: { text: JourDePaie.money(c.prix_achat), good: true, note: `à l'achat, revente ${JourDePaie.money(c.prix_revente)}` } } : { art: "ticket" };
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
