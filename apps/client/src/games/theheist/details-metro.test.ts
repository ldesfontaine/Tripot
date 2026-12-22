import { describe, expect, it } from "vitest";
import { loadMap } from "@tripot/shared/theheist";
import { loadModel } from "../common/models/glb.js";
import { METRO } from "./details-metro.js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";

/* Les détails du métro : posés contre un mur, au sol ou en hauteur, jamais devant ce qu'un joueur cherche. */

const PUBLIC = join(import.meta.dirname, "../../../public");
globalThis.fetch = (async (u: string) => {
  const f = join(PUBLIC, u.split("?")[0]!);
  return existsSync(f) ? new Response(readFileSync(f)) : new Response(null, { status: 404 });
}) as typeof fetch;

const { def, space } = loadMap("metro");
/** Distance au mur derrière un point, mesurée depuis 30 cm devant. */
const behind = (x: number, y: number, z: number, dir: number): number => {
  const [c, s] = [Math.cos(dir), Math.sin(dir)];
  return space.ray(x + c * 0.3, y + s * 0.3, z, x - c, y - s, z, false) - 0.3;
};
const KEEP = [
  ...def.switches.map((s) => ({ x: s.x, y: s.y, z: s.z + 1.35, dir: s.dir, w: 0.12, h: 0.16, what: "interrupteur" })),
  { x: def.breaker.x, y: def.breaker.y, z: def.breaker.z + 1.45, dir: def.breaker.dir, w: 0.32, h: 0.46, what: "tableau" },
  ...def.exits.map((e) => ({ x: Math.cos(e.dir) > 0 ? 0.6 : 55.4, y: e.y, z: e.z + 1.2, dir: e.dir, w: 1, h: 1.2, what: "sortie" })),
];
/** Recouvre-t-il un des objets à garder visibles, sur le même mur ? */
const covers = (x: number, y: number, z: number, dir: number, w: number, h: number): string | undefined =>
  KEEP.find((k) => {
    if (Math.cos(k.dir - dir) < 0.9) return false;
    const [dx, dy] = [x - k.x, y - k.y];
    const across = Math.abs(-Math.sin(dir) * dx + Math.cos(dir) * dy);
    return Math.abs(Math.cos(dir) * dx + Math.sin(dir) * dy) < 0.5 && across < k.w + w && Math.abs(z - k.z) < k.h + h;
  })?.what;

describe("détails du métro", () => {
  it("chaque image tient à un mur ou au sol, sans cacher un interrupteur, le tableau ni une sortie", () => {
    const wrong: string[] = [];
    for (const c of METRO.collages) {
      const d = METRO.dessins[c.image];
      expect(d, c.image).toBeDefined();
      const at = `${c.image} (${c.x.toFixed(1)} ; ${c.y.toFixed(1)} ; ${c.z.toFixed(1)})`;
      const h = c.h ?? (c.l * d!.h) / d!.w;
      if (c.plat) {
        // Au sol, ou sur une marche : le corps glisse sur la pente, l'image colle au dessus dessiné.
        if (Math.abs(space.groundAt(c.x, c.y, c.z + 0.1, 0.05) - c.z) > 0.12) wrong.push(`${at} : pas au sol`);
        continue;
      }
      const gap = behind(c.x, c.y, c.z, c.dir);
      if (gap > 0.3 || gap < -0.06) wrong.push(`${at} : à ${gap.toFixed(2)} m du mur`);
      const hid = covers(c.x, c.y, c.z, c.dir, c.l / 2, h / 2);
      if (hid) wrong.push(`${at} : cache ${hid}`);
    }
    expect(wrong).toEqual([]);
  });

  it("chaque pièce existe, reste dans la station et ne pend jamais à hauteur de tête", async () => {
    const { parts } = await loadModel("theheist/details_metro");
    let triangles = 0;
    const wrong: string[] = [];
    const list = [...Object.entries(METRO.pieces).flatMap(([n, ps]) => ps.map((p) => [n, p] as const)), ...METRO.mobiles.map((m) => [m.piece, m.at] as const)];
    const m = new THREE.Matrix4();
    for (const [name, [x, y, z, dir, k = 1]] of list) {
      const geo = parts.get(name);
      expect(geo, name).toBeDefined();
      triangles += geo!.index!.count / 3;
      geo!.computeBoundingBox();
      m.makeRotationY(dir + Math.PI / 2).scale(new THREE.Vector3(k, k, k)).setPosition(x, z, -y);
      const b = geo!.boundingBox!.clone().applyMatrix4(m);
      const at = `${name} (${x} ; ${y} ; ${z})`;
      if (b.min.x < 0.3 || b.max.x > 55.7) wrong.push(`${at} : hors de la station`);
      if (name.startsWith("pigeon") || name.startsWith("aile")) continue;
      const deep = Math.min(b.max.x - b.min.x, b.max.z - b.min.z);
      const wall = behind(x, y, z + 0.05, dir) < 0.35;
      // Contre un mur, 35 cm au plus ; sinon au-dessus de deux mètres, ou posé sur un meuble plein.
      if (wall && deep < 0.5) {
        const hid = covers(x, y, (b.min.y + b.max.y) / 2, dir, Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2, (b.max.y - b.min.y) / 2);
        if (hid) wrong.push(`${at} : cache ${hid}`);
      } else {
        const free = b.min.y - space.groundAt(x, y, b.min.y - 0.4, 0.05);
        const set = Math.abs(z - space.groundAt(x, y, z + 0.1, 0.05)) < 0.06;
        if (free < 2 && !set) wrong.push(`${at} : pend à ${free.toFixed(2)} m du sol`);
      }
    }
    expect(wrong).toEqual([]);
    expect(triangles).toBeLessThan(40_000);
  });
});
