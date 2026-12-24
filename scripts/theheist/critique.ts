#!/usr/bin/env tsx
/*
 * La critique d'un lieu, sans rendu : ce qu'un plan vu de dessus ne dit pas tout seul.
 *   tsx scripts/theheist/critique.ts [--map=rue] [--taille=petite|grande] [--json=fichier.json] [--bref]
 * Pour chaque vitrine de la réserve, pas seulement la première : les routes qui ne se touchent pas depuis les entrées du lieu,
 * combien un vigile immobile en aperçoit, les places d'où il ferme tout (aucun chemin raisonnable n'évite son regard), et la marche
 * jusqu'aux trois sorties. Puis, pour le lieu entier :
 *  - impasses : les endroits d'où l'on ne ressort que par où l'on est entré, debout ou même à plat ventre ;
 *  - bouchons : les places où un seul corps, 1,2 m autour de lui, coupe un bout du lieu du reste ;
 *  - lignes de vue : les plus longues à hauteur d'yeux, au sol puis en hauteur, et la part des places d'où l'on voit à plus de 20 m.
 * Le script échoue si une vitrine a moins de trois routes, ou s'il existe une place d'où un vigile immobile ferme tout.
 */
import { writeFileSync } from "node:fs";
import { MAP_IDS, PLATFORM, before, loadMap, type Spot } from "../../packages/shared/src/games/theheist/maps.ts";
import type { MapId } from "../../packages/shared/src/games/theheist/props.ts";
import type { Nav } from "../../packages/shared/src/games/theheist/space.ts";
import { approachesOf, closers, held, routesTo } from "./routes.ts";

const arg = (k: string, d = ""): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
/** Ce que ferme un corps planté là, et la plus petite surface dont la perte compte (m²). */
const BODY = 1.2;
const AREA = 14;

/** Les arêtes du graphe des robots, pour y retirer des cases. */
const edges = (nav: Nav): { first: Int32Array; to: Int32Array } => nav as unknown as { first: Int32Array; to: Int32Array };
function flood(nav: Nav, from: number, shut: (n: number) => boolean, seen: Uint8Array): number {
  const { first, to } = edges(nav);
  const todo = [from];
  let n = 0;
  seen[from] = 1;
  while (todo.length) {
    const a = todo.pop()!;
    n++;
    for (let e = first[a]!; e < first[a + 1]!; e++) {
      const b = to[e]!;
      if (!seen[b] && !shut(b)) (seen[b] = 1), todo.push(b);
    }
  }
  return n;
}

export interface Plug { x: number; y: number; z: number; area: number; cx: number; cy: number }
/** Où un seul corps coupe un bout du lieu : la place, et le milieu de ce qui est coupé. `crawl` : ceux qui rampent passent aussi. */
export function plugs(nav: Nav, crawl: boolean): Plug[] {
  const { nodes } = nav;
  const main = nav.reach(nav.open[0]!);
  const walls = (n: number): boolean => !main[n] || (!crawl && nodes[n]!.low);
  const total = nodes.reduce((s, _, n) => s + (walls(n) ? 0 : 1), 0);
  const out: Plug[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const p = nodes[i]!;
    // Au large, un corps ne ferme rien.
    if (walls(i) || p.room > 1.25 || p.low) continue;
    const shut = (n: number): boolean => walls(n) || (Math.abs(nodes[n]!.z - p.z) < 1.4 && Math.hypot(nodes[n]!.x - p.x, nodes[n]!.y - p.y) < BODY);
    const seen = new Uint8Array(nodes.length);
    for (let s = 0; s < nodes.length; s++) {
      if (seen[s] || shut(s) || Math.hypot(nodes[s]!.x - p.x, nodes[s]!.y - p.y) > BODY + 1.2) continue;
      const mark = new Uint8Array(nodes.length);
      const size = flood(nav, s, shut, mark);
      let [x, y] = [0, 0];
      mark.forEach((m, n) => m && ((seen[n] = 1), (x += nodes[n]!.x), (y += nodes[n]!.y)));
      if (size / 4 >= AREA && size < total / 2) out.push({ x: p.x, y: p.y, z: p.z, area: size / 4, cx: x / size, cy: y / size });
    }
  }
  // Une seule ligne par endroit coupé : la place qui en coupe le plus.
  const kept: Plug[] = [];
  for (const q of out.sort((a, b) => b.area - a.area)) if (!kept.some((k) => Math.hypot(k.cx - q.cx, k.cy - q.cy) < 3 && Math.abs(k.area - q.area) < Math.max(12, k.area * 0.5))) kept.push(q);
  return kept;
}

