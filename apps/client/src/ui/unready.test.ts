import { describe, expect, it } from "vitest";
import { changed, unready, type Seen } from "./unready.js";

const before: Seen = { game: "monoflop", settings: { maxRounds: 25, bank: "boite" }, ready: true };

describe("mon « prêt » retiré par l'hôte", () => {
  it("dit quelle règle a changé", () => {
    expect(unready(before, { ...before, settings: { maxRounds: 30, bank: "boite" }, ready: false })).toEqual({ game: false, keys: ["maxRounds"] });
  });

  it("dit quand c'est le jeu qui a changé", () => {
    expect(unready(before, { game: "jour-de-paie", settings: { months: 2 }, ready: false })).toEqual({ game: true, keys: [] });
  });

  it("se tait quand je retire mon « prêt » moi-même, ou quand je ne l'avais pas donné", () => {
    expect(unready(before, { ...before, ready: false })).toBeNull();
    expect(unready({ ...before, ready: false }, { ...before, settings: { maxRounds: 30 }, ready: false })).toBeNull();
    expect(unready(null, { ...before, ready: false })).toBeNull();
    expect(changed(before, { ...before, settings: { maxRounds: 25, bank: "boite" } })).toEqual([]);
  });
});
