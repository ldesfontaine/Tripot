import { TokenBucket } from "@tripot/shared/carry";

export { TokenBucket };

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
