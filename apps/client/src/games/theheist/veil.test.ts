import { describe, expect, it } from "vitest";
import { BACK, GONE, Veil } from "./veil.js";

const DT = 1 / 60;
const run = (v: Veil, dist: (n: number) => number, n: number): number[] => Array.from({ length: n }, (_, i) => v.step(dist(i), DT));

describe("mon corps près de la caméra", () => {
  it("entier de loin, effacé tout contre, et de l'un à l'autre sans saut", () => {
    const v = new Veil();
    expect(run(v, () => 3, 30).at(-1)).toBe(1);
    const l = run(v, (i) => Math.max(0.3, 3 - i * 0.08), 90);
    expect(l.at(-1)).toBe(0);
    for (let i = 1; i < l.length; i++) expect(l[i - 1]! - l[i]!).toBeLessThan(0.2);
    expect(run(v, () => 3, 60).at(-1)).toBe(1);
  });
  it("jamais à moitié effacé plus d'un cinquième de seconde, à quelque recul qu'elle s'arrête", () => {
    for (let d = 0.3; d < 1.6; d += 0.05) {
      const l = run(new Veil(), () => d, 12 + 1).slice(12);
      expect([0, 1], `${d.toFixed(2)} m`).toContain(l[0]);
    }
  });
  it("une distance qui hésite de quelques centimètres, à n'importe quel recul, ne le fait pas clignoter", () => {
    for (let d = GONE - 0.1; d < BACK + 0.1; d += 0.05) {
      const v = new Veil();
      run(v, () => d, 60);
      const l = run(v, (i) => d + (i % 2 ? 0.02 : -0.02), 120).slice(30);
      expect(Math.max(...l) - Math.min(...l), `${d.toFixed(2)} m`).toBeLessThan(0.08);
    }
  });
});
