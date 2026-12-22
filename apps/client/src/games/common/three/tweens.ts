/*
 * File des animations d'un plateau. Tout avance selon le temps écoulé ; le reste d'une image passe à
 * l'animation qui enchaîne, sans temps mort. La vitesse change en douceur, même en plein mouvement.
 */

interface Tween {
  t: number;
  dur: number;
  step: (k: number) => void;
  done: () => void;
  /** Faux pour une simple attente : rien ne bouge à l'écran. */
  visible: boolean;
}

/** Temps pour rejoindre une nouvelle vitesse (s). */
const GEAR = 0.3;

export class Tweens {
  private readonly live: Tween[] = [];
  private carry = 0;
  private gear = 1;
  /** Vitesse voulue ; la vitesse réelle y glisse. */
  speed = 1;
  /** Vrai : plus rien ne s'anime, chaque mouvement est à son terme aussitôt demandé. */
  instant = false;

  get busy(): boolean {
    return this.live.length > 0;
  }

  /** Quelque chose bouge-t-il vraiment (attentes exclues) ? */
  get moving(): boolean {
    for (const t of this.live) if (t.visible) return true;
    return false;
  }

  play(ms: number, step: (k: number) => void, visible = true): Promise<void> {
    if (this.instant) {
      step(1);
      return Promise.resolve();
    }
    return new Promise((done) => this.live.push({ t: this.carry, dur: Math.max(1, ms), step, done, visible }));
  }

  /** Avance de `dt` millisecondes. */
  update(dt: number): void {
    this.gear = this.live.length ? this.gear + (this.speed - this.gear) * (1 - Math.exp(-dt / 1000 / GEAR)) : this.speed;
    this.carry = 0;
    const d = dt * this.gear;
    const n = this.live.length;
    let kept = 0;
    for (let i = 0; i < n; i++) {
      const tw = this.live[i]!;
      tw.t += d;
      const k = Math.min(1, tw.t / tw.dur);
      tw.step(k);
      if (k < 1) this.live[kept++] = tw;
      else {
        this.carry = Math.min(d, tw.t - tw.dur);
        tw.done();
      }
    }
    // Un pas d'animation peut en avoir lancé d'autres : ils suivent ceux qui restent.
    if (kept < n) this.live.splice(kept, n - kept);
  }

  /** Mène tout à son terme, sur-le-champ. */
  finish(): void {
    for (const tw of this.live.splice(0)) {
      tw.step(1);
      tw.done();
    }
    this.carry = 0;
  }
}
