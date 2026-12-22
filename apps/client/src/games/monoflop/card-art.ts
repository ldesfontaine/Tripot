import { MonoFlop, type Deck } from "@tripot/shared";
import type { Art, CardFace } from "../common/card-art.js";

/* Le dessin et la somme de chaque carte de MonoFlop, dans l'ordre des paquets. */

export const CARD_ART: Record<Deck, Art[]> = {
  event: ["vitesse", "cle", "voiture", "verre", "soleil", "route", "cle", "photo", "case", "cerf", "panier", "plante", "soin", "pluie", "outil"],
  custom: ["barbecue", "cadenas", "cadeau", "tissu", "pack", "verre", "gateau", "bocal", "billet", "bouteille", "papier", "canape", "maison", "enveloppe", "couronne"],
};

/** Une somme fixe se montre en grand ; celle qui dépend des dés ou des biens reste dans la phrase. */
export function faceOf(deck: Deck, card: number): CardFace {
  const e = MonoFlop.CARDS[deck][card]!.effect;
  const art = CARD_ART[deck][card]!;
  const amount = (n: number, note: string) => ({ text: `${n > 0 ? "+" : "−"}${MonoFlop.money(Math.abs(n))}`, good: n > 0, note });
  switch (e.k) {
    case "cash":
      return { art, amount: amount(e.amount, "tout de suite"), plain: true };
    case "shareNext":
      return { art, amount: amount(e.amount, "pour deux joueurs") };
    case "all":
      return { art, amount: amount(e.amount, "pour chacun") };
    case "fromRichest":
      return { art, amount: amount(e.amount, "tout de suite") };
    case "toPoorest":
    case "toNext":
      return { art, amount: amount(-e.amount, "tout de suite") };
    default:
      return { art };
  }
}
