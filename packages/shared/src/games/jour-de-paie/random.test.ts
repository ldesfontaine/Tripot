import { describe, expect, it } from "vitest";
import { defaultSettings } from "../../games.js";
import { DAYS } from "./board.js";
import { seeded } from "../test-utils.js";
import { applyMove, autoMove, createGame, dealAction, forfeit, waitingFor, type Ctx, type JState } from "./engine.js";
import type { JourDePaieMove } from "./moves.js";

const PLAYERS = ["a", "b", "c", "d"].map((id, k) => ({ id, name: id.toUpperCase(), color: k }));

/** Un coup au hasard, parfois audacieux (acheter, vendre, se servir d'une affaire), toujours légal. */
function randomMove(s: JState, who: string, c: Ctx): JourDePaieMove {
  const st = s.stage;
  if (st.k === "choice" && c.rng(2)) return { k: "choose", option: st.options[c.rng(st.options.length)]!.id };
  if (st.k === "roll" || st.k === "done") {
    const p = s.players[s.turn]!;
    const k = p.deals.findIndex((_, i) => dealAction(s, p, i) !== null);
    if (k >= 0 && c.rng(2)) return { k: "use", deal: k };
  }
  return autoMove(s, who, c)!;
}

describe("Jour de paie : parties aléatoires complètes", () => {
  it("40 parties vont jusqu'au bout sans incohérence, abandons compris", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seeded(seed);
      const c: Ctx = { rng, now: 0 };
      let s = createGame(PLAYERS.slice(0, 2 + (seed % 3)), { ...defaultSettings("jour-de-paie"), months: 2 }, c);
      let month = 1;
      for (let step = 0; step < 5000 && !s.ended; step++) {
        if (seed % 5 === 0 && step === 60) s = forfeit(s, s.players[rng(s.players.length)]!.id, c)!.state;
        if (s.ended) break;
        const who = waitingFor(s)[0]!;
        const m = randomMove(s, who, c);
        const r = applyMove(s, who, m, c);
        if (!r.ok) throw new Error(`graine ${seed}, coup ${JSON.stringify(m)} : ${r.error}`);
        s = r.state;
        if (s.month < month) throw new Error(`graine ${seed} : le mois recule`);
        month = s.month;
        for (const p of s.players) {
          const ok = Number.isInteger(p.cash) && p.cash >= 0 && p.pos >= 0 && p.pos < DAYS.length && p.loan >= 0 && p.pans >= 0 && p.skip >= 0;
          if (!ok) throw new Error(`graine ${seed} : ${JSON.stringify(p)}`);
        }
      }
      expect(s.ended, `graine ${seed}`).not.toBeNull();
      expect(s.players.filter((p) => !p.left).every((p) => p.finished || s.players.some((q) => q.left))).toBe(true);
    }
  }, 30_000);
});
