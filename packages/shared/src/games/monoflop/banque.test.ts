import { describe, expect, it } from "vitest";
import { TILES, pledgeOf, redeemOf } from "./board.js";
import { coverPlan, type MState } from "./engine.js";
import { Table, offer } from "./officiel/table.js";

/*
 * La banque, cas par cas : docs/etudes/regles-monoflop.md. Par défaut elle a ce que contient la boîte, moins l'argent
 * distribué. « Montant libre » et « Illimitée » (la règle écrite : elle ne fait jamais faillite) restent au choix.
 */

const limited = (bankCash: number, n = 3, more: Record<string, unknown> = {}) => new Table(n, { bankMode: "custom", bankCash, ...more });
const bank = (t: Table) => (t.s as MState).bank;
const dry = (t: Table) => t.last.filter((e) => e.e === "dry") as unknown as { p: string; due: number; paid: number }[];

describe("Banque comme la boîte, par défaut", () => {
  // 15 140 $ dans la boîte d'avant 2008, dix francs pour un dollar, comme le départ (1 500 $ → 15 000 F).
  it("la boîte entière, moins l'argent de départ de chacun", () => {
    expect([2, 4, 6].map((n) => bank(new Table(n)))).toEqual([121_400, 91_400, 61_400]);
  });

  it("l'argent de départ distribué au-delà de la boîte laisse la caisse vide, jamais négative", () => {
    expect(bank(new Table(6, { startingCash: 30_000 }))).toBe(0);
  });
});

describe("Banque illimitée, au choix", () => {
  it("elle paie tout, sans compter", () => {
    const t = new Table(2, { bankMode: "unlimited" });
    expect(bank(t)).toBeUndefined();
    t.p("a").pos = TILES.length - 1;
    t.play("a", { k: "roll" }, 1, 2);
    expect(t.cash("a")).toBeGreaterThanOrEqual(15_000 + 2000);
  });
});

