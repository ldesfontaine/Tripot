import { describe, expect, it } from "vitest";
import { DEALS, MAIL } from "@tripot/shared";
import { ART_COUNTS, faceOf } from "./card-art.js";

describe("cartes de Jour de paie", () => {
  it("un dessin par carte, et le montant que le moteur applique", () => {
    expect(ART_COUNTS).toEqual({ courrier: MAIL.length, affaires: DEALS.length });
    expect(faceOf("courrier", "Loyer du mois")).toMatchObject({ art: "maison", sort: "Facture", amount: { good: false, note: "le jour de paye" } });
    expect(faceOf("courrier", "Loyer du mois").amount!.text).toMatch(/^−600/);
    expect(faceOf("affaires", "Canapé en cuir").amount!.note).toMatch(/valeur réelle 1.700/);
    // La phrase disparaît seulement quand la somme dit tout.
    expect(faceOf("courrier", "Loyer du mois").plain).toBe(true);
    expect(faceOf("courrier", "Pneu crevé")).toMatchObject({ sort: "Garage", plain: false });
    expect(faceOf("courrier", "Billet de mamie").amount).toMatchObject({ good: true });
    // Une carte postale ne parle pas d'argent.
    expect(faceOf("courrier", "Carte de la mer").amount).toBeUndefined();
  });
});
