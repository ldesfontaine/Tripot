// Ce paquet tourne côté navigateur et Node : on déclare juste ce qu'on utilise.
declare const performance: { now(): number };

/** Seau à jetons : `capacity` jetons, rechargés à `refillPerSec`. */
export class TokenBucket {
  private tokens: number;
  private last: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSec: number,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.tokens = capacity;
    this.last = now();
  }

  private refill(): void {
    const t = this.now();
    // Une horloge remise à l'heure peut reculer : cela n'ôte rien.
    this.tokens = Math.min(this.capacity, this.tokens + (Math.max(0, t - this.last) / 1000) * this.refillPerSec);
    this.last = t;
  }

  take(cost = 1): boolean {
    this.refill();
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }

  /** Rend un jeton pris (l'essai était bon). */
  give(): void {
    this.tokens = Math.min(this.capacity, this.tokens + 1);
  }

  /** Millisecondes avant le prochain jeton ; 0 s'il y en a un. */
  wait(): number {
    this.refill();
    return this.tokens >= 1 ? 0 : Math.ceil(((1 - this.tokens) / this.refillPerSec) * 1000);
  }

  get full(): boolean {
    this.refill();
    return this.tokens >= this.capacity;
  }
}
