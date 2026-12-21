import { describe, expect, it } from "vitest";
import { defaultSettings } from "../../games.js";
import { seeded } from "../test-utils.js";
import { HOTEL_SUPPLY, HOUSE_SUPPLY, maxLevel } from "./board.js";
import { applyMove, createGame, tick, tilesOf, type Ctx } from "./engine.js";
import type { MonoFlopMove } from "./moves.js";
import { CLASSIC } from "./presets.js";
import { theme } from "./themes.js";

const PLAYERS = ["a", "b", "c"].map((id, k) => ({ id, name: id.toUpperCase(), color: k }));

describe("parties aléatoires complètes (invariants)", () => {
  it("se terminent sans incohérence", () => {
    let ended = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seeded(seed);
      const ctx = (now: number): Ctx => ({ rng, now });
      const preset = seed % 2 ? {} : CLASSIC;
      let s = createGame(PLAYERS, { ...defaultSettings("monoflop"), ...preset, startingCash: 800, laneSalary: 50 }, ctx(0));
      let now = 0;
      for (let step = 0; step < 4000 && !s.ended; step++) {
        now += 100;
        const cur = s.players[s.turn]!;
        const moves: [string, MonoFlopMove][] = [];
        const st = s.stage;
        if (st.k === "roll") moves.push([cur.id, { k: "roll" }]);
        if (st.k === "buy") moves.push([cur.id, rng(3) ? { k: "buy" } : { k: "decline" }]);
        if (st.k === "auction") {
          const pid = st.active[rng(st.active.length)]!;
          moves.push([pid, rng(2) ? { k: "bid", amount: st.bid + 10 } : { k: "pass" }]);
        }
        if (st.k === "debt") {
          const mine = s.tiles.findIndex((o) => o.owner === cur.id && !o.mortgaged && o.houses === 0);
          moves.push([cur.id, mine >= 0 ? { k: "mortgage", tile: mine } : { k: "bankrupt" }]);
          moves.push([cur.id, { k: "pay" }]);
          moves.push([cur.id, { k: "bankrupt" }]);
        }
        if (st.k === "done") {
          const t = rng(40);
          moves.push([cur.id, { k: "build", tile: t }]);
          moves.push([cur.id, { k: "end" }]);
        }
        for (const [pid, m] of moves) {
          const r = applyMove(s, pid, m, ctx(now));
          if (r.ok) {
            s = r.state;
            break;
          }
        }
        const tk = tick(s, ctx(now + 20_000));
        if (tk && s.stage.k === "auction" && rng(4) === 0) s = tk.state;

        // Invariants.
        for (const p of s.players) {
          expect(p.cash, `seed ${seed}`).toBeGreaterThanOrEqual(0);
          if (p.bankrupt) expect(s.tiles.some((o) => o.owner === p.id)).toBe(false);
        }
        const top = (i: number) => maxLevel(tilesOf(s)[i]!);
        const built = s.tiles.reduce((a, o, i) => a + (o.houses > 0 && o.houses < top(i) ? o.houses : 0), 0);
        const towers = s.tiles.filter((o, i) => o.houses > 0 && o.houses === top(i)).length;
        expect(built + s.houses).toBe(HOUSE_SUPPLY);
        expect(towers + s.hotels).toBe(HOTEL_SUPPLY);
        s.tiles.forEach((o) => {
          if (o.houses > 0) expect(o.mortgaged).toBe(false);
        });
        const held = s.players.reduce((a, p) => a + p.jailCards.length, 0);
        const cards = theme(s.settings.board).cards;
        expect(s.decks.rumeur.length + s.decks.arrete.length + held).toBe(cards.rumeur.length + cards.arrete.length);
      }
      if (s.ended) ended++;
    }
    expect(ended).toBeGreaterThanOrEqual(30);
  }, 30_000);
});
