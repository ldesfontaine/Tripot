import type { LagDeps } from "../../lag.js";
import { SpikeQueue, homeWifi, schedule, seeded, type Scenario, type Spike } from "./spikes.js";

/*
 * Banc commun : des joueurs simulés, un vrai serveur de match, des liens qui ont des pics pour certains. Chacun est
 * mesuré sur ce que son écran montre du suivant (« l'autre »).
 * Chaque jeu fournit un `Duel` (voir stick.ts et heist.ts) ; les mesures sont les mêmes pour tous.
 */

export const TICK_MS = 1000 / 60;

/** Un personnage tel qu'on le voit, ou tel que le serveur le connaît. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  /** Déplacement normal par tick à cet instant, d'après sa propre vitesse. */
  vx: number;
  vy: number;
  vz: number;
  /** Faux : mort, projeté, réapparu ; un bond est alors permis. */
  free: boolean;
}

/** Ce que le jeu signale au banc. `at` : l'instant du geste ou de l'image concernés. */
export interface Mark {
  who: number;
  at: number;
  /** seen : coup qui porte à l'écran du tireur ; counted : le serveur l'a compté ; traded : annulé parce qu'on l'avait touché avant ; sheltered : refusé, la cible était à l'abri ; held : pas parti, le jeu affiche déjà l'arrêt ; landed : coup porté ; taken : coup reçu ; unfair : reçu à couvert. */
  what: "seen" | "counted" | "traded" | "sheltered" | "held" | "landed" | "taken" | "unfair";
}
/** Un appui sur une touche d'action, et ce que le serveur en a fait. */
export interface Press {
  who: number;
  seq: number;
  at: number;
  /** Instant où le serveur l'a joué ; -1 : jamais. */
  played: number;
}

export interface Duel {
  /** Deux par défaut. */
  players?: number;
  /** Course normale par tick, dans l'unité du jeu. */
  pace: number;
  unit: string;
  marks: Mark[];
  presses: Press[];
  /** Joue un tick de ce joueur d'après son seul écran. `dir` : sens demandé, `able` : il peut bouger. */
  play(k: number, now: number, t: number): { bytes: Uint8Array | null; dir: { x: number; y: number }; able: boolean };
  /** Ce que l'écran de ce joueur montre : lui et l'autre (le suivant). */
  look(k: number, now: number): { me: Pose | null; foe: Pose | null };
  receive(k: number, bytes: Uint8Array, now: number): void;
  /** Corrections de prédiction du client, une par instantané. */
  corrections(k: number): readonly number[];
  input(k: number, bytes: Uint8Array, now: number): void;
  step(now: number): void;
  fresh(): boolean;
  /** null : rien à envoyer à ce tick. */
  snapshot(k: number): Uint8Array | null;
  truth(k: number): Pose;
  /** Le tricheur a-t-il intérêt à couper maintenant ? */
  tempting(k: number): boolean;
  over(): boolean;
}

export interface Line {
  /** Aller-retour (ms), gigue de chaque trajet (±ms), perte. */
  rtt: number;
  jitter: number;
  loss: number;
}
export interface Plan {
  line: Line;
  scenario: Scenario;
  /** Joueurs dont le lien a des pics, tous en même temps. */
  hit: number | readonly number[];
  seconds: number;
  seed: number;
  /** Il coupe exprès sa montée, tant de millisecondes, dès que l'autre est à portée. */
  cheat?: { ms: number; rest: number };
}

