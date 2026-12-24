/*
 * Le ping gêne-t-il ? Des joueurs vivent à 280 ms et n'ont rien à y faire : on compare au meilleur ping de la séance, pas à un chiffre fixe seul. Il
 * faut que ça dure, dans un sens comme dans l'autre : un pic isolé n'affiche rien.
 */

/** En dessous, jamais d'alerte (ms). */
const FLOOR = 240;
/** Tant de fois son habitude : là, on le sent. */
const WORSE = 1.6;
/** Il se calme pour de bon sous cette part du seuil. */
const CALM = 0.85;
const HOLD_MS = 3000;

export class PingWatch {
  private best = Infinity;
  private bad = false;
  private since: number | null = null;

  /** `rtt` : ping lissé, null sans connexion ; `now` en ms. Rend vrai quand il faut le montrer. */
  read(rtt: number | null, now: number): boolean {
    if (rtt === null) return (this.since = null), (this.bad = false);
    this.best = Math.min(this.best, rtt);
    const limit = Math.max(FLOOR, this.best * WORSE);
    const turning = this.bad ? rtt < limit * CALM : rtt > limit;
    if (!turning) this.since = null;
    else if (now - (this.since ??= now) >= HOLD_MS) {
      this.bad = !this.bad;
      this.since = null;
    }
    return this.bad;
  }
}
