import { describe, expect, it } from "vitest";
import { Pace, firstLevel, pixelRatio } from "./pace.js";

/** Joue `sec` secondes de mouvement ; `cost` donne le temps d'une image selon le cran. Rend les changements. */
function play(p: Pace, sec: number, cost: (level: number) => number): number[] {
  const moves: number[] = [];
  for (let t = 0; t < sec * 1000; ) {
    const ms = cost(p.level);
    t += ms;
    const next = p.frame(ms);
    if (next) {
      p.moved(next.level);
      moves.push(next.level);
    }
  }
  return moves;
}

describe("qualité automatique", () => {
  it("un gros PC garde le plus beau cran, à 60, 120 ou 144 Hz", () => {
    for (const hz of [60, 120, 144]) expect(play(new Pace(0, 2), 600, () => 1000 / hz)).toEqual([]);
  });

  it("un laptop descend cran par cran en quelques secondes, puis ne bouge plus", () => {
    const p = new Pace(0, 2);
    expect(play(p, 12, (l) => [45, 28, 16.7][l]!)).toEqual([1, 2]);
    // Le cran 1 reste trop lourd : au plus deux essais en une heure de mouvement, puis plus rien.
    const later = play(p, 3600, (l) => [45, 28, 16.7][l]!);
    expect(later).toEqual([1, 2, 1, 2]);
    expect(play(p, 3600, (l) => [45, 28, 16.7][l]!)).toEqual([]);
  });

  it("remonte sans hâte quand la machine suit, un cran à la fois", () => {
    const p = new Pace(2, 2);
    expect(play(p, 20, () => 16.7)).toEqual([]);
    expect(play(p, 8, () => 16.7)).toEqual([1]);
    expect(play(p, 20, () => 16.7)).toEqual([]);
    expect(play(p, 10, () => 16.7)).toEqual([0]);
  });

  it("à trente images par seconde demandées, trente images suffisent", () => {
    const p = new Pace(0, 2);
    for (let t = 0; t < 600_000; t += 33.3) expect(p.frame(33.3, 1000 / 30)).toBeNull();
  });

  it("fluide mais à bout de souffle : elle allège, et ne remonte que si la machine se repose", () => {
    const load = (l: number): number => [0.95, 0.8, 0.5][l]!;
    const run = (p: Pace, sec: number, of: (l: number) => number): number[] => {
      const moves: number[] = [];
      for (let t = 0; t < sec * 1000; t += 16.7) {
        const next = p.frame(16.7, 1000 / 60, of(p.level));
        if (next) p.moved(next.level), moves.push(next.level);
      }
      return moves;
    };
    const p = new Pace(0, 2);
    expect(run(p, 15, load)).toEqual([1, 2]);
    expect(run(p, 600, load)).toEqual([]);
    expect(run(p, 35, () => 0.2)).toEqual([1]);
  });

  it("un accroc isolé ne change rien", () => {
    const p = new Pace(0, 2);
    let k = 0;
    expect(play(p, 120, () => (++k % 300 === 0 ? 180 : 16.7))).toEqual([]);
  });

  it("à la limite entre fluide et lent, ne monte ni ne descend", () => {
    expect(play(new Pace(1, 2), 600, () => 19)).toEqual([]);
  });

  it("part du bas sur une puce intégrée, du haut sur une vraie carte", () => {
    const at = (s: string) => firstLevel(s, 2);
    expect(at("ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe(2);
    expect(at("ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe(2);
    expect(at("ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe(0);
    expect(at("ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe(0);
    expect(at("ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)")).toBe(0);
    expect(at("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)")).toBe(2);
    expect(at("")).toBe(1);
  });

  it("plafonne les pixels calculés, pas seulement la densité", () => {
    const low = { ratio: 1, pixels: 1_300_000 };
    expect(pixelRatio(1366, 768, 1, low)).toBe(1);
    const r = pixelRatio(1920, 1080, 1.25, low);
    expect(1920 * 1080 * r * r).toBeCloseTo(1_300_000, -1);
    expect(pixelRatio(2560, 1440, 2, { ratio: 1.75, pixels: 1e9 })).toBe(1.75);
  });
});
