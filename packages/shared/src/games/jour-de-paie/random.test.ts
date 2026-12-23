import { describe, expect, it } from "vitest";
import { defaultSettings } from "../../games.js";
import { seeded } from "../test-utils.js";
import { DAYS } from "./board.js";
import { DEALS, MAIL } from "./cards.js";
import { LOAN, LOAN_CARDS, MAX_STAKE, applyMove, autoMove, createGame, forfeit, gambleRefusal, handsOn, loanRefusal, loansLeft, nextBid, player, saveRefusal, tick, waitingFor, type Ctx, type JState } from "./engine.js";
import type { JourDePaieMove } from "./moves.js";

const PLAYERS = ["a", "b", "c", "d", "e", "f"].map((id, k) => ({ id, name: id.toUpperCase(), color: k }));

/** Un coup au hasard, parfois audacieux (acheter, emprunter, épargner, miser, enchérir), toujours légal. */
function randomMove(s: JState, who: string, c: Ctx): JourDePaieMove {
  const st = s.stage;
  const p = player(s, who)!;
  if (handsOn(s, who) && c.rng(3) === 0) {
    if (!gambleRefusal(s, p) && c.rng(2)) return { k: "gamble", amount: 1 + c.rng(Math.min(p.cash, MAX_STAKE - 1)) };
    if (!loanRefusal(s, p) && c.rng(3) === 0) return { k: "borrow" };
    if (!saveRefusal(s, p) && c.rng(2)) return { k: "save", amount: 1 + c.rng(p.cash) };
    if (p.savings >= 400 && c.rng(2)) return { k: "withdraw", amount: 300 + c.rng(p.savings - 300) };
    if (st.k === "payday" && p.loans.length && p.cash >= LOAN) return { k: "repay", loans: 1 };
  }
  if (st.k === "auction" && c.rng(2) && p.cash >= nextBid(st)) return { k: "bid", amount: nextBid(st) };
  if (st.k === "choice" && c.rng(4)) {
    const free = st.options.filter((o) => st.ctx.c !== "buy" || o.id !== "acheter" || p.cash >= st.ctx.price);
    return { k: "choose", option: free[c.rng(free.length)]!.id };
  }
  return autoMove(s, who, c)!;
}

/** Aucune carte perdue ni en double : chacune est dans une pile, une main, ou proposée. */
function check(s: JState, where: string): void {
  const offered = s.stage.k === "choice" && s.stage.ctx.c === "buy" ? [s.stage.ctx.card] : [];
  const deals = [...s.decks.affaires, ...s.players.flatMap((p) => p.deals), ...offered].sort((x, y) => x - y);
  const mail = [...s.decks.courrier, ...s.used, ...s.players.flatMap((p) => p.mail)].sort((x, y) => x - y);
  if (deals.join() !== DEALS.map((_, i) => i).join()) throw new Error(`${where} : transactions ${deals.join()}`);
  if (mail.join() !== MAIL.map((_, i) => i).join()) throw new Error(`${where} : courrier ${mail.join()}`);
  if (loansLeft(s) < 0 || loansLeft(s) > LOAN_CARDS || s.pot < 0) throw new Error(`${where} : banque`);
  if (s.stage.k === "done") throw new Error(`${where} : le tour n'est pas passé`);
  for (const p of s.players) {
    const ok = [p.cash, p.savings, p.lateSavings, p.arrears].every((n) => Number.isInteger(n) && n >= 0) && p.lateSavings <= p.savings && p.pos >= 0 && p.pos < DAYS.length && p.skip >= 0;
    if (!ok) throw new Error(`${where} : ${JSON.stringify(p)}`);
  }
}

describe("Jour de paie : parties aléatoires complètes", () => {
  it.each([false, true])("120 parties vont jusqu'au bout sans incohérence, abandons compris (règles maison : %s)", (houseRules) => {
    let broke = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const rng = seeded(seed);
      let c: Ctx = { rng, now: 0 };
      let s = createGame(PLAYERS.slice(0, 2 + (seed % 5)), { ...defaultSettings("jour-de-paie"), months: 1 + (seed % 4), houseRules, ...(seed % 3 ? {} : { payday: 700, startingCash: 0 }) }, c);
      let month = 1;
      for (let step = 0; step < 6000 && !s.ended; step++) {
        const where = `graine ${seed}, pas ${step}`;
        if (seed % 5 === 0 && step === 60) s = forfeit(s, s.players[rng(s.players.length)]!.id, c)?.state ?? s;
        if (s.ended) break;
        // Une enchère peut aussi finir toute seule.
        if (s.stage.k === "auction" && rng(6) === 0) {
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
        s = { ...r.state, log: [] };
        check(s, where);
        if (s.month < month) throw new Error(`${where} : le mois recule`);
        month = s.month;
      }
      expect(s.ended, `graine ${seed}`).not.toBeNull();
      const alive = s.players.filter((p) => !p.left);
      expect(alive.length === 1 || alive.every((p) => p.finished), `graine ${seed}`).toBe(true);
      expect(new Set(s.ended!.ranking).size).toBe(s.players.length);
      broke += s.players.filter((p) => p.broke).length;
    }
    // Les parties audacieuses passent aussi par la faillite.
    expect(broke).toBeGreaterThan(0);
  }, 60_000);
});
