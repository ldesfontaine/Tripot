/*
 * Robots raisonnables, branchés directement sur les moteurs : équilibrage, mises en scène du
 * showcase et endurance. Chaque appel joue un pas et rend le nouvel état avec ses événements.
 */
import * as shared from "../../packages/shared/src/index.ts";
import { MonoFlop, TILES, levelCost, type JourDePaie } from "../../packages/shared/src/index.ts";

const { applyMove, autoPlay, buildRefusal, nextBid, ownedBy, player, tick } = MonoFlop;
type MState = MonoFlop.MState;
type Ctx = { rng: (n: number) => number; now: number };
type Step = { state: MState; events: MonoFlop.MEvent[] };

/** Un pas de MonoFlop : garder une réserve, acheter, enchérir, construire, puis finir le tour. */
export function monoflopStep(s: MState, ctx: Ctx): Step {
  const start = s.settings.startingCash;
  const reserve = start * 0.12;
  const attempt = (pid: string, m: MonoFlop.MonoFlopMove): Step | null => {
    const r = applyMove(s, pid, m, ctx);
    return r.ok ? r : null;
  };
  const p = s.players[s.turn]!;
  const st = s.stage;
  let done: Step | null = null;
  if (st.k === "auction") {
    const can = st.active.filter((id) => id !== st.bidder);
    const pid = can[ctx.rng(can.length)];
    const bid = nextBid(st);
    if (pid) done = bid <= TILES[st.tile]!.price! * 0.75 && player(s, pid)!.cash - bid > reserve ? attempt(pid, { k: "bid", amount: bid }) : attempt(pid, { k: "pass" });
    return done ?? tick(s, ctx) ?? tick(s, { ...ctx, now: st.deadline })!;
  }
  if (st.k === "buy") {
    const t = TILES[st.tile]!;
    const left = p.cash - t.price!;
    const level = t.kind === "land" && left - levelCost(t, 1) > start * 0.4 ? 1 : 0;
    if (left > reserve) done = attempt(p.id, { k: "buy", level });
  } else if (st.k === "bus") {
    const best = st.options.filter((i) => TILES[i]!.kind === "land" && s.tiles[i]!.level < 4 && !s.tiles[i]!.pledged).sort((x, y) => TILES[y]!.price! - TILES[x]!.price!)[0];
    if (best !== undefined) done = attempt(p.id, { k: "bus", tile: best });
  } else if (st.k === "done") {
    const site = ownedBy(s, p.id).find((i) => !buildRefusal(s, p.id, i) && p.cash - levelCost(TILES[i]!, s.tiles[i]!.level + 1) > reserve);
    if (site !== undefined) done = attempt(p.id, { k: "build", tile: site });
  }
  done ??= autoPlay(s, p.id, ctx);
  if (!done) throw new Error(`MonoFlop bloqué : ${st.k}`);
  return done;
}

/** Un pas de Jour de paie : acheter ce qui se revend mieux, vendre dès que possible, rembourser. */
type JModule = typeof import("../../packages/shared/src/index.ts");
type JState = JourDePaie.JState;

export function jourDePaieStep(s: JState, ctx: Ctx, m: JModule = shared): { state: JState; events: JourDePaie.JEvent[] } {
  const { applyMove, autoPlay, waitingFor, dealAction } = m.JourDePaie;
  const pid = waitingFor(s)[0]!;
  const p = s.players.find((x) => x.id === pid)!;
  const st = s.stage;
  const attempt = (move: JourDePaie.JourDePaieMove) => {
    const r = applyMove(s, pid, move, ctx);
    return r.ok ? r : null;
  };
  let done: ReturnType<typeof attempt> = null;
  if (st.k === "choice") {
    const cx = st.ctx;
    if (cx.c === "buy" && p.cash > cx.price + 200 && m.DEALS[cx.card]!.prix_revente > cx.price * 0.9) done = attempt({ k: "choose", option: "acheter" });
    if (cx.c === "sell") done = attempt({ k: "choose", option: st.options.find((o) => o.id !== "rien")!.id });
  } else if (st.k === "roll" && p.loan > 0 && p.cash > p.loan + 300) done = attempt({ k: "repay", amount: p.loan });
  else if (st.k === "roll" || st.k === "done") {
    const bike = p.deals.findIndex((_, k) => dealAction?.(s, p, k)?.startsWith("Revendre"));
    if (bike >= 0) done = attempt({ k: "use", deal: bike });
  }
  done ??= autoPlay(s, pid, ctx);
  if (!done) throw new Error(`Jour de paie bloqué : ${st.k}`);
  return done;
}
