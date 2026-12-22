import { describe, expect, it } from "vitest";
import { LIT, LightField, bakeField, cone, fall, gridsOf, sliceOf, sliceZ, SLICES, type LightState, type Torch } from "./light.js";
import { MAP_IDS, loadMap, mapDef, type Lamp, type MapDef } from "./maps.js";
import { Space, type Solid } from "./space.js";

const wall = (x0: number, y0: number, x1: number, y1: number, z0 = 0, z1 = 3.3, more: Partial<Solid> = {}): Solid => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, hw: (x1 - x0) / 2, hd: (y1 - y0) / 2, z0, z1, look: "mur", ...more });
const lamp = (x: number, y: number, z = 3, r = 7, power = 1): Lamp => ({ x, y, z, r, color: 0xffffff, power, mains: true, zone: 0, solid: false });
/** Une salle d'essai de 20 × 12 m, dans le repère du casino. */
function room(lamps: Lamp[], solids: Solid[] = []): LightField {
  const def = { ...mapDef("casino"), w: 20, d: 12, solids, lamps } as MapDef;
  return new LightField(def, new Space(20, 12, solids));
}
const state = (n: number, on = 1, torches: Torch[] = []): LightState => ({ lamps: new Uint8Array(n).fill(on), torches, flashes: [] });
const torch = (o: Partial<Torch> = {}): Torch => ({ slot: 2, x: 3, y: 6, z: 1.3, yaw: 0, pitch: 0, range: 14, cos: Math.cos((14 * Math.PI) / 180), power: 1, ...o });

describe("lampes fixes", () => {
  it("éclaire dessous, faiblit au loin, et rien une fois éteinte", () => {
    const f = room([lamp(10, 6)]);
    expect(f.at(10, 6, 1.1, state(1))).toBeGreaterThan(0.8);
    expect(f.at(13, 6, 1.1, state(1))).toBeGreaterThan(LIT);
    expect(f.at(16.4, 6, 1.1, state(1))).toBeLessThan(LIT / 2);
    expect(f.at(10, 6, 1.1, state(1, 0))).toBe(0);
  });

  it("un mur arrête la lumière, une vitre non", () => {
    const at = (s: Solid[]) => room([lamp(8, 6)], s).at(11, 6, 1.1, state(1));
    const open = at([]);
    expect(at([wall(9.85, 0, 10.15, 12, 0, 8)])).toBe(0);
    expect(at([wall(9.9, 0, 10, 12, 0, 3.3, { clear: true })])).toBeCloseTo(open, 5);
  });

  it("un plancher sépare les étages, et le pied d'un mur sombre reste sombre", () => {
    const f = room([lamp(8, 6)], [wall(0, 0, 20, 12, 3.4, 3.6), wall(9.85, 0, 10.15, 12, 0, 3.4)]);
    expect(f.at(8, 6, 3.75, state(1))).toBe(0);
    expect(f.at(8, 6, 5, state(1))).toBe(0);
    for (let x = 10.2; x < 12; x += 0.1) expect(f.at(x, 6, 0.2, state(1))).toBeLessThan(0.02);
  });

  it("derrière un comptoir, les jambes sont dans l'ombre et le buste éclairé", () => {
    const f = room([lamp(8, 6)], [wall(10, 2, 10.6, 10, 0, 1.1)]);
    expect(f.at(11.2, 6, 1.6, state(1))).toBeGreaterThan(2.5 * f.at(11.2, 6, 0.3, state(1)));
  });

  it("les lampes s'additionnent, chacune pour elle", () => {
    const f = room([lamp(8, 6), lamp(12, 6)]);
    const only = (k: number) => f.at(10, 6, 1.1, { lamps: Uint8Array.from([k === 0 ? 1 : 0, k === 1 ? 1 : 0]), torches: [], flashes: [] });
    expect(f.at(10, 6, 1.1, state(2))).toBeCloseTo(only(0) + only(1), 6);
  });

  it("le mât d'un lampadaire ne cache pas sa propre lampe", () => {
    expect(room([lamp(10, 6, 3.2)], [wall(9.86, 5.86, 10.14, 6.14, 0, 3.6)]).at(11.5, 6, 1.1, state(1))).toBeGreaterThan(0.5);
  });
});

