import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { OPENS, chipped, shadeOf, takesPaint } from "./opens.js";

const DIR = dirname(fileURLToPath(import.meta.url));
/** Ni un décor : la peinture elle-même, le plan qui la reprend exprès, et les textes de l'écran. */
const APART = new Set(["opens.ts", "plan.ts", "screen.ts"]);

/** Écart entre deux couleurs tel que l'œil le voit (CIE 1976) : à 20, personne ne les confond. */
function lab(hex: number): [number, number, number] {
  const [r, g, b] = [16, 8, 0].map((s) => ((hex >> s) & 255) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  const k = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const [x, y, z] = [k((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), k(0.2126 * r + 0.7152 * g + 0.0722 * b), k((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)];
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const gap = (a: number, b: number): number => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]!));

describe("la couleur de ce qui s'ouvre", () => {
  it("n'est portée par aucun décor, dans aucun des trois lieux", () => {
    const files = [DIR, join(DIR, "light")].flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !APART.has(f)).map((f) => join(d, f)));
    const close: string[] = [];
    for (const f of files)
      readFileSync(f, "utf8").split("\n").forEach((line, i) => {
        for (const m of line.matchAll(/(?:0x|#)([0-9a-fA-F]{6})\b/g)) if (gap(parseInt(m[1]!, 16), OPENS) < 20) close.push(`${m[0]} dans ${f.slice(DIR.length + 1)}:${i + 1}`);
      });
    expect(files.length).toBeGreaterThan(20);
    expect(close).toEqual([]);
  });
  it("n'est ni verte, ni turquoise, ni néon", () => {
    const [r, g, b] = [OPENS >> 16, (OPENS >> 8) & 255, OPENS & 255];
    expect(g).toBeLessThan(Math.min(r, b));
    // Saturation d'une peinture mate.
    expect(1 - Math.min(r, g, b) / Math.max(r, g, b)).toBeLessThan(0.5);
  });
  it("couvre le métal et le bois, pas les creux, le laiton des poignées ni le verre", () => {
    expect(takesPaint({ r: 0.27, g: 0.3, b: 0.34 })).toBe(true);
    expect(takesPaint({ r: 0.06, g: 0.12, b: 0.09 })).toBe(true);
    expect(takesPaint({ r: 0.01, g: 0.01, b: 0.01 })).toBe(false);
    expect(takesPaint({ r: 0.57, g: 0.32, b: 0.07 })).toBe(false);
    expect(takesPaint({ r: 0.33, g: 0.55, b: 0.66 })).toBe(false);
  });
  it("s'écaille un peu, toujours aux mêmes endroits, et garde le relief", () => {
    const bare = Array.from({ length: 4000 }, (_, i) => i).filter(chipped).length / 4000;
    expect(bare).toBeGreaterThan(0.05);
    expect(bare).toBeLessThan(0.15);
    expect(chipped(17)).toBe(chipped(17));
    expect(shadeOf({ r: 0.46, g: 0.48, b: 0.51 })).toBeGreaterThan(shadeOf({ r: 0.18, g: 0.21, b: 0.23 }));
  });
});
