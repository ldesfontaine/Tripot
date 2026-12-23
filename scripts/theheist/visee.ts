#!/usr/bin/env tsx
/*
 * Un vigile qui vise bien touche-t-il ?
 *   tsx scripts/theheist/visee.ts [--rtt=60,300] [--perte=0,0.02]   main humaine simulée : réaction, retard, tremblement
 *   tsx scripts/theheist/visee.ts --ecran                           vrai client : le viseur posé sur le corps, on tire
 */
import { bareStreet, runBench, type Player } from "../../packages/shared/src/games/theheist/bench.ts";
import { Key, St, Team, toTurn } from "../../packages/shared/src/games/theheist/body.ts";
import { Rng } from "../../packages/shared/src/games/theheist/rng.ts";
import type { GameEvent } from "../../packages/shared/src/games/theheist/sim.ts";
import { studio } from "./plateau.ts";

const opt = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const pct = (a: number, b: number): string => (b ? `${Math.round((a / b) * 100)} % (${a}/${b})` : "aucun tir");

function hand(rtt: number, loss: number, cls: number, move: number, dist: number): string {
  let [shots, hits, sure, sureHits] = [0, 0, 0, 0];
  for (const seed of [1, 2, 3]) {
    const g = new Rng(seed * 13 + rtt);
    const past: { x: number; y: number }[] = [];
    const fired: boolean[] = [];
    let [nx, ny, yaw, pitch, seen] = [0, 0, 0, 0, 0];
    const guard: Player = (s, net) => {
      const b = net.local!;
      const o = s.actors.find((a) => a.team === Team.Thief && a.vis > 0.6 && a.st !== St.Down);
      nx = nx * 0.93 + g.range(-1, 1) * 0.0065;
      ny = ny * 0.93 + g.range(-1, 1) * 0.005;
      if (!o) return (seen = past.length = 0), { b: 0, dir: 0, yaw: toTurn(yaw), pitch: toTurn(pitch) };
      seen++;
      past.push({ x: o.x, y: o.y });
      if (past.length > 40) past.shift();
      const at = (k: number) => past[Math.max(0, past.length - 1 - k)]!;
      // L'œil a 120 ms de retard, et n'anticipe qu'en partie.
      const [p, q, lead] = [at(7), at(14), past.length > 15 ? 0.85 : 0];
      const [tx, ty] = [p.x + (p.x - q.x) * lead - b.x, p.y + (p.y - q.y) * lead - b.y];
      yaw = wrap(yaw + wrap(Math.atan2(ty, tx) - yaw) * 0.22);
      pitch += (Math.atan2(o.z - b.z - 0.5, Math.hypot(tx, ty)) - pitch) * 0.22;
      const d = Math.hypot(o.x - b.x, o.y - b.y);
      const off = Math.abs(wrap(Math.atan2(o.y - b.y, o.x - b.x) - yaw - nx));
      const fire = seen > 15 && b.cdMain <= 1 && b.reload === 0 && b.ammo > 0 && off < Math.atan2(0.45, d);
      if (fire) fired.push(off * d < 0.3);
      return { b: fire ? Key.Main : 0, dir: 0, yaw: toTurn(yaw + nx), pitch: toTurn(pitch + ny) };
    };
    const thief: Player = (_s, net, t) => {
      const up = Math.floor(t / 70 + seed * 0.3) % 2 > 0;
      const go = move && (up ? net.local!.y < 12.3 : net.local!.y > 9.8);
      return { b: go ? Key.Move | (move === 1 ? Key.Walk : 0) : 0, dir: up ? 64 : 192, yaw: toTurn(Math.PI), pitch: 0 };
    };
    runBench([{ rtt, jitter: rtt ? 20 : 0, loss }, { rtt: 60, jitter: 10, loss: 0 }], {
      seconds: 30, seed, players: [guard, thief],
      setup: (h) => {
        const w = h.world;
        for (const t of w.things) if (t.y > 4 && t.y < 13) t.k = -1;
        w.actors[0]!.pick = [2, cls];
        Object.assign(w.actors[0]!.body, { cls, x: 13, y: 11 });
        Object.assign(w.actors[1]!.body, { x: 13 + dist, y: 11 });
        w.actors[1]!.hp = 1e9;
        // Les tirs du vigile, tels que le serveur les juge.
        const host = h as unknown as { tell: (r: { slot: number }, e: GameEvent) => void };
        const tell = host.tell.bind(h);
        host.tell = (r, e) => {
          if (r.slot === 0 && e.e === "shot" && e.h === 0) {
            shots++;
            hits += e.n;
            if (fired.shift()) sure++, (sureHits += e.n);
          }
          tell(r, e);
        };
      },
    });
  }
  return `${pct(hits, shots)} ; viseur sur le corps : ${pct(sureHits, sure)}`;
}

