#!/usr/bin/env tsx
/*
 * Où faire arriver les voleurs : des coins sombres, atteignables, hors de vue des départs des vigiles, répartis dans le lieu.
 *   tsx scripts/theheist/arrivees.ts casino petite [nombre]
 * Pour chacun : distance à pied à chaque vitrine de la réserve. Puis, pour chaque vitrine, la distance aux deux sorties.
 */
import { before, fieldOf, loadMap, type Spot } from "../../packages/shared/src/games/theheist/maps.ts";
import type { MapId } from "../../packages/shared/src/games/theheist/props.ts";

const [id = "casino", size = "petite", n = "14"] = process.argv.slice(2);
const { def, space, nav } = loadMap(id as MapId, size === "petite");
const field = fieldOf(def);
const light = { lamps: new Uint8Array(def.lamps.length).fill(1), torches: [], flashes: [] };
def.lamps.forEach((l, i) => l.place !== undefined && (light.lamps[i] = 0));
const start = def.guards[0]!;
const reach = nav.reach(nav.at(start.x, start.y, start.z));
const walk = (a: Spot, b: Spot): number => {
  const p = nav.path(nav.at(a.x, a.y, a.z), nav.at(b.x, b.y, b.z));
  return p ? p.reduce((s, k, i) => (i ? s + Math.hypot(nav.nodes[k]!.x - nav.nodes[p[i - 1]!]!.x, nav.nodes[k]!.y - nav.nodes[p[i - 1]!]!.y) : 0), 0) : 99;
};
const floor = id === "metro" ? 1.1 : 0;
const ok = nav.nodes.filter((q, i) => reach[i] && nav.open.includes(i) && Math.abs(q.z - floor) < 0.2 && q.room > 0.6 && q.room < 1.3 && field.at(q.x, q.y, q.z + 1, light) < 0.17
  && def.guards.every((g) => !space.sees(g.x, g.y, g.z + 1.6, q.x, q.y, q.z + 1.2)) && def.pool.every((l) => Math.hypot(l.x - q.x, l.y - q.y) > 5) && def.exits.every((e) => Math.hypot(e.x - q.x, e.y - q.y) > 3));
const out: Spot[] = def.thieves.filter((t) => nav.at(t.x, t.y, t.z) >= 0).map((t) => ({ ...t }));
while (out.length < Number(n) && ok.length) {
  const far = (q: Spot): number => Math.min(...out.map((o) => Math.hypot(o.x - q.x, o.y - q.y)));
  const best = ok.reduce((a, b) => (far(b as unknown as Spot) > far(a as unknown as Spot) ? b : a));
  if (far(best as unknown as Spot) < 4) break;
  out.push({ x: best.x, y: best.y, z: best.z, dir: 0 });
}
const front = def.pool.map(before);
console.log(`${id}, ${size} : arrivée | ${def.pool.map((p) => p.sign.slice(0, 6)).join(" ")}`);
for (const o of out) console.log(`${o.x.toFixed(2)};${o.y.toFixed(2)} | ${front.map((f) => walk(o, f).toFixed(0).padStart(6)).join(" ")}`);
for (const e of def.exits) console.log(`sortie ${e.name} | ${front.map((f) => walk(f, e).toFixed(0).padStart(6)).join(" ")}`);
for (const g of def.guards) console.log(`vigile ${g.x};${g.y} | ${front.map((f) => walk(g, f).toFixed(0).padStart(6)).join(" ")}`);
