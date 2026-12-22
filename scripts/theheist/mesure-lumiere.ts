#!/usr/bin/env tsx
/*
 * Ce que coûte le calcul partagé de la lumière, et à quel point ses grilles suivent la géométrie exacte.
 *   tsx scripts/theheist/mesure-lumiere.ts
 */
import { LIT, LightField, bakeField, fall, gridsOf, type LightState } from "../../packages/shared/src/games/theheist/light.ts";
import { MAP_IDS, loadMap } from "../../packages/shared/src/games/theheist/maps.ts";

const med = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1]!;
for (const id of MAP_IDS)
  for (const small of [true, false]) {
    const { def, space } = loadMap(id, small);
    let t = performance.now();
    let worst = 0;
    // Par tranches d'1,5 ms, comme dans le navigateur.
    for (;;) {
      const a = performance.now();
      const done = bakeField(def, () => performance.now() < a + 1.5);
      worst = Math.max(worst, performance.now() - a);
      if (done) break;
    }
    const bake = performance.now() - t;
    const b = gridsOf(def);
    const bytes = b.grids.reduce((n, g) => n + g.data.length, 0);
    const f = new LightField(def, space);
    let seed = 7;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) / 2 ** 24;
    const pts: [number, number, number][] = [];
    while (pts.length < 20000) {
      const p: [number, number, number] = [1 + rnd() * (def.w - 2), 1 + rnd() * (def.d - 2), 0.4 + rnd() * 6];
      let ok = true;
      space.near(p[0], p[1], 0.28, (s) => void (ok &&= p[2] < s.z0 - 0.02 || p[2] > s.z1 + 0.02));
      if (ok) pts.push(p);
    }
    const lamps = new Uint8Array(def.lamps.length).fill(1);
    const alone: LightState = { lamps, torches: [], flashes: [] };
    const torch = (k: number) => ({ slot: k, x: def.guards[k]!.x, y: def.guards[k]!.y, z: def.guards[k]!.z + 1.3, yaw: def.guards[k]!.dir, pitch: -0.05, range: 14, cos: Math.cos(k ? 0.52 : 0.24), power: 1 });
    const full: LightState = { lamps, torches: [torch(0), torch(1), torch(2)], flashes: [{ x: def.target.x, y: def.target.y, z: def.target.z + 1.4, r: 7, power: 1 }] };
    const time = (s: LightState): number => {
      const runs: number[] = [];
      for (let r = 0; r < 9; r++) {
        t = performance.now();
        let sum = 0;
        for (const [x, y, z] of pts) sum += f.at(x, y, z, s);
        if (sum < 0) throw new Error();
        runs.push(((performance.now() - t) / pts.length) * 1000);
      }
      return med(runs);
    };
    const [t1, t2] = [time(alone), time(full)];
    // Référence : somme des lampes par rayon exact, sans rebond.
    let gap = 0;
    let flip = 0;
    let lit = 0;
    for (const [x, y, z] of pts) {
      let e = 0;
      for (const l of def.lamps) {
        const d = Math.hypot(l.x - x, l.y - y, l.z - z);
        if (d < l.r && space.ray(x, y, z, l.x, l.y, l.z, true) >= d - 0.35) e += fall(d, l.r) * l.power;
      }
      const g = f.at(x, y, z, alone);
      gap += Math.abs(g - e);
      if (g >= LIT) lit++;
      if (g >= LIT !== e >= LIT) flip++;
    }
    console.log(`${id}${small ? " petite" : " grande"} : grilles ${bake.toFixed(0)} ms (tranche ${worst.toFixed(1)} ms), ${(bytes / 1e6).toFixed(2)} Mo, ${def.lamps.length} lampes | par point ${t1.toFixed(2)} µs, avec 3 torches et 1 éclair ${t2.toFixed(2)} µs | éclairé ${((100 * lit) / pts.length).toFixed(0)} %, écart au rayon exact ${(gap / pts.length).toFixed(3)}, décisions changées ${((100 * flip) / pts.length).toFixed(1)} %`);
  }
