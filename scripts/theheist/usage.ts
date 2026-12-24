#!/usr/bin/env tsx
/*
 * Les robots se servent-ils des passages ? Des manches entières, sans rendu ; chaque passage franchi est compté, par camp.
 *   tsx scripts/theheist/usage.ts --map=rue [--joueurs=6] [--parties=10] [--voleur=vif|prudent]
 * Portes, grilles, volets, trappes et échelles viennent du plan ; les autres (planches, galeries, hall) sont nommés ici. Le script échoue si l'un
 * d'eux n'a servi à personne.
 */
import { Team } from "../../packages/shared/src/games/theheist/body.ts";
import { Brain, type Role } from "../../packages/shared/src/games/theheist/bots.ts";
import { boxOf } from "../../packages/shared/src/games/theheist/gates.ts";
import type { MapId } from "../../packages/shared/src/games/theheist/props.ts";
import { Rng } from "../../packages/shared/src/games/theheist/rng.ts";
import { OwnAct, Phase, createWorld, stepWorld } from "../../packages/shared/src/games/theheist/sim.ts";

const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const map = arg("map", "rue") as MapId;
const n = Number(arg("joueurs", "6"));
const games = Number(arg("parties", "10"));
const thief = arg("voleur", "vif") as Role;
type Box = [x0: number, y0: number, x1: number, y1: number, z0: number, z1: number];
/** Ce que le plan ne nomme pas. `big` : seulement en grande zone. */
const PLACES: Record<MapId, { name: string; box: Box; big?: boolean }[]> = {
  rue: [
    { name: "planche BIJOUX, DISQUES", box: [12.4, 17.2, 14.2, 18.5, 3.2, 5] },
    { name: "planche DISQUES, BAR", box: [23.4, 14.8, 25.1, 16.1, 3.2, 5], big: true },
    { name: "planche BAR, OCCASION", box: [34.3, 15, 35.7, 16.3, 3.2, 5], big: true },
    { name: "hall de l'HÔTEL", box: [0.6, 0.6, 13.7, 3.4, 0, 1] },
    { name: "fond de l'IMPASSE", box: [0.6, 18.5, 3, 22.7, 0, 3.6] },
  ],
  casino: [
    { name: "gaine de l'entrée, ouest", box: [14.6, 6.85, 16.7, 7.85, 0, 0.5] },
    { name: "gaine de l'entrée, est", box: [17.8, 6.85, 18.8, 7.85, 0, 0.5] },
    { name: "gaine du bar, entrée", box: [35.2, 6.85, 39, 7.85, 0, 0.5] },
    { name: "gaine des machines", box: [10.85, 15.6, 11.85, 21.5, 0, 0.5] },
    { name: "gaine du bar", box: [34.15, 15.8, 35.15, 19.1, 0, 0.5] },
    { name: "gaine machines, réserve", box: [0.6, 28.2, 1.6, 30.8, 0, 0.5] },
    { name: "gaine bar, livraison", box: [44.4, 28.2, 45.4, 30.8, 0, 0.5] },
  ],
  metro: [
    { name: "galerie sud, vers la PRESSE", box: [21.75, 2.7, 22.75, 7.2, 0, 0.5] },
    { name: "galerie sud, vers le CAFÉ", box: [27, 7.25, 37.7, 8.25, 0, 0.5] },
    { name: "galerie nord, ouest", box: [14, 22.25, 21.7, 23.25, 0, 0.5] },
    { name: "galerie nord, est", box: [26.3, 22.25, 40.1, 23.25, 0, 0.5] },
    { name: "galerie nord, ATELIER", box: [4.75, 23.3, 5.75, 30.4, 0, 0.5] },
    { name: "galerie nord, VESTIAIRE", box: [25.25, 23.3, 26.25, 30.4, 0, 0.5] },
  ],
};
const count = new Map<string, [number, number]>();
const add = (name: string, team: number): void => void (count.get(name) ?? (count.set(name, [0, 0]), count.get(name)!))[team === Team.Guard ? 1 : 0]!++;
let doused = 0;
let dropped = 0;
let rounds = 0;
for (let g = 0; g < games; g++) {
  const w = createWorld(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: "", color: 0 })), { maxPlayers: 6, map, rounds: 2, roundSec: 180 }, 300 + g * 41);
  const rng = new Rng(g + 9);
  let round = -1;
  const { def } = w;
  const places = PLACES[map].filter((p) => !p.big || !w.small);
  const at = (x: number, y: number): string => `${x.toFixed(1)} ; ${y.toFixed(1)}`;
  if (!g) {
    // Une trappe se passe par son échelle : elle est comptée avec.
    for (const q of def.gates) if (q.kind !== "trappe" && q.kind !== "treuil") count.set(`${q.kind} ${at(q.x, q.y)}`, [0, 0]);
    for (const l of def.ladders) count.set(`échelle ${at(l.x, l.y)}`, [0, 0]);
    for (const p of places) count.set(p.name, [0, 0]);
  }
  const inside = new Set<string>();
  const was = w.actors.map((a) => ({ x: a.body.x, y: a.body.y, z: a.body.z }));
  while (w.phase !== Phase.Over) {
    if (w.round !== round) {
      round = w.round;
      rounds++;
      for (const a of w.actors) if (a.slot < n) (a.bot = new Brain(new Rng(rng.int(1e9)), a.team === Team.Guard ? "vif" : thief, a.slot)), (a.pick = [2 + rng.int(2), rng.int(2)]);
    }
    stepWorld(w);
    for (const e of w.events) if (e.e === "own") (doused += e.n === OwnAct.Out ? 1 : 0), (dropped += e.n === OwnAct.Crash ? 1 : 0);
    w.events.length = 0;
    for (const a of w.actors) {
      const b = a.body;
      const p = (was[a.slot] ??= { x: b.x, y: b.y, z: b.z });
      const far = Math.hypot(b.x - p.x, b.y - p.y) > 1;
      if (!far) {
        for (const q of def.gates) {
          if (Math.abs(q.x - b.x) > 2 || Math.abs(q.y - b.y) > 2) continue;
          if (q.kind === "trappe" || q.kind === "treuil") continue;
          const { hw, hd } = boxOf(q);
          const [was0, now0, across, half] = q.along === "x" ? [p.y - q.y, b.y - q.y, Math.abs(b.x - q.x), hw] : [p.x - q.x, b.x - q.x, Math.abs(b.y - q.y), hd];
          if (was0 * now0 <= 0 && was0 !== now0 && across < half && b.z > q.z0 - 1.2 && b.z < q.z1) add(`${q.kind} ${at(q.x, q.y)}`, a.team);
        }
        for (const l of def.ladders) if (Math.hypot(l.x - b.x, l.y - b.y) < 0.6) for (const k of [0.5]) if ((p.z - l.z1 * k) * (b.z - l.z1 * k) < 0) add(`échelle ${at(l.x, l.y)}`, a.team);
      }
      for (const q of places) {
        const key = `${a.slot}${q.name}`;
        const [x0, y0, x1, y1, z0, z1] = q.box;
        const on = b.x > x0 && b.x < x1 && b.y > y0 && b.y < y1 && b.z >= z0 && b.z < z1;
        if (on && !inside.has(key)) inside.add(key), add(q.name, a.team);
        else if (!on) inside.delete(key);
      }
      Object.assign(p, { x: b.x, y: b.y, z: b.z });
    }
  }
}
console.log(`${map}, ${n} joueurs, voleurs « ${thief} », ${rounds} manches | franchi par les voleurs, puis les vigiles`);
for (const [k, [a, b]] of [...count].sort((p, q) => q[1][0] + q[1][1] - p[1][0] - p[1][1])) console.log(`${k.padEnd(34)} ${String(a).padStart(5)} ${String(b).padStart(5)}${a + b ? "" : "   jamais"}`);
if (map === "rue") console.log(`enseigne éteinte ${doused} fois`);
if (map === "casino") console.log(`lustre lâché ${dropped} fois`);
process.exit([...count.values()].some(([a, b]) => !(a + b)) ? 1 : 0);
