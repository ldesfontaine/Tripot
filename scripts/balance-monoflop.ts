/*
 * Mesure l'équilibrage de MonoFlop avec le vrai moteur : des robots aux tempéraments différents
 * (de tête brûlée à prudent) achètent bâti, enchérissent, construisent et s'échangent les terrains
 * qui complètent une région. Sans échange ni prise de risque, on sous-estime les gros loyers.
 * Usage : pnpm balance [parties] [joueurs, 4 5 6 par défaut] [tours]
 */
import { MonoFlop, MonoFlopSettingsSchema, REGIONS, TILES, buildRefusal, builtValue, levelCost, netWorth, nextBid, ownedBy, redeemOf, regionTiles, type MonoFlopMove, type MState } from "../packages/shared/src/index.ts";
import { seeded } from "../packages/shared/src/games/test-utils.ts";

const { applyMove, createGame, player, tick } = MonoFlop;
const GAMES = Number(process.argv[2] ?? 200);
const TABLES = process.argv[3] ? [Number(process.argv[3])] : [4, 5, 6];
const ROUNDS = Number(process.argv[4] ?? 30);
/** Réserve gardée par chaque tempérament, en part de l'argent de départ. */
const RESERVES = [0.02, 0.05, 0.1, 0.2, 0.05, 0.1];

interface Rent { from: string; to: string; amount: number; share: number }

/** Le coup d'un robot qui garde `reserve` de côté. */
function decide(s: MState, pid: string, reserve: number): MonoFlopMove {
  const p = player(s, pid)!;
  const st = s.stage;
  const mine = ownedBy(s, pid);
  switch (st.k) {
    case "buy": {
      const t = TILES[st.tile]!;
      const left = p.cash - t.price!;
      if (left <= reserve) return { k: "decline" };
      const level = t.kind === "land" ? [2, 1].find((k) => left - builtValue(t, k) > reserve * 2) : 0;
      return { k: "buy", level: level ?? 0 };
    }
    case "bus": {
      const best = st.options.filter((i) => i !== p.pos && TILES[i]!.kind === "land" && s.tiles[i]!.level < 4 && !s.tiles[i]!.pledged).sort((a, b) => TILES[b]!.price! - TILES[a]!.price!)[0];
      return best === undefined ? { k: "stay" } : { k: "bus", tile: best };
    }
    case "debt":
      return MonoFlop.coverPlan(s)!.missing ? { k: "bankrupt" } : { k: "cover" };
    case "done": {
      const site = mine.filter((i) => !buildRefusal(s, pid, i) && p.cash - levelCost(TILES[i]!, s.tiles[i]!.level + 1) > reserve).sort((a, b) => s.tiles[b]!.level - s.tiles[a]!.level || TILES[b]!.price! - TILES[a]!.price!)[0];
      if (site !== undefined) return { k: "build", tile: site };
      const back = mine.find((i) => s.tiles[i]!.pledged && p.cash - redeemOf(i) > reserve * 2);
      return back === undefined ? { k: "end" } : { k: "redeem", tile: back };
    }
    default:
      return { k: "roll" };
  }
}

/** Il manque un terrain à sa région : contre un bien qui complète celle de l'autre, sinon 1,7 fois le prix. */
function deal(s: MState, pid: string): Extract<MonoFlopMove, { k: "propose" }> | null {
  for (let r = 0; r < REGIONS.length; r++) {
    const missing = regionTiles(r).filter((i) => s.tiles[i]!.owner !== pid);
    const o = s.tiles[missing[0] ?? -1];
    if (missing.length !== 1 || !o?.owner || o.level) continue;
    const swap = ownedBy(s, pid).find((i) => {
      const region = TILES[i]!.region;
      return region !== undefined && region !== r && !s.tiles[i]!.level && regionTiles(region).every((j) => j === i || s.tiles[j]!.owner === o.owner);
    });
    const cash = swap === undefined ? Math.round(TILES[missing[0]!]!.price! * 1.7) : 0;
    if (player(s, pid)!.cash < cash) continue;
    return { k: "propose", to: o.owner, give: { cash, tiles: swap === undefined ? [] : [swap], exits: 0 }, get: { cash: 0, tiles: [missing[0]!], exits: 0 } };
  }
  return null;
}

