/*
 * Mesure l'équilibrage de MonoFlop : quatre robots raisonnables (ils gardent une réserve, achètent,
 * enchérissent, construisent) jouent des parties complètes avec le vrai moteur, sans échange.
 * Usage : pnpm balance [parties] [court|long]
 */
import {
  MonoFlop,
  MonoFlopSettingsSchema,
  TILES,
  levelCost,
  type MonoFlopMove,
  type MonoFlopSettings,
} from "../packages/shared/src/index.ts";
import { seeded } from "../packages/shared/src/games/test-utils.ts";

const { applyMove, autoPlay, buildRefusal, createGame, nextBid, ownedBy, player, tick } = MonoFlop;
type MState = ReturnType<typeof createGame>;

const GAMES = Number(process.argv[2] ?? 200);
const IDS = ["a", "b", "c", "d"];

export interface Stats {
  rounds: number;
  bankrupt: number;
  rents: number;
  fines: number;
  cards: number;
  builds: number;
  earlyBuilds: number;
  /** Argent liquide médian en fin de partie, en proportion de l'argent de départ. */
  cash: number;
  minCash: number;
  maxRent: number;
}

function playGame(seed: number, overrides: Partial<MonoFlopSettings>, horizon: number): Stats {
  const rng = seeded(seed);
  const settings = MonoFlopSettingsSchema.parse(overrides);
  let now = 0;
  const ctx = () => ({ rng, now });
  let s: MState = createGame(IDS.map((id, color) => ({ id, name: id, color })), settings, ctx());
  const reserve = settings.startingCash * 0.12;
  const st: Stats = { rounds: 0, bankrupt: 0, rents: 0, fines: 0, cards: 0, builds: 0, earlyBuilds: 0, cash: 0, minCash: 1, maxRent: 0 };
  const act = (pid: string, m: MonoFlopMove): boolean => {
    const r = applyMove(s, pid, m, ctx());
    if (!r.ok) return false;
    take(r.state, r.events);
    return true;
  };
  const take = (next: MState, events: MState["log"]) => {
    s = { ...next, log: [] }; // le journal ne sert pas ici, et le cloner coûte cher
    for (const e of events) {
      if (e.e === "build") {
        st.builds++;
        if (s.round <= horizon / 3) st.earlyBuilds++;
      }
      if (e.e === "pay" && e.from && e.to && /loyer|coutume ·/.test(e.why)) {
        st.rents += e.amount;
        st.maxRent = Math.max(st.maxRent, e.amount);
      } else if (e.e === "pay" && e.from && e.pot) st.fines += e.amount;
      if (e.e === "card") st.cards++;
      if (e.e === "bankrupt") st.bankrupt++;
    }
  };
  for (let step = 0; step < 60_000 && !s.ended && s.round <= horizon; step++) {
    now += 1000;
    const p = s.players[s.turn]!;
    const stage = s.stage;
    if (stage.k === "auction") {
      const can = stage.active.filter((id) => id !== stage.bidder);
      const pid = can[rng(can.length)];
      const max = TILES[stage.tile]!.price! * 0.75;
      if (pid && nextBid(stage) <= max && player(s, pid)!.cash - nextBid(stage) > reserve) act(pid, { k: "bid", amount: nextBid(stage) });
      else if (pid) act(pid, { k: "pass" });
      const t = tick(s, ctx());
      if (t) take(t.state, t.events);
      continue;
    }
    if (stage.k === "buy") {
      const t = TILES[stage.tile]!;
      const left = p.cash - t.price!;
      const level = t.kind === "land" && left - levelCost(t, 1) > settings.startingCash * 0.4 ? 1 : 0;
      if (left > reserve && act(p.id, { k: "buy", level })) continue;
    }
    if (stage.k === "bus") {
      const best = stage.options.filter((i) => TILES[i]!.kind === "land" && s.tiles[i]!.level < 4 && !s.tiles[i]!.pledged).sort((x, y) => TILES[y]!.price! - TILES[x]!.price!)[0];
      if (best !== undefined && act(p.id, { k: "bus", tile: best })) continue;
    }
    if (stage.k === "done") {
      const site = ownedBy(s, p.id).find((i) => !buildRefusal(s, p.id, i) && p.cash - levelCost(TILES[i]!, s.tiles[i]!.level + 1) > reserve);
      if (site !== undefined && act(p.id, { k: "build", tile: site })) continue;
    }
    const a = autoPlay(s, p.id, ctx());
    if (!a) throw new Error(`bloqué : ${stage.k}`);
    take(a.state, a.events);
    const q = player(s, p.id)!;
    if (!q.bankrupt) st.minCash = Math.min(st.minCash, q.cash / settings.startingCash);
  }
  st.rounds = s.round;
  const cash = s.players.filter((p) => !p.bankrupt).map((p) => p.cash / settings.startingCash).sort((x, y) => x - y);
  st.cash = cash[Math.floor(cash.length / 2)] ?? 0;
  return st;
}

function report(title: string, horizon: number, overrides: Partial<MonoFlopSettings> = {}): void {
  const all = Array.from({ length: GAMES }, (_, k) => playGame(k + 1, overrides, horizon));
  const med = (f: (s: Stats) => number) => all.map(f).sort((a, b) => a - b)[Math.floor(all.length / 2)]!;
  console.log(
    `${title} (${GAMES} parties)\n` +
      `  tours joués ${med((s) => s.rounds)} · faillites ${med((s) => s.bankrupt)}\n` +
      `  loyers ${med((s) => s.rents)} · taxes et amendes ${med((s) => s.fines)} · ratio ${(med((s) => s.rents) / Math.max(1, med((s) => s.fines))).toFixed(1)} · plus gros loyer ${med((s) => s.maxRent)}\n` +
      `  constructions ${med((s) => s.builds)}, dont ${med((s) => s.earlyBuilds)} dans le premier tiers · cartes ${med((s) => s.cards)}\n` +
      `  argent liquide final médian : ${Math.round(med((s) => s.cash) * 100)} % du départ`,
  );
}

const only = process.argv[3];
if (only !== "long") report("25 tours, réglages par défaut", 25);
if (only !== "court") report("Sans limite de tours", 400);
