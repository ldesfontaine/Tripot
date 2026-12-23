import { arenaOf } from "./arenas.js";
import { inspect } from "./inspect.js";
import { FAMILIES, FAMILY_IDS, terrainId } from "./terrain.js";

/*
 * Le tirage des terrains d'un match. Toutes les familles passent avant qu'une revienne, jamais deux fois de
 * suite, et l'ambiance change à chaque manche. Une graine refusée à l'inspection en appelle une autre.
 */

/** Trois lieux dessinés à la main valent chacun une famille : on n'y joue nulle part ailleurs comme ça. */
export const HANDMADE = ["roue", "hotel", "train"] as const;
export const KINDS: readonly string[] = [...FAMILY_IDS, ...HANDMADE];
/** Graines essayées avant de se rabattre sur un lieu fait à la main. */
const TRIES = 14;
/** Morceaux d'inspection par tick : une ou deux millisecondes. */
const SLICES = 3;

export class Drawing {
  private bag: string[] = [];
  private kind = "";
  /** Ce qu'on joue en ce moment : la suite sera autre chose. */
  private last = "";
  private place = "";
  private tries = 0;
  private id = "";
  private job: ReturnType<typeof inspect> | null = null;
  private ready = "";

  /** `only` : toujours cette famille-là, choisie dans les réglages. */
  constructor(
    private readonly random: (n: number) => number,
    private readonly seats: number,
    private readonly only = "",
  ) {}

  private pick(): string {
    if (this.only) return this.only;
    if (!this.bag.length) {
      this.bag = [...KINDS];
      for (let k = this.bag.length - 1; k > 0; k--) {
        const j = this.random(k + 1);
        [this.bag[k], this.bag[j]] = [this.bag[j]!, this.bag[k]!];
      }
    }
    // La prochaine du sac, sauf si on en sort.
    let k = this.bag.length - 1;
    while (k > 0 && (this.bag[k] === this.last || this.bag[k] === this.place)) k--;
    return this.bag.splice(k, 1)[0]!;
  }

  private deal(): void {
    const f = FAMILIES[this.kind]!;
    const places = f.places.filter((p) => p !== this.place);
    this.id = terrainId(f.id, places[this.random(places.length)]!, this.random(1_000_000_000), this.seats);
    this.job = inspect(arenaOf({ arena: this.id }), this.seats);
  }

  /** À appeler à chaque tick entre deux manches. */
  advance(slices = SLICES): void {
    if (this.ready) return;
    if (!this.job) {
      this.kind = this.pick();
      this.tries = 0;
      if (!FAMILIES[this.kind]) return this.settle(this.kind, this.kind, this.kind);
      this.deal();
    }
    for (let k = 0; k < slices; k++) {
      const r = this.job!.next();
      if (!r.done) continue;
      if (!r.value.length) return this.settle(this.id, this.kind, arenaOf({ arena: this.id }).place!);
      // Aucune graine ne passe : un lieu sûr, plutôt qu'un terrain injuste.
      if (++this.tries >= TRIES) {
        const safe = HANDMADE.filter((h) => h !== this.last && h !== this.place);
        const id = safe[this.random(safe.length)]!;
        return this.settle(id, id, id);
      }
      return this.deal();
    }
  }

  private settle(id: string, kind: string, place: string): void {
    this.ready = id;
    this.last = kind;
    this.place = place;
    this.job = null;
  }

  /** Le terrain de la prochaine manche ; finit l'inspection s'il en reste. */
  take(): string {
    while (!this.ready) this.advance(1000);
    const id = this.ready;
    this.ready = "";
    return id;
  }
}
