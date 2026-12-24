import { describe, expect, it } from "vitest";
import { AWAY, ECO, Metronome, beatOf, everyOf, limitOf } from "./rate.js";

/** Rafraîchissements entre deux images dessinées, sur un écran à `hz` dont l'heure tremble de `jitter` ms, une fois l'écran connu. */
function rhythm(hz: number, fps: number, jitter = 0.6): number[] {
  const m = new Metronome();
  const at: number[] = [];
  for (let i = 0; i < hz * 6; i++) if (m.due((i * 1000) / hz + Math.sin(i * 7.3) * jitter, fps) && i > hz) at.push(i);
  return [...new Set(at.slice(1).map((v, i) => v - at[i]!))];
}

describe("cadence des images", () => {
  it("des images toujours à intervalle égal, sur tous les écrans et à tous les plafonds", () => {
    for (const hz of [59.94, 60, 60.1, 75, 90, 120, 144, 165, 240])
      for (const fps of [24, 30, 60, 100, 120, 144, 240]) expect(rhythm(hz, fps), `${fps} sur ${hz} Hz`).toEqual([everyOf(hz, fps)]);
    expect(rhythm(144, Infinity)).toEqual([1]);
    // Douze par seconde, sans focus : à un rafraîchissement près.
    for (const n of rhythm(240, 12)) expect(Math.abs(n - 20)).toBeLessThanOrEqual(1);
  });
  it("le rythme régulier le plus proche de la limite, qui n'est jamais dépassée de plus d'un quart ; l'écran reste la limite", () => {
    const got = (hz: number, fps: number): number => Math.round(hz / everyOf(hz, fps));
    expect([60, 75, 120, 144, 165, 240].map((hz) => got(hz, 60))).toEqual([60, 75, 60, 72, 55, 60]);
    expect([60, 120, 144, 240].map((hz) => got(hz, 100))).toEqual([60, 120, 72, 120]);
    // Au repos, un plateau demande 24 images : sur 60 Hz, vingt suffisent.
    expect([got(60, 24), got(120, 24), got(144, 24), got(60, 30), got(144, 30)]).toEqual([20, 24, 24, 30, 29]);
    for (const hz of [59.94, 60, 60.1]) expect(everyOf(hz, 60)).toBe(1);
    for (const hz of [60, 75, 90, 120, 144, 165, 240]) for (const fps of [30, 60, 100, 120, 144, 240]) {
      expect(hz / everyOf(hz, fps)).toBeLessThanOrEqual(Math.max(fps * 1.26, 0));
      expect(hz / everyOf(hz, fps)).toBeGreaterThanOrEqual(Math.min(hz, fps * 0.6) * 0.99);
    }
  });
  it("après un trou, reprend sans rattraper les images perdues", () => {
    const m = new Metronome();
    expect(m.due(0, 60)).toBe(true);
    expect(m.due(5000, 60)).toBe(true);
    expect(m.due(5005, 60)).toBe(false);
    expect(m.due(5017, 60)).toBe(true);
  });
  it("onglet caché : rien ; sans focus : quelques images ; économe : trente au plus", () => {
    const s = { cap: 60, eco: false, focus: true, hidden: false };
    expect(limitOf(s)).toEqual({ fps: 60, why: "plafond" });
    expect(limitOf({ ...s, hidden: true }).fps).toBe(0);
    expect(new Metronome().due(1, 0)).toBe(false);
    expect(limitOf({ ...s, focus: false })).toEqual({ fps: AWAY, why: "sans focus" });
    expect(limitOf({ ...s, eco: true })).toEqual({ fps: ECO, why: "économe" });
    expect(limitOf({ ...s, eco: true, focus: false }).fps).toBe(AWAY);
    expect(limitOf({ ...s, cap: Infinity }).why).toBe("libre");
  });
  it("le temps d'une image est celui du rythme suivi, sans prendre une page qui rame pour un écran lent", () => {
    const fps = (cap: number, hz: number): number => Math.round(1000 / beatOf(cap, hz));
    expect([0, 60, 75, 120, 144, 165, 240].map((hz) => fps(60, hz))).toEqual([60, 60, 75, 60, 72, 55, 60]);
    expect([fps(30, 144), fps(120, 144), fps(144, 60)]).toEqual([29, 144, 60]);
    // Sans limite, une carte n'a pas à tenir 240 images avec la moitié de ses forces.
    expect([fps(Infinity, 60), fps(Infinity, 120), fps(Infinity, 240)]).toEqual([60, 120, 120]);
    expect([fps(60, 24), fps(Infinity, 0)]).toEqual([60, 60]);
  });

  /** Une page ouverte : `sec` secondes d'appels à `hz`, à la suite des précédents ; rend les écarts entre images, une fois la première seconde passée. */
  function page(m: Metronome, cap = 60): (hz: number, sec?: number, jitter?: number) => number[] {
    let t = 0;
    return (hz, sec = 4, jitter = 0.4) => {
      const at: number[] = [];
      for (let i = 0; i < hz * sec; i++) if (m.due((t += 1000 / hz) + Math.sin(i * 7.3) * jitter, cap) && i > hz) at.push(t);
      return at.slice(1).map((v, i) => Math.round(((v - at[i]!) * hz) / 1000));
    };
  }
  it("la fenêtre passe d'un écran à l'autre : en une seconde, le rythme est de nouveau régulier", () => {
    const m = new Metronome();
    const on = page(m);
    for (const hz of [120, 60, 144, 60, 120, 144, 165, 75, 240, 60]) expect([...new Set(on(hz))], `${hz} Hz`).toEqual([everyOf(hz, 60)]);
  });
  it("l'écran se reconnaît seul, plus rapide ou plus lent ; une page qui rame ou un chargement haché n'y changent rien", () => {
    const m = new Metronome();
    let t = 0;
    const calls = (n: number, gap: (i: number) => number): void => {
      for (let i = 0; i < n; i++) m.due((t += gap(i)), 60);
    };
    calls(96, (i) => [4, 31, 9, 50, 17][i % 5]!);
    expect(m.screen).toBe(0);
    for (const hz of [60, 120, 144]) calls(48, () => 1000 / hz), expect(m.screen).toBe(hz);
    // Une image sur deux, puis sur trois : la page rame, l'écran est le même.
    calls(240, () => 2000 / 144);
    expect([m.screen, Math.round(m.hz)]).toEqual([144, 72]);
    calls(240, () => 3000 / 144);
    expect(m.screen).toBe(144);
    calls(120, () => 1000 / 60);
    expect(m.screen).toBe(60);
    // Du simple au double, rien ne distingue un écran lent d'une page qui rame : c'est sa place sur le bureau qui le dit (cadence.ts).
    calls(48, () => 1000 / 120);
    calls(240, () => 1000 / 60);
    expect(m.screen).toBe(120);
    m.moved();
    calls(48, () => 1000 / 60);
    expect(m.screen).toBe(60);
  });
});
