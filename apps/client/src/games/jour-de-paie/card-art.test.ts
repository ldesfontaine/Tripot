import { describe, expect, it } from "vitest";
import { BONUS, DEALS, MAIL, MALUS } from "@tripot/shared";
import { ART_COUNTS, faceOf } from "./card-art.js";

describe("cartes de Jour de paie", () => {
  it("un dessin par carte, et le montant que le moteur applique", () => {
    expect(ART_COUNTS).toEqual({ courrier: MAIL.length, affaires: DEALS.length, malus: MALUS.length, bonus: BONUS.length });
    expect(faceOf("courrier", "Loyer du mois")).toMatchObject({ art: "maison", sort: "Facture", amount: { good: false, note: "le jour de paye" } });
    expect(faceOf("courrier", "Loyer du mois").amount!.text).toMatch(/^−300/);
    expect(faceOf("affaires", "Canapé en cuir").amount!.note).toMatch(/revente 300/);
    expect(faceOf("malus", "Cambriolage de crêpes").amount).toMatchObject({ good: false, note: "par autre joueur" });
    expect(faceOf("bonus", "Pot de l'amitié").amount!.text).toMatch(/^\+20/);
    // La phrase disparaît seulement quand la somme dit tout.
    expect(faceOf("courrier", "Loyer du mois").plain).toBe(true);
    expect(faceOf("courrier", "Excès de vitesse").plain).toBe(false);
    expect(faceOf("malus", "Rhume carabiné").plain).toBe(false);
    // Sans argent en jeu, pas de somme : la phrase suffit.
    expect(faceOf("malus", "Panne de réveil").amount).toBeUndefined();
    expect(faceOf("bonus", "Mini-jeu : La dictée du banquier").art).toBe("de");
  });
});