describe("sources mobiles", () => {
  it("une torche éclaire son cône, pas à côté, et s'arrête aux murs", () => {
    const s = state(0, 1, [torch()]);
    const f = room([]);
    expect(f.at(10, 6, 1.3, s)).toBeGreaterThan(0.6);
    expect(f.at(10, 9, 1.3, s)).toBe(0);
    expect(f.at(2, 6, 1.3, s)).toBe(0);
    expect(f.at(17.5, 6, 1.3, s)).toBe(0);
    expect(f.source(10, 6, 1.3, s)).toBe(2);
    expect(room([], [wall(8, 0, 8.3, 12)]).at(10, 6, 1.3, s)).toBe(0);
  });

  it("la rame à quai arrête une torche", () => {
    const solids = [wall(0, 0, 0.6, 12)];
    const def = { ...mapDef("metro"), w: 20, d: 12, solids, lamps: [] } as MapDef;
    const space = new Space(20, 12, solids);
    const f = new LightField(def, space);
    const s = state(0, 1, [torch()]);
    expect(f.at(10, 6, 1.3, s)).toBeGreaterThan(0);
    space.extra = [wall(6, 0, 7, 12)];
    expect(f.at(10, 6, 1.3, s)).toBe(0);
  });

  it("un éclair porte à sa portée, et une rampe fait de l'ombre", () => {
    const flash = { x: 4, y: 6, z: 0.4, r: 8, power: 1 };
    const s = { lamps: new Uint8Array(0), torches: [], flashes: [flash] };
    expect(room([]).at(8, 6, 0.4, s)).toBeCloseTo(fall(4, 8), 6);
    const f = room([], [wall(5, 4, 9, 8, 0, 3, { ramp: 1 })]);
    expect(f.at(10, 6, 0.4, s)).toBe(0);
    expect(f.at(5.2, 6, 1.5, s)).toBeGreaterThan(0.5);
  });

  it("la torche porte loin puis s'éteint : visible aux quatre cinquièmes de sa portée", () => {
    expect(cone(1, 0.97, 0.8 * 14, 14)).toBeGreaterThan(LIT);
    expect(cone(1, 0.97, 14, 14)).toBe(0);
    expect(cone(0.97, 0.97, 3, 14)).toBe(0);
  });

  it("un corps sombre se découpe sur un fond éclairé", () => {
    const f = room([lamp(16, 6)], [wall(18, 0, 18.3, 12)]);
    const s = state(1);
    expect(f.at(10, 6, 1.3, s)).toBeLessThan(LIT);
    expect(f.behind(4, 6, 1.5, 10, 6, 1.3, s)).toBeGreaterThan(LIT);
    expect(f.behind(16, 6, 1.5, 10, 6, 1.3, s)).toBeLessThan(LIT);
  });
});

describe("les trois lieux", () => {
  it("tranches : aller et retour exacts, jamais dans un plancher", () => {
    for (const id of MAP_IDS) {
      const s = SLICES[id];
      for (let k = 0; k < s.n0 + s.n1; k++) expect(sliceOf(s, sliceZ(s, k))).toBeCloseTo(k, 5);
    }
  });

  it("même résultat à chaque calcul, d'un coup ou par tranches", () => {
    const [a, b] = [mapDef("casino", true), mapDef("casino", true)];
    bakeField(a);
    while (!bakeField(b, () => false));
    gridsOf(a).grids.forEach((g, i) => expect(g.data.every((v, k) => v === gridsOf(b).grids[i]!.data[k])).toBe(true));
  }, 40_000);

  it("les grilles suivent la géométrie exacte, et répondent en quelques microsecondes", () => {
    for (const id of MAP_IDS) {
      const { def, space } = loadMap(id);
      const f = new LightField(def, space);
      const s = state(def.lamps.length);
      let seed = 3;
      const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) / 2 ** 24;
      let flips = 0;
      let n = 0;
      while (n < 3000) {
        const [x, y, z] = [1 + rnd() * (def.w - 2), 1 + rnd() * (def.d - 2), 0.4 + rnd() * 6];
        let free = true;
        space.near(x, y, 0.28, (q) => void (free &&= z < q.z0 - 0.02 || z > q.z1 + 0.02));
        if (!free) continue;
        n++;
        let e = 0;
        for (const l of def.lamps) {
          const d = Math.hypot(l.x - x, l.y - y, l.z - z);
          if (d < l.r && space.ray(x, y, z, l.x, l.y, l.z, true) >= d - 0.35) e += fall(d, l.r) * l.power;
        }
        // Une décision n'est prise à tort que tout près du seuil ou d'un bord d'ombre.
        if (f.at(x, y, z, s) >= LIT !== e >= LIT) flips++;
      }
      expect(flips / n).toBeLessThan(0.08);
      const t = Date.now();
      for (let i = 0; i < 20000; i++) f.at(1 + (i % 40), 1 + (i % 30), 1.1, s);
      // Large marge : la machine des tests est partagée.
      expect((Date.now() - t) / 20).toBeLessThan(20);
    }
  });
});
