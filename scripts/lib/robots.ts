/*
 * Robots raisonnables, branchés directement sur les moteurs : équilibrage, mises en scène du
 * showcase et endurance. Chaque appel joue un pas et rend le nouvel état avec ses événements.
 */
import * as shared from "../../packages/shared/src/index.ts";
import { MonoFlop, REGIONS, TILES, levelCost, regionTiles, type JourDePaie } from "../../packages/shared/src/index.ts";

const { applyMove, buildRefusal, coverPlan, nextBid, ownedBy, player, regionBuilt, tick, waitingFor } = MonoFlop;
type MState = MonoFlop.MState;
type Ctx = { rng: (n: number) => number; now: number };
type Step = { state: MState; events: MonoFlop.MEvent[] };

type MView = Omit<MState, "decks">;
type Rng = (n: number) => number;

type Proposal = Extract<MonoFlop.MonoFlopMove, { k: "propose" }>;

/**
 * Échange qui réunit une région : ce qu'il y manque est à un seul joueur. En retour, un terrain qui réunit une
 * des siennes ; à défaut, 1,7 fois le prix. Sans échange, presque personne ne construirait.
 */
export function monoflopDeal(s: Pick<MState, "tiles" | "players">, pid: string, reserve = 0): Proposal | null {
  const me = player(s, pid)!;
  for (let r = REGIONS.length - 1; r >= 0; r--) {
    const missing = regionTiles(r).filter((i) => s.tiles[i]!.owner !== pid);
    const owner = s.tiles[missing[0] ?? -1]?.owner;
    if (!owner || missing.length > 2 || missing.length === regionTiles(r).length) continue;
    if (missing.some((i) => s.tiles[i]!.owner !== owner || regionBuilt(s, i))) continue;
    const swap = ownedBy(s, pid).find((i) => {
      const { region } = TILES[i]!;
      return region !== undefined && region !== r && !regionBuilt(s, i) && regionTiles(region).every((j) => j === i || s.tiles[j]!.owner === owner);
    });
    const cash = swap === undefined ? Math.round(missing.reduce((a, i) => a + TILES[i]!.price!, 0) * 1.7) : 0;
    if (me.cash - cash < reserve) continue;
    return { k: "propose", to: owner, give: { cash, tiles: swap === undefined ? [] : [swap], exits: 0 }, get: { cash: 0, tiles: missing, exits: 0 } };
  }
  return null;
}

/** Une offre se prend si elle rapporte moitié plus qu'elle ne coûte, ou si elle réunit une région. */
function fair(s: Pick<MState, "tiles">, t: MonoFlop.Trade): boolean {
  const worth = (o: MonoFlop.Offer) => o.cash + o.tiles.reduce((a, i) => a + TILES[i]!.price!, 0);
  const joins = t.give.tiles.some((i) => TILES[i]!.region !== undefined && regionTiles(TILES[i]!.region!).every((j) => t.give.tiles.includes(j) || s.tiles[j]!.owner === t.to));
  return joins || worth(t.give) >= worth(t.get) * 1.5;
}

/** Mise d'un robot : un vingtième du prix à la fois, tant que le bien en vaut la peine. null : il se retire. */
export function monoflopBid(s: Pick<MState, "tiles" | "players">, st: MonoFlop.Auction, pid: string, share: number, reserve: number): number | null {
  const t = TILES[st.tile]!;
  const site = st.sites?.[pid];
  const worth = site === undefined ? t.price! * share : levelCost(TILES[site]!, s.tiles[site]!.level + 1) * 1.5;
  const amount = Math.max(nextBid(st), Math.min(worth, st.bid + Math.round(t.price! / 200) * 10));
  return amount <= worth && player(s, pid)!.cash - amount > reserve ? Math.floor(amount) : null;
}

/**
 * Coup d'un robot de MonoFlop, d'après la vue publique : garder une réserve, acheter, enchérir,
 * construire, puis finir le tour. null : rien à faire pour ce joueur maintenant.
 */
export function monoflopMove(s: MView, pid: string): MonoFlop.MonoFlopMove | null {
  const start = s.settings.startingCash;
  const reserve = start * 0.12;
  const p = player(s, pid);
  const st = s.stage;
  if (!p || p.bankrupt || s.ended) return null;
  const offer = st.k === "auction" ? undefined : s.trades.find((t) => t.to === pid && !MonoFlop.tradeRefusal(s, t));
  if (offer) return { k: fair(s, offer) ? "accept" : "reject", trade: offer.id };
  if (st.k === "auction") {
    if (!st.active.includes(pid) || st.bidder === pid) return null;
    const amount = monoflopBid(s, st, pid, 0.75, reserve);
    return amount === null ? { k: "pass" } : { k: "bid", amount };
  }
  if (!waitingFor(s as MState).includes(pid)) return null;
  const mine = ownedBy(s, pid);
  switch (st.k) {
    case "roll": {
      // Une offre par tour, et seulement si la précédente est réglée.
      const since = s.log.findLastIndex((e) => e.e === "turn");
      const asked = s.trades.some((t) => t.from === pid) || s.log.slice(since).some((e) => e.e === "offer" && e.trade.from === pid);
      return (asked ? null : monoflopDeal(s, pid, reserve)) ?? { k: "roll" };
    }
    case "buy":
      return { k: p.cash - TILES[st.tile]!.price! > reserve ? "buy" : "decline" };
    case "done": {
      const site = mine.find((i) => !buildRefusal(s, pid, i) && p.cash - levelCost(TILES[i]!, s.tiles[i]!.level + 1) > reserve);
      return site !== undefined ? { k: "build", tile: site } : { k: "end" };
    }
    case "debt":
      if (st.p !== pid) return null;
      return coverPlan(s)!.missing ? { k: "bankrupt" } : { k: "cover" };
    default:
      return null;
  }
}

/** Un pas complet, moteur compris : celui qui a la main joue, ou l'enchère arrive à son terme. */
export function monoflopStep(s: MState, ctx: Ctx): Step {
  const ids = s.stage.k === "auction" ? s.stage.active.filter((id) => s.stage.k === "auction" && id !== s.stage.bidder) : waitingFor(s);
  const asked = s.stage.k === "auction" ? undefined : s.trades.find((t) => !MonoFlop.tradeRefusal(s, t))?.to;
  const pid = asked ?? ids[ctx.rng(Math.max(1, ids.length))];
  const move = pid && monoflopMove(s, pid);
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
