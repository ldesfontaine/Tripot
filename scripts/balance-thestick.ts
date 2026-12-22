/*
 * Équilibre de TheStick, mesuré par des combats de robots avec la vraie simulation : aucun objet ni
 * événement ne doit gagner la partie seul.
 * Usage : pnpm balance:stick [combats par arène] [joueurs]
 */
import { ARENAS, ARENA_IDS, Act, HAZARDS, HAZARD_SRC, ITEMS, TICK_RATE, createWorld, envAt, hazardPhase, stepWorld, type BrSettings } from "../packages/shared/src/index.ts";
import { robotKeys, type RobotMind, type RobotView } from "../packages/shared/src/games/thestick/robot.ts";

const FIGHTS = Number(process.argv[2] ?? 40);
const SEATS = process.argv[3] ? [Number(process.argv[3])] : [2, 4];
/** Temps de réaction des robots (ticks) : environ un quart de seconde. */
const REACTION = 14;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Fight {
  sec: number;
  winner: number;
  picks: Set<number>[];
  /** Origine de chaque KO : 0 poing, objet, 100 + événement, -1 chute sans personne. */
  kos: number[];
  hits: number;
  /** Coups encaissés d'affilée sans avoir repris la main. */
  chains: number[];
  timeout: boolean;
}

function fight(arena: string, seats: number, seed: number, over: Partial<BrSettings> = {}): Fight {
  const w = createWorld(Array.from({ length: seats }, (_, k) => ({ id: `r${k}`, name: `R${k}`, color: k })), { mode: "ffa", lives: 3, roundSec: 180, items: true, events: true, arena, ...over }, seed);
  const minds: RobotMind[] = w.fighters.map((_, k) => ({ random: rng(seed * 31 + k), greed: ((seed + k) % 3) / 2, caution: 0.7 }));
  const keys = w.fighters.map(() => 0);
  const past: RobotView[] = [];
  const out: Fight = { sec: 0, winner: 0, picks: w.fighters.map(() => new Set()), kos: [], hits: 0, chains: [], timeout: false };
  const hitAt = w.fighters.map(() => -999);
  const chain = w.fighters.map(() => 0);
  while (!w.ended) {
    const view: RobotView = { arena, tick: w.tick, solids: envAt(ARENAS[arena]!, w.hazard, w.tick, w.wheel).solids, hazard: w.hazard && { ...w.hazard }, fighters: w.fighters.map((f) => ({ ...f })), items: w.items.map((i) => ({ ...i })), friends: () => false };
    past.push(view);
    if (past.length > REACTION) past.shift();
    // Les autres avec retard, soi-même tout de suite.
    w.fighters.forEach((f, k) => (keys[k] = robotKeys({ ...past[0]!, solids: view.solids, fighters: past[0]!.fighters.map((o, j) => (j === k ? f : o)) }, k, keys[k]!, minds[k]!)));
    w.fighters.forEach((f, k) => {
      if (f.act === Act.Stun || !chain[k]) return;
      out.chains.push(chain[k]!);
      chain[k] = 0;
    });
    for (const e of stepWorld(w, keys)) {
      if (e.e === "pick") out.picks[e.p]!.add(e.kind);
      if (e.e === "hit") {
        out.hits++;
        chain[e.v]!++;
        hitAt[e.v] = w.tick;
      }
      if (e.e === "swap" || e.e === "slip") hitAt[e.e === "swap" ? e.v : e.p] = w.tick;
      if (e.e === "ko") {
        // Tombé longtemps après le dernier coup : c'est l'événement en cours, ou sa propre faute.
        const alone = w.tick - hitAt[e.v]! > 2.5 * TICK_RATE;
        out.kos.push(!alone ? e.src : hazardPhase(w.hazard, w.tick).on ? HAZARD_SRC + w.hazard!.kind : -1);
      }
    }
  }
  out.sec = w.tick / TICK_RATE;
  out.winner = w.ended.winner;
  out.timeout = w.tick >= w.endTick;
  return out;
}

const pc = (x: number, n: number): string => `${Math.round((100 * x) / Math.max(1, n))} %`;
const med = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;
const nameOf = (src: number): string => (src < 0 ? "chute seul" : src === 0 ? "poings" : src >= HAZARD_SRC ? HAZARDS[src - HAZARD_SRC]!.name : ITEMS[src]!.name);

for (const seats of SEATS) {
  const all: (Fight & { arena: string })[] = ARENA_IDS.flatMap((arena) => Array.from({ length: FIGHTS }, (_, k) => ({ arena, ...fight(arena, seats, k * 7 + seats) })));
  const kos = all.flatMap((f) => f.kos);
  console.log(`\n${seats} joueurs, ${FIGHTS} combats par arène`);
  console.log("  arène              durée médiane   au temps   KO/combat   chutes seul   KO d'événement   gagne en 1re place");
  for (const id of ARENA_IDS) {
    const f = all.filter((x) => x.arena === id);
    const k = f.flatMap((x) => x.kos);
    console.log(`  ${ARENAS[id]!.name.padEnd(18)} ${`${Math.round(med(f.map((x) => x.sec)))} s`.padStart(9)} ${pc(f.filter((x) => x.timeout).length, f.length).padStart(13)} ${(k.length / f.length).toFixed(1).padStart(10)} ${pc(k.filter((s) => s < 0).length, k.length).padStart(12)} ${pc(k.filter((s) => s >= HAZARD_SRC).length, k.length).padStart(14)} ${pc(f.filter((x) => x.winner === 0).length, f.length).padStart(16)}`);
  }
  console.log(`\n  origine des KO (${kos.length})`);
  const by = new Map<number, number>();
  for (const s of kos) by.set(s, (by.get(s) ?? 0) + 1);
  console.log("  " + [...by].sort((a, b) => b[1] - a[1]).map(([s, n]) => `${nameOf(s)} ${pc(n, kos.length)}`).join(", "));
  const chains = all.flatMap((f) => f.chains).sort((a, b) => a - b);
  console.log(`\n  coups subis d'affilée : ${[1, 2, 3, 4].map((n) => `${n} ${pc(chains.filter((c) => c === n).length, chains.length)}`).join(", ")}, 5 et plus ${pc(chains.filter((c) => c > 4).length, chains.length)}, record ${chains.at(-1)}`);
  console.log(`\n  victoires de qui a tenu l'objet au moins une fois (hasard : ${pc(1, seats)})`);
  const rates = Object.keys(ITEMS).map(Number).map((k) => {
    let held = 0;
    let won = 0;
    for (const f of all) f.picks.forEach((p, slot) => { if (p.has(k)) { held++; won += f.winner === slot ? 1 : 0; } });
    return { k, held, won };
  });
  console.log("  " + rates.sort((a, b) => b.won / Math.max(1, b.held) - a.won / Math.max(1, a.held)).map((r) => `${ITEMS[r.k]!.name} ${pc(r.won, r.held)} (${r.held})`).join(", "));
}
