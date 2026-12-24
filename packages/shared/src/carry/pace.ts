// Ce paquet tourne côté navigateur et Node : on déclare juste ce qu'on utilise.
declare const performance: { now(): number };

/** Boucle à pas fixe : avance d'autant de ticks que le temps écoulé en contient (100 ms de retard au plus). */
export class FixedStep {
  private last: number;
  private acc = 0;

  constructor(
    private readonly stepMs: number,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.last = now();
  }

  /** Temps avant le prochain pas (ms). */
  get wait(): number {
    return this.stepMs - this.acc - (this.now() - this.last);
  }

  run(step: () => void): void {
    const t = this.now();
    this.acc = Math.min(this.acc + (t - this.last), 100);
    this.last = t;
    while (this.acc >= this.stepMs) {
      this.acc -= this.stepMs;
      step();
    }
  }
}
