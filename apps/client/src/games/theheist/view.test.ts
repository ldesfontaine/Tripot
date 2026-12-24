import { beforeEach, expect, it, vi } from "vitest";
import { FIELD, REACH, field, reach, tallOf } from "./view.js";

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
});
it("une valeur absente, trafiquée ou illisible reste dans les bornes", () => {
  expect([field.get(), reach.get()]).toEqual([FIELD.base, REACH.base]);
  for (const [v, wide, far] of [["400", FIELD.max, 1.15], ["-3", 80, 0.85], ["rien", 92, 1]] as const) {
    localStorage.setItem("tripot.theheist.champ", v);
    localStorage.setItem("tripot.theheist.recul", v);
    expect([field.get(), reach.get()]).toEqual([wide, far]);
  }
  field.set(300);
  reach.set(1.1);
  expect([field.get(), reach.get()]).toEqual([FIELD.max, 1.1]);
});
it("le champ choisi se retrouve en largeur, et reste sous ce que le serveur admet autour du regard", () => {
  const wideOf = (tall: number, aspect: number): number => (2 * Math.atan(Math.tan((tall * Math.PI) / 360) * aspect) * 180) / Math.PI;
  for (const wide of [80, 92, FIELD.max]) expect(wideOf(tallOf(wide, 16 / 9), 16 / 9)).toBeCloseTo(wide, 3);
  // Demi-champ admis par sim.ts (SCREEN) : 75 degrés.
  for (const aspect of [1, 4 / 3, 16 / 9, 21 / 9, 32 / 9]) expect(wideOf(tallOf(FIELD.max, aspect), aspect) / 2).toBeLessThan(75);
});
