#!/usr/bin/env tsx
/*
 * Où poser un objet à voler ? Note chaque pan de mur libre d'un lieu, pour choisir ensuite à la main.
 *   tsx scripts/theheist/emplacements.ts --map=casino --taille=petite [--json=fichier.json]
 * Critères : depuis les entrées du lieu, routes d'accès qui ne se touchent pas (trois au moins), places d'où un vigile immobile ferme tout, une cachette tout près, une
 * lumière qu'un voleur peut couper, des distances justes aux départs et aux sorties.
 */
import { writeFileSync } from "node:fs";
import { LIT } from "../../packages/shared/src/games/theheist/light.ts";
import { before, fieldOf, loadMap, type Spot } from "../../packages/shared/src/games/theheist/maps.ts";
import type { MapId } from "../../packages/shared/src/games/theheist/props.ts";
import { approachesOf, closers, routesTo } from "./routes.ts";

const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const id = arg("map", "casino") as MapId;
const small = arg("taille", "petite") === "petite";
const { def, space, nav } = loadMap(id, small);
const field = fieldOf(def);
const lamps = (on: (i: number) => boolean) => ({ lamps: Uint8Array.from(def.lamps, (_, i) => (on(i) ? 1 : 0)), torches: [], flashes: [] });
const all = lamps(() => true);
/** Ce qui reste quand un voleur a tout coupé : le disjoncteur, puis les interrupteurs. */
const least = lamps((i) => !def.lamps[i]!.mains && !def.switches.some((s) => s.zone === def.lamps[i]!.zone));
const glow = (p: Spot, state: typeof all): number => field.at(p.x, p.y, p.z + 1.2, state);
/** `tall` : debout seulement, comme un vigile. */
const walk = (a: Spot, b: Spot, tall = false): number => {
  const p = nav.path(nav.at(a.x, a.y, a.z), nav.at(b.x, b.y, b.z), (n) => (tall && nav.nodes[n]!.low ? 1e4 : 0));
  if (!p || (tall && p.some((n) => nav.nodes[n]!.low))) return Infinity;
  let d = 0;
  for (let i = 1; i < p.length; i++) d += Math.hypot(nav.nodes[p[i]!]!.x - nav.nodes[p[i - 1]!]!.x, nav.nodes[p[i]!]!.y - nav.nodes[p[i - 1]!]!.y);
  return d;
};

export interface Candidate extends Spot {
  routes: number;
  held: number;
  hide: number;
  lit: number;
  dark: number;
  start: number;
  guard: number;
  exits: [number, number, number];
  score: number;
}
const found: Spot[] = [];
for (const n of nav.open) {
  const p = nav.nodes[n]!;
  if (p.low) continue;
  for (const dir of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    // Le mur est derrière, plein sur la largeur de la vitrine ; devant, de quoi se tenir.
    const [c, s] = [Math.cos(dir), Math.sin(dir)];
    const wall = (k: number, z: number): number => space.ray(p.x - s * k, p.y + c * k, p.z + z, p.x - s * k - c * 2.2, p.y + c * k - s * 2.2, p.z + z, false);
    const d = wall(0, 1.3);
    if (d > 1.7 || d < 0.75) continue;
    if ([-0.6, 0.6].some((k) => [0.4, 1.3].some((z) => Math.abs(wall(k, z) - d) > 0.12))) continue;
    if (space.ray(p.x, p.y, p.z + 1, p.x + c * 1.6, p.y + s * 1.6, p.z + 1, false) < 1.5) continue;
    const at = { x: p.x - c * (d - 0.32), y: p.y - s * (d - 0.32), z: p.z, dir };
    if ([...def.exits, ...def.thieves, ...def.guards].some((e) => Math.hypot(e.x - at.x, e.y - at.y) < 5 && Math.abs(e.z - at.z) < 2)) continue;
    if (def.gates.some((g) => Math.hypot(g.x - at.x, g.y - at.y) < 1.5) || def.switches.some((g) => Math.hypot(g.x - at.x, g.y - at.y) < 1.2)) continue;
    if (found.some((f) => Math.hypot(f.x - at.x, f.y - at.y) < 2.6 && Math.abs(f.z - at.z) < 2)) continue;
    found.push(at);
  }
}
const list: Candidate[] = [];
for (const at of found) {
  const front = before(at);
  const exits = def.exits.map((e) => walk(front, e)) as [number, number, number];
  const from = approachesOf(def).map((t) => [walk(t, front), t] as const);
  const start = from.reduce((m, [d]) => m + d, 0) / from.length;
  const guard = Math.min(...def.guards.map((g) => walk(g, front, true)));
  if (![...exits, start, guard].every(Number.isFinite)) continue;
  const r = routesTo(id, small, from.map(([, t]) => t), at, [front]);
  // Des places à moins de six mètres, sombres, d'où l'on ne voit pas la vitrine : on y attend son tour.
  const hide = nav.open.filter((n) => { const q = nav.nodes[n]!; const g = Math.hypot(q.x - front.x, q.y - front.y); return g > 1.5 && g < 6 && Math.abs(q.z - front.z) < 2 && field.at(q.x, q.y, q.z + 1, all) < LIT && !space.sees(front.x, front.y, front.z + 1.5, q.x, q.y, q.z + 1); }).length;
  const o = { ...at, routes: r.length, held: r.length < 3 ? 99 : closers(id, small, from.map(([, t]) => t), at, [front], 7).n, hide, lit: glow(front, all), dark: glow(front, least), start, guard, exits };
  const near = Math.min(...exits);
  const far = Math.max(...exits);
  const score = Math.min(4, o.routes) * 2 - Math.min(6, o.held) + Math.min(1, hide / 12) * 2 + (o.lit >= LIT ? 1.5 : 0) + (o.dark < LIT ? 1.5 : 0) - (near < 14 ? 3 : 0) - (far > 60 ? 1 : 0) - (start < 14 ? 2 : 0);
  list.push({ ...o, score });
}
list.sort((a, b) => b.score - a.score);
const kept: Candidate[] = [];
for (const c of list) if (c.routes >= 2 && !kept.some((k) => Math.hypot(k.x - c.x, k.y - c.y) < 6 && Math.abs(k.z - c.z) < 2)) kept.push(c);
console.log(`${id}, ${small ? "petite" : "grande"} zone : ${found.length} pans de mur, ${list.filter((c) => c.routes >= 3).length} à trois routes ou plus`);
console.log("|  x ; y ; z | note | routes | ferme tout | cachettes | lumière, coupée | départ | vigile | sorties |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|");
for (const c of kept.slice(0, 22)) console.log(`| ${c.x.toFixed(1)} ; ${c.y.toFixed(1)} ; ${c.z.toFixed(1)} ; ${{ 0: "E", 2: "N", 3: "W", [-2]: "S" }[Math.round(c.dir)]} | ${c.score.toFixed(1)} | ${c.routes} | ${c.held} | ${c.hide} | ${c.lit.toFixed(2)}, ${c.dark.toFixed(2)} | ${c.start.toFixed(0)} m | ${c.guard.toFixed(0)} m | ${c.exits.map((e) => e.toFixed(0)).join(" et ")} m |`);
if (arg("json", "")) writeFileSync(arg("json", ""), JSON.stringify(kept));