/** Relevés bruts : ils s'additionnent d'une partie à l'autre, `report` en tire les chiffres. */
export interface Raw {
  windows: number;
  /** Temps écoulé (s). */
  seconds: number;
  reaction: number[];
  /** Corrections (unités du jeu), et plus grand glissement par tick au-delà du mouvement normal, par pic. */
  correction: number[];
  slide: number[];
  selfJumps: number;
  /** Chez le coupé : l'autre à l'écran. Chez le voisin : le coupé à l'écran. */
  foe: Seen;
  near: Seen;
  seen: number;
  counted: number;
  /** Coups vus, annulés par un coup reçu juste avant : échange régulier, pas une faute du réseau. */
  traded: number;
  /** Coups refusés parce que la cible était à l'abri depuis assez longtemps : la règle, pas le réseau. */
  sheltered: number;
  /** Tirs voulus pendant l'arrêt affiché. */
  held: number;
  landed: number;
  taken: number;
  unfair: number;
  /** Les mêmes chez le voisin : ce que le lien de l'autre lui fait subir. */
  nearTaken: number;
  nearUnfair: number;
  presses: number;
  lost: number;
  wait: number[];
  /** Messages livrés d'un coup : le pire de chaque pic. */
  flood: number[];
  cuts: number;
}
export interface Seen {
  /** Temps figé (ms), bonds visibles, et le plus grand (unités) : un relevé par pic. */
  frozen: number[];
  jumps: number;
  worst: number[];
  /** Plus grand écart entre l'image et la vérité du serveur, par pic. */
  gap: number[];
}

const seen = (): Seen => ({ frozen: [], jumps: 0, worst: [], gap: [] });
export const blank = (): Raw => ({ windows: 0, seconds: 0, reaction: [], correction: [], slide: [], selfJumps: 0, foe: seen(), near: seen(), seen: 0, counted: 0, traded: 0, sheltered: 0, held: 0, landed: 0, taken: 0, unfair: 0, nearTaken: 0, nearUnfair: 0, presses: 0, lost: 0, wait: [], flood: [], cuts: 0 });

/** Ajoute les relevés de `b` à ceux de `a`. */
export function merge<T extends object>(a: T, b: T): T {
  for (const k of Object.keys(b) as (keyof T)[]) {
    const v = b[k];
    if (typeof v === "number") (a[k] as number) += v;
    else if (Array.isArray(v)) for (const x of v) (a[k] as unknown[]).push(x);
    else if (v && typeof v === "object") merge(a[k] as object, v);
  }
  return a;
}

/** Temps observé après la fin d'un pic (ms) : le recalage en fait partie. */
const AFTER = 1500;
const EVERY = 6000;
const WARMUP = 3000;

