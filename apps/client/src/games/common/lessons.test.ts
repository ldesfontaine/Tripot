import { beforeEach, describe, expect, it, vi } from "vitest";

const kept = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
vi.stubGlobal("location", { search: "" });
vi.stubGlobal("matchMedia", () => ({ matches: false }));
const { Lessons } = await import("./lessons.js");
const { advicePref } = await import("./prefs.js");
const open = () => new Lessons("essai", { saut: 1, coup: 2 });

describe("les conseils en jeu", () => {
  beforeEach(() => kept.clear());

  it("un conseil compris ne revient plus, même la fois suivante", () => {
    const a = open();
    expect([a.needs("saut"), a.needs("coup")]).toEqual([true, true]);
    a.learn("saut"), a.learn("coup");
    expect([a.needs("saut"), a.needs("coup")]).toEqual([false, true]);
    const b = open();
    expect([b.needs("saut"), b.needs("coup"), b.count("coup")]).toEqual([false, true, 1]);
  });

  it("coupés dans les réglages, aucun ne se montre, et ce qu'on savait reste su", () => {
    const a = open();
    a.learn("saut");
    advicePref.set("non");
    expect([a.needs("saut"), a.needs("coup")]).toEqual([false, false]);
    advicePref.set("oui");
    expect([a.needs("saut"), a.needs("coup")]).toEqual([false, true]);
  });

  it("une mémoire illisible fait réexpliquer, sans planter", () => {
    for (const bad of ["[\"saut\"]", "{", "null", "{\"saut\":\"x\"}"]) {
      kept.set("essai", bad);
      expect(open().needs("saut")).toBe(true);
    }
  });
});
