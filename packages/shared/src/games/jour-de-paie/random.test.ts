import { describe, expect, it } from "vitest";
import { defaultSettings } from "../../games.js";
import { seeded } from "../test-utils.js";
import { DAYS } from "./board.js";
import { DEALS, MAIL, NEWS } from "./cards.js";
import { LOAN_CARDS, MAX_STAKE, applyMove, auctionRefusal, autoMove, bestSale, createGame, forfeit, gambleRefusal, handsOn, loanRefusal, loansLeft, nextBid, player, repayCost, saveRefusal, tick, waitingFor, type Ctx, type JState } from "./engine.js";
import type { JourDePaieMove } from "./moves.js";

const PLAYERS = ["a", "b", "c", "d", "e", "f"].map((id, k) => ({ id, name: id.toUpperCase(), color: k }));

/** Un coup au hasard, parfois audacieux (acheter, emprunter, épargner, miser, enchérir), toujours légal. */
function randomMove(s: JState, who: string, c: Ctx): JourDePaieMove {
  const st = s.stage;
  const p = player(s, who)!;
  if (handsOn(s, who) && c.rng(3) === 0) {
    if (!gambleRefusal(p) && c.rng(2)) return { k: "gamble", amount: 1 + c.rng(Math.min(p.cash, MAX_STAKE - 1)) };
    if (!loanRefusal(s) && c.rng(3) === 0) return { k: "borrow" };
    if (!saveRefusal(s, p) && c.rng(2)) return { k: "save", amount: 1 + c.rng(p.cash) };
    if (p.savings >= 400 && c.rng(2)) return { k: "withdraw", amount: 300 + c.rng(p.savings - 300) };
    if (st.k === "payday" && p.loans.length && p.cash >= repayCost(p, 1, s.settings)) return { k: "repay", loans: 1 };
  }
  if (!auctionRefusal(s, p) && c.rng(2)) return bestSale(p);
  if (st.k === "lottery" && c.rng(4)) {
    const free = [1, 2, 3, 4, 5, 6].filter((n) => !Object.values(st.picks).includes(n));
    return { k: "pick", n: free[c.rng(free.length)]! };
  }
  if (st.k === "auction" && c.rng(2) && p.cash >= nextBid(st)) return { k: "bid", amount: nextBid(st) };
  if (st.k === "choice" && c.rng(4)) {
    const free = st.options.filter((o) => st.ctx.c !== "buy" || o.id !== "acheter" || p.cash >= st.ctx.price);
    return { k: "choose", option: free[c.rng(free.length)]!.id };
  }
  return autoMove(s, who)!;
}

/** Aucune carte perdue ni en double : chacune est dans une pile, une main, ou proposée. */
function check(s: JState, where: string): void {
  const offered = s.stage.k === "choice" && s.stage.ctx.c === "buy" ? [s.stage.ctx.card] : [];
  const deals = [...s.decks.affaires, ...s.used.affaires, ...s.players.flatMap((p) => p.deals), ...offered].sort((x, y) => x - y);
  const mail = [...s.decks.courrier, ...s.used.courrier, ...s.players.flatMap((p) => p.mail)].sort((x, y) => x - y);
  if (deals.join() !== DEALS.map((_, i) => i).join()) throw new Error(`${where} : acquisitions ${deals.join()}`);
  if (mail.join() !== MAIL.map((_, i) => i).join()) throw new Error(`${where} : courrier ${mail.join()}`);
  if (s.decks.nouvelles.length + s.used.nouvelles.length !== NEWS.length) throw new Error(`${where} : évènements`);
  if (loansLeft(s) < 0 || loansLeft(s) > LOAN_CARDS || s.pot < 0) throw new Error(`${where} : banque`);
  if (s.stage.k === "done") throw new Error(`${where} : le tour n'est pas passé`);
  for (const p of s.players) {
    const ok = [p.cash, p.savings, p.lateSavings, p.arrears].every((n) => Number.isInteger(n) && n >= 0) && p.lateSavings <= p.savings && p.pos >= 0 && p.pos < DAYS.length;
    if (!ok) throw new Error(`${where} : ${JSON.stringify(p)}`);
  }
}

describe("Jour de paie : parties aléatoires complètes", () => {
  it("120 parties vont jusqu'au bout sans incohérence, abandons compris", () => {
    let sales = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const rng = seeded(seed);
      let c: Ctx = { rng, now: 0 };
      let s = createGame(PLAYERS.slice(0, 2 + (seed % 5)), { ...defaultSettings("jour-de-paie"), months: 1 + (seed % 4), ...(seed % 3 ? {} : { payday: 700, startingCash: 0 }) }, c);
      let month = 1;
      for (let step = 0; step < 6000 && !s.ended; step++) {
        const where = `graine ${seed}, pas ${step}`;
        if (seed % 5 === 0 && step === 60) s = forfeit(s, s.players[rng(s.players.length)]!.id, c)?.state ?? s;
        if (s.ended) break;
        // Une enchère ou une loterie peut aussi finir toute seule.
        if ((s.stage.k === "auction" || s.stage.k === "lottery") && rng(6) === 0) {
          c = { rng, now: s.stage.deadline };
          s = tick(s, c)!.state;
          check(s, where);
          continue;
        }
        const waiting = waitingFor(s);
        const who = waiting[rng(waiting.length)]!;
        const m = randomMove(s, who, c);
        const r = applyMove(s, who, m, c);
        if (!r.ok) throw new Error(`${where}, coup ${JSON.stringify(m)} : ${r.error}`);
        sales += r.events.filter((e) => e.e === "sold").length;
        s = { ...r.state, log: [] };
        check(s, where);
        if (s.month < month) throw new Error(`${where} : le mois recule`);
        month = s.month;
      }
      expect(s.ended, `graine ${seed}`).not.toBeNull();
      const alive = s.players.filter((p) => !p.left);
      expect(alive.length === 1 || alive.every((p) => p.finished), `graine ${seed}`).toBe(true);
      expect(new Set(s.ended!.ranking).size).toBe(s.players.length);
    }
    // Les parties audacieuses passent aussi par les enchères.
    expect(sales).toBeGreaterThan(0);
  }, 60_000);
});
