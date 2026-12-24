/*
 * Mesure l'équilibrage de MonoFlop avec le vrai moteur : des robots aux tempéraments différents
 * (de tête brûlée à prudent) achètent, enchérissent, s'échangent les terrains qui réunissent une région,
 * puis la bâtissent. Dit aussi quand sortent les premières maisons : une partie qui finit avant est ratée.
 * Usage : pnpm balance [parties] [joueurs, 2 à 6 par défaut, ou « tous »] [tours, 0 : sans limite] [banque : boite (défaut), illimitee, ou un montant]
 */
import { MonoFlop, MonoFlopSettingsSchema, TILES, buildRefusal, levelCost, netWorth, ownedBy, redeemOf, type MonoFlopMove, type MState } from "../packages/shared/src/index.ts";
import { monoflopBid, monoflopDeal } from "./lib/robots.ts";
import { seeded } from "../packages/shared/src/games/test-utils.ts";

const { applyMove, createGame, player, tick } = MonoFlop;
const GAMES = Number(process.argv[2] ?? 200);
const TABLES = Number(process.argv[3]) ? [Number(process.argv[3])] : [2, 3, 4, 5, 6];
const ROUNDS = Number(process.argv[4] ?? MonoFlopSettingsSchema.parse({}).maxRounds);
/** Sans limite de tours, une partie qui dépasse ce tour de table est comptée comme sans fin. */
const CAP = 1000;
const ARG = process.argv[5] ?? "boite";
const BANK = ARG === "boite" ? { bankMode: "box" } : ARG === "illimitee" ? { bankMode: "unlimited" } : { bankMode: "custom", bankCash: Number(ARG) };
/** Durée d'un tour de joueur entre amis : dés, trajet, achat, paiement, le temps de se moquer. Une hypothèse, pas une mesure. */
const SECONDS = 25;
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
      return { k: p.cash - TILES[st.tile]!.price! > reserve ? "buy" : "decline" };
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

function playGame(seed: number, seats: number) {
  const rng = seeded(seed);
  let now = 0;
  const settings = MonoFlopSettingsSchema.parse({ maxRounds: ROUNDS, ...BANK });
  const ids = [..."abcdef"].slice(0, seats);
  let s = createGame(ids.map((id, color) => ({ id, name: id, color })), settings, { rng, now });
  const reserve = new Map(ids.map((id, k) => [id, RESERVES[(k + seed) % RESERVES.length]! * settings.startingCash]));
  const rents: Rent[] = [];
  /** Arrêts sur un bien libre, ceux que le joueur ne pouvait pas payer, et le premier tour où cela arrive. */
  const out = { chances: 0, broke: 0, firstBroke: 0, soldOut: 0, emptied: false, dry: 0, bankrupt: 0, builds: 0, trades: 0, first: 0, turns: 0, lots: 0, camps: 0, ruin: 0 };
  /** Plus longue suite de pas sans changer de joueur : une partie qui piétine se voit là. */
  let steps = 0;
  const take = (r: { state: MState; events: MState["log"] }) => {
    for (const e of r.events) {
      if (e.e === "pay" && e.from && e.to && e.why.startsWith("loyer,")) rents.push({ from: e.from, to: e.to, amount: e.amount, share: e.amount / Math.max(1, netWorth(s, player(s, e.from)!)) });
      if (e.e === "bankrupt") {
        out.bankrupt++;
        out.ruin ||= s.round;
      }
      if (e.e === "build") {
        out.builds++;
        out.first ||= s.round;
      }
      if (e.e === "turn") {
        out.turns++;
        steps = 0;
      }
      if (e.e === "camp") out.camps++;
      if (e.e === "dry") out.dry++;
      if (e.e === "trade" && e.how === "accepted") out.trades++;
    }
    s = { ...r.state, log: [] }; // le journal ne sert pas ici, et le cloner coûte cher
    out.emptied ||= s.bank === 0;
    out.soldOut ||= s.tiles.every((o, i) => TILES[i]!.price === undefined || o.owner) ? s.round : 0;
    if (r.events.some((e) => e.e === "move") && s.stage.k === "buy") {
      out.chances++;
      if (player(s, MonoFlop.current(s).id)!.cash < TILES[s.stage.tile]!.price!) {
        out.broke++;
        out.firstBroke ||= s.round;
      }
    }
  };
  const act = (pid: string, m: MonoFlopMove) => {
    const r = applyMove(s, pid, m, { rng, now });
    if (!r.ok) throw new Error(`${m.k} : ${r.error}`);
    take(r);
  };
  let asked = "";
  let half: string | null = null;
  while (!s.ended && s.round <= CAP) {
    if (++steps > 2000) throw new Error(`partie ${seed} à ${seats} : bloquée, ${s.stage.k} au tour ${s.round}`);
    now += 1000;
    if (ROUNDS && half === null && s.round * 2 > ROUNDS) half = [...s.players].filter((p) => !p.bankrupt).sort((a, b) => netWorth(s, b) - netWorth(s, a))[0]!.id;
    const st = s.stage;
    if (st.k === "auction") {
      const rivals = st.active.filter((id) => id !== st.bidder);
      const pid = rivals[rng(Math.max(1, rivals.length))];
      if (!pid) {
        now = st.deadline;
        take(tick(s, { rng, now })!);
        continue;
      }
      const amount = monoflopBid(s, st, pid, 0.85, reserve.get(pid)!);
      if (st.lot !== "land") out.lots++;
      act(pid, amount === null ? { k: "pass" } : { k: "bid", amount });
      continue;
    }
    const pid = MonoFlop.waitingFor(s)[0]!;
    const key = `${s.round}.${s.turn}`;
    if (st.k === "roll" && asked !== key) {
      asked = key;
      const offer = rng(100) < 40 ? monoflopDeal(s, pid, reserve.get(pid)!) : null;
      if (offer) {
        act(pid, offer);
        const t = s.trades.at(-1)!;
        act(offer.to, { k: MonoFlop.tradeRefusal(s, t) ? "reject" : "accept", trade: t.id });
      }
    }
    act(pid, decide(s, pid, reserve.get(pid)!));
  }
  // Celui qui mène à mi-partie gagne-t-il toujours ?
  const worth = (undo?: Rent) =>
    s.players
      .map((p) => ({ id: p.id, w: (p.bankrupt ? 0 : netWorth(s, p)) + (undo?.from === p.id ? undo.amount : 0) - (undo?.to === p.id ? undo.amount : 0) }))
      .sort((a, b) => b.w - a.w);
  const top = rents.reduce<Rent | undefined>((a, r) => (!a || r.amount > a.amount ? r : a), undefined);
  const final = worth();
  return {
    ...out,
    rounds: s.round,
    max: top?.amount ?? 0,
    share: top?.share ?? 0,
    big: rents.filter((r) => r.amount >= settings.startingCash / 4).length,
    // Le vainqueur serait-il un autre si ce loyer n'avait pas été payé ?
    decisive: worth(top)[0]!.id !== final[0]!.id,
    gap: final[0]!.w / Math.max(1, final[1]!.w),
    held: half === null || half === final[0]!.id,
    last: s.ended?.reason === "last",
    ended: !!s.ended,
  };
}