export function runDuel(d: Duel, plan: Plan): Raw {
  const random = seeded(plan.seed);
  const { line } = plan;
  const n = d.players ?? 2;
  const all = Array.from({ length: n }, (_, k) => k);
  const hits = typeof plan.hit === "number" ? [plan.hit] : plan.hit;
  const isHit = (k: number): boolean => hits.includes(k);
  const next = (k: number): number => (k + 1) % n;
  const until = plan.seconds * 1000;
  const { spikes, starts } = schedule(plan.scenario, WARMUP, until, EVERY, random);
  const timers: { at: number; k: number; fn: () => void }[] = [];
  let now = 0;
  let order = 0;
  const deps = (seed: number): LagDeps => ({ now: () => now, random: seeded(seed), setTimer: (fn, ms) => void timers.push({ at: now + ms, k: order++, fn }) });
  const lag = { latencyMs: line.rtt / 2, jitterMs: line.jitter, loss: line.loss };
  const live: Spike[] = plan.cheat ? [] : spikes;
  const wifi = plan.scenario.wifi ? homeWifi(seeded(plan.seed * 7 + 5)) : undefined;
  const link = (k: number, way: "up" | "down"): SpikeQueue => new SpikeQueue(lag, way, isHit(k) ? live : [], deps(plan.seed * 97 + k * 2 + (way === "up" ? 0 : 1)), isHit(k) ? wifi : undefined);
  const up = all.map((k) => link(k, "up"));
  const down = all.map((k) => link(k, "down"));

  const raw = blank();
  const ends = starts.map((at) => at + plan.scenario.spikes.reduce((n, s) => n + s.ms + (plan.scenario.gap ?? 0), 0) + AFTER);
  raw.windows = starts.length * hits.length;
  const each = <T>(v: () => T): T[] => starts.map(v);
  const slides = all.map(() => each(() => 0));
  const floods = each(() => 0);
  const views = all.map(() => each(() => ({ frozen: 0, worst: 0, gap: 0 })));
  /** Ce que ce joueur regarde compte-t-il, et où : le coupé qui voit l'autre, ou le voisin qui voit un coupé. */
  const sumOf = (k: number): Seen | null => (isHit(k) ? raw.foe : isHit(next(k)) ? raw.near : null);
  /** Le pic en cours, -1 entre deux. */
  const windowAt = (t: number): number => starts.findIndex((s, i) => t >= s && t < ends[i]!);

  const last: { me: Pose | null; foe: Pose | null; truth: Pose | null }[] = all.map(() => ({ me: null, foe: null, truth: null }));
  const moves = all.map(() => ({ x: 0, y: 0, vx: 0, vy: 0, at: -1 }));
  let rest = 0;

  for (let t = 0; t * TICK_MS < until && !d.over(); t++) {
    now = t * TICK_MS;
    let flood = 0;
    timers.sort((a, b) => a.at - b.at || a.k - b.k);
    while (timers.length && timers[0]!.at <= now) timers.shift()!.fn(), flood++;
    const w = windowAt(now);
    if (w >= 0) floods[w] = Math.max(floods[w]!, flood);

    for (const k of all) {
      const hit = isHit(k);
      const move = moves[k]!;
      const s = d.look(k, now);
      const was = last[k]!;
      const real = d.truth(next(k));
      if (w >= 0) {
        const v = views[k]![w]!;
        const sum = sumOf(k);
        if (sum && s.foe && was.foe && s.foe.free && was.foe.free) {
          const hop = Math.hypot(s.foe.x - was.foe.x, s.foe.y - was.foe.y, s.foe.z - was.foe.z);
          // Trois fois la course, et bien plus que sa propre vitesse : ce n'est plus un déplacement.
          if (hop > 3 * d.pace && hop > 1.5 * Math.hypot(s.foe.vx, s.foe.vy, s.foe.vz)) sum.jumps++, (v.worst = Math.max(v.worst, hop));
          const went = was.truth ? Math.hypot(real.x - was.truth.x, real.y - was.truth.y, real.z - was.truth.z) : 0;
          if (hop < 0.1 * d.pace && real.free && went > 0.5 * d.pace && went < 5 * d.pace) v.frozen += TICK_MS;
          if (real.free) v.gap = Math.max(v.gap, Math.hypot(real.x - s.foe.x, real.y - s.foe.y, real.z - s.foe.z));
        }
        if (hit && s.me && was.me && s.me.free && was.me.free) {
          const extra = Math.hypot(s.me.x - was.me.x - s.me.vx, s.me.y - was.me.y - s.me.vy, s.me.z - was.me.z - s.me.vz);
          slides[k]![w] = Math.max(slides[k]![w]!, extra);
          if (extra > 3 * d.pace) raw.selfJumps++;
        }
      }
      if (hit && s.me && was.me && move.at >= 0) {
        // Premier signe à l'écran : un pas dans le sens demandé, ou un freinage.
        const along = (s.me.x - was.me.x) * move.x + (s.me.y - was.me.y) * move.y;
        const push = (s.me.vx - move.vx) * move.x + (s.me.vy - move.vy) * move.y;
        if (along > 0.1 * d.pace || push > 0.02 * d.pace) {
          if (w >= 0) raw.reaction.push(now - move.at);
          move.at = -1;
        }
      }
      last[k] = { ...s, truth: real };

      const { bytes, dir, able } = d.play(k, now, t);
      if (hit) {
        const turned = dir.x * move.x + dir.y * move.y < 0.5;
        if (!able || (!dir.x && !dir.y)) (move.x = 0), (move.y = 0), (move.at = -1);
        else if (turned) Object.assign(move, { x: dir.x, y: dir.y, vx: s.me?.vx ?? 0, vy: s.me?.vy ?? 0, at: now });
        if (plan.cheat && now > WARMUP && now >= rest && d.tempting(k)) {
          live.push({ at: now, ms: plan.cheat.ms, kind: "hold", way: "up" });
          rest = now + plan.cheat.ms + plan.cheat.rest;
          raw.cuts++;
        }
      }
      if (bytes) up[k]!.push(() => d.input(k, bytes, now));
    }
    d.step(now);
    if (d.fresh())
      for (const k of all) {
        if (down[k]!.down()) continue;
        const bytes = d.snapshot(k);
        if (!bytes) continue;
        down[k]!.push(() => {
          d.receive(k, bytes, now);
          const err = d.corrections(k).at(-1);
          if (isHit(k) && err !== undefined && windowAt(now) >= 0) raw.correction.push(err);
        });
      }
    raw.seconds += TICK_MS / 1000;
  }

  raw.slide = hits.flatMap((k) => slides[k]!);
  raw.flood = floods;
  for (const k of all) {
    const sum = sumOf(k);
    if (!sum) continue;
    sum.frozen.push(...views[k]!.map((v) => v.frozen));
    sum.worst.push(...views[k]!.map((v) => v.worst));
    sum.gap.push(...views[k]!.map((v) => v.gap));
  }
  // Sans pic programmé (tricheur), toute la partie compte.
  const counts = (at: number): boolean => (plan.cheat ? at > WARMUP : windowAt(at) >= 0);
  for (const m of d.marks) {
    if (!counts(m.at)) continue;
    if (isHit(m.who)) raw[m.what]++;
    else if (m.what === "taken") raw.nearTaken++;
    else if (m.what === "unfair") raw.nearUnfair++;
  }
  for (const p of d.presses)
    if (isHit(p.who) && counts(p.at) && p.at < until - 3000) {
      raw.presses++;
      if (p.played < 0) raw.lost++;
      else raw.wait.push(p.played - p.at);
    }
  return raw;
}

