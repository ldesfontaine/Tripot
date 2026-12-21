/*
 * Mesure l'équilibrage de Jour de paie : quatre robots jouent des parties complètes de trois mois.
 * Usage : pnpm balance:jdp [parties] [chemin d'un autre packages/shared/src/index.ts à comparer]
 */
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { seeded } from "../packages/shared/src/games/test-utils.ts";
import * as here from "../packages/shared/src/index.ts";
import { jourDePaieStep } from "./lib/robots.ts";

const GAMES = Number(process.argv[2] ?? 400);
const other = process.argv[3];
const m = other ? ((await import(pathToFileURL(resolve(other)).href)) as typeof here) : here;

const IDS = ["a", "b", "c", "d"];
const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;
const rows: { turns: number; solo: number; salary: number; moved: number; gap: number; deals: number; loan: number }[] = [];
const perDeal = new Map<number, { n: number; gain: number }>();

for (let seed = 1; seed <= GAMES; seed++) {
  const rng = seeded(seed);
  const settings = m.defaultSettings("jour-de-paie");
  let s = m.JourDePaie.createGame(IDS.map((id, color) => ({ id, name: id, color })), settings, { rng, now: 0 });
  const row = { turns: 0, solo: 0, salary: 0, moved: 0, gap: 0, deals: 0, loan: 0 };
  const paid = new Map<string, number>();
  for (let k = 0; k < 20_000 && !s.ended; k++) {
    const alone = s.players.filter((p) => !p.finished).length === 1;
    const r = jourDePaieStep(s, { rng, now: 0 }, m);
    s = { ...r.state, log: [] };
    for (const e of r.events) {
      if (e.e === "turn") {
        row.turns++;
        if (alone) row.solo++;
      } else if (e.e === "payday") row.salary += e.salary / 4;
      else if (e.e === "pay") row.moved += e.amount / 4;
      else if (e.e === "pays") row.moved += e.list.reduce((a, x) => a + x.amount, 0) / 4;
      else if (e.e === "loan") row.loan += e.amount / 4;
      else if (e.e === "deal" && !e.sold) {
        row.deals++;
        paid.set(`${e.p}:${e.card}`, e.price);
      } else if (e.e === "deal") {
        const d = perDeal.get(e.card) ?? { n: 0, gain: 0 };
        d.n++;
        d.gain += e.price - (paid.get(`${e.p}:${e.card}`) ?? 0);
        perDeal.set(e.card, d);
      }
    }
  }
  const scores = Object.values(s.ended!.scores).sort((x, y) => y - x);
  row.gap = (scores[0]! - scores.at(-1)!) / Math.max(1, scores[0]!);
  rows.push(row);
}

const of = (k: keyof (typeof rows)[number]) => med(rows.map((r) => r[k]));
console.log(`${GAMES} parties de 3 mois, 4 robots${other ? ` (${other})` : ""}`);
console.log(`  tours ${of("turns")}, dont joués seul à la fin ${of("solo")}`);
console.log(`  par joueur : salaires ${of("salary")}, autres mouvements ${Math.round(of("moved"))}, emprunts ${of("loan")}`);
console.log(`  écart entre premier et dernier : ${Math.round(of("gap") * 100)} % du score du premier`);
console.log(`  affaires achetées ${of("deals")}`);
for (const [card, d] of [...perDeal].sort((x, y) => y[1].gain / y[1].n - x[1].gain / x[1].n)) console.log(`    ${m.DEALS[card]!.titre.padEnd(34)} ${String(Math.round(d.gain / d.n)).padStart(5)} de gain moyen à la revente (${d.n})`);
