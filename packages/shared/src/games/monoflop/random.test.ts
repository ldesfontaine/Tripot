import { describe, expect, it } from "vitest";
import { defaultSettings } from "../../games.js";
import { seeded } from "../test-utils.js";
import { HOTELS, HOUSES, MAX_LEVEL, REGIONS, SIZE, TILES, regionTiles } from "./board.js";
import { CARDS } from "./cards.js";
import { applyMove, createGame, forfeit, nextBid, ownedBy, tick, waitingFor, type Ctx, type MState } from "./engine.js";
import type { MonoFlopMove, Offer } from "./moves.js";

const PLAYERS = ["a", "b", "c"].map((id, k) => ({ id, name: id.toUpperCase(), color: k }));

/** Coups plausibles à tenter dans l'ordre, tirés au hasard ; le moteur refuse ceux qui sont illégaux. */
function tries(s: MState, rng: Ctx["rng"]): [string, MonoFlopMove][] {
  const cur = s.players[s.turn]!;
  const st = s.stage;
  const any = s.players[rng(s.players.length)]!;
  const out: [string, MonoFlopMove][] = [];
  if (rng(6) === 0) {
    const pick = (id: string): Offer => ({ cash: rng(3) * 100, tiles: ownedBy(s, id).filter(() => rng(3) === 0), exits: 0 });
    if (any !== cur) out.push([cur.id, { k: "propose", to: any.id, give: pick(cur.id), get: pick(any.id) }]);
    const t = s.trades[0];
    if (t) out.push([rng(2) ? t.to : t.from, { k: (["accept", "reject", "cancel"] as const)[rng(3)]!, trade: t.id }]);
    out.push([any.id, { k: "redeem", tile: rng(SIZE) }], [any.id, { k: "raze", tile: rng(SIZE) }]);
  }
  // On bâtit aussi pendant le tour d'un autre.
  if (rng(2)) for (const p of s.players) out.push([p.id, { k: "build", tile: ownedBy(s, p.id)[rng(20)] ?? 1 }]);
  if (st.k === "roll") out.push([cur.id, rng(3) ? { k: "roll" } : { k: "bail" }], [cur.id, { k: "roll" }]);
  if (st.k === "buy") out.push([cur.id, rng(4) ? { k: "buy" } : { k: "decline" }], [cur.id, { k: "decline" }]);
  if (st.k === "auction") out.push([st.active[rng(st.active.length)]!, rng(2) ? { k: "bid", amount: nextBid(st) + rng(30) * 10 } : { k: "pass", all: rng(3) === 0 }]);
  if (st.k === "debt") {
    const who = waitingFor(s)[0]!;
    if (rng(2)) out.push([who, { k: "cover" }]);
    out.push([who, { k: "pay" }], ...ownedBy(s, who).map((tile): [string, MonoFlopMove] => [who, { k: s.tiles[tile]!.level ? "sell" : "pledge", tile }]), [who, { k: "bankrupt" }]);
  }
  if (st.k === "done") out.push([cur.id, { k: "build", tile: rng(SIZE) }], [cur.id, { k: "end" }]);
  return out;
}

/** Invariant vérifié à chaque coup : un simple test, bien moins coûteux qu'un expect() des millions de fois. */
function must(ok: boolean, what: string): void {
  if (!ok) throw new Error(what);
}

describe("MonoFlop : parties aléatoires complètes", () => {
  it("30 parties gardent leurs invariants jusqu'à la fin", () => {
    let ended = 0;
    let built = false;
    for (let seed = 1; seed <= 30; seed++) {
      const rng = seeded(seed);
      let now = 0;
      let s = createGame(PLAYERS, { ...defaultSettings("monoflop"), startingCash: 5000, lapBonus: 250, jackpot: seed % 2 === 0 }, { rng, now });
      for (let step = 0; step < 3000 && !s.ended; step++) {
        now += 100;
        const c: Ctx = { rng, now };
        if (seed % 7 === 0 && step === 200) s = forfeit(s, s.players[s.turn]!.id, c)?.state ?? s;
        const pot = s.pot;
        for (const [pid, m] of tries(s, rng)) {
          const r = applyMove(s, pid, m, c);
          if (!r.ok) continue;
          s = r.state;
          // La cagnotte ne bouge que par des paiements marqués comme tels.
          const flow = r.events.reduce((a, e) => a + (e.e === "pay" && e.pot ? (e.from ? e.amount : -e.amount) : 0), 0);
          must(s.pot === pot + flow, `graine ${seed} : cagnotte`);
          break;
        }
        const t = rng(4) === 0 ? tick(s, { rng, now: now + 30_000 }) : null;
        if (t) s = t.state;
        for (const p of s.players) {
          must(Number.isInteger(p.cash) && p.cash >= 0, `graine ${seed} : argent ${p.cash}`);
          must(p.pos >= 0 && p.pos < SIZE, `graine ${seed} : position ${p.pos}`);
          must(!p.bankrupt || ownedBy(s, p.id).length === 0, `graine ${seed} : biens d'un failli`);
        }
        s.tiles.forEach((o, i) => {
          must(o.level >= 0 && o.level <= MAX_LEVEL, `graine ${seed} : niveau ${o.level}`);
          must(!o.level || (o.owner !== null && !o.pledged && TILES[i]!.kind === "land"), `graine ${seed} : bâtiment case ${i}`);
          must(!o.owner || TILES[i]!.price !== undefined, `graine ${seed} : propriétaire case ${i}`);
        });
        // Une région bâtie appartient à un seul joueur, sans gage, à un niveau d'écart au plus.
        REGIONS.forEach((_, r) => {
          const region = regionTiles(r).map((i) => s.tiles[i]!);
          const levels = region.map((o) => o.level);
          if (Math.max(...levels) === 0) return;
          must(new Set(region.map((o) => o.owner)).size === 1 && region.every((o) => !o.pledged), `graine ${seed} : région ${r} bâtie sans être réunie`);
          must(Math.max(...levels) - Math.min(...levels) <= 1, `graine ${seed} : région ${r} bâtie de travers`);
          built = true;
        });
        must(s.settings.jackpot || s.pot === 0, `graine ${seed} : cagnotte coupée`);
        // Une carte de sortie est dans son paquet, ou dans une main : jamais les deux, jamais nulle part.
        for (const d of ["event", "custom"] as const) must(new Set(s.decks[d]).size === s.decks[d].length && s.decks[d].length + (s.exits[d] ? 1 : 0) === CARDS[d].length, `graine ${seed} : paquet ${d}`);
        for (const p of s.players) must(p.vouchers.exit === Object.values(s.exits).filter((id) => id === p.id).length, `graine ${seed} : bons de sortie`);
        const levels = s.tiles.map((o) => o.level);
        must(levels.reduce((a, l) => a + (l === MAX_LEVEL ? 0 : l), 0) <= HOUSES && levels.filter((l) => l === MAX_LEVEL).length <= HOTELS, `graine ${seed} : stock de la banque`);
        must(!s.estate.length || s.stage.k === "auction" || s.stage.k === "ended", `graine ${seed} : vente oubliée`);
      }
      if (s.ended) ended++;
    }
    expect(ended).toBeGreaterThanOrEqual(20);
    expect(built).toBe(true);
  }, 180_000);
});
