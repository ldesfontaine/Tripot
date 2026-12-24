import { LagQueue, type LagConfig, type LagDeps } from "../../lag.js";

/*
 * Pics de lag reproductibles, posés sur le lien simulé de lag.ts (latence, gigue, pertes, ordre gardé).
 *  - hold : le réseau retient tout, puis livre d'un coup (borne wifi qui n'arrive plus à émettre, « lag switch »).
 *  - cut : les paquets se perdent ; TCP attend et double son délai à chaque essai (RFC 6298, règle 5.5) : le
 *    silence dure donc plus longtemps que la panne, puis tout arrive d'un coup.
 *  - swell : une file se remplit puis se vide (quelqu'un envoie des photos) : le retard monte et redescend.
 *  - reset : la connexion tombe ; ce qui était en route est perdu, on se reconnecte ensuite.
 * Simplification : au retour, l'avalanche arrive en un seul instant. Un vrai TCP repart plus doucement.
 */

export type SpikeKind = "hold" | "cut" | "swell" | "reset";
export type Way = "up" | "down" | "both";

export interface Spike {
  /** Début et durée de la panne (ms). */
  at: number;
  ms: number;
  kind: SpikeKind;
  way: Way;
  /** swell : retard au plus haut (ms). */
  peak?: number;
}

/** Délai de reprise de TCP sous Linux : 200 ms de marge au moins, en plus de l'aller-retour. */
export const RTO_MARGIN = 200;
/** Reconnexion : première attente du client (125 à 250 ms), puis TCP, TLS et WebSocket. */
export const REOPEN_WAIT = 190;
const REOPEN_TRIPS = 3;

/** Fin réelle du silence : après la panne, le temps que TCP réessaie ou que la page se reconnecte. */
export function silenceEnd(s: Spike, rtt: number): number {
  const end = s.at + s.ms;
  if (s.kind === "reset") return end + REOPEN_WAIT + REOPEN_TRIPS * rtt;
  if (s.kind !== "cut") return end;
  let wait = rtt + RTO_MARGIN;
  let t = s.at + wait;
  while (t < end) t += wait *= 2;
  return t;
}

export class SpikeQueue extends LagQueue {
  private readonly clock: () => number;
  /** Messages perdus avec la connexion. */
  dropped = 0;

  constructor(
    config: LagConfig,
    private readonly way: "up" | "down",
    /** Lus à chaque envoi : on peut en ajouter en cours de route. */
    private readonly spikes: readonly Spike[],
    deps: LagDeps,
    /** Retard qui varie tout seul (voir homeWifi). */
    private readonly noise: (now: number) => number = () => 0,
  ) {
    // Un lien parfait ne passe pas par la file : il échapperait aux pics.
    super({ ...config, latencyMs: Math.max(0.01, config.latencyMs) }, deps);
    this.clock = deps.now;
  }

  private *mine(): Generator<Spike> {
    for (const s of this.spikes) if (s.way === "both" || s.way === this.way) yield s;
  }

  /** La connexion est-elle tombée ? */
  down(now = this.clock()): boolean {
    for (const s of this.mine()) if (s.kind === "reset" && now >= s.at && now < silenceEnd(s, 2 * this.config.latencyMs)) return true;
    return false;
  }

  override nextDelay(): number {
    const now = this.clock();
    const base = super.nextDelay() + this.noise(now);
    let at = now + base;
    for (const s of this.mine()) {
      const end = silenceEnd(s, 2 * this.config.latencyMs);
      if (s.kind === "swell") {
        const k = (now - s.at) / s.ms;
        // Se remplit pendant les deux tiers du temps, se vide ensuite.
        if (k > 0 && k < 1) at += (s.peak ?? 300) * (k < 2 / 3 ? k * 1.5 : (1 - k) * 3);
      } else if (s.kind === "hold") {
        if (at >= s.at && at < end) at = end;
      } else if (s.kind === "cut" && at >= s.at && now < s.at + s.ms) at = Math.max(at, end + this.config.latencyMs);
    }
    return at - now;
  }

