#!/usr/bin/env tsx
/*
 * Où se coince-t-on ? Des manches entières jouées par des robots, sans rendu : un joueur qui veut avancer et ne bouge pas de `--rayon` mètres pendant
 * `--temps` secondes est noté, avec sa place, ce qu'il voulait atteindre et ce qui le touche.
 *   tsx scripts/theheist/coince.ts --map=rue [--joueurs=4] [--parties=8] [--temps=4] [--rayon=0.6] [--voleur=vif]
 */
import { Key, St, Team } from "../../packages/shared/src/games/theheist/body.ts";
import { Brain, type Role } from "../../packages/shared/src/games/theheist/bots.ts";
import type { MapId } from "../../packages/shared/src/games/theheist/props.ts";
import { Rng } from "../../packages/shared/src/games/theheist/rng.ts";
import { Phase, createWorld, stepWorld } from "../../packages/shared/src/games/theheist/sim.ts";

const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const map = arg("map", "rue") as MapId;
const n = Number(arg("joueurs", "4"));
const [games, wait, radius] = [Number(arg("parties", "8")), Number(arg("temps", "4")) * 60, Number(arg("rayon", "0.6"))];
interface Jam { rounds: Set<string>; worst: number; what: Map<string, number> }
const found = new Map<string, Jam>();
let rounds = 0;
let stuck = 0;
for (let g = 0; g < games; g++) {
  const rng = new Rng(g + 5);
  const w = createWorld(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: "", color: 0 })), { maxPlayers: 6, map, rounds: 4, roundSec: 180 }, 1000 + g * 77);
  let round = -1;
  const from = w.actors.map(() => ({ x: 0, y: 0, z: 0, since: 0, tries: 0 }));
  const jammed = new Set<string>();
  while (w.phase !== Phase.Over) {
    if (w.round !== round) {
      round = w.round;
      rounds++;
      for (const a of w.actors) if (a.slot < n) (a.bot = new Brain(new Rng(rng.int(1e9)), a.team === Team.Guard ? "vif" : (arg("voleur", "vif") as Role), a.slot)), (a.pick = [2 + rng.int(2), rng.int(2)]);
    }
    stepWorld(w);
    w.events.length = 0;
    for (const a of w.actors) {
      const b = a.body;
      const f = from[a.slot]!;
      const still = Math.hypot(b.x - f.x, b.y - f.y, b.z - f.z) < radius && w.phase === Phase.Play && !a.gone && b.k < 0 && (b.st === St.Free || b.st === St.Slide);
      if (!still) {
        Object.assign(f, { x: b.x, y: b.y, z: b.z, since: w.tick, tries: 0 });
        continue;
      }
      // En plein combat, on tourne sur place exprès.
      const busy = (a.bot as unknown as { foe(w: unknown, a: unknown, age: number): unknown } | null)?.foe(w, a, 120);
      if (busy) Object.assign(f, { since: w.tick, tries: 0 });
      if (b.prev & Key.Move) f.tries++;
      const long = w.tick - f.since;
      // Il voulait avancer presque tout ce temps : ce n'est pas un guet.
      if (long < wait || f.tries < long * 0.7) continue;
      const key = `${w.small ? "petite" : "grande"} (${Math.round(b.x)}, ${Math.round(b.y)}, étage ${Math.round(b.z / 1.7)}) ${a.team === Team.Guard ? "vigile" : "voleur"}`;
      const jam = found.get(key) ?? { rounds: new Set<string>(), worst: 0, what: new Map<string, number>() };
      found.set(key, jam);
      jam.rounds.add(`${g}.${w.round}`);
      jammed.add(`${w.round}`);
      if (long > jam.worst) {
        jam.worst = long;
        const near: string[] = [];
        w.space.near(b.x, b.y, 0.7, (s) => void near.push(`${s.look}[${s.x.toFixed(1)};${s.y.toFixed(1)} ±${s.hw.toFixed(1)};${s.hd.toFixed(1)} ${s.z0.toFixed(1)}-${s.z1.toFixed(1)}]`));
        const things = w.things.filter((t) => t.k >= 0 && Math.hypot(t.x - b.x, t.y - b.y) < 1.3).length;
        const walker = (a.bot as unknown as { walker: { path: number[]; at: number } }).walker;
        const way = walker.path.slice(walker.at, walker.at + 4).map((i) => { const q = w.nav.nodes[i]!; return `${q.x.toFixed(1)};${q.y.toFixed(1)};${q.z.toFixed(1)}${q.low ? "b" : ""}`; });
        jam.what = new Map([[`en ${b.x.toFixed(2)};${b.y.toFixed(2)}, accroupi ${b.duck}, au sol ${b.ground}, touches ${b.prev}, objets ${things}, va vers ${way.join(" ")}, contre ${near.join(" ")}`, 1]]);
      }
    }
  }
  stuck += jammed.size;
}
console.log(`${map}, ${n} j. : ${rounds} manches, ${stuck} où quelqu'un reste coincé ${wait / 60} s ou plus`);
for (const [key, j] of [...found].sort((a, b) => b[1].rounds.size - a[1].rounds.size).slice(0, 12)) console.log(`  ${key} : ${j.rounds.size} manche(s), ${(j.worst / 60).toFixed(0)} s au pire\n    ${[...j.what.keys()].join(" ").slice(0, 700)}`);
