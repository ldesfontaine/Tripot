#!/usr/bin/env tsx
/*
 * Un voleur tire de loin sur un vigile qui ne bouge pas, dans le noir : combien de temps il tient, et ce qu'il voit de celui qui tire. Vrai moteur.
 *   tsx scripts/theheist/usure.ts [--distances=10,15]
 */
import { Key, St, Team, newBody, toTurn } from "../../packages/shared/src/games/theheist/body.ts";
import { CLASSES, classesOf } from "../../packages/shared/src/games/theheist/classes.ts";
import { Phase, canSee, createWorld, playInput, record, startRound, stepWorld } from "../../packages/shared/src/games/theheist/sim.ts";

const at = (process.argv.find((a) => a.startsWith("--distances="))?.slice(12) ?? "10,15").split(",").map(Number);
const n = (v: number, k = 1): string => v.toFixed(k).replace(".", ",");
console.log("| Qui tire | Sur qui | À | De face, il tombe en | De dos | Coups | Le vigile voit le tireur |\n|---|---|---:|---:|---:|---:|---|");
for (const t of classesOf(Team.Thief)) for (const g of classesOf(Team.Guard)) for (const d of at) {
  const [front, behind] = [Math.PI, 0].map((face) => {
    const w = createWorld(["a", "b"].map((id) => ({ id, name: id, color: 0 })), { maxPlayers: 6, map: "casino", rounds: 2, roundSec: 600 }, 5);
    startRound(w, 0);
    Object.assign(w, { phase: Phase.Play, phaseEnd: 1e9, eventAt: 1e9, met: 1e9, cut: true });
    for (const o of w.things) o.k = -1;
    w.broken.fill(1);
    const v = w.actors.find((a) => a.team === Team.Thief)!;
    const o = w.actors.find((a) => a.team === Team.Guard)!;
    for (const [a, c, x, f] of [[v, t.id, 14, 0], [o, g.id, 14 + d, face]] as const) (a.body = Object.assign(newBody(c), { x, y: 8.8, z: 0, face: f, lamp: 1 })), Object.assign(a, { hp: CLASSES[c]!.hp, safe: 0 });
    for (let k = 0; k < 30; k++) record(w);
    let [ticks, seen, shots, flashes, was] = [0, 0, 0, 0, false];
    for (; ticks < 60 * 60 && (o.body.st as number) !== St.Down; ticks++) {
      playInput(w, v.slot, { b: Key.Main, dir: 0, yaw: toTurn(0), pitch: 0 }, w.tick);
      playInput(w, o.slot, { b: 0, dir: 0, yaw: toTurn(face), pitch: 0 }, w.tick);
      stepWorld(w);
      shots += w.events.filter((e) => e.e === "fire").length;
      w.events.length = 0;
      const now = canSee(w, o, v);
      if (now) seen++;
      if (now && !was) flashes++;
      was = now;
    }
    return { sec: ticks / 60, seen: seen / ticks, shots, flashes };
  });
  console.log(`| ${t.name} | ${g.name} | ${d} m | ${n(front!.sec)} s | ${n(behind!.sec)} s | ${front!.shots} | ${front!.seen > 0.9 ? "tout le temps : il est dans sa lampe" : `${front!.flashes} éclairs de 0,12 s, ${Math.round(100 * front!.seen)} % du temps`} |`);
}
