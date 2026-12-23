/*
 * Ce que ressent un joueur de TheStick selon sa connexion, mesuré par des combats de robots à travers
 * un réseau simulé. Usage : pnpm netcode:stick [secondes par combat]
 */
import { Drawing, KINDS, arenaOf } from "../packages/shared/src/index.ts";
import { measure, type Link } from "../packages/shared/src/games/thestick/bench.ts";

/** Un terrain par famille, toujours les mêmes, et les lieux faits à la main. */
let dice = 20261223;
const random = (n: number) => (dice = (dice * 48271) % 2147483647) % n;
const PLACES = KINDS.map((k) => (arenaOf({ arena: k }).id === k ? k : new Drawing(random, 2, k).take()));
const SEC = Number(process.argv[2] ?? 60);
const LINKS: Link[] = [
  { rtt: 0, jitter: 0, loss: 0 },
  { rtt: 80, jitter: 8, loss: 0.01 },
  { rtt: 150, jitter: 15, loss: 0.02 },
  { rtt: 250, jitter: 25, loss: 0.02 },
  { rtt: 300, jitter: 20, loss: 0.02 },
];
const f = (n: number, d = 1) => n.toFixed(d).replace(".", ",").padStart(7);
console.log(`corrections en pixels, hors projections ; images qui reculent ou qui sautent, par minute (${SEC} s par arène et par ligne)`);
for (const l of LINKS.slice(Number(process.argv[3] ?? 0), Number(process.argv[4] ?? 9))) {
  console.log(`\naller-retour ${l.rtt} ms, gigue ${l.jitter} ms, pertes ${l.loss * 100} %\n  arène             médiane     p95    pire  reculs/min  sauts de l'autre/min  mes bonds/min  coups vus et comptés`);
  let [seen, counted] = [0, 0];
  for (const id of PLACES) {
    const q = measure(l, id, SEC, 3);
    console.log(`  ${arenaOf({ arena: id }).name.padEnd(16)} ${f(q.median)} ${f(q.p95)} ${f(q.worst)} ${f(q.snaps)}   ${f(q.jumps)}   ${f(q.leaps)}   ${String(q.counted).padStart(4)} sur ${q.seen}`);
    seen += q.seen;
    counted += q.counted;
  }
  console.log(`  coups vus à l'écran et comptés : ${Math.round((100 * counted) / Math.max(1, seen))} %`);
}
