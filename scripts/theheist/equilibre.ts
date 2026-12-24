#!/usr/bin/env tsx
/*
 * Équilibre de TheHeist, mesuré par des robots à toutes les places, avec le vrai moteur et sans rendu.
 *   tsx scripts/theheist/equilibre.ts [--joueurs=2] [--parties=6] [--depuis=0] [--map=casino] [--niveau=vif|normal|debutant|discret] [--vigile=normal] [--voleur=prudent] [--costaud] [--duree=180]
 * `vif` : réaction de 180 ms, visée sûre, pouvoirs utilisés dès qu'ils servent.
 */
import { Brain, type Role } from "../../packages/shared/src/games/theheist/bots.ts";
import { CLASSES } from "../../packages/shared/src/games/theheist/classes.ts";
import { Rng } from "../../packages/shared/src/games/theheist/rng.ts";
import { RYTHME } from "../../packages/shared/src/games/theheist/rythme.ts";
import { Phase, createWorld, stepWorld } from "../../packages/shared/src/games/theheist/sim.ts";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const humans = Number(arg("joueurs", "2"));
const games = Number(arg("parties", "6"));
/** Première partie du tirage : pour ajouter des manches neuves à une mesure déjà faite. */
const first = Number(arg("depuis", "0"));
const role = arg("niveau", "vif") as Role;
/** Un niveau par camp : un voleur patient face à un vigile moyen, par exemple. */
const roles = [arg("voleur", role), arg("vigile", role)] as [Role, Role];
/** Les vigiles gardent la classe proposée au départ, comme un débutant qui ne choisit rien. */
const costaud = process.argv.includes("--costaud");
let fades = 0;
/** Ce que chaque vitrine pèse : tirée, vidée, sortie. */
const places = new Map<string, [drawn: number, stolen: number, out: number]>();
RYTHME.disparaitre = Number(arg("delai", String(RYTHME.disparaitre)));
const count = (at: string, k: number): void => void (places.get(at) ?? (places.set(at, [0, 0, 0]), places.get(at)!))[k]!++;
const sum = { rounds: 0, won: 0, secs: 0, how: [0, 0, 0], stolen: 0, firstTheft: 0, thefts: 0, quiet: 0 };
const by = CLASSES.map(() => ({ downs: 0, fell: 0, seats: 0, won: 0 }));
/** Durée de chaque manche, en secondes : une manche pliée avant qu'on ait bougé ne plaît à personne. */
const lengths: number[] = [];
/** Parmi les manches de moins de 25 s : sorties, et voleurs éliminés. */
const rapid = [0, 0, 0];
let ticks = 0;
let spent = 0;
let worst = 0;
for (let g = first; g < first + games; g++) {
  const w = createWorld(Array.from({ length: humans }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: 0 })), { maxPlayers: 6, map: arg("map", "casino") as "casino", rounds: 4, roundSec: Number(arg("duree", String(RYTHME.duree))), ...(process.argv.some((a) => a.startsWith("--nombre=")) ? { combien: Number(arg("nombre", "2")) } : {}) }, 1000 + g * 77);
  const rng = new Rng(g + 5);
  let round = -1;
  let from = 0;
  let last = 0;
  while (w.phase !== Phase.Over) {
    if (w.round !== round) {
      round = w.round;
      for (const p of w.prizes) count(w.def.pool[p.at]!.sign, 0);
      from = 0;
      for (const a of w.actors) if (a.slot < humans) (a.bot = new Brain(new Rng(rng.int(1e9)), roles[a.team as 0 | 1], a.slot)), (a.pick = [2 + rng.int(2), costaud ? 1 : rng.int(2)]);
    }
    if (w.phase === Phase.Play && !from) (from = w.tick), (last = w.tick);
    const before = w.results.length;
    const t0 = performance.now();
    stepWorld(w);
    const dt = performance.now() - t0;
    if (w.tick > 200) (spent += dt), ticks++, (worst = Math.max(worst, dt));
    for (const e of w.events) {
      if (e.e === "fade" && e.n) fades++;
      if (e.e === "down") {
        by[w.actors[e.h]!.body.cls]!.fell++;
        if (e.n >= 0) by[w.actors[e.n]!.body.cls]!.downs++;
      }
      if (e.e === "stolen") count(w.def.pool[w.prizes.find((p) => p.by === e.h && p.st === 1)?.at ?? 0]!.sign, 1);
      if (e.e === "out") count(w.def.pool[w.prizes.find((p) => p.st === 3)?.at ?? 0]!.sign, 2);
      if (e.e === "stolen") sum.stolen++, (sum.firstTheft += (w.tick - from) / 60), sum.thefts++;
      if (["down", "stolen", "taken", "dropped", "home", "cut", "switch", "pulse", "flare", "hit"].includes(e.e)) (sum.quiet = Math.max(sum.quiet, w.tick - last)), (last = w.tick);
    }
    w.events.length = 0;
    if (w.results.length > before) {
      const r = w.results.at(-1)!;
      sum.rounds++;
      sum.won += r.won === 0 ? 1 : 0;
      sum.how[r.how]!++;
      sum.secs += (w.tick - from) / 60;
      lengths.push((w.tick - from) / 60);
      if (w.tick - from < 1500) rapid[r.how]!++;
      for (const a of w.actors) if (a.slot < humans) by[a.body.cls]!.seats++, (by[a.body.cls]!.won += (a.team === 0) === (r.won === 0) ? 1 : 0);
    }
  }
}
const n = (v: number, d = sum.rounds) => (v / Math.max(1, d)).toFixed(1);
console.log(`${arg("map", "casino")}, ${humans} j., ${role} : ${sum.rounds} manches, voleurs ${Math.round((sum.won / sum.rounds) * 100)} % (sortie ${sum.how[0]}, temps ${sum.how[1]}, plus personne ${sum.how[2]}) | ${n(sum.secs)} s, sous 25 s : ${Math.round((lengths.filter((l) => l < 25).length / lengths.length) * 100)} % (${rapid[0]} sorties, ${rapid[2]} sans voleur), vols ${n(sum.stolen)}, vol après ${n(sum.firstTheft, sum.thefts)} s | silence max ${(sum.quiet / 60).toFixed(0)} s, noirs ${n(fades)} | ${CLASSES.map((c, i) => `${c.name} ${n(by[i]!.downs, by[i]!.seats)}/${n(by[i]!.fell, by[i]!.seats)}`).join(", ")} | ${((spent / ticks) * 1000).toFixed(0)} µs/tick, pire ${worst.toFixed(0)} ms`);
if (places.size > 1) console.log(`  vitrines (tirée, vidée, sortie) : ${[...places].map(([k, [a, b, c]]) => `${k} ${a}/${b}/${c}`).join(", ")}`);