export const quantile = (list: readonly number[], p: number): number => {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0;
};
const mean = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length);

export interface Report {
  windows: number;
  /** Délai entre la touche et son premier effet à l'écran (ms, 95e centile). */
  reaction: number;
  correction: number;
  /** Glissement au-delà du mouvement normal, en multiples de la course. */
  slide: number;
  selfJumps: number;
  foeFrozen: number;
  foeJumps: number;
  foeWorst: number;
  foeGap: number;
  nearFrozen: number;
  nearJumps: number;
  nearWorst: number;
  seen: number;
  traded: number;
  sheltered: number;
  held: number;
  /** Part des coups vus et non comptés, hors échanges et tirs refusés par l'abri. */
  missed: number;
  taken: number;
  unfair: number;
  nearTaken: number;
  nearUnfair: number;
  presses: number;
  lost: number;
  /** Attente la plus longue d'un geste avant d'être joué (ms, 95e centile). */
  wait: number;
  flood: number;
}
/** Les bonds sont donnés par pic ; les tailles au 95e centile des pics. */
export function report(r: Raw, pace: number): Report {
  const n = Math.max(1, r.windows);
  return {
    windows: r.windows,
    reaction: quantile(r.reaction, 0.95),
    correction: quantile(r.correction, 0.99),
    slide: quantile(r.slide, 0.95) / pace,
    selfJumps: r.selfJumps / n,
    foeFrozen: mean(r.foe.frozen),
    foeJumps: r.foe.jumps / n,
    foeWorst: quantile(r.foe.worst, 0.95),
    foeGap: quantile(r.foe.gap, 0.95),
    nearFrozen: mean(r.near.frozen),
    nearJumps: r.near.jumps / Math.max(1, r.near.gap.length),
    nearWorst: quantile(r.near.worst, 0.95),
    seen: r.seen,
    traded: r.traded,
    sheltered: r.sheltered,
    held: r.held,
    missed: r.seen > r.traded + r.sheltered ? 1 - r.counted / (r.seen - r.traded - r.sheltered) : 0,
    taken: r.taken,
    unfair: r.unfair,
    nearTaken: r.nearTaken,
    nearUnfair: r.nearUnfair,
    presses: r.presses,
    lost: r.presses ? r.lost / r.presses : 0,
    wait: quantile(r.wait, 0.95),
    flood: quantile(r.flood, 0.95),
  };
}
