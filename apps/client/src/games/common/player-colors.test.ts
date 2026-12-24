import { FORMER_COLORS, PLAYER_COLORS, currentColor } from "@tripot/shared";
import { describe, expect, it } from "vitest";
import { mixed } from "../thestick/brush.js";
import { HOURS } from "../thestick/dress.js";
import { TONES } from "../thestick/flat.js";
import { stickColor } from "../thestick/colors.js";

/*
 * Les couleurs de joueur, comme les voit un œil ordinaire et les deux daltonismes courants (vert et rouge), plus le bleu-jaune, rare.
 * Simulation de Machado (2009), sévérité 1 ; écarts en OKLab × 100.
 */
type Matrix = readonly (readonly [number, number, number])[];
const NORMAL: Matrix = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const COMMON: Record<string, Matrix> = {
  normale: NORMAL,
  deutéranopie: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protanopie: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
};
const TRITAN: Matrix = [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]];

const linear = (v: number): number => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
function lab(color: number, m: Matrix = NORMAL): [number, number, number] {
  const rgb = [16, 8, 0].map((s) => linear((color >> s) & 255)) as [number, number, number];
  const [r, g, b] = m.map((row) => Math.min(1, Math.max(0, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2]))) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const mm = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * mm - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * mm + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * mm - 0.808675766 * s];
}
const gap = (a: number, b: number, m: Matrix): number => 100 * Math.hypot(...lab(a, m).map((v, k) => v - lab(b, m)[k]!));
/** Le plus petit écart entre deux des `n` premières, et lesquelles. */
function closest(n: number, m: Matrix, colors: readonly number[] = PLAYER_COLORS): { d: number; pair: string } {
  let out = { d: Infinity, pair: "" };
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const d = gap(colors[i]!, colors[j]!, m);
      if (d < out.d) out = { d, pair: `#${colors[i]!.toString(16)} et #${colors[j]!.toString(16)}` };
    }
  return out;
}

/** Tout ce qui peut se trouver derrière un bonhomme de TheStick : chaque lieu, à chaque heure, du ciel aux silhouettes proches. */
const BACKDROPS = Object.values(TONES).flatMap((t) => HOURS.flatMap(([tint, k, kh]) => [...[t.sky, t.far, t.mid, t.near].map((c) => mixed(c, tint, k)), mixed(t.haze, tint, kh)]));

describe("couleurs de joueur", () => {
  // Huit couleurs sans vert, sans fluo et lisibles sur des fonds chauds : l'écart se resserre quand il y en a plus.
  for (const [n, least] of [[4, 17], [6, 9], [8, 8.5]] as const)
    for (const [eye, m] of Object.entries(COMMON))
      it(`les ${n} premières se distinguent, vision ${eye}`, () => {
        const c = closest(n, m);
        expect(c.d, c.pair).toBeGreaterThanOrEqual(least);
      });

  it("restent séparées en tritanopie", () => {
    expect(closest(4, TRITAN).d).toBeGreaterThanOrEqual(11);
    expect(closest(8, TRITAN).d).toBeGreaterThanOrEqual(5);
  });

  it("ni vert, ni teal, ni fluo", () => {
    for (const color of PLAYER_COLORS) {
      const [, a, b] = lab(color);
      const chroma = Math.hypot(a, b);
      const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
      const [r, g, bl] = [16, 8, 0].map((s) => (color >> s) & 255) as [number, number, number];
      expect(g, color.toString(16)).toBeLessThan(Math.max(r, bl));
      if (chroma > 0.03) expect(hue < 105 || hue > 230, `${color.toString(16)} : teinte ${Math.round(hue)}`).toBe(true);
      expect(chroma, color.toString(16)).toBeLessThanOrEqual(0.17);
    }
  });

  it("se détachent en traits fins de tous les fonds de TheStick", () => {
    expect(BACKDROPS.length).toBeGreaterThan(200);
    for (const color of PLAYER_COLORS)
      for (const [eye, m] of Object.entries(COMMON)) {
        const d = Math.min(...BACKDROPS.map((c) => gap(color, c, m)));
        expect(d, `#${color.toString(16)}, vision ${eye}`).toBeGreaterThanOrEqual(6.5);
      }
  });

  it("convertit chaque ancienne couleur en une couleur d'aujourd'hui", () => {
    const now = PLAYER_COLORS as readonly number[];
    expect(Object.keys(FORMER_COLORS)).toHaveLength(8);
    for (const old of Object.keys(FORMER_COLORS)) expect(now).toContain(currentColor(Number(old)));
    for (const color of now) expect(currentColor(color)).toBe(color);
  });
});

describe("les mêmes couleurs, telles que TheStick les dessine", () => {
  const stick = PLAYER_COLORS.map(stickColor);
  const hue = (c: number): number => ((Math.atan2(lab(c)[2], lab(c)[1]) * 180) / Math.PI + 360) % 360;

  it("les quatre premières restent au moins aussi séparées que dans le salon", () => {
    for (const [eye, m] of Object.entries(COMMON)) expect(closest(4, m, stick).d, eye).toBeGreaterThanOrEqual(closest(4, m).d);
  });

  it("chacune garde sa teinte, plus claire et aussi vive, sans vert ni fluo", () => {
    PLAYER_COLORS.forEach((room, k) => {
      const [c, name] = [stick[k]!, room.toString(16)];
      const chroma = Math.hypot(lab(c)[1], lab(c)[2]);
      expect(lab(c)[0], name).toBeGreaterThanOrEqual(lab(room)[0] - 0.001);
      // Le crème n'a presque pas de teinte : elle ne se mesure pas.
      if (chroma > 0.03) expect(Math.abs(hue(c) - hue(room)), name).toBeLessThanOrEqual(6);
      expect(chroma, name).toBeGreaterThanOrEqual(Math.hypot(lab(room)[1], lab(room)[2]) * 0.95);
      expect(chroma, name).toBeLessThanOrEqual(0.18);
      expect((c >> 8) & 255, name).toBeLessThan(Math.max((c >> 16) & 255, c & 255));
    });
  });
});
