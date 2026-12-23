#!/usr/bin/env tsx
/* Ressenti réseau de TheHeist, à temps virtuel : tsx scripts/theheist/latence.ts [secondes=40] [graines=4] */
import { bareStreet, runBench } from "../../packages/shared/src/games/theheist/bench.ts";

bareStreet();
const seconds = Number(process.argv[2] ?? 40);
const seeds = Number(process.argv[3] ?? 4);
for (const [a, b] of [[0, 0], [150, 150], [300, 300], [400, 400], [20, 300], [300, 20]] as const) {
  const sum = { aimed: 0, hits: 0, taken: 0, unfair: 0 };
  let last: ReturnType<typeof runBench>["reports"] = [];
  for (let seed = 1; seed <= seeds; seed++) {
    last = runBench([a, b].map((rtt) => ({ rtt, jitter: rtt ? 20 : 0, loss: rtt ? 0.02 : 0 })), {
      seconds, seed,
      setup: (h) => {
        for (const t of h.world.things) if (t.y > 4 && t.y < 13) t.k = -1;
        Object.assign(h.world.actors[0]!.body, { x: 14, y: 11 });
        Object.assign(h.world.actors[1]!.body, { x: 20, y: 8.6 });
      },
    }).reports;
    sum.aimed += last[0]!.aimed, sum.hits += last[0]!.hits, sum.taken += last[1]!.taken, sum.unfair += last[1]!.unfair;
  }
  const [g, v] = last as [(typeof last)[0], (typeof last)[0]];
  console.log(`vigile ${a} ms, voleur ${b} ms : réaction ${g.reaction}/${v.reaction} tick, correction médiane ${(g.median * 100).toFixed(1)}/${(v.median * 100).toFixed(1)} cm, > 30 cm ${(g.jolts * 100).toFixed(1)}/${(v.jolts * 100).toFixed(1)} %, tirs droits ${sum.hits}/${sum.aimed}, coups reçus ${sum.taken} dont à l'abri ${sum.unfair}, ${(g.down / 1000).toFixed(1)}/${(v.down / 1000).toFixed(1)} ko/s reçus, ${(g.up / 1000).toFixed(1)} envoyés`);
}
