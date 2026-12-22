#!/usr/bin/env tsx
/* Ce que ressent un joueur à 0, 150, 300 et 400 ms (gigue, 2 % de perte), seul puis un proche et un loin. */
import { runBench, type Link } from "../../packages/shared/src/games/bernards/bench.ts";

const seconds = Number(process.argv.find((a) => a.startsWith("--s="))?.slice(4) ?? 90);
const link = (rtt: number): Link => ({ rtt, jitter: rtt ? 20 : 0, loss: rtt ? 0.02 : 0 });
const justice = process.argv.includes("--justice");
const only = Number(process.argv.find((a) => a.startsWith("--rtt="))?.slice(6) ?? -1);
const runs: [string, Link[]][] = [["seul", [link(0)]], ["seul", [link(150)]], ["seul", [link(300)]], ["seul", [link(400)]], ["ensemble", [link(20), link(300)]], ["ensemble", [link(20), link(400)]]];
const n = (v: number, d = 0) => v.toFixed(d).replace(".", ",");
console.log("| Partie | Aller-retour | Réaction (ticks) | Correction médiane | 99 % sous | Secousses > 30 cm | Autres montrés avec | Prises | dont ratées à l'écran | Reçu | Envoyé |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
for (const [name, links] of justice ? [] : runs) {
  const all = [0, 1, 2].map((k) => runBench(links, { seconds: seconds / 3, night: k, seed: k * 13 + 1 }).reports);
  links.forEach((l, i) => {
    const r = all.map((x) => x[i]!);
    const avg = (f: (x: (typeof r)[number]) => number) => r.reduce((a, x) => a + f(x), 0) / r.length;
    const sum = (f: (x: (typeof r)[number]) => number) => r.reduce((a, x) => a + f(x), 0);
    console.log(`| ${name} | ${l.rtt} ms | ${Math.max(...r.map((x) => x.reaction))} | ${n(avg((x) => x.median) * 100, 1)} cm | ${n(avg((x) => x.p99) * 100, 0)} cm | ${n(avg((x) => x.jolts) * 100, 1)} % | ${n(avg((x) => x.delay))} ms (99 % sous ${n(avg((x) => x.delayMax))}) | ${sum((x) => x.caught)} | ${sum((x) => x.unfair)} | ${n(avg((x) => x.down) / 1000, 1)} ko/s | ${n(avg((x) => x.up) / 1000, 1)} ko/s |`);
  });
}

// Justice : des robots qui ne se cachent jamais, dans une foule méfiante. Une prise est « injuste » si,
// sur l'écran du joueur, aucune main ne s'est jamais fermée à portée.
console.log("\n| Aller-retour | Prises | Vols planés (serveur) | Injustes à l'écran |\n|---:|---:|---:|---:|");
for (const rtt of only >= 0 ? [only] : [0, 150, 300, 400]) {
  let caught = 0;
  let unfair = 0;
  let missed = 0;
  for (let k = 0; k < (justice ? 24 : 6); k++) {
    const { reports, host } = runBench([link(rtt)], { seconds: 60, night: 1 + (k % 2), seed: k * 7 + 3, bold: 2, settings: { crowd: "mefiants" } });
    caught += reports[0]!.caught;
    unfair += reports[0]!.unfair;
    missed += host.world.crabs[0]!.tally.flung;
  }
  console.log(`| ${rtt} ms | ${caught} | ${missed} | ${unfair} |`);
}
