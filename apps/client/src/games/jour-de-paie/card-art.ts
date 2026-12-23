import { DEALS, JourDePaie, MAIL, NEWS } from "@tripot/shared";
import type { Art, CardFace } from "../common/card-art.js";

/* Le dessin et le montant de chaque carte de Jour de paie. */

/** Dans l'ordre du pack : un dessin par carte. */
const MAIL_ART: Art[] = [
  // Factures
  ...(["ampoule", "wifi", "maison", "robinet", "telephone", "gamelle", "vitesse", "musique", "papier", "robinet", "frigo", "anneaux", "camion", "case"] as const),
  // Médecin, puis garage
  ...(["soin", "dent", "thermometre", "haltere", "lunettes", "photo", "bouteille", "thermometre"] as const),
  ...(["voiture", "roue", "voiture", "ampoule", "outil", "musique", "parking"] as const),
  // Assurances, « Besoin d'argent ? »
  ...Array<Art>(4).fill("bouclier"),
  ...Array<Art>(5).fill("de"),
  // Cartes postales, puis publicités
  ...(["route", "poisson", "camion", "valise", "gateau", "enveloppe"] as const),
  ...(["valise", "plante", "pizza", "haltere", "lunettes", "enveloppe"] as const),
];
const DEAL_ART: Art[] = ["fer", "camion", "voilier", "case", "musique", "oeuf", "guitare", "pizza", "montre", "boules", "barbecue", "caravane", "timbre", "poisson", "canape", "plante", "casque", "vinyle", "velo", "poele", "tasse", "pain", "lave"];
const NEWS_ART: Art[] = ["couronne", "gateau", "musique", "chat", "billet", "photo", "enveloppe", "ticket", "canape", "gateau", "case", "papier", "poele", "outil", "oeuf", "musique", "fer", "plante", "boules", "maison", "barbecue", "verre", "panier"];

export interface MailFace extends CardFace {
  /** Sorte de courrier : facture, publicité… */
  sort?: string;
}

const SORT: Record<(typeof MAIL)[number]["type"], string> = { facture: "Facture", medecin: "Médecin", garage: "Garage", "assurance-medecin": "Assurance maladie", "assurance-garage": "Assurance auto", besoin: "À garder", postale: "Carte postale", publicite: "Publicité" };

const signed = (n: number): string => `${n > 0 ? "+" : "−"}${JourDePaie.money(Math.abs(n))}`;

/** Ce qu'une carte montre en plus de son texte. */
export function faceOf(deck: JourDePaie.Deck, title: string): MailFace {
  if (deck === "courrier") {
    const i = MAIL.findIndex((c) => c.titre === title);
    const c = MAIL[i];
    if (!c) return { art: "papier" };
    const base = { art: MAIL_ART[i]!, sort: SORT[c.type] };
    if (c.montant === undefined) return base;
    const cover = c.type.startsWith("assurance");
    return { ...base, amount: { text: signed(-c.montant), good: false, note: cover ? "de prime, le 31" : "le jour de paye" }, plain: c.type === "facture" };
  }
  if (deck === "nouvelles") {
    const i = NEWS.findIndex((c) => c.titre === title);
    const n = NEWS[i]?.montant ?? 0;
    return { art: NEWS_ART[i] ?? "papier", amount: { text: signed(n), good: n > 0, note: n > 0 ? "pour toi" : "pour la cagnotte" }, plain: true };
  }
  const i = DEALS.findIndex((c) => c.titre === title);
  const c = DEALS[i];
  return c ? { art: DEAL_ART[i]!, amount: { text: JourDePaie.money(c.prix_achat), good: true, note: `à l'achat, valeur réelle ${JourDePaie.money(c.prix_revente)}` } } : { art: "ticket" };
}

export const ART_COUNTS = { courrier: MAIL_ART.length, affaires: DEAL_ART.length, nouvelles: NEWS_ART.length };
