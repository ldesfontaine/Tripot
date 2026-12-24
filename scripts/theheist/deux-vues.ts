#!/usr/bin/env tsx
/*
 * Épaule ou yeux : ce que chaque vue montre et cache, sans rendu. Mêmes places, mêmes regards, mêmes règles que le serveur.
 *   tsx scripts/theheist/deux-vues.ts [--tirages=6000]
 */
import { Key, Team, toTurn } from "../../packages/shared/src/games/theheist/body.ts";
import { cameraOf } from "../../packages/shared/src/games/theheist/camera.ts";
import { MAP_IDS, loadMap } from "../../packages/shared/src/games/theheist/maps.ts";
import { Rng } from "../../packages/shared/src/games/theheist/rng.ts";
import { Phase, canSee, createWorld } from "../../packages/shared/src/games/theheist/sim.ts";

const draws = Number(process.argv.find((a) => a.startsWith("--tirages="))?.slice(10) ?? 6000);
const pc = (a: number, b: number): string => `${((a / Math.max(1, b)) * 100).toFixed(1)} %`;
console.log("| Lieu | Adversaire à moins de 14 m, éclairé : vu des yeux | vu de l'épaule | seulement de l'épaule | dont accroupi derrière un couvert | L'autre me voit aussi, quand je ne le vois que de l'épaule | Caméra d'épaule à moins de 0,9 m du dos |\n|---|---|---|---|---|---|---|");
for (const map of MAP_IDS) {
  const w = createWorld([{ id: "a", name: "A", color: 0 }, { id: "b", name: "B", color: 0 }], { maxPlayers: 6, map, rounds: 1, roundSec: 180 }, 3);
  w.phase = Phase.Play;
  const { nav, def } = loadMap(map, w.small);
  const rng = new Rng(9);
  const [g, t] = [w.actors.find((a) => a.team === Team.Guard)!, w.actors.find((a) => a.team === Team.Thief)!];
  g.bot = t.bot = null;
  g.lit = t.lit = 1;
  const aim = (yaw: number, eyes: boolean) => ({ b: eyes ? Key.Eyes : 0, dir: 0, yaw: toTurn(yaw), pitch: toTurn(-0.08) });
  let [n, eyes, back, only, low, both, stuck] = [0, 0, 0, 0, 0, 0, 0];
  while (n < draws) {
    const [p, q] = [nav.nodes[rng.pick(nav.open)]!, nav.nodes[rng.pick(nav.open)]!];
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d > 14 || d < 2 || Math.abs(p.z - q.z) > 2) continue;
    n++;
    const duck = rng.chance(0.35) ? 1 : 0;
    Object.assign(g.body, { x: p.x, y: p.y, z: p.z, duck: rng.chance(0.15) ? 1 : 0, st: 0, k: -1 });
    Object.assign(t.body, { x: q.x, y: q.y, z: q.z, duck, st: 0, k: -1 });
    const yaw = Math.atan2(q.y - p.y, q.x - p.x) + rng.range(-0.5, 0.5);
    g.aim = aim(yaw, true);
    const a = canSee(w, g, t);
    g.aim = aim(yaw, false);
    const b = canSee(w, g, t);
    if (a) eyes++;
    if (b) back++;
    if (b && !a) {
      only++, (low += duck);
      t.aim = aim(yaw + Math.PI, true);
      if (canSee(w, t, g)) both++;
    }
    const c = cameraOf(w.space, def.ceiling, g.body, g.team, yaw, -0.08);
    if (Math.hypot(c.x - p.x, c.y - p.y) < 0.9) stuck++;
  }
  console.log(`| ${map} | ${pc(eyes, n)} | ${pc(back, n)} | ${pc(only, n)} | ${pc(low, only)} | ${pc(both, only)} | ${pc(stuck, n)} |`);
}
