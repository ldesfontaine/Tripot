#!/usr/bin/env tsx
/*
 * Rythme et équilibrage du jeu surprise, sans rendu : des robots jouent des parties entières avec le
 * vrai moteur. Usage : tsx scripts/bernards/pace.ts [--players=1] [--games=6] [--night=300] [--verbose]
 */
import { spawn } from "node:child_process";
import { PROPS } from "../../packages/shared/src/games/bernards/props.ts";
import { Robot } from "../../packages/shared/src/games/bernards/robot.ts";
import { Rng } from "../../packages/shared/src/games/bernards/rng.ts";
import { Phase, createWorld, playInput, stepWorld, type World } from "../../packages/shared/src/games/bernards/sim.ts";

const arg = (k: string, d: number) => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d);
const players = arg("players", 1);
const games = arg("games", 6);
const nightSec = arg("night", 300);
const bold = arg("bold", -1);
const verbose = process.argv.includes("--verbose");

export function robotView(w: World, slot: number) {
  return {
    city: w.city, broken: w.broken, limit: w.limit, level: w.level, me: w.crabs[slot]!, props: w.props,
    humans: w.humans.map((h) => {
      const g = Math.max(...h.gauge);
      return { x: h.x, y: h.y, dir: h.dir, st: h.st, gauge: g, who: h.target >= 0 && h.st >= 3 ? h.target : g > 0 ? h.gauge.indexOf(g) : -1 };
    }),
    left: w.phaseEnd - w.tick, whim: w.whim, mates: w.crabs, offers: w.phase === Phase.Moult && !w.picks[slot] ? w.offers[slot]!.length : 0,
  };
}

const only = arg("only", -1);
const tot: Record<string, number> = {};
const rows: string[] = [];
let cpu = 0;
let ticks = 0;
let worst = 0;
/** Une partie par processus, cinq à la fois : la mesure reste sous la minute. */
async function parallel(): Promise<void> {
  const queue = Array.from({ length: games }, (_, g) => g);
  await Promise.all(Array.from({ length: Math.min(5, games) }, async () => {
    for (let g = queue.shift(); g !== undefined; g = queue.shift()) {
      const child = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1), `--only=${g}`], { stdio: ["ignore", "pipe", "inherit"] });
      let text = "";
      child.stdout.on("data", (d) => (text += d));
      await new Promise((r) => child.once("exit", r));
      const part = JSON.parse(text.slice(text.indexOf("{"))) as { rows: string[]; tot: Record<string, number>; cpu: number; ticks: number; worst: number };
      rows.push(...part.rows);
      for (const [k, v] of Object.entries(part.tot)) tot[k] = (tot[k] ?? 0) + v;
      cpu += part.cpu;
      ticks += part.ticks;
      worst = Math.max(worst, part.worst);
    }
  }));
}
if (only < 0) await parallel();
for (let g = only; g >= 0 && g <= only; g++) {
  const w = createWorld(Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `R${i}`, color: 0 })), { maxPlayers: 6, nights: 3, nightSec, crowd: "normaux" }, 1000 + g * 77);
  const bots = w.crabs.map((_, i) => new Robot(new Rng(g * 31 + i), { lag: 15 + i * 6, bold: bold >= 0 ? bold : 0.35 + (i % 3) * 0.2 }));
  let quiet = 0;
  let quietMax = 0;
  const gaps: number[] = [];
  const per: Record<string, number>[] = [{}, {}, {}];
  const levels: string[] = [];
  // Immobile sans se cacher ni attendre : un robot coincé trahit souvent un piège du décor.
  const still = w.crabs.map(() => ({ x: 0, y: 0, n: 0 }));
  const traps: string[] = [];
  while (w.phase !== Phase.Over) {
    const views = w.crabs.map((_, i) => robotView(w, i));
    bots.forEach((b, i) => playInput(w, i, b.think(views[i]!), w.tick));
    const t0 = performance.now();
    stepWorld(w);
    const dt = performance.now() - t0;
    cpu += dt;
    worst = Math.max(worst, dt);
    ticks++;
    quiet++;
    w.crabs.forEach((c, i) => {
      const t = still[i]!;
      if (w.phase !== Phase.Night || c.duck || c.st || Math.hypot(c.x - t.x, c.y - t.y) > 1.2 || w.phaseEnd - w.tick < 900) Object.assign(t, { x: c.x, y: c.y, n: 0 });
      else if (++t.n === 900) traps.push(`nuit ${w.night + 1} (${c.x.toFixed(1)}, ${c.y.toFixed(1)}) ${c.shell >= 0 ? PROPS[w.props[c.shell]!.k]!.id : "nu"}`);
    });
    for (const e of w.events.splice(0)) {
      tot[e.e] = (tot[e.e] ?? 0) + 1;
      per[Math.min(2, w.night)]![e.e] = (per[Math.min(2, w.night)]![e.e] ?? 0) + 1;
      if (e.e === "grow") levels.push(`n${w.night + 1}@${Math.round(nightSec - (w.phaseEnd - w.tick) / 60)}s→${e.n}`);
      if (!["enter", "leave", "signal", "bump", "shrug", "bark", "love", "toobig"].includes(e.e) && w.phase === Phase.Night) {
        gaps.push(quiet / 60);
        quietMax = Math.max(quietMax, quiet);
        quiet = 0;
      }
    }
  }
  gaps.sort((a, b) => a - b);
  rows.push(`partie ${g} : ${w.results.map((r) => `${r.gained}/${r.goal}`).join("  ")}  total ${w.total}  niveau ${w.level} (${levels.join(" ")})  objets ${w.loot.length}, plus gros ${PROPS[w.loot.reduce((m, l) => (PROPS[l.k]!.size > PROPS[m]!.size ? l.k : m), 0)]!.name}, invités ${w.loot.filter((l) => l.guest).length}, silence max ${(quietMax / 60).toFixed(0)} s, 90e centile ${gaps[Math.floor(gaps.length * 0.9)]?.toFixed(1)} s`);
  if (traps.length) rows.push(`   coincé : ${traps.join(" ; ")}`);
  if (verbose) per.forEach((p, k) => rows.push(`   nuit ${k + 1} ${JSON.stringify(p)}`));
}
if (only >= 0) {
  console.log(JSON.stringify({ rows, tot, cpu, ticks, worst }));
  process.exit(0);
}
console.log(rows.join("\n"));
console.log(`par partie :`, Object.fromEntries(Object.entries(tot).map(([k, v]) => [k, +(v / games).toFixed(1)]).sort((a, b) => (b[1] as number) - (a[1] as number))));
console.log(`moteur : ${(cpu / ticks * 1000).toFixed(0)} µs par tick en moyenne, ${worst.toFixed(1)} ms au pire`);
