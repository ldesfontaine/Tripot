import { describe, expect, it } from "vitest";
import { TILES } from "@tripot/shared";
import type * as THREE from "three";
import { Matrix4 } from "three";
import { ISLES, MAIN } from "./caledonie.js";
import { EMBLEMS } from "./emblems.js";
import { BEHIND, DECK_SPOTS, DICE_ZONE, GROUND, PEBBLE, SPOTS, WATER, lotOffset } from "./layout.js";
import { BULK, type PropName } from "./props.js";
import { clear, plantCountry } from "./quarters.js";
import { heightAt } from "./relief.js";
import { LEAPS, SPAN, onCourse } from "./sea.js";

const inWater = (x: number, z: number) => Math.abs(x / WATER.a) ** WATER.n + Math.abs(z / WATER.b) ** WATER.n < 1;
const lot = (i: number) => ({ x: SPOTS[i]!.x + lotOffset(i).x, z: SPOTS[i]!.y + lotOffset(i).z });

describe("plateau de MonoFlop", () => {
  it("aucun bâtiment ne cache le nom ou le prix d'une case", () => {
    // Sur la dalle, le texte occupe la partie basse ; un bâtiment cache le sol derrière lui.
    const r = 0.26;
    for (let i = 0; i < TILES.length; i++) {
      const { x, z } = lot(i);
      SPOTS.forEach((s, j) => {
        const over = Math.abs(x - s.x) < r + PEBBLE.a * 0.62 && z + r > s.y - PEBBLE.b * 0.3 && z - r - 0.45 * BEHIND < s.y + PEBBLE.b * 0.8;
        expect(over, `${TILES[i]!.name} sur ${TILES[j]!.name}`).toBe(false);
      });
    }
  });

  it("chaque parcelle repose au sol, sans chevaucher sa voisine", () => {
    for (let i = 0; i < TILES.length; i++) {
      const a = lot(i);
      // En haut, les parcelles s'adossent au cadre et au ponton.
      if (i < 12 || i > 18) expect(heightAt(a.x, a.z), TILES[i]!.name).toBeGreaterThan(GROUND * 0.6);
      for (let j = i + 1; j < TILES.length; j++) expect(Math.hypot(a.x - lot(j).x, a.z - lot(j).z), `${TILES[i]!.name} et ${TILES[j]!.name}`).toBeGreaterThan(0.6);
    }
  });

  it("l'île tient au centre, loin des dalles, des dés et des cartes", () => {
    for (const { name, ring } of ISLES)
      for (const p of ring) {
        expect(inWater(p.x, p.z), name).toBe(true);
        for (const s of SPOTS) expect(Math.abs(p.x - s.x) < PEBBLE.a && Math.abs(p.z - s.y) < PEBBLE.b, name).toBe(false);
        expect(Math.abs(p.x - DICE_ZONE.x) < DICE_ZONE.half && Math.abs(p.z - DICE_ZONE.z) < DICE_ZONE.half, name).toBe(false);
        for (const d of Object.values(DECK_SPOTS)) expect(Math.hypot(p.x - d.x, p.z - d.z), name).toBeGreaterThan(0.9);
      }
  });

  it("garde la géographie : axe nord-ouest vers sud-est, Loyauté à l'est, île des Pins au sud, Bélep au nord", () => {
    const mid = (name: string) => {
      const r = ISLES.find((i) => i.name === name)!.ring;
      return { x: r.reduce((a, p) => a + p.x, 0) / r.length, z: r.reduce((a, p) => a + p.z, 0) / r.length };
    };
    const west = MAIN.ring.reduce((a, p) => (p.x < a.x ? p : a));
    const east = MAIN.ring.reduce((a, p) => (p.x > a.x ? p : a));
    expect(east.z).toBeGreaterThan(west.z + 1);
    // Longue et étroite : au moins quatre fois plus longue que large.
    const area = Math.abs(MAIN.ring.reduce((a, p, i, r) => a + p.x * r[(i + 1) % r.length]!.z - r[(i + 1) % r.length]!.x * p.z, 0)) / 2;
    expect(Math.hypot(east.x - west.x, east.z - west.z) ** 2 / area).toBeGreaterThan(4);
    const main = mid("Grande Terre");
    expect(mid("Ouvéa").x).toBeLessThan(mid("Lifou").x);
    expect(mid("Lifou").x).toBeLessThan(mid("Maré").x);
    for (const n of ["Ouvéa", "Lifou", "Maré"]) expect(mid(n).z).toBeLessThan(main.z);
    expect(mid("Île des Pins").x).toBeGreaterThan(east.x);
    expect(mid("Bélep").x).toBeLessThan(west.x);
  });

  it("les voiliers naviguent en eau libre, loin des dés, des cartes et des bateaux au mouillage", () => {
    for (let x = -WATER.a; x < WATER.a; x += 0.08)
      for (let z = -WATER.b; z < WATER.b; z += 0.08) {
        if (!onCourse(x, z, 0.1)) continue;
        const at = `${x.toFixed(1)}, ${z.toFixed(1)}`;
        expect(heightAt(x, z), at).toBeLessThan(-0.05);
        expect(Math.abs(x - DICE_ZONE.x) < DICE_ZONE.half && Math.abs(z - DICE_ZONE.z) < DICE_ZONE.half, at).toBe(false);
        for (const d of Object.values(DECK_SPOTS)) expect(Math.abs(x - d.x) < 0.78 && Math.abs(z - d.z) < 1, at).toBe(false);
      }
    // Les dauphins sautent au large, eux aussi.
    for (const [x, z, dx, dz] of LEAPS)
      for (let d = 0; d < SPAN * 3; d += 0.1) {
        expect(heightAt(x + dx * d, z + dz * d)).toBeLessThan(-0.05);
        expect(Math.abs(x + dx * d - DICE_ZONE.x) < DICE_ZONE.half && Math.abs(z + dz * d - DICE_ZONE.z) < DICE_ZONE.half).toBe(false);
      }
    const m = new Matrix4();
    for (const f of (plantCountry().group.children as THREE.InstancedMesh[]).filter((c) => ["boat", "dinghy", "buoy"].includes(c.name)))
      for (let i = 0; i < f.count; i++) {
        f.getMatrixAt(i, m);
        expect(onCourse(m.elements[12]!, m.elements[14]!, 0.4), f.name).toBe(false);
      }
  });

  it("le décor planté ne cache ni dalle ni parcelle, et reste raisonnable", () => {
    let count = 0;
    for (const m of plantCountry().group.children as THREE.InstancedMesh[]) {
      const name = m.name as PropName;
      count += m.count;
      if (name === "pile") continue;
      const e = m.instanceMatrix.array;
      for (let k = 0; k < m.count; k++) {
        const s = Math.hypot(e[k * 16]!, e[k * 16 + 1]!, e[k * 16 + 2]!);
        expect(clear(e[k * 16 + 12]!, e[k * 16 + 14]!, BULK[name][0] * s * 0.98, BULK[name][1] * s * 0.98), name).toBe(true);
      }
    }
    expect(count).toBeGreaterThan(400);
    expect(count).toBeLessThan(2500);
  });

  it("un signe différent pour chacun des six joueurs", () => {
    expect(new Set(EMBLEMS.map((e) => e.name)).size).toBe(6);
  });
});
