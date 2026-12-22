/** Tirage pseudo-aléatoire (mulberry32) : même graine, même suite, sur le serveur et chez les joueurs. */
export class Rng {
  constructor(public s: number) {}

  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  int(n: number): number {
    return Math.floor(this.next() * n);
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(list: readonly T[]): T {
    return list[this.int(list.length)]!;
  }
  /** Tirage pondéré : retourne l'indice. */
  weighted(w: readonly number[]): number {
    let t = this.next() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < w.length; i++) if ((t -= w[i]!) < 0) return i;
    return w.length - 1;
  }
  shuffle<T>(list: T[]): T[] {
    for (let i = list.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [list[i], list[j]] = [list[j]!, list[i]!];
    }
    return list;
  }
}
