#!/usr/bin/env tsx
/*
 * Peut-on se cacher ? Deux mesures sur chaque lieu, sans rendu.
 *   tsx scripts/theheist/discretion.ts temps --map=casino --joueurs=2 [--parties=30] [--points=fichier.json]
 *   tsx scripts/theheist/discretion.ts routes [--map=casino] [--taille=petite|grande] [--json=fichier.json]
 * « temps » : un voleur prudent contre des vigiles vifs ; combien de temps il passe sans être vu, à l'aller puis avec la
 * cible, et où on le repère. Être vu : dans le champ d'un vigile un cinquième de seconde.
 * « routes » : chemins qui ne se touchent pas (2,5 m d'écart, sauf aux deux bouts), et combien un vigile immobile en tient.
 */
import { appendFileSync, writeFileSync } from "node:fs";
import { St, Team } from "../../packages/shared/src/games/theheist/body.ts";
import { Brain } from "../../packages/shared/src/games/theheist/bots.ts";
import { MAP_IDS, before, loadMap, type Spot } from "../../packages/shared/src/games/theheist/maps.ts";
import type { MapId } from "../../packages/shared/src/games/theheist/props.ts";
import { Rng } from "../../packages/shared/src/games/theheist/rng.ts";
import { Phase, canSee, createWorld, stepWorld, type Actor, type World } from "../../packages/shared/src/games/theheist/sim.ts";
import { approachesOf, held, routesTo } from "./routes.ts";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Un vigile l'a-t-il dans son champ, là ? */
const spotted = (w: World, g: Actor, t: Actor): boolean =>
  g.body.st !== St.Down && g.body.st !== St.Stun && t.body.k < 0 && Math.abs(wrap(Math.atan2(t.body.y - g.body.y, t.body.x - g.body.x) - g.body.face)) < 0.9 && canSee(w, g, t);

function times(): void {
  const map = arg("map", "casino") as MapId;
  const n = Number(arg("joueurs", "2"));
  const games = Number(arg("parties", "30"));
  // [secondes, vu ?] : arriver sans être vu compte comme une durée au moins aussi longue.
  const go: [number, boolean][] = [];
  const back: [number, boolean][] = [];
  const points: { x: number; y: number; z: number; bag: boolean }[] = [];
  let stolen = 0;
  let out = 0;
  let tries = 0;
  for (let g = 0; g < games; g++) {
    const rng = new Rng(g * 13 + 7);
    const w = createWorld(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: "", color: 0 })), { maxPlayers: 6, map, rounds: 1, roundSec: 180 }, 500 + g * 91);
    for (const a of w.actors) if (a.slot < n) (a.bot = new Brain(new Rng(rng.int(1e9)), a.team === Team.Guard ? "vif" : "prudent", a.slot)), (a.pick = [2 + rng.int(2), rng.int(2)]);
    const watch = w.actors.filter((a) => a.team === Team.Thief).map((a) => ({ a, from: -1, seen: 0, open: true, bag: false }));
    tries += watch.length;
    while (w.phase < Phase.Score) {
      stepWorld(w);
      w.events.length = 0;
      if (w.phase !== Phase.Play) continue;
      for (const o of watch) {
        const b = o.a.body;
        if (o.from < 0) o.from = w.tick;
        if (o.a.bag && !o.bag) {
          stolen++;
          if (o.open) go.push([(w.tick - o.from) / 60, false]);
          Object.assign(o, { bag: true, open: true, from: w.tick, seen: 0 });
        }
        if (b.st === St.Down) o.open = false;
        if (!o.open) continue;
        o.seen = w.actors.some((v) => v.team === Team.Guard && spotted(w, v, o.a)) ? o.seen + 1 : Math.max(0, o.seen - 0.5);
        if (o.seen < 12) continue;
        (o.bag ? back : go).push([(w.tick - o.from) / 60, true]);
        points.push({ x: +b.x.toFixed(1), y: +b.y.toFixed(1), z: +b.z.toFixed(1), bag: o.bag });
        o.open = false;
      }
      if (watch.every((o) => !o.open) && !w.actors.some((a) => a.bag)) break;
    }
    if (w.results[0]?.won === 0) {
      out++;
      for (const o of watch) if (o.bag && o.open) back.push([(w.tick - o.from) / 60, false]);
    }
  }
  const at = (list: [number, boolean][], q: number): string => {
    if (!list.length) return "-";
    const s = [...list].sort((a, b) => (a[1] ? a[0] : 1e6 + a[0]) - (b[1] ? b[0] : 1e6 + b[0]));
    const [t, seen] = s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
    return seen ? `${t.toFixed(1)} s` : `jamais vu`;
  };
  const free = (l: [number, boolean][]) => (l.length ? `${Math.round((l.filter((x) => !x[1]).length / l.length) * 100)} %` : "-");
  console.log(`| ${map} | ${n} | ${at(go, 0.5)} | ${at(go, 0.1)} | ${free(go)} | ${at(back, 0.5)} | ${at(back, 0.1)} | ${free(back)} | ${stolen}/${tries} | ${out}/${games} |`);
  const file = arg("points", "");
  if (file) for (const p of points) appendFileSync(file, `${JSON.stringify({ map, n, ...p })}\n`);
}

function routes(): void {
  const maps = process.argv.some((a) => a.startsWith("--map=")) ? [arg("map", "casino") as MapId] : MAP_IDS;
  const all: unknown[] = [];
  for (const id of maps)
    for (const small of arg("taille", "") ? [arg("taille", "") === "petite"] : [true, false]) {
      const { def } = loadMap(id, small);
      const t = def.target;
      const faces = [before(t), ...(t.two ? [before({ ...t, dir: t.dir + Math.PI })] : [])];
      const goals = [{ name: "cible", at: t as Spot, from: approachesOf(def), to: faces }, ...def.exits.map((e) => ({ name: e.name, at: e as Spot, from: faces, to: [e as Spot] }))];
      for (const g of goals) {
        const r = routesTo(id, small, g.from, g.at, g.to);
        const h = held(id, small, r, g.at);
        console.log(`| ${id} | ${small ? "petite" : "grande"} | ${g.name} | ${r.length} | ${r.map((x) => x.length.toFixed(0)).join(", ")} m | ${h.n} (${h.x}, ${h.y}) |`);
        all.push({ map: id, small, goal: g.name, at: g.at, held: h, routes: r.map((x) => x.nodes) });
      }
    }
  if (arg("json", "")) writeFileSync(arg("json", ""), JSON.stringify(all));
}
if (process.argv[2] === "routes") routes();
else times();