if (process.argv.includes("--ecran")) {
  // Latence nulle : on ne mesure que le chemin du viseur, de la caméra derrière l'épaule jusqu'aux yeux du personnage.
  const st = await studio();
  const s = await st.open({ map: "rue", play: true, calm: true, round: 1, quality: "basse", width: 640, height: 400 });
  let [n, ok] = [0, 0];
  for (const [d, side] of [[2, 0], [4, 1], [6, -1], [8, 2], [10, -2], [11, 0]] as const)
    for (const cls of d < 7 ? [0, 1] : [0]) {
      await s.page.evaluate(([d, side, cls]) => {
        const w = (window as any).__world;
        const [me, o] = [w.actors[0], w.actors.find((a: any) => a.team !== w.actors[0].team)];
        for (const t of w.things) if (t.y > 4 && t.y < 13) t.k = -1;
        Object.assign(me.body, { x: 13, y: 12.35, z: 0, cls, ammo: 4, reload: 0, cdMain: 0, vx: 0, vy: 0, lamp: 1 });
        Object.assign(o.body, { x: 13 + d!, y: 12.35 + side! * 0.2, z: 0, vx: 0, vy: 0, k: -1, st: 0 });
        o.hp = 1e6, (o.safe = me.safe = 0);
        Object.assign((window as any).__heist.look, { yaw: Math.atan2(side! * 0.2, d!), pitch: -0.1 });
      }, [d, side, cls]);
      await s.run(900);
      // On amène le corps, tel qu'on le voit, sous le viseur.
      for (let k = 0; k < 8; k++) {
        await s.page.evaluate(() => {
          const h = (window as any).__heist;
          const o = h.scene().actors.find((a: any) => a.team !== h.scene().actors[0].team);
          const p = h.stage().project(o.x, o.y, o.z + 1.05);
          const el = document.querySelector(".heist-stage")!;
          h.look.yaw -= (p.x - el.clientWidth / 2) * 0.0022;
          h.look.pitch -= (p.y - el.clientHeight / 2) * 0.0022;
        });
        await s.run(120);
      }
      const before = await s.world((w) => w.actors.find((a: any) => a.team !== w.actors[0].team).hp);
      await s.press("main", true);
      await s.run(100);
      await s.press("main", false);
      await s.run(300);
      const after = await s.world((w) => w.actors.find((a: any) => a.team !== w.actors[0].team).hp);
      n++;
      if (after < before) ok++;
      console.log(`${cls ? "Costaud" : "Tireur"}, ${d} m, décalé de ${(side * 0.2).toFixed(1)} m : ${after < before ? "touché" : "RATÉ"}`);
      await s.run(1200);
    }
  await st.close();
  console.log(`à l'écran : ${ok} sur ${n}`);
  process.exitCode = ok === n ? 0 : 1;
} else {
  bareStreet();
  for (const rtt of opt("rtt", "60,300").split(",").map(Number))
    for (const loss of opt("perte", "0,0.02").split(",").map(Number))
      for (const [cls, name, dists] of [[0, "Tireur", [5, 9]], [1, "Costaud", [2.5, 4.5]]] as const)
        for (const [move, how] of [[1, "marche"], [2, "court"]] as const)
          for (const d of dists) console.log(`${rtt} ms, perte ${loss * 100} %, ${name}, ${how}, ${d} m : ${hand(rtt, loss, cls, move, d)}`);
}