for (const seats of TABLES) {
  const all = Array.from({ length: GAMES }, (_, k) => playGame(k + 1, seats));
  type G = (typeof all)[number];
  const q = (f: (g: G) => number, x: number) => all.map(f).sort((a, b) => a - b)[Math.floor((all.length - 1) * x)]!;
  const mean = (f: (g: G) => number) => (all.reduce((a, g) => a + f(g), 0) / all.length).toFixed(1).replace(".", ",");
  const pc = (x: number) => `${Math.round(x * 100)} %`;
  const none = all.filter((g) => !g.first).length;
  console.log(
    `${seats} joueurs, ${ROUNDS ? `${ROUNDS} tours` : "sans limite"}${ARG === "boite" ? ", banque comme la boîte" : ARG === "illimitee" ? ", banque illimitée" : `, caisse de ${ARG} F`} (${GAMES} parties)\n` +
      (ROUNDS ? "" : `  finies ${pc(all.filter((g) => g.ended).length / GAMES)} (non finies au tour ${CAP} : ${all.filter((g) => !g.ended).length}) · tours de table : ${q((g) => g.rounds, 0.5)} en médiane, ${q((g) => g.rounds, 0.9)} au 9e décile, ${q((g) => g.rounds, 1)} au plus · à ${SECONDS} s le tour : ${Math.round((q((g) => g.turns, 0.5) * SECONDS) / 60)} min en médiane, ${Math.round((q((g) => g.turns, 0.9) * SECONDS) / 60)} au 9e décile\n`) +
      (ARG === "illimitee" ? "" : `  caisse vidée au moins une fois : ${all.filter((g) => g.emptied).length} parties · au moins un paiement réduit : ${all.filter((g) => g.dry).length} parties · paiements réduits en moyenne : ${mean((g) => g.dry)}\n`) +
      `  arrêts sur un bien libre qu'on ne peut pas payer : ${pc(all.reduce((a, g) => a + g.broke, 0) / Math.max(1, all.reduce((a, g) => a + g.chances, 0)))} · le premier au tour ${q((g) => g.firstBroke || 9999, 0.5)} en médiane (9999 : jamais) · parties où cela n'arrive jamais : ${all.filter((g) => !g.firstBroke).length} · tout est vendu au tour ${q((g) => g.soldOut || 9999, 0.5)} en médiane\n` +
      `  plus gros loyer : ${Math.round(q((g) => g.max, 0.5))} F en médiane, ${Math.round(q((g) => g.max, 0.9))} au 9e décile, soit ${pc(q((g) => g.share, 0.5))} et ${pc(q((g) => g.share, 0.9))} du patrimoine de qui paie\n` +
      `  gros loyers (un quart du départ ou plus) ${mean((g) => g.big)} · faillites ${mean((g) => g.bankrupt)} (la première au tour ${q((g) => g.ruin || 99, 0.5)} en médiane, 99 : aucune) · parties finies au dernier debout ${pc(all.filter((g) => g.last).length / GAMES)} · Camp Est ${mean((g) => g.camps)} · un seul loyer change le vainqueur : ${pc(all.filter((g) => g.decisive).length / GAMES)}\n` +
      `  premier sur deuxième ×${q((g) => g.gap, 0.5).toFixed(2).replace(".", ",")} · le premier à mi-partie gagne ${pc(all.filter((g) => g.held).length / GAMES)} · niveaux bâtis ${mean((g) => g.builds)} · échanges ${mean((g) => g.trades)}\n` +
      `  première maison : tour ${q((g) => g.first || 99, 0.5)} en médiane, ${q((g) => g.first || 99, 0.9)} au 9e décile (99 : jamais) · parties sans maison ${pc(none / GAMES)} · tours joués après elle ${q((g) => (g.first ? g.rounds - g.first : 0), 0.5)}\n` +
      `  durée : ${q((g) => g.rounds, 0.5)} tours de table, ${q((g) => g.turns, 0.5)} tours de joueur, soit environ ${Math.round((q((g) => g.turns, 0.5) * SECONDS) / 60)} min à ${SECONDS} s le tour`,
  );
}
