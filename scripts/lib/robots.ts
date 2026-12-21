/*
 * Robots raisonnables, branchés directement sur les moteurs : équilibrage, mises en scène du
 * showcase et endurance. Chaque appel joue un pas et rend le nouvel état avec ses événements.
 */
import * as shared from "../../packages/shared/src/index.ts";
import { MonoFlop, TILES, levelCost, type JourDePaie } from "../../packages/shared/src/index.ts";

const { applyMove, buildRefusal, nextBid, ownedBy, player, tick } = MonoFlop;
type MState = MonoFlop.MState;
type Ctx = { rng: (n: number) => number; now: number };
type Step = { state: MState; events: MonoFlop.MEvent[] };

type MView = Omit<MState, "decks">;
type Rng = (n: number) => number;

/**
 * Coup d'un robot de MonoFlop, d'après la vue publique : garder une réserve, acheter, enchérir,
 * construire, puis finir le tour. null : rien à faire pour ce joueur maintenant.
 */
export function monoflopMove(s: MView, pid: string, rng: Rng): MonoFlop.MonoFlopMove | null {
  const start = s.settings.startingCash;
  const reserve = start * 0.12;
  const p = player(s, pid);
  const st = s.stage;
  if (!p || p.bankrupt || s.ended) return null;
  if (st.k === "auction") {
    if (!st.active.includes(pid) || st.bidder === pid) return null;
    const bid = nextBid(st);
    return bid <= TILES[st.tile]!.price! * 0.75 && p.cash - bid > reserve ? { k: "bid", amount: bid } : { k: "pass" };
  }
  if (s.players[s.turn] !== p) return null;
  const mine = ownedBy(s, pid);
  switch (st.k) {
    case "roll":
      return { k: "roll" };
    case "buy": {
      const t = TILES[st.tile]!;
      const left = p.cash - t.price!;
      if (left <= reserve) return { k: "decline" };
      return { k: "buy", level: t.kind === "land" && left - levelCost(t, 1) > start * 0.4 ? 1 : 0 };
    }
    case "bus": {
      const best = st.options.filter((i) => TILES[i]!.kind === "land" && s.tiles[i]!.level < 4 && !s.tiles[i]!.pledged).sort((x, y) => TILES[y]!.price! - TILES[x]!.price!)[0];
      return best !== undefined ? { k: "bus", tile: best } : { k: "stay" };
    }
    case "done": {
      const site = mine.find((i) => !buildRefusal(s, pid, i) && p.cash - levelCost(TILES[i]!, s.tiles[i]!.level + 1) > reserve);
      return site !== undefined ? { k: "build", tile: site } : { k: "end" };
    }
    case "debt": {
      if (p.cash >= st.debts.reduce((a, d) => a + d.amount, 0)) return { k: "pay" };
      const built = mine.filter((i) => s.tiles[i]!.level > 0).sort((a, b) => s.tiles[b]!.level - s.tiles[a]!.level)[0];
      if (built !== undefined) return { k: "sell", tile: built };
      const free = mine[rng(Math.max(1, mine.length))] !== undefined ? mine.find((i) => !s.tiles[i]!.pledged) : undefined;
      return free !== undefined ? { k: "pledge", tile: free } : { k: "bankrupt" };
    }
    default:
      return null;
  }
}

/** Un pas complet, moteur compris : celui qui a la main joue, ou l'enchère arrive à son terme. */
export function monoflopStep(s: MState, ctx: Ctx): Step {
  const ids = s.stage.k === "auction" ? s.stage.active.filter((id) => s.stage.k === "auction" && id !== s.stage.bidder) : [s.players[s.turn]!.id];
  const pid = ids[ctx.rng(Math.max(1, ids.length))];
  const move = pid && monoflopMove(s, pid, ctx.rng);
  if (move) {
    const r = applyMove(s, pid, move, ctx);
    if (r.ok) return r;
  }
  const end = s.stage.k === "auction" ? s.stage.deadline : ctx.now;
  const next = tick(s, { ...ctx, now: end });
  if (!next) throw new Error(`MonoFlop bloqué : ${s.stage.k}`);
  return next;
}

type JModule = typeof import("../../packages/shared/src/index.ts");
type JState = JourDePaie.JState;
type JView = Omit<JState, "decks" | "queue">;

/** Coup d'un robot de Jour de paie : acheter ce qui se revend, vendre dès que possible, rembourser. */
export function jourDePaieMove(s: JView, pid: string, rng: Rng, m: JModule = shared): JourDePaie.JourDePaieMove | null {
  const p = s.players.find((x) => x.id === pid);
  if (!p || s.ended || !m.JourDePaie.waitingFor(s as JState).includes(pid)) return null;
  const st = s.stage;
  if (st.k === "choice") {
    const cx = st.ctx;
    if (cx.c === "buy" && p.cash > cx.price + 200 && m.DEALS[cx.card]!.prix_revente > cx.price * 0.9) return { k: "choose", option: "acheter" };
    if (cx.c === "sell") return { k: "choose", option: st.options.find((o) => o.id !== "rien")!.id };
  } else if (st.k === "roll" && p.loan > 0 && p.cash > p.loan + 300) return { k: "repay", amount: p.loan };
  else if (st.k === "roll" || st.k === "done") {
    const bike = p.deals.findIndex((_, k) => m.JourDePaie.dealAction?.(s, p, k)?.startsWith("Revendre"));
    if (bike >= 0) return { k: "use", deal: bike };
  }
  return m.JourDePaie.autoMove(s as JState, pid, { rng, now: 0 });
}

export function jourDePaieStep(s: JState, ctx: Ctx, m: JModule = shared): { state: JState; events: JourDePaie.JEvent[] } {
  const pid = m.JourDePaie.waitingFor(s)[0]!;
  const move = jourDePaieMove(s, pid, ctx.rng, m);
  const r = move && m.JourDePaie.applyMove(s, pid, move, ctx);
  if (!r?.ok) throw new Error(`Jour de paie bloqué : ${s.stage.k}${r ? `, ${r.error}` : ""}`);
  return r;
}
