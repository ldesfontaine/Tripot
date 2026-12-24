import { describe, expect, it } from "vitest";
import { bc1, moitieCouleur, octetsBc1 } from "./bc1.js";

/** Relit des blocs BC1 comme une carte graphique : bornes en 5-6-5, quatre teintes. */
function relit(b: Uint8Array, n: number): Uint8Array {
  const out = new Uint8Array(n * n * 4);
  const teinte = (c: number): number[] => [(((c >> 11) & 31) * 255) / 31, (((c >> 5) & 63) * 255) / 63, ((c & 31) * 255) / 31];
  for (let y = 0, p = 0; y < n; y += 4) for (let x = 0; x < n; x += 4, p += 8) {
    const [c0, c1] = [b[p]! | (b[p + 1]! << 8), b[p + 2]! | (b[p + 3]! << 8)];
    // Sinon la carte passe à trois teintes et du noir transparent.
    if (b.subarray(p + 4, p + 8).some((v) => v)) expect(c0).toBeGreaterThan(c1);
    const [h, l] = [teinte(c0), teinte(c1)];
    const quatre = [h, l, h.map((v, i) => (2 * v + l[i]!) / 3), h.map((v, i) => (v + 2 * l[i]!) / 3)];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) out.set([...quatre[(b[p + 4 + j]! >> (i * 2)) & 3]!.map(Math.round), 255], ((y + j) * n + x + i) * 4);
  }
  return out;
}
const N = 128;
const image = (f: (x: number, y: number) => number[]): Uint8Array => {
  const a = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) a.set([...f(x, y), 255], (y * N + x) * 4);
  return a;
};
const ecart = (a: Uint8Array, b: Uint8Array): number => a.reduce((s, v, i) => s + (i % 4 < 3 ? Math.abs(v - b[i]!) : 0), 0) / ((a.length * 3) / 4);

describe("couleurs en blocs BC1", () => {
  const essais: [string, (x: number, y: number) => number[], number][] = [
    ["un aplat", () => [86, 22, 32], 5],
    ["un dégradé", (x, y) => [40 + x, 30 + y / 2, 60 + x / 2], 4],
    ["des teintes qui s'opposent : rouge d'un côté, bleu de l'autre", (x) => [200 - x, 60, 70 + x], 5],
    ["un motif à filets d'or sur bordeaux", (x, y) => (Math.hypot((x % 64) - 32, (y % 64) - 32) % 14 < 4 ? [200, 150, 80] : [90, 24, 34]), 7],
  ];
  for (const [nom, f, most] of essais)
    it(`${nom} se relit presque pareil`, () => {
      const src = image(f);
      const b = new Uint8Array(octetsBc1(N));
      bc1(src, N, b);
      expect(b.length).toBe((N * N) / 2);
      expect(ecart(src, relit(b, N))).toBeLessThan(most);
    });

  it("les tailles du dessous gardent la lumière moyenne, jusqu'au dernier pixel", () => {
    const lin = (v: number): number => (v / 255) ** 2.2;
    const clair = (a: Uint8Array): number => a.reduce((s, v, i) => s + (i % 4 < 3 ? lin(v) : 0), 0) / ((a.length * 3) / 4);
    let a = image((x, y) => ((x >> 1) + (y >> 1)) % 2 ? [230, 180, 90] : [30, 20, 30]);
    const debut = clair(a);
    for (let n = N; n > 1; n >>= 1) {
      a = moitieCouleur(a, n);
      expect(a.length).toBe((n >> 1) ** 2 * 4);
      expect(Math.abs(clair(a) - debut)).toBeLessThan(0.02);
      const b = new Uint8Array(octetsBc1(n >> 1));
      bc1(a, n >> 1, b);
      expect(b.length % 8).toBe(0);
    }
  });
});