/** Les plus longues vues, à 1,55 m, d'une place debout à une autre. */
export function sights(id: MapId, small: boolean, up: boolean): { far: { d: number; a: Spot; b: Spot }[]; wide: number; mean: number } {
  const { nav, space } = loadMap(id, small);
  const all: { d: number; a: Spot; b: Spot }[] = [];
  let [over, sum, count] = [0, 0, 0];
  const floor = id === "metro" ? PLATFORM : 0;
  nav.open.forEach((i, k) => {
    const p = nav.nodes[i]!;
    // Un toit ou un balcon d'un côté, le sol de l'autre ; ni caisse ni meuble.
    if (k % 5 || (up ? p.z < floor + 2.9 : p.z > floor + 0.2)) return;
    let best = { d: 0, a: { x: p.x, y: p.y, z: p.z, dir: 0 }, b: { x: 0, y: 0, z: 0, dir: 0 } };
    for (let a = 0; a < 48; a++) {
      const t = (a / 48) * 2 * Math.PI;
      const d = space.ray(p.x, p.y, p.z + 1.55, p.x + Math.cos(t) * 70, p.y + Math.sin(t) * 70, p.z + 1.55, true);
      const x = Math.min(d, 70);
      if (x > best.d) best = { d: x, a: best.a, b: { x: p.x + Math.cos(t) * x, y: p.y + Math.sin(t) * x, z: p.z, dir: t } };
    }
    all.push(best), count++, (sum += best.d), (over += best.d > 20 ? 1 : 0);
  });
  const far: typeof all = [];
  for (const s of all.sort((a, b) => b.d - a.d)) if (far.length < 5 && !far.some((f) => Math.min(Math.hypot(f.a.x - s.a.x, f.a.y - s.a.y) + Math.hypot(f.b.x - s.b.x, f.b.y - s.b.y), Math.hypot(f.a.x - s.b.x, f.a.y - s.b.y) + Math.hypot(f.b.x - s.a.x, f.b.y - s.a.y)) < 12)) far.push(s);
  return { far, wide: count ? over / count : 0, mean: count ? sum / count : 0 };
}

function walk(nav: Nav, a: Spot, b: Spot): number {
  const p = nav.path(nav.at(a.x, a.y, a.z), nav.at(b.x, b.y, b.z));
  return p ? p.reduce((s, n, i) => (i ? s + Math.hypot(nav.nodes[n]!.x - nav.nodes[p[i - 1]!]!.x, nav.nodes[n]!.y - nav.nodes[p[i - 1]!]!.y) : 0), 0) : Infinity;
}

const at = (p: { x: number; y: number }): string => `${p.x.toFixed(1)} ; ${p.y.toFixed(1)}`;
const all: unknown[] = [];
let bad = 0;
for (const id of arg("map") ? [arg("map") as MapId] : MAP_IDS)
  for (const small of arg("taille") ? [arg("taille") === "petite"] : [true, false]) {
    const { def, nav } = loadMap(id, small);
    console.log(`\n## ${id}, ${small ? "petite" : "grande"} zone\n\n| Vitrine | Routes | Longueurs | Un vigile en voit | Ferme tout de | Sorties |\n|---|---:|---|---:|---:|---|`);
    const places = def.pool.map((l) => {
      const faces = [before(l), ...(l.two ? [before({ ...l, dir: l.dir + Math.PI })] : [])];
      const r = routesTo(id, small, approachesOf(def), l, faces);
      const h = held(id, small, r, l);
      const out = def.exits.map((e) => Math.min(...faces.map((f) => walk(nav, f, e))));
      const c = closers(id, small, approachesOf(def), l, faces);
      const ok = r.length >= 3 && !c.n;
      if (!ok) bad++;
      console.log(`| ${l.sign}${ok ? "" : " **à revoir**"} | ${r.length} | ${r.map((x) => x.length.toFixed(0)).join(", ")} m | ${h.n} | ${c.n ? `${c.n} places sur ${c.of} (${((c.n / c.of) * 100).toFixed(1)} %), dont ${at(c)}${c.z > (id === "metro" ? PLATFORM : 0) + 0.3 ? ` à ${c.z.toFixed(1)} m` : ""}` : "nulle part"} | ${out.map((d) => d.toFixed(0)).join(" et ")} m |`);
      return { sign: l.sign, x: l.x, y: l.y, routes: r.map((x) => x.nodes), lengths: r.map((x) => x.length), held: h, closers: c, out };
    });
    const [stand, crawl] = [plugs(nav, false), plugs(nav, true)];
    const views = [false, true].map((up) => sights(id, small, up));
    if (!process.argv.includes("--bref")) {
      console.log(`\nBouchons debout : ${stand.map((p) => `${at(p)} coupe ${p.area.toFixed(0)} m² vers ${at({ x: p.cx, y: p.cy })}`).join(" | ") || "aucun"}`);
      console.log(`Bouchons, même en rampant : ${crawl.map((p) => `${at(p)} coupe ${p.area.toFixed(0)} m² vers ${at({ x: p.cx, y: p.cy })}`).join(" | ") || "aucun"}`);
    }
    views.forEach((s, up) => s.far.length && console.log(`Vue ${up ? "en hauteur" : "au sol"} : ${s.mean.toFixed(1)} m en moyenne, ${(s.wide * 100).toFixed(0)} % des places à plus de 20 m ; les plus longues : ${s.far.map((f) => `${f.d.toFixed(0)} m (${at(f.a)} → ${at(f.b)})`).join(", ")}`));
    all.push({ map: id, small, places, stand, crawl, sights: views });
  }
if (arg("json")) writeFileSync(arg("json"), JSON.stringify(all));
if (bad) console.log(`\n${bad} vitrine(s) à revoir : moins de trois routes, ou une place d'où un seul vigile ferme tout.`);
process.exit(bad ? 1 : 0);
