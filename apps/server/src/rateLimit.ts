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
    this.tokens = Math.min(this.capacity, this.tokens + ((t - this.last) / 1000) * this.refillPerSec);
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

/** Un seau par clé ; les seaux pleins sont oubliés au nettoyage. */
export class KeyedBuckets {
  private readonly buckets = new Map<string, TokenBucket>();

  constructor(
    private readonly capacity: number,
    private readonly refillPerSec: number,
    private readonly now: () => number = () => performance.now(),
  ) {}

  of(key: string): TokenBucket {
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = new TokenBucket(this.capacity, this.refillPerSec, this.now)));
    return b;
  }

  sweep(): void {
    for (const [key, b] of this.buckets) if (b.full) this.buckets.delete(key);
  }
}

/** Compteur glissant par clé (ex. échecs d'auth par IP), avec purge. */
export class WindowCounter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly windowMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  add(key: string): number {
    const t = this.now();
    const list = (this.hits.get(key) ?? []).filter((x) => t - x < this.windowMs);
    list.push(t);
    this.hits.set(key, list);
    return list.length;
  }

  count(key: string): number {
    const t = this.now();
    const list = (this.hits.get(key) ?? []).filter((x) => t - x < this.windowMs);
    if (list.length === 0) this.hits.delete(key);
    else this.hits.set(key, list);
    return list.length;
  }

  sweep(): void {
    for (const key of [...this.hits.keys()]) this.count(key);
  }
}
