/*
 * Simulateur de réseau dégradé (dev uniquement). Un WebSocket passe par TCP :
 * une perte ne « supprime » pas un message, elle provoque une retransmission qui bloque
 * tous les messages suivants (head-of-line blocking). On modélise donc la perte comme
 * un retard RTO appliqué au message, en conservant l'ordre.
 */

// Ce paquet tourne côté navigateur et Node : on déclare juste ce qu'on utilise.
declare const performance: { now(): number };
declare function setTimeout(fn: () => void, ms: number): unknown;

export interface LagConfig {
  /** Latence aller simple moyenne (ms). RTT ≈ 2 × latencyMs si simulé des deux côtés. */
  latencyMs: number;
  /** Gigue ± (ms), uniforme. */
  jitterMs: number;
  /** Probabilité de perte [0, 1] → retransmission. */
  loss: number;
}

export const NO_LAG: LagConfig = { latencyMs: 0, jitterMs: 0, loss: 0 };

export function isLagActive(c: LagConfig): boolean {
  return c.latencyMs > 0 || c.jitterMs > 0 || c.loss > 0;
}

export interface LagDeps {
  now: () => number;
  random: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
}

const defaultDeps = (): LagDeps => ({
  now: () => performance.now(),
  random: Math.random,
  setTimer: (fn, ms) => setTimeout(fn, ms),
});

/** File FIFO retardée : chaque élément sort au plus tôt à `now + délai`, jamais avant le précédent. */
export class LagQueue {
  private lastRelease = 0;
  /** Les minuteries arrondissent à la milliseconde et peuvent se doubler : chacune sort le plus ancien. */
  private readonly waiting: (() => void)[] = [];

  constructor(
    public config: LagConfig,
    private readonly deps: LagDeps = defaultDeps(),
  ) {}

  /** Délai calculé pour le prochain message (exposé pour les tests). */
  nextDelay(): number {
    const { latencyMs, jitterMs, loss } = this.config;
    let d = latencyMs + (this.deps.random() * 2 - 1) * jitterMs;
    if (loss > 0 && this.deps.random() < loss) d += Math.max(200, 2 * latencyMs);
    return Math.max(0, d);
  }

  push(fn: () => void): void {
    // Retard coupé en route : ce qui attend encore passe d'abord.
    if (!isLagActive(this.config) && !this.waiting.length) {
      fn();
      return;
    }
    const now = this.deps.now();
    const release = Math.max(this.lastRelease, now + this.nextDelay());
    this.lastRelease = release;
    this.waiting.push(fn);
    this.deps.setTimer(() => this.waiting.shift()!(), release - now);
  }
}