function playGame(seed: number, seats: number) {
  const rng = seeded(seed);
  let now = 0;
  const settings = MonoFlopSettingsSchema.parse({ maxRounds: ROUNDS });
  const ids = [..."abcdef"].slice(0, seats);
  let s = createGame(ids.map((id, color) => ({ id, name: id, color })), settings, { rng, now });
  const reserve = new Map(ids.map((id, k) => [id, RESERVES[(k + seed) % RESERVES.length]! * settings.startingCash]));
  const rents: Rent[] = [];
  const out = { bankrupt: 0, builds: 0, trades: 0 };
  const take = (r: { state: MState; events: MState["log"] }) => {
    for (const e of r.events) {
      if (e.e === "pay" && e.from && e.to && e.why.startsWith("loyer,")) rents.push({ from: e.from, to: e.to, amount: e.amount, share: e.amount / Math.max(1, netWorth(s, player(s, e.from)!)) });
      if (e.e === "bankrupt") out.bankrupt++;
      if (e.e === "build") out.builds++;
      if (e.e === "trade" && e.how === "accepted") out.trades++;
    }
    s = { ...r.state, log: [] }; // le journal ne sert pas ici, et le cloner coûte cher
  };
  const act = (pid: string, m: MonoFlopMove) => {
    const r = applyMove(s, pid, m, { rng, now });
    if (!r.ok) throw new Error(`${m.k} : ${r.error}`);
    take(r);
  };
  let asked = "";
  while (!s.ended) {
    now += 1000;
    const st = s.stage;
    if (st.k === "auction") {
      const rivals = st.active.filter((id) => id !== st.bidder);
      const pid = rivals[rng(Math.max(1, rivals.length))];
      if (!pid) {
        now = st.deadline;
        take(tick(s, { rng, now })!);
        continue;
      }
      const bid = nextBid(st);
      act(pid, bid <= TILES[st.tile]!.price! * 0.85 && player(s, pid)!.cash - bid > reserve.get(pid)! ? { k: "bid", amount: bid } : { k: "pass" });
      continue;
    }
    const pid = s.players[s.turn]!.id;
    const key = `${s.round}.${s.turn}`;
    if (st.k === "roll" && asked !== key) {
      asked = key;
      const offer = rng(100) < 40 ? deal(s, pid) : null;
      if (offer) {
        act(pid, offer);
        act(offer.to, { k: "accept", trade: s.trades.at(-1)!.id });
      }
    }
    act(pid, decide(s, pid, reserve.get(pid)!));
  }
  const worth = (undo?: Rent) =>
    s.players
      .map((p) => ({ id: p.id, w: (p.bankrupt ? 0 : netWorth(s, p)) + (undo?.from === p.id ? undo.amount : 0) - (undo?.to === p.id ? undo.amount : 0) }))
      .sort((a, b) => b.w - a.w);
  const top = rents.reduce<Rent | undefined>((a, r) => (!a || r.amount > a.amount ? r : a), undefined);
  const final = worth();
  return {
    ...out,
    max: top?.amount ?? 0,
    share: top?.share ?? 0,
    big: rents.filter((r) => r.amount >= settings.startingCash / 4).length,
    // Le vainqueur serait-il un autre si ce loyer n'avait pas été payé ?
    decisive: worth(top)[0]!.id !== final[0]!.id,
    gap: final[0]!.w / Math.max(1, final[1]!.w),
  };
}

for (const seats of TABLES) {
  const all = Array.from({ length: GAMES }, (_, k) => playGame(k + 1, seats));
  type G = (typeof all)[number];
  const q = (f: (g: G) => number, x: number) => all.map(f).sort((a, b) => a - b)[Math.floor((all.length - 1) * x)]!;
  const mean = (f: (g: G) => number) => (all.reduce((a, g) => a + f(g), 0) / all.length).toFixed(1).replace(".", ",");
  const pc = (x: number) => `${Math.round(x * 100)} %`;
  console.log(
    `${seats} joueurs, ${ROUNDS} tours (${GAMES} parties)\n` +
      `  plus gros loyer : ${Math.round(q((g) => g.max, 0.5))} F en médiane, ${Math.round(q((g) => g.max, 0.9))} au 9e décile, soit ${pc(q((g) => g.share, 0.5))} et ${pc(q((g) => g.share, 0.9))} du patrimoine de qui paie\n` +
      `  gros loyers (un quart du départ ou plus) ${mean((g) => g.big)} · faillites ${mean((g) => g.bankrupt)} · un seul loyer change le vainqueur : ${pc(all.filter((g) => g.decisive).length / GAMES)}\n` +
      `  premier sur deuxième ×${q((g) => g.gap, 0.5).toFixed(2).replace(".", ",")} · niveaux bâtis ${mean((g) => g.builds)} · échanges ${mean((g) => g.trades)}`,
  );
}