describe("Banque limitée", () => {
  it("montant libre : la caisse contient ce montant, l'argent de départ déjà distribué", () => {
    const t = limited(7000);
    expect(bank(t)).toBe(7000);
    expect(t.cash("a")).toBe(15_000);
  });

  it("1. un achat rend l'argent à la caisse", () => {
    const t = limited(1000);
    t.land("a", "Poya Sud").play("a", { k: "buy" });
    expect(bank(t)).toBe(1000 + 1150);
  });

  it("1. taxe : à la caisse ; avec la cagnotte, à la cagnotte", () => {
    const t = limited(0);
    t.land("a", "Taxe sur le sucre");
    expect([bank(t), t.s.pot]).toEqual([650, 0]);
    const j = limited(0, 3, { jackpot: true });
    j.land("a", "Taxe sur le sucre");
    expect([bank(j), j.s.pot]).toEqual([0, 650]);
  });

  it("2. prime de Tontouta : ce qu'il reste, puis rien", () => {
    const t = limited(500, 2);
    t.land("a", "Aéroport Tontouta");
    expect([t.cash("a"), bank(t)]).toEqual([15_500, 0]);
    expect(dry(t)).toMatchObject([{ p: "a", due: 2000, paid: 500 }]);
    t.until("b");
    t.p("b").pos = TILES.length - 3;
    t.play("b", { k: "roll" }, 1, 2);
    expect([t.cash("b"), bank(t)]).toEqual([15_000, 0]);
    expect(dry(t)).toMatchObject([{ p: "b", due: 2000, paid: 0 }]);
  });

  it("3. carte pour tous : celui qui tire est servi d'abord, puis dans l'ordre du tour", () => {
    const t = limited(0);
    t.until("b");
    (t.s as MState).bank = 750;
    t.stack("custom", "Tournée générale");
    t.land("b", "Coutume");
    expect([t.cash("b"), t.cash("c"), t.cash("a"), bank(t)]).toEqual([15_300, 15_300, 15_150, 0]);
  });

  it("4. hypothèque : la banque avance ce qu'elle a, le gage se lève au prix du titre", () => {
    const i = Table.i("Tomo");
    const t = limited(300).give("a", "Tomo");
    t.play("a", { k: "pledge", tile: i });
    expect([t.cash("a"), bank(t), t.mortgaged("Tomo")]).toEqual([15_300, 0, true]);
    expect(pledgeOf(i)).toBeGreaterThan(300);
    t.play("a", { k: "redeem", tile: i });
    expect([t.cash("a"), bank(t)]).toEqual([15_300 - redeemOf(i), redeemOf(i)]);
  });

  it("4. hypothèque : caisse vide, refusée", () => {
    const t = limited(0).give("a", "Tomo");
    expect(t.try("a", { k: "pledge", tile: Table.i("Tomo") })).toBe("La banque est à sec : elle n'a rien à te prêter.");
    expect(t.mortgaged("Tomo")).toBe(false);
  });

  it("5. vente d'une maison : ce qu'il reste, même rien", () => {
    const t = limited(100).give("a", "Tomo", "Boulouparis", "Poya Sud", "Poya Nord").put("Tomo", { houses: 1 }).put("Boulouparis", { houses: 1 });
    t.play("a", { k: "sell", tile: Table.i("Tomo") });
    expect([t.cash("a"), bank(t), t.houses("Tomo")]).toEqual([15_100, 0, 0]);
    t.play("a", { k: "sell", tile: Table.i("Boulouparis") });
    expect([t.cash("a"), t.houses("Boulouparis")]).toEqual([15_100, 0]);
  });

  it("5. vente d'une région d'un coup : la même limite", () => {
    const t = limited(100).give("a", "Tomo", "Boulouparis", "Poya Sud", "Poya Nord").put("Tomo", { houses: 2 }).put("Boulouparis", { houses: 2 });
    t.play("a", { k: "raze", tile: Table.i("Tomo") });
    expect([t.cash("a"), bank(t), t.houses("Tomo")]).toEqual([15_100, 0, 0]);
  });

  it("6. faillite : les bâtiments rendus sont payés dans la limite de la caisse", () => {
    const t = limited(100).give("a", "Tomo", "Boulouparis", "Poya Sud", "Poya Nord").put("Tomo", { houses: 1 });
    t.give("b", "Baie des Citrons", "Anse Vata").put("Baie des Citrons", { hotel: true });
    t.cash("a", 0);
    t.land("a", "Baie des Citrons");
    const b = t.cash("b");
    // Ses terrains sans la maison ne suffisent pas à payer, et la banque n'a que 100 F à donner.
    t.play("a", { k: "bankrupt" });
    expect([t.cash("b"), bank(t)]).toEqual([b + 100, 0]);
  });

  it("7. dette : la couverture ne compte que ce que la banque paie ; sinon la faillite est permise", () => {
    const t = limited(0).give("a", "Îlot Amédée", "Port Ouenghi").give("b", "Baie des Citrons", "Anse Vata");
    t.cash("a", 100);
    t.land("a", "Baie des Citrons");
    expect(t.stage).toBe("debt");
    const plan = coverPlan(t.s)!;
    expect(plan.steps).toEqual([]);
    expect(plan.missing).toBeGreaterThan(0);
    expect(t.try("a", { k: "cover" })).toContain("il te manque");
    t.play("a", { k: "bankrupt" });
    expect(t.p("a").bankrupt).toBe(true);
  });

  it("8. un échange entre joueurs ne touche pas la caisse", () => {
    const t = limited(1000).give("a", "Tomo");
    t.play("a", { k: "propose", to: "b", give: offer({ tiles: ["Tomo"] }), get: offer({ cash: 500 }) });
    t.play("b", { k: "accept", trade: 1 });
    expect([t.cash("a"), t.cash("b"), bank(t)]).toEqual([15_500, 14_500, 1000]);
  });
});