  override push(fn: () => void): void {
    if (this.down()) return void this.dropped++;
    const sent = this.clock();
    super.push(() => {
      // En route au moment où la connexion tombe : perdu.
      for (const s of this.mine()) if (s.kind === "reset" && sent < s.at && this.clock() >= s.at) return void this.dropped++;
      fn();
    });
  }
}

/**
 * Wifi domestique, d'après des mesures publiées : saut wifi de plus de 20 ms une fois sur deux et de plus de
 * 100 ms une fois sur dix (Pei et al., INFOCOM 2016). La loi log-normale qui passe par ces deux points donne
 * 370 ms au centième le plus lent ; Zhuge (SIGCOMM 2022) mesure environ 400 ms de bout en bout. La durée d'un
 * mauvais moment (`HOLD`) est une hypothèse : ces articles ne la donnent pas.
 */
const MEDIAN = 20;
const SIGMA = Math.log(100 / MEDIAN) / 1.2816;
const STEP = 50;
const HOLD = 300;
export function homeWifi(random: () => number): (now: number) => number {
  const keep = Math.exp(-STEP / HOLD);
  const gauss = (): number => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const list = [gauss()];
  return (now) => {
    const i = Math.max(0, now / STEP);
    while (list.length < i + 2) list.push(list[list.length - 1]! * keep + gauss() * Math.sqrt(1 - keep * keep));
    const k = Math.floor(i);
    // L'aller-retour mesuré se partage entre les deux sens.
    return (MEDIAN / 2) * Math.exp(SIGMA * (list[k]! + (list[k + 1]! - list[k]!) * (i - k)));
  };
}

/** Hasard à graine, le même partout. */
export function seeded(seed: number): () => number {
  let s = (Math.imul(seed, 48271) + 11) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- Scénarios ---------------------------------------------------------------------------------------------

export interface Scenario {
  name: string;
  /** Une panne type ; elle revient toutes les `every` ms. Aucune : le lien reste calme. */
  spikes: readonly Omit<Spike, "at">[];
  /** Écart entre les pannes d'une rafale (ms). */
  gap?: number;
  wifi?: boolean;
}

const one = (kind: SpikeKind, way: Way, ms: number, peak?: number): Omit<Spike, "at"> => ({ kind, way, ms, ...(peak ? { peak } : {}) });
export const SCENARIOS: readonly Scenario[] = [
  { name: "calme", spikes: [] },
  { name: "gel 0,2 s", spikes: [one("hold", "both", 200)] },
  { name: "gel 0,5 s", spikes: [one("hold", "both", 500)] },
  { name: "gel 1 s", spikes: [one("hold", "both", 1000)] },
  { name: "gel 2 s", spikes: [one("hold", "both", 2000)] },
  { name: "montée seule 1 s", spikes: [one("hold", "up", 1000)] },
  { name: "descente seule 1 s", spikes: [one("hold", "down", 1000)] },
  { name: "pertes TCP 0,5 s", spikes: [one("cut", "both", 500)] },
  { name: "rafale 5 × 0,2 s", spikes: [1, 2, 3, 4, 5].map(() => one("hold", "both", 200)), gap: 250 },
  { name: "file saturée 3 s", spikes: [one("swell", "both", 3000, 400)] },
  { name: "wifi mesuré", spikes: [], wifi: true },
  { name: "coupure 1 s", spikes: [one("reset", "both", 1000)] },
];

/** Pannes d'une partie, à partir de `from`, une série toutes les `every` ms, décalée au hasard. */
export function schedule(s: Scenario, from: number, until: number, every: number, random: () => number): { spikes: Spike[]; starts: number[] } {
  const spikes: Spike[] = [];
  const starts: number[] = [];
  for (let t = from; t + every <= until; t += every) {
    let at = t + random() * every * 0.15;
    starts.push(at);
    for (const k of s.spikes) {
      spikes.push({ ...k, at });
      at += k.ms + (s.gap ?? 0);
    }
  }
  return { spikes, starts };
}
