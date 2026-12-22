#!/usr/bin/env tsx
/*
 * Équilibre de TheHeist, mesuré par des robots des deux côtés, avec le vrai moteur et sans rendu.
 *   tsx scripts/theheist/equilibre.ts [--mode=chasse|casse] [--joueurs=2] [--parties=6] [--map=rue] [--vigiles=normale] [--hasard] [--vifs]
 * `--hasard` : les vigiles tirent sur tout ce qu'ils voient. Ils doivent y perdre.
 */
import { Key, St, Team, eyeOf, toTurn } from "../../packages/shared/src/games/theheist/body.ts";
import { Brain } from "../../packages/shared/src/games/theheist/bots.ts";
import { PROPS } from "../../packages/shared/src/games/theheist/props.ts";
import { Rng } from "../../packages/shared/src/games/theheist/rng.ts";
import { Phase, createWorld, stepWorld, type Actor, type HeistSettings, type World } from "../../packages/shared/src/games/theheist/sim.ts";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const mode = arg("mode", "chasse") as HeistSettings["mode"];
const humans = Number(arg("joueurs", "2"));
const games = Number(arg("parties", "6"));
const guards = arg("vigiles", process.argv.includes("--vifs") ? "forte" : "normale") as HeistSettings["guards"];
const spray = process.argv.includes("--hasard");
/** `--vifs` : tout le monde joue comme un joueur rapide et précis. */
const quick = process.argv.includes("--vifs");

/** Un vigile qui accuse tout : il court d'objet en objet et tire dès qu'il peut. */
class Spray extends Brain {
  private n = 0;
  private hit = new Set<number>();
  override think(w: World, a: Actor) {
    const base = super.think(w, a);
    const b = a.body;
    if (w.actors.some((o) => o.team === Team.Thief && o.body.k < 0 && o.body.st !== St.Caught && Math.hypot(o.body.x - b.x, o.body.y - b.y) < 8)) return base;
    let best = -1;
    let near = 7;
    w.things.forEach((t, i) => {
      const d = Math.hypot(t.x - b.x, t.y - b.y);
      if (t.k >= 0 && !this.hit.has(i) && d < near && Math.abs(t.z - b.z) < 1 && w.space.sees(b.x, b.y, eyeOf(b), t.x, t.y, t.z + PROPS[t.k]!.h * 0.6)) (near = d), (best = i);
    });
    if (best < 0 || b.charge < 420 || b.cdMain || b.st !== St.Free) return base;
    const t = w.things[best]!;
    const yaw = Math.atan2(t.y - b.y, t.x - b.x);
    if (this.n++ % 2) return { ...base, b: 0 };
    this.hit.add(best);
    return { b: Key.Main, dir: 0, yaw: toTurn(yaw), pitch: toTurn(Math.atan2(t.z + PROPS[t.k]!.h * 0.5 - eyeOf(b), near)) };
  }
}

const sum = { rounds: 0, thieves: 0, loots: 0, caught: 0, unmasked: 0, wrong: 0, escapes: 0, secs: 0, value: 0, goal: 0, quiet: 0 };
const per: Record<string, { n: number; won: number }> = {};
let spent = 0;
let ticks = 0;
let worst = 0;
for (let g = 0; g < games; g++) {
  const w = createWorld(Array.from({ length: humans }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: 0 })), { maxPlayers: 6, mode, map: arg("map", "hasard") as "hasard", rounds: 3, roundSec: Number(arg("duree", mode === "chasse" ? "150" : "210")), guards }, 1000 + g * 77);
  const dress = () => {
    for (const a of w.actors) {
      if (a.slot < w.humans) a.bot = new Brain(new Rng(g * 31 + a.slot + w.round * 7), quick ? 2 : 1);
      if (spray && a.team === Team.Guard) a.bot = new Spray(new Rng(g * 13 + a.slot), 1);
    }
  };
  dress();
  let round = 0;
  let from = 0;
  let last = 0;
  while (w.phase !== Phase.Over) {
    const t0 = performance.now();
    stepWorld(w);
    const dt = performance.now() - t0;
    spent += dt;
    ticks++;
    if (ticks > 400) worst = Math.max(worst, dt);
    for (const e of w.events) if (["loot", "unmask", "caught", "wrong", "deliver", "event", "train"].includes(e.e)) (sum.quiet = Math.max(sum.quiet, w.tick - last)), (last = w.tick);
    w.events.length = 0;
    if (w.phase === Phase.Play && !from) (from = w.tick), (last = w.tick);
    if (w.results.length > round) {
      const r = w.results.at(-1)!;
      sum.rounds++;
      sum.secs += (w.tick - from) / 60;
      sum.thieves += r.won === 0 ? 1 : 0;
      sum.value += r.taken;
      sum.goal += r.goal;
      const p = (per[r.map] ??= { n: 0, won: 0 });
      p.n++;
      p.won += r.won === 0 ? 1 : 0;
      round++;
      from = 0;
      for (const a of w.actors) {
        const t = a.tally;
        sum.loots += t.loots, sum.caught += t.caught, sum.unmasked += t.unmasked, sum.wrong += t.wrong, sum.escapes += t.escapes;
        Object.assign(t, { loots: 0, caught: 0, unmasked: 0, wrong: 0, escapes: 0 });
      }
    }
    if (w.round > round - 1 && w.actors.some((a) => a.slot < w.humans && !a.bot)) dress();
  }
}
const n = (v: number) => (v / sum.rounds).toFixed(1);
console.log(`${mode}, ${humans} j., vigiles ${guards}${spray ? ", au hasard" : ""} : ${sum.rounds} manches, voleurs gagnent ${Math.round((sum.thieves / sum.rounds) * 100)} % | ${n(sum.secs)} s, butin ${n(sum.value)}/${n(sum.goal)}, vitrines ${n(sum.loots)}, démasqués ${n(sum.unmasked)}, prises ${n(sum.caught)}, fuites ${n(sum.escapes)}, à tort ${n(sum.wrong)} | silence max ${(sum.quiet / 60).toFixed(0)} s | ${Object.entries(per).map(([k, v]) => `${k} ${v.won}/${v.n}`).join(" ")} | ${((spent / ticks) * 1000).toFixed(0)} µs/tick, pire ${worst.toFixed(1)} ms`);
