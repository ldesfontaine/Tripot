import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { LIT, loadMap } from "@tripot/shared/theheist";
import { AMBIANCES } from "../ambiance.js";
import { hides } from "./eye.js";
import { HUSH, nightLamps } from "./night.js";
import { ISLE } from "./shader.js";

const lin = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = (c: number, k: number): number => k * (0.3 * lin(((c >> 16) & 255) / 255) + 0.55 * lin(((c >> 8) & 255) / 255) + 0.15 * lin((c & 255) / 255));

describe("pénombre travaillée", () => {
  const h = HUSH.casino!;
  it.each(["casino", "rue", "metro"] as const)("%s : la lune et les veilleuses ne font jamais croire qu'on est vu", (id) => {
    const { moon, lamp } = HUSH[id]!;
    // Un mur qui fait face à une lampe, tout juste au seuil où un corps se voit (surface.ts), contre la même face dans ces lueurs.
    const t = (1 - 0.72) / (1.06 - 0.72);
    const seen = LIT * AMBIANCES[id].night.lamps * 1.2 * (ISLE + (1 - ISLE) * t * t * (3 - 2 * t)) * 0.94;
    for (const g of [moon, lamp]) if (g) expect((lum(g.color, g.power) * 0.66) / seen).toBeLessThan(0.2);
  });
  it("chaque veilleuse tient à un mur, hors des portes et des grilles", () => {
    for (const small of [true, false]) expect(nightLamps(loadMap("casino", small).def).length).toBeGreaterThan(h.spots.length * 0.8);
  }, 30_000);
  it.each(["rue", "metro"] as const)("%s : une veilleuse près de chaque bouche d'aération, aucune sur une échelle", (id) => {
    for (const small of [true, false]) {
      const { def } = loadMap(id, small);
      const lamps = nightLamps(def);
      expect(lamps.length).toBeGreaterThan(15);
      expect(lamps.length).toBeLessThan(45);
      const bare = def.gates.filter((g) => g.kind === "grille" && !lamps.some((l) => Math.abs(l.z - g.z0) < 1 && Math.hypot(l.x - g.x, l.y - g.y) < 2.4));
      expect(bare.map((g) => `${g.x}, ${g.y}`)).toEqual([]);
      for (const l of lamps) for (const r of def.ladders) expect(Math.hypot(l.x - r.x, l.y - r.y) > 0.6 || l.z > r.z1 + 0.6).toBe(true);
    }
  }, 60_000);
  it("la brume est presque noire : au loin, seul ce qui est éclairé se voit", () => {
    for (const { fog, night } of Object.values(AMBIANCES)) {
      const mist = lum(fog[0], 1);
      // Un sol moyen (un dixième de clarté) sous une lampe au seuil où l'on se fait voir.
      expect(mist).toBeLessThan(LIT * night.lamps * 0.1 * 0.1);
    }
  });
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
