#!/usr/bin/env tsx
/*
 * Le badge se contourne-t-il ? Pour chaque vitrine : les places d'où un vigile voit les mains de qui la force sans que son badge compte, et le temps d'y
 * être. Puis une ronde : combien de voyants tiennent selon la part de son temps qu'il passe à la garder.
 *   tsx scripts/theheist/badge.ts [--portee=4]
 */
import { St, TICK_RATE } from "../../packages/shared/src/games/theheist/body.ts";
import { CLASSES } from "../../packages/shared/src/games/theheist/classes.ts";
import { guards } from "../../packages/shared/src/games/theheist/locks.ts";
import { MAP_IDS, before, loadMap } from "../../packages/shared/src/games/theheist/maps.ts";
import { RYTHME } from "../../packages/shared/src/games/theheist/rythme.ts";
import type { Actor, World } from "../../packages/shared/src/games/theheist/sim.ts";

const reach = process.argv.find((a) => a.startsWith("--portee="))?.slice(9);
if (reach && RYTHME.badge) RYTHME.badge.portee = Number(reach);
const run = Math.max(CLASSES[0]!.run, CLASSES[1]!.run);
console.log(`Badge à ${RYTHME.badge?.portee} s de course.\n\n| Lieu | Vitrine | Places qui voient les mains | dont hors du badge | la plus proche, à la course | Part du sol où le badge compte |\n|---|---|---:|---:|---:|---:|`);
let [all, off, zone, floor] = [0, 0, 0, 0];
for (const id of MAP_IDS) for (const small of [true, false]) {
  const { def, nav, space } = loadMap(id, small);
  const w = { def, space } as World;
  const spots = nav.open.map((i) => nav.nodes[i]!).filter((n) => Math.abs(n.x * 2 - Math.floor(n.x * 2) - 0.5) < 0.01);
  for (const l of def.pool) {
    const hands = l.two ? [before(l), before({ ...l, dir: l.dir + Math.PI })] : [before(l)];
    let [see, free, near, mine] = [0, 0, Infinity, 0];
    for (const n of spots) {
      if (guards(w, { team: 1, gone: false, body: { x: n.x, y: n.y, z: n.z, st: St.Free, k: -1, duck: 0 } } as Actor, l)) mine++;
      if (Math.abs(n.z - l.z) > 1.8 || !hands.some((h) => space.sees(n.x, n.y, n.z + 1.55, h.x, h.y, h.z + 1.2))) continue;
      see++;
      if (guards(w, { team: 1, gone: false, body: { x: n.x, y: n.y, z: n.z, st: St.Free, k: -1, duck: 0 } } as Actor, l)) continue;
      free++;
      near = Math.min(near, Math.hypot(n.x - l.x, n.y - l.y) / run);
    }
    all += see;
    off += free;
    zone += mine;
    floor += spots.length;
    console.log(`| ${id} ${small ? "petite" : "grande"} | ${l.sign} | ${see} | ${free} | ${free ? `${near.toFixed(1)} s` : "—"} | ${((100 * mine) / spots.length).toFixed(0)} % |`);
  }
}
console.log(`\nEn tout : ${((100 * off) / all).toFixed(0)} % des places d'où l'on voit les mains échappent au badge ; il compte sur ${((100 * zone) / floor).toFixed(0)} % du sol, en moyenne.\n`);
if (RYTHME.badge) {
  const { voyant, oubli, max } = RYTHME.badge;
  console.log("| Part du temps devant | par passages de 5 s | de 10 s | de 20 s |\n|---:|---:|---:|---:|");
  for (const part of [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1]) {
    const mean = [5, 10, 20].map((stay) => {
      let [near, sum, n] = [0, 0, 0];
      const cycle = stay / part;
      for (let t = 0; t < 600 * TICK_RATE; t++) {
        const held = (t / TICK_RATE) % cycle < stay;
        near = Math.max(0, Math.min(max * voyant, near + (held ? 1 : -voyant / oubli) / TICK_RATE));
        if (t > 60 * TICK_RATE) (sum += Math.min(max, Math.floor(near / voyant + 1e-6))), n++;
      }
      return (sum / n).toFixed(1);
    });
    console.log(`| ${Math.round(part * 100)} % | ${mean.join(" | ")} |`);
  }
}
