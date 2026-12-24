#!/usr/bin/env tsx
/*
 * Qui arrive le premier ? De vrais corps courent dans le vrai moteur : un voleur de chaque départ, un vigile de son poste, jusqu'à chaque vitrine. Les
 * élans, les virages, les sauts et les portes comptent, contrairement aux distances de departs-heist.md. Dit aussi qui n'arrive pas, et où il s'arrête.
 * Puis de chaque vitrine à chaque sortie, à la course.
 *   tsx scripts/theheist/course.ts casino|metro|rue petite|grande
 */
import { Key, Team, toTurn, type Input } from "../../packages/shared/src/games/theheist/body.ts";
import { classesOf } from "../../packages/shared/src/games/theheist/classes.ts";
import { Gate } from "../../packages/shared/src/games/theheist/gates.ts";
import { loadMap, postsFor, type Spot } from "../../packages/shared/src/games/theheist/maps.ts";
import type { MapId } from "../../packages/shared/src/games/theheist/props.ts";
import { Rng } from "../../packages/shared/src/games/theheist/rng.ts";
import { Phase, createWorld, playInput, startRound, stepWorld, type World } from "../../packages/shared/src/games/theheist/sim.ts";

const [map, zone] = [(process.argv[2] ?? "casino") as MapId, process.argv[3] ?? "grande"];
const small = zone === "petite";
const { def, nav } = loadMap(map, small);
const MOST = 45 * 60;
const thief = classesOf(Team.Thief).reduce((a, b) => (b.run > a.run ? b : a));
const guard = classesOf(Team.Guard).reduce((a, b) => (b.run < a.run ? b : a));

const w: World = createWorld(Array.from({ length: small ? 2 : 6 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: 0 })), { maxPlayers: 6, map, rounds: 2, roundSec: 600 }, 1);
startRound(w, 0);
Object.assign(w, { phase: Phase.Play, phaseEnd: 1e9, eventAt: 1e9, met: 1e9 });
if (w.def.small !== small) throw new Error("mauvaise zone");
w.things.forEach((t) => (t.k = -1));
const who = { thief: w.actors.find((a) => a.team === Team.Thief)!, guard: w.actors.find((a) => a.team === Team.Guard)! };
for (const a of w.actors) if (a !== who.thief && a !== who.guard) a.gone = true;

/** Court de `from` à `to` : secondes jusqu'à toucher la vitrine, et jusqu'à être entré. */
function run(side: "thief" | "guard", from: Spot, to: Spot): { s: number; door: number; at?: string } {
  const a = who[side];
  const other = who[side === "thief" ? "guard" : "thief"];
  Object.assign(other.body, { x: -900, y: -900, z: 0 });
  Object.assign(a.body, { x: from.x, y: from.y, z: from.z, vx: 0, vy: 0, vz: 0, cls: (side === "thief" ? thief : guard).id, duck: 0, st: 0, ground: true });
  const front = { x: to.x + Math.cos(to.dir) * 0.85, y: to.y + Math.sin(to.dir) * 0.85, z: to.z };
  // Là où il a buté : il passe ailleurs.
  const traps: { x: number; y: number }[] = [];
  const crawl = (n: number): number => (nav.nodes[n]!.low ? 1e3 : 0) + (traps.some((q) => Math.hypot(nav.nodes[n]!.x - q.x, nav.nodes[n]!.y - q.y) < 1.1) ? 400 : 0);
  let path = nav.path(nav.at(from.x, from.y, from.z), nav.at(front.x, front.y, front.z), crawl);
  if (!path) return { s: -1, door: -1, at: "pas de chemin" };
  let [i, door, still] = [0, 0, 0];
  let last = { x: from.x, y: from.y };
  for (let t = 1; t <= MOST; t++) {
    const b = a.body;
    if (!door && b.x > 0.6 && b.y > 0.6 && b.x < def.w - 0.6 && b.y < def.d - 0.6) door = t / 60;
    if (Math.hypot(b.x - front.x, b.y - front.y) < 0.7 && Math.abs(b.z - front.z) < 0.6) return { s: t / 60, door };
    // Le point le plus loin qu'on voit devant soi, au plus à trois pas : on coupe les virages comme un joueur, sans traverser un mur.
    while (i < path.length - 1 && Math.hypot(nav.nodes[path[i]!]!.x - b.x, nav.nodes[path[i]!]!.y - b.y) < 0.6 && Math.abs(nav.nodes[path[i]!]!.z - b.z) < 1.3) i++;
    const n = nav.nodes[path[i]!]!;
    if (t % 30 === 0) (still = Math.hypot(b.x - last.x, b.y - last.y) < 0.3 ? still + 1 : 0), (last = { x: b.x, y: b.y });
    if (still && still % 4 === 0) traps.push({ x: n.x, y: n.y }), (path = nav.path(nav.at(b.x, b.y, b.z), nav.at(front.x, front.y, front.z), crawl) ?? path), (i = 0);
    const dir = Math.atan2(n.y - b.y, n.x - b.x);
    const input: Input = { b: Key.Move | (n.z > b.z + 0.35 || still > 1 ? Key.Jump : 0), dir: Math.round((dir / (2 * Math.PI)) * 256) & 255, yaw: toTurn(dir), pitch: 0 };
    // Une échelle se monte en avançant vers son mur ; une trappe fermée au-dessus ou sous les pieds s'ouvre d'abord.
    const rung = b.ground ? null : def.ladders.find((l) => Math.abs(b.x - l.x) < 0.5 && Math.abs(b.y - l.y) < 0.5 && b.z > l.z0 - 0.1 && b.z < l.z1 + 0.06);
    const lid = def.gates.findIndex((g, k) => g.kind === "trappe" && w.gates[k] === Gate.Shut && Math.hypot(g.x - b.x, g.y - b.y) < 1.1);
    if (lid >= 0 && (rung ? b.z > rung.z1 - 2.2 && n.z > b.z : n.z < b.z - 1.2)) (input.b = Key.Use), (still = 0);
    else if (rung) (input.b = Key.Move), (input.dir = Math.round(((n.z > (rung.z0 + rung.z1) / 2 ? rung.dir : rung.dir + Math.PI) / (2 * Math.PI)) * 256) & 255), (still = 0);
    playInput(w, a.slot, input, w.tick - 1);
    stepWorld(w);
  }
  return { s: -1, door, at: `${a.body.x.toFixed(1)} ; ${a.body.y.toFixed(1)} ; ${a.body.z.toFixed(1)}` };
}

