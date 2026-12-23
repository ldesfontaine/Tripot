/*
 * Mesure l'équilibrage de Jour de paie : des robots raisonnables jouent des parties complètes, de deux à six joueurs.
 * Usage : pnpm balance:jdp [parties par taille] [mois] [maison]
 */
import { seeded } from "../packages/shared/src/games/test-utils.ts";
import { DAYS, DEALS, JourDePaie, defaultSettings } from "../packages/shared/src/index.ts";
import { jourDePaieStep } from "./lib/robots.ts";

const GAMES = Number(process.argv[2] ?? 300);
const months = Number(process.argv[3] ?? 3);
const houseRules = process.argv[4] === "maison";
const IDS = ["a", "b", "c", "d", "e", "f"];
const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const pct = (x: number) => `${Math.round(x * 100)} %`;

console.log(`${GAMES} parties de ${months} mois par taille, ${houseRules ? "avec les règles maison" : "vraies règles"}, plateau de ${DAYS.length - 1} jours`);
for (const n of [2, 3, 4, 5, 6]) {
  const rows = { turns: [] as number[], asks: [] as number[], solo: [] as number[], broke: 0, end: [] as number[], win: [] as number[], gap: [] as number[], first: 0, firstMonth: 0, loans: 0, saved: 0, pots: [] as number[], bought: 0, sold: 0, bills: 0, covered: 0, tickets: 0, clocks: 0, auctions: 0, gambles: 0 };
  const perDeal = new Map<number, number>();
  for (let seed = 1; seed <= GAMES; seed++) {
    const rng = seeded(seed * 31 + n);
    let now = 0;
    let s = JourDePaie.createGame(IDS.slice(0, n).map((id, color) => ({ id, name: id, color })), { ...defaultSettings("jour-de-paie"), months, houseRules }, { rng, now });
    const starter = s.players[0]!.id;
    let [turns, solo, asks, lead] = [0, 0, 0, ""];
    for (let k = 0; !s.ended; k++) {
      if (k > 20_000) throw new Error(`partie sans fin, graine ${seed}, ${n} joueurs`);
      if (s.stage.k !== "roll") asks++;
      const alone = s.players.filter((p) => !p.finished && !p.left).length === 1;
      const r = jourDePaieStep(s, { rng, now: (now += 1000) });
      s = { ...r.state, log: [] };
      for (const e of r.events) {
        if (e.e === "turn") (turns++, alone && solo++);
        else if (e.e === "month" && e.month === 2) lead = [...s.players].sort((a, b) => JourDePaie.score(b) - JourDePaie.score(a))[0]!.id;
        else if (e.e === "loan") rows.loans++;
        else if (e.e === "save") rows.saved += e.amount;
        else if (e.e === "jackpot") rows.pots.push(e.amount);
        else if (e.e === "bill") rows.bills++;
        else if (e.e === "covered") rows.covered++;
        else if (e.e === "tickets") rows.tickets++;
        else if (e.e === "clock") rows.clocks++;
        else if (e.e === "auction") rows.auctions++;
        else if (e.e === "gamble") rows.gambles++;
        else if (e.e === "deal") {
          if (!e.sold) rows.bought++;
          else (rows.sold++, perDeal.set(e.card, (perDeal.get(e.card) ?? 0) + 1));
        }
      }
    }
    const { ranking, scores } = s.ended;
    const alive = s.players.filter((p) => !p.left).map((p) => scores[p.id]!);
    rows.turns.push(turns / n);
    rows.asks.push(asks / n);
    rows.solo.push(solo);
    rows.broke += s.players.filter((p) => p.broke).length;
    rows.end.push(avg(alive));
    rows.win.push(scores[ranking[0]!]!);
    rows.gap.push(Math.max(...alive) - Math.min(...alive));
    if (ranking[0] === starter) rows.first++;
    if (ranking[0] === lead) rows.firstMonth++;
  }
  const per = (x: number) => (x / GAMES / n).toFixed(1);
  console.log(`\n${n} joueurs`);
  console.log(`  ${Math.round(med(rows.turns))} tours et ${Math.round(med(rows.asks))} décisions par joueur ; ${Math.round(med(rows.solo))} tours joués seul à la fin`);
  console.log(`  faillites : ${pct(rows.broke / GAMES / n)} des joueurs`);
  console.log(`  bilan final : ${Math.round(avg(rows.end))} en moyenne, ${Math.round(med(rows.win))} pour le gagnant, écart ${Math.round(med(rows.gap))}`);
  console.log(`  le premier à jouer gagne ${pct(rows.first / GAMES)} (hasard : ${pct(1 / n)}) ; le plus riche à la fin du premier mois gagne ${pct(rows.firstMonth / GAMES)}`);
  console.log(`  par joueur : ${per(rows.bought)} achats, ${per(rows.sold)} ventes, ${per(rows.loans)} prêts, ${Math.round(rows.saved / GAMES / n)} épargnés, ${per(rows.bills)} factures, ${per(rows.covered)} annulées, ${per(rows.gambles)} « en cas de besoin »`);
  console.log(`  par partie : ${(rows.pots.length / GAMES).toFixed(1)} cagnottes gagnées (${Math.round(avg(rows.pots))} en moyenne), ${(rows.tickets / GAMES).toFixed(1)} fois des billets payés, ${(rows.clocks / GAMES).toFixed(1)} changements d'heure, ${(rows.auctions / GAMES).toFixed(2)} enchères`);
  if (n === 4) console.log(`  jamais vendues : ${DEALS.filter((_, i) => !perDeal.has(i)).map((d) => d.titre).join(", ") || "aucune"}`);
}
