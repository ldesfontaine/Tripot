#!/usr/bin/env tsx
/*
 * Ce que le réseau fait trembler à l'écran, à temps virtuel : la place montrée avance-t-elle comme les gestes le demandent ?
 *   tsx scripts/theheist/retouches.ts [secondes=20]
 * Pour moi : écart entre deux images et ce que donne ma vitesse. Pour l'autre joueur : changement d'allure d'une image à l'autre.
 */
import { bareStreet, runner } from "../../packages/shared/src/games/theheist/bench.ts";
import { HeistClient, HeistHost, TICK_MS } from "../../packages/shared/src/games/theheist/net.ts";
import { Rng } from "../../packages/shared/src/games/theheist/rng.ts";
import { Phase } from "../../packages/shared/src/games/theheist/sim.ts";
import { LagQueue } from "../../packages/shared/src/lag.ts";

bareStreet();
const seconds = Number(process.argv[2] ?? 20);
const HZ = 60;
const pick = (l: number[], q: number): number => [...l].sort((a, b) => a - b)[Math.floor(q * (l.length - 1))] ?? 0;
console.log("| Aller-retour | Mes à-coups, médiane | 99 % sous | Images à plus de 2 cm | L'autre joueur, à-coups : médiane | 99 % sous |\n|---|---|---|---|---|---|");
for (const rtt of [0, 150, 300]) {
  const host = new HeistHost([{ id: "a", name: "A", color: 0 }, { id: "b", name: "B", color: 0 }], { maxPlayers: 6, map: "rue", rounds: 1, roundSec: 180 }, 4);
  const w = host.world;
  Object.assign(w, { phase: Phase.Play, phaseEnd: 1e9, eventAt: 1e9 });
  for (const t of w.things) t.k = -1;
  Object.assign(w.actors[0]!.body, { x: 14, y: 11, z: 0 });
  Object.assign(w.actors[1]!.body, { x: 20, y: 8.6, z: 0 });
  // Personne ne se cache : c'est le mouvement qu'on regarde.
  for (const a of w.actors) a.hp = 1e6;
  const nets = [new HeistClient(0, 1), new HeistClient(1, 2)];
  const hands = [runner(3), runner(8)];
  // Minuteries à temps virtuel.
  let clock = 0;
  const rng = new Rng(7);
  const timers: { at: number; run: () => void }[] = [];
  const link = (): LagQueue => new LagQueue({ latencyMs: rtt / 2, jitterMs: rtt ? 20 : 0, loss: rtt ? 0.02 : 0 }, { now: () => clock, random: () => rng.next(), setTimer: (run, ms) => void timers.push({ at: clock + ms, run }) });
  const [up, down] = [nets.map(link), nets.map(link)];
  const mine: number[] = [];
  const his: number[] = [];
  let was: { x: number; y: number; vx: number; vy: number }[] = [];
  let ticks = 0;
  let shown = 0;
  for (let n = 1; n < seconds * HZ; n++) {
    const now = (n * 1000) / HZ;
    while ((ticks + 1) * TICK_MS <= now) {
      ticks++;
      const t = (clock = ticks * TICK_MS);
      nets.forEach((net, i) => {
        const s = net.scene(t, 1);
        const input = s && net.local ? hands[i]!(s, net, ticks) : { b: 0, dir: 0, yaw: 0, pitch: 0 };
        const d = net.tickInput(input, t);
        if (d) up[i]!.push(() => void host.input("ab"[i]!, d));
      });
      timers.sort((x, y) => x.at - y.at);
      while (timers.length && timers[0]!.at <= t) timers.shift()!.run();
      host.step();
      if (host.fresh) nets.forEach((net, i) => { const d = host.snapshotFor("ab"[i]!); if (d) down[i]!.push(() => void net.onSnapshot(d, clock)); });
    }
    const s = nets[0]!.scene(now, now / TICK_MS - ticks);
    if (!s || !nets[0]!.local) continue;
    const seen = s.actors.slice(0, 2).map((a, i) => {
      const p = was[i];
      return { x: a.x, y: a.y, vx: p ? a.x - p.x : 0, vy: p ? a.y - p.y : 0 };
    });
    if (was.length && n > HZ * 3) {
      const l = nets[0]!.local;
      mine.push(Math.abs(Math.hypot(seen[0]!.vx, seen[0]!.vy) - Math.hypot(l.vx, l.vy) / HZ));
      // Seulement quand on le voit sans interruption : une apparition n'est pas un à-coup.
      if (s.actors[1]!.vis > 0.9) (shown++, shown > 3 && his.push(Math.hypot(seen[1]!.vx - was[1]!.vx, seen[1]!.vy - was[1]!.vy)));
      else shown = 0;
    }
    was = seen;
  }
  const cm = (v: number): string => `${(v * 100).toFixed(1)} cm`;
  console.log(`| ${rtt} ms${rtt ? ", gigue 20, perte 2 %" : ""} | ${cm(pick(mine, 0.5))} | ${cm(pick(mine, 0.99))} | ${((mine.filter((v) => v > 0.02).length / mine.length) * 100).toFixed(1)} % | ${cm(pick(his, 0.5))} | ${cm(pick(his, 0.99))} |`);
}