const sec = (n: number): string => (n < 0 ? "—" : n.toFixed(1).replace(".", ","));
console.log(`${map}, ${zone} zone : ${thief.name} de la rue, ${guard.name} de son poste (s)`);
const lead: number[] = [];
const doors: number[] = [];
let lost = 0;
for (const [k, l] of def.pool.entries()) {
  const runs = def.thieves.map((s) => run("thief", s, l));
  const best = runs.filter((r) => r.s > 0).sort((a, b) => a.s - b.s)[0];
  const g = run("guard", postsFor(def, nav, [k], new Rng(3))[0]!, l);
  for (const r of [...runs, g]) if (r.s < 0) lost++, console.log(`  ${l.sign} : ${r === g ? "le vigile" : "un voleur"} n'arrive pas, ${r.at}`);
  if (best) lead.push(best.s - g.s), doors.push(Math.min(...runs.filter((r) => r.door > 0).map((r) => r.door)));
  console.log(`  ${l.sign.padEnd(14)} vigile ${sec(g.s).padStart(5)}  voleur ${sec(best?.s ?? -1).padStart(5)}  avance ${sec(best ? best.s - g.s : -1).padStart(5)}  dedans à ${sec(best?.door ?? -1)}`);
}
console.log(`avance du vigile : ${sec(Math.min(...lead))} à ${sec(Math.max(...lead))} ; première porte passée à ${sec(Math.min(...doors))} au plus tôt ; ${lost} n'arrivent pas`);
let stopped = 0;
for (const e of def.exits) {
  // Devant la sortie, pas à 85 cm comme devant une vitrine.
  const at = { ...e, x: e.x - Math.cos(e.dir) * 0.85, y: e.y - Math.sin(e.dir) * 0.85 };
  const times = def.pool.map((l) => ({ l, r: run("thief", { ...l, x: l.x + Math.cos(l.dir) * 0.85, y: l.y + Math.sin(l.dir) * 0.85 }, at) }));
  for (const { l, r } of times) if (r.s < 0) stopped++, console.log(`  de ${l.sign} à ${e.name} : n'arrive pas, ${r.at}`);
  const ok = times.filter(({ r }) => r.s > 0).map(({ r }) => r.s);
  console.log(`  sortie ${e.name} : ${sec(Math.min(...ok))} à ${sec(Math.max(...ok))}`);
}
console.log(`${stopped} trajets vers une sortie n'aboutissent pas`);
