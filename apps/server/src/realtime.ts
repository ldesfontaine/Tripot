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
