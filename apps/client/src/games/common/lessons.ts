import { advicePref } from "./prefs.js";

/*
 * Apprendre en jouant : ce que ce navigateur sait déjà faire. Un conseil se montre au moment où il sert, s'efface une fois compris, et ne revient plus.
 * Le même réglage les coupe dans tous les jeux.
 */

export class Lessons<K extends string> {
  private readonly known: Record<K, number>;

  /** `enough` : combien de fois réussir, ou lire, avant de savoir. */
  constructor(private readonly store: string, private readonly enough: Readonly<Record<K, number>>) {
    this.known = Object.fromEntries(Object.keys(enough).map((k) => [k, 0])) as Record<K, number>;
    try {
      const saved = JSON.parse(localStorage.getItem(store) ?? "{}") as Partial<Record<K, unknown>>;
      for (const k of Object.keys(enough) as K[]) if (typeof saved[k] === "number") this.known[k] = saved[k];
    } catch {
      // Mémoire illisible : on réexplique.
    }
  }

  count(k: K): number {
    return this.known[k];
  }

  needs(k: K): boolean {
    return advicePref.get() === "oui" && this.known[k] < this.enough[k];
  }

  learn(k: K): void {
    if (this.known[k] >= this.enough[k]) return;
    this.known[k]++;
    localStorage.setItem(this.store, JSON.stringify(this.known));
  }
}
