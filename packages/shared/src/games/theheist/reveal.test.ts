import { describe, expect, it } from "vitest";
import { LIT } from "./light.js";
import { SHAPE, clearOf, reveal, type Known } from "./reveal.js";

const after = (ms: number, known: Known, clear: number, from = 0): number => {
  let v = from;
  for (let t = 0; t < ms; t += 10) v = reveal(v, known, clear, 10);
  return v;
};

describe("apparition d'un adversaire", () => {
  it("se précise en entrant dans la lumière, en approchant, et de nuit", () => {
    expect(clearOf(LIT - 0.01, 9, 2.6, 0.7, 0)).toBe(0);
    expect(clearOf(LIT, 9, 2.6, 0.7, 0)).toBeCloseTo(0.3, 5);
    expect(clearOf(LIT + 0.2, 9, 2.6, 0.7, 0)).toBe(1);
    // Dans le noir : à peine à 2,6 m, entier à 1,9 m.
    expect(clearOf(0, 2.59, 2.6, 0.7, 0)).toBeLessThan(0.05);
    expect(clearOf(0, 1.9, 2.6, 0.7, 0)).toBeCloseTo(1, 5);
    // Vision de nuit : à peine à 17 m, entier à 14 m.
    expect(clearOf(0, 16.9, 2.6, 0.7, 17)).toBeLessThan(0.05);
    expect(clearOf(0, 14, 2.6, 0.7, 17)).toBe(1);
  });
  it("tout juste appris, il ne dépasse pas la silhouette", () => {
    expect(after(1000, "told", 1)).toBe(SHAPE);
    expect(after(1000, "told", 0)).toBe(SHAPE);
  });
  it("vite en pleine lumière, lentement dans la pénombre, et sans jamais couper", () => {
    expect(after(80, "shown", 1)).toBe(1);
    expect(after(80, "shown", 0)).toBeLessThan(SHAPE);
    expect(after(1000, "shown", 0)).toBe(SHAPE);
    // Il s'enfonce dans l'ombre : ses couleurs s'éteignent, il ne disparaît pas.
    expect(after(1000, "shown", 0, 1)).toBe(SHAPE);
    expect(after(200, "no", 1, 1)).toBe(0);
    for (const clear of [0, 0.5, 1]) for (const known of ["no", "told", "shown"] as const) for (const from of [0, 0.3, 0.7, 1]) expect(Math.abs(reveal(from, known, clear, 16) - from)).toBeLessThan(0.25);
  });
});
