/*
 * Mesure l'équilibrage de MonoFlop : quatre robots raisonnables (ils gardent une réserve, achètent,
 * enchérissent, construisent) jouent des parties complètes avec le vrai moteur, sans échange.
 * Usage : pnpm balance [parties] [court|long]
 */
import { MonoFlop, MonoFlopSettingsSchema, type MonoFlopSettings } from "../packages/shared/src/index.ts";
import { seeded } from "../packages/shared/src/games/test-utils.ts";

import { monoflopStep } from "./lib/robots.ts";

const { createGame, player } = MonoFlop;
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
  const st: Stats = { rounds: 0, bankrupt: 0, rents: 0, fines: 0, cards: 0, builds: 0, earlyBuilds: 0, cash: 0, minCash: 1, maxRent: 0 };
  const take = (next: MState, events: MState["log"]) => {
    s = { ...next, log: [] }; // le journal ne sert pas ici, et le cloner coûte cher
    for (const e of events) {
      if (e.e === "build") {
        st.builds++;
        if (s.round <= horizon / 3) st.earlyBuilds++;
      }
      if (e.e === "pay" && e.from && e.to && /^(loyer|coutume),/.test(e.why)) {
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
    const r = monoflopStep(s, ctx());
    take(r.state, r.events);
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
if (only !== "court") report("Sans limite de tours", 400, { maxRounds: 0 });
