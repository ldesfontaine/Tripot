import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { LIT, loadMap } from "@tripot/shared/theheist";
import { AMBIANCES } from "../ambiance.js";
import { hides } from "./eye.js";
import { HUSH, nightLamps } from "./night.js";

const lin = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = (c: number, k: number): number => k * (0.3 * lin(((c >> 16) & 255) / 255) + 0.55 * lin(((c >> 8) & 255) / 255) + 0.15 * lin((c & 255) / 255));

describe("pénombre travaillée", () => {
  const h = HUSH.casino!;
  it.each(["casino", "rue", "metro"] as const)("%s : la lune et les veilleuses ne font jamais croire qu'on est vu", (id) => {
    const { moon, lamp } = HUSH[id]!;
    // Un mur qui fait face à une lampe, tout juste au seuil où un corps se voit (surface.ts), contre la même face dans ces lueurs.
    const t = (1 - 0.62) / (1.08 - 0.62);
    const seen = LIT * AMBIANCES[id].night.lamps * 1.2 * (0.3 + 0.7 * t * t * (3 - 2 * t)) * 0.94;
    for (const g of [moon, lamp]) if (g) expect((lum(g.color, g.power) * 0.66) / seen).toBeLessThan(0.6);
  });
  it("chaque veilleuse tient à un mur, hors des portes et des grilles", () => {
    for (const small of [true, false]) expect(nightLamps(loadMap("casino", small).def).length).toBeGreaterThan(h.spots.length * 0.8);
  }, 30_000);
});

describe("l'éclat d'une torche", () => {
  // Une lampe d'épaule, à 25 cm devant l'axe du corps ; repère de l'image : (x, hauteur, -y).
  const body = { x: 0, y: 0, z: 0, h: 1.62, r: 0.3 };
  const lens = new Vector3(0.3, 1.3, -0.2);
  it("ne traverse pas le corps qui la porte", () => expect(hides(body, new Vector3(-5, 1.4, 3), lens)).toBe(true));
  it("se voit de face, et par-dessus la tête", () => {
    expect(hides(body, new Vector3(6, 1.5, -1), lens)).toBe(false);
    expect(hides(body, new Vector3(-2, 6, 1), lens)).toBe(false);
  });
});
