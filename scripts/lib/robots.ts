/*
 * Robots raisonnables, branchés directement sur les moteurs : équilibrage, mises en scène du
 * showcase et endurance. Chaque appel joue un pas et rend le nouvel état avec ses événements.
 */
import * as shared from "../../packages/shared/src/index.ts";
import { MonoFlop, REGIONS, TILES, levelCost, regionTiles, type JourDePaie } from "../../packages/shared/src/index.ts";

const { applyMove, buildRefusal, coverPlan, nextBid, ownedBy, player, regionBuilt, tick } = MonoFlop;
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
    const bid = nextBid(st);
    return bid <= TILES[st.tile]!.price! * 0.75 && p.cash - bid > reserve ? { k: "bid", amount: bid } : { k: "pass" };
  }
  if (s.players[s.turn] !== p) return null;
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
    case "bus": {
      const best = st.options.filter((i) => TILES[i]!.kind === "land" && s.tiles[i]!.level < 4 && !s.tiles[i]!.pledged).sort((x, y) => TILES[y]!.price! - TILES[x]!.price!)[0];
      return best !== undefined ? { k: "bus", tile: best } : { k: "stay" };
    }
    case "done": {
      const site = mine.find((i) => !buildRefusal(s, pid, i) && p.cash - levelCost(TILES[i]!, s.tiles[i]!.level + 1) > reserve);
      return site !== undefined ? { k: "build", tile: site } : { k: "end" };
    }
    case "debt":
      return coverPlan(s)!.missing ? { k: "bankrupt" } : { k: "cover" };
    default:
      return null;
  }
}

/** Un pas complet, moteur compris : celui qui a la main joue, ou l'enchère arrive à son terme. */
export function monoflopStep(s: MState, ctx: Ctx): Step {
  const ids = s.stage.k === "auction" ? s.stage.active.filter((id) => s.stage.k === "auction" && id !== s.stage.bidder) : [s.players[s.turn]!.id];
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
type JView = Omit<JState, "decks" | "queue" | "used" | "fresh">;

/** Coup d'un robot de Jour de paie : un joueur raisonnable, qui garde de quoi payer ses factures et place le reste. */
export function jourDePaieMove(s: JView, pid: string, rng: Rng, m: JModule = shared): JourDePaie.JourDePaieMove | null {
  const J = m.JourDePaie;
  const p = s.players.find((x) => x.id === pid);
  if (!p || s.ended || !J.waitingFor(s).includes(pid)) return null;
  const st = s.stage;
  const [house, last] = [s.settings.houseRules, p.month >= s.settings.months];
  const bills = J.billsOf(p);
  // Le pari vaut le coup : une chance sur trois de toucher dix fois la mise.
  if (J.handsOn(s, pid) && !J.gambleRefusal(s, p) && p.cash >= 100) return { k: "gamble", amount: Math.min(J.MAX_STAKE - 10, p.cash) };
  if (st.k === "choice" && st.ctx.c === "buy") {
    const { card, price } = st.ctx;
    const deal = m.DEALS[card]!;
    const canSell = !last || J.nextSaleDay(p.pos, house) !== null;
    if (canSell && deal.prix_revente - price >= 300) {
      if (p.cash >= price) return { k: "choose", option: "acheter" };
      const short = price - p.cash;
      if (p.savings >= short + J.WITHDRAW_FEE && deal.prix_revente - price > 700) return { k: "withdraw", amount: short + J.WITHDRAW_FEE };
      if (!last && p.loans.length < 2 && short <= J.LOAN && deal.prix_revente - price > 900 && !J.loanRefusal(s, p)) return { k: "borrow" };
    }
  } else if (st.k === "choice" && st.ctx.c === "cover") return { k: "choose", option: last ? "refuser" : "prendre" };
  else if (st.k === "auction") {
    const bid = J.nextBid(st);
    if ((!last || J.nextSaleDay(p.pos, house) !== null) && bid <= J.fairValue(st.item, st.card) * 0.6 && p.cash - bid >= bills) return { k: "bid", amount: bid };
  } else if (st.k === "payday" || st.k === "roll") {
    // De quoi payer ses factures et saisir une affaire ; le reste travaille sur le livret.
    const spare = Math.floor((p.cash - bills - 2500) / 100) * 100;
    if (st.k === "payday" && p.loans.length && p.cash - J.LOAN >= 600) return { k: "repay", loans: 1 };
    if (spare >= 500 && p.loans.length === 0 && (st.k === "payday" || p.pos < J.LAST_SAVING_DAY) && !J.saveRefusal(s, p)) return { k: "save", amount: spare };
    if (st.k === "payday") return { k: "end" };
  }
  return J.autoMove(s, pid, { rng, now: 0 });
}

export function jourDePaieStep(s: JState, ctx: Ctx, m: JModule = shared): { state: JState; events: JourDePaie.JEvent[] } {
  const pid = m.JourDePaie.waitingFor(s)[0]!;
  const move = jourDePaieMove(s, pid, ctx.rng, m);
  const r = move && m.JourDePaie.applyMove(s, pid, move, ctx);
  if (!r?.ok) throw new Error(`Jour de paie bloqué : ${s.stage.k}${r ? `, ${r.error}` : ""}`);
  return r;
}
