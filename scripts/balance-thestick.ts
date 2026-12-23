/*
 * Équilibre de TheStick, mesuré par des combats de robots avec la vraie simulation : aucun objet ni
 * événement ne doit gagner la partie seul.
 * Usage : pnpm balance:stick [combats par arène] [joueurs, ou « tous »] [arènes, séparées par des virgules]
 * Les tables de 2, 3 et 4 joueurs se jouent en parallèle, chacune dans son processus.
 */
import { spawn } from "node:child_process";
import { ARENAS, Act, Drawing, FAMILIES, KINDS, arenaOf, HAZARDS, HAZARD_SRC, ITEMS, ITEM_NAMES, TICK_RATE, createWorld, envAt, hazardPhase, stepWorld, type BrSettings } from "../packages/shared/src/index.ts";
import { robotKeys, type RobotMind, type RobotView } from "../packages/shared/src/games/thestick/robot.ts";

const FIGHTS = Number(process.argv[2] ?? 40);
const seated = process.argv[3] && process.argv[3] !== "tous" ? Number(process.argv[3]) : 0;
const CHOSEN = process.argv[4] ? process.argv[4].split(",") : [...KINDS];
if (!seated) {
  const runs = (process.argv[3]?.startsWith("à") ? [2, 3, 4, 5, 6] : [2, 3, 4]).map((n) => new Promise<string>((ok) => {
    const p = spawn(process.execPath, [...process.execArgv, process.argv[1]!, String(FIGHTS), String(n), CHOSEN.join(",")], { stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("exit", () => ok(out));
  }));
  for (const r of runs) console.log(await r);
  process.exit(0);
}
const SEATS = [seated];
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
  /** Place de départ (dans l'arène) de chacun. */
  starts: number[];
  /** Plus longue immobilité d'un robot qui avait quelqu'un à rejoindre (s). */
  stuck: number;
}

function fight(arena: string, seats: number, seed: number, over: Partial<BrSettings> = {}): Fight {
  const w = createWorld(Array.from({ length: seats }, (_, k) => ({ id: `r${k}`, name: `R${k}`, color: k })), { mode: "ffa", lives: Number(process.env.VIES ?? 1), roundSec: 60, items: true, events: "normal", arena, ...over }, seed);
  const minds: RobotMind[] = w.fighters.map((_, k) => ({ random: rng(seed * 31 + k), greed: ((seed + k) % 3) / 2, caution: 0.7 }));
  const keys = w.fighters.map(() => 0);
  const past: RobotView[] = [];
  const out: Fight = { sec: 0, winner: 0, picks: w.fighters.map(() => new Set()), kos: [], hits: 0, chains: [], timeout: false, stuck: 0, starts: w.fighters.map((f) => arenaOf({ arena }).spawns.findIndex((p) => p.x === f.x && p.y === f.y)) };
  const rest = w.fighters.map((f) => ({ x: f.x, y: f.y, since: 0 }));
  const hitAt = w.fighters.map(() => -999);
  const chain = w.fighters.map(() => 0);
  while (!w.ended) {
    const view: RobotView = { arena, tick: w.tick, solids: envAt(arenaOf({ arena }), w.hazard, w.tick, w.wheel, w.cracks).solids, cracks: [...w.cracks], hazard: w.hazard && { ...w.hazard }, fighters: w.fighters.map((f) => ({ ...f })), items: w.items.map((i) => ({ ...i })), friends: () => false };
    past.push(view);
    if (past.length > REACTION) past.shift();
    // Les autres avec retard, soi-même tout de suite.
    w.fighters.forEach((f, k) => (keys[k] = robotKeys({ ...past[0]!, solids: view.solids, fighters: past[0]!.fighters.map((o, j) => (j === k ? f : o)) }, k, keys[k]!, minds[k]!)));
    w.fighters.forEach((f, k) => {
      const r = rest[k]!;
      const far = w.fighters.every((o) => o === f || o.act === Act.Dead || Math.hypot(o.x - f.x, o.y - f.y) > 130);
      if (f.act === Act.Dead || !far || Math.hypot(f.x - r.x, f.y - r.y) > 45) Object.assign(r, { x: f.x, y: f.y, since: w.tick });
      else {
        out.stuck = Math.max(out.stuck, (w.tick - r.since) / TICK_RATE);
        if (process.env.BLOCAGE && w.tick - r.since === 8 * TICK_RATE) console.log(`    ${arena} graine ${seed} : ${k} immobile en ${Math.round(f.x)},${Math.round(f.y)}, au sol ${f.ground}, objet ${f.item}, touches ${keys[k]}, adversaires ${w.fighters.filter((o) => o !== f).map((o) => `${Math.round(o.x)},${Math.round(o.y)}`).join(" ")}`);
      }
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

/** Part des victoires de chaque départ, parmi les combats où quelqu'un y commençait. */
const places = (f: Fight[]): string => [0, 1, 2, 3, 4, 5].map((p) => {
  const here = f.filter((x) => x.starts.includes(p));
  return here.length ? pc(here.filter((x) => x.starts[x.winner] === p).length, here.length) : "";
}).filter(Boolean).join(" ");
const pc = (x: number, n: number): string => `${Math.round((100 * x) / Math.max(1, n))} %`;
const med = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;
const nameOf = (src: number): string => (src < 0 ? "chute seul" : src === 0 ? "poings" : src >= HAZARD_SRC ? HAZARDS[src - HAZARD_SRC]!.name : ITEM_NAMES[src]!);

for (const seats of SEATS) {
  const all: (Fight & { arena: string })[] = CHOSEN.flatMap((arena) => {
    // Une famille : un autre terrain à chaque combat, tiré et contrôlé comme en vrai.
    const draw = FAMILIES[arena] ? new Drawing(((r) => (n: number) => Math.floor(r() * n))(rng(seats * 1000 + 17)), seats, arena) : null;
    return Array.from({ length: FIGHTS }, (_, k) => ({ arena, ...fight(draw?.take() ?? arena, seats, k * 7 + seats) }));
  });
  const kos = all.flatMap((f) => f.kos);
  console.log(`\n${seats} joueurs, ${FIGHTS} combats par arène`);
  console.log("  arène              durée médiane   au temps   KO/combat   chutes seul   KO d'événement   victoires par place de départ   immobile au plus");
  for (const id of CHOSEN) {
    const f = all.filter((x) => x.arena === id);
    const k = f.flatMap((x) => x.kos);
    console.log(`  ${(FAMILIES[id] ?? ARENAS[id]!).name.padEnd(18)} ${`${Math.round(med(f.map((x) => x.sec)))} s`.padStart(9)} ${pc(f.filter((x) => x.timeout).length, f.length).padStart(13)} ${(k.length / f.length).toFixed(1).padStart(10)} ${pc(k.filter((s) => s < 0).length, k.length).padStart(12)} ${pc(k.filter((s) => s >= HAZARD_SRC).length, k.length).padStart(14)}   ${places(f).padStart(29)} ${`${Math.max(...f.map((x) => x.stuck)).toFixed(0)} s`.padStart(17)}`);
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
