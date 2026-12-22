import { describe, expect, it } from "vitest";
import { MonoFlop } from "@tripot/shared";
import { CARD_ART, faceOf } from "./card-art.js";

describe("cartes de MonoFlop", () => {
  it("un dessin par carte, et le montant que le moteur applique", () => {
    for (const deck of ["event", "custom"] as const) expect(CARD_ART[deck].length).toBe(MonoFlop.CARDS[deck].length);
    const at = (title: string) => faceOf("custom", MonoFlop.CARDS.custom.findIndex((c) => c.title === title));
    expect(at("Tonton est passé")).toMatchObject({ art: "enveloppe", plain: true, amount: { good: true } });
    expect(at("Tonton est passé").amount!.text).toMatch(/^\+550/);
    expect(at("Coutume de tabac").amount!.text).toMatch(/^−300/);
    // Ce qui dépend des dés ou des biens reste dans la phrase.
    expect(at("Vide-grenier").amount).toBeUndefined();
  });
});
