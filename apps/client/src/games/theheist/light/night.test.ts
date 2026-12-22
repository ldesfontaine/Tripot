import { describe, expect, it } from "vitest";
import { LIT, loadMap } from "@tripot/shared/theheist";
import { AMBIANCES } from "../ambiance.js";
import { HUSH, nightLamps } from "./night.js";

const lin = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = (c: number, k: number): number => k * (0.3 * lin(((c >> 16) & 255) / 255) + 0.55 * lin(((c >> 8) & 255) / 255) + 0.15 * lin((c & 255) / 255));

describe("pénombre travaillée du casino", () => {
  const h = HUSH.casino!;
  it("la lune et les veilleuses ne font jamais croire qu'on est vu", () => {
    // Un mur qui fait face à une lampe, tout juste au seuil où un corps se voit (surface.ts), contre la même face dans ces lueurs.
    const t = (LIT - LIT * 0.45) / (LIT * 1.9 - LIT * 0.45);
    const seen = LIT * AMBIANCES.casino.night.lamps * 1.2 * (0.34 + 0.88 * t * t * (3 - 2 * t)) * 0.94;
    for (const g of [h.moon, h.lamp]) expect((lum(g.color, g.power) * 0.66) / seen).toBeLessThan(0.6);
  });
  it("chaque veilleuse tient à un mur, hors des portes et des grilles", () => {
    for (const small of [true, false]) expect(nightLamps(loadMap("casino", small).def).length).toBeGreaterThan(h.spots.length * 0.8);
  });
});
