import { describe, expect, it } from "vitest";
import { PingWatch } from "./ping.js";

/** Un ping par seconde ; ce que le joueur voit à chaque fois. */
const seen = (pings: (number | null)[]): boolean[] => {
  const w = new PingWatch();
  return pings.map((p, k) => w.read(p, k * 1000));
};
const many = (n: number, v: number): number[] => Array.from({ length: n }, () => v);

describe("le ping ne se montre que s'il devient mauvais", () => {
  it("rien à dire d'un ping stable, même lointain", () => {
    expect(seen(many(60, 35)).some(Boolean)).toBe(false);
    expect(seen(many(60, 290)).some(Boolean)).toBe(false);
  });
  it("un pic isolé ne s'affiche pas", () => {
    expect(seen([...many(10, 40), 700, 700, ...many(10, 40)]).some(Boolean)).toBe(false);
  });
  it("il sort quand ça dure, et rentre quand ça s'arrange", () => {
    const s = seen([...many(10, 40), ...many(10, 420), ...many(10, 60)]);
    expect(s.slice(0, 13).some(Boolean)).toBe(false);
    expect(s.slice(13, 23).every(Boolean)).toBe(true);
    expect(s.at(-1)).toBe(false);
  });
  it("de loin, il faut nettement pire que d'habitude", () => {
    expect(seen([...many(5, 280), ...many(20, 400)]).some(Boolean)).toBe(false);
    expect(seen([...many(5, 280), ...many(20, 520)]).at(-1)).toBe(true);
  });
  it("juste sous le seuil, il ne clignote pas", () => {
    const s = seen([...many(5, 40), ...Array.from({ length: 40 }, (_, k) => (k < 6 ? 300 : k % 2 ? 235 : 245))]);
    expect(s.slice(9).every(Boolean)).toBe(true);
  });
  it("coupé du serveur, c'est une autre alerte qui parle", () => {
    expect(seen([...many(5, 40), ...many(6, 500), null])[11]).toBe(false);
  });
});
