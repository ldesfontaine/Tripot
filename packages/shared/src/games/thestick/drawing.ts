import { arenaOf } from "./arenas.js";
import { inspect } from "./inspect.js";
import { FAMILIES, FAMILY_IDS, terrainId } from "./terrain.js";

/*
 * Le tirage des terrains d'un match. Toutes les familles passent avant qu'une revienne, jamais deux fois de
 * suite, et l'ambiance change à chaque manche. Une graine refusée à l'inspection en appelle une autre.
 */

/** Trois lieux dessinés à la main, où l'on joue comme nulle part ailleurs. Toujours pareils : un seul par tour. */
export const HANDMADE = ["roue", "hotel", "train"] as const;
export const KINDS: readonly string[] = [...FAMILY_IDS, ...HANDMADE];
/** Graines essayées avant de se rabattre sur un lieu fait à la main. */
const TRIES = 14;
/** Temps d'inspection par tick (ms) : le serveur a d'autres parties à faire avancer. */
const BUDGET = 3;

/** Le tirage, tel qu'il voyage avec une partie (voir carry.ts). */
export interface DrawingState {
  bag: string[];
  last: string;
  place: string;
  worn: [kind: string, place: string][];
  hand: number;
  ready: string;
}

export class Drawing {
  private bag: string[] = [];
  private kind = "";
  /** Ce qu'on joue en ce moment : la suite sera autre chose. */
  private last = "";
  private place = "";
  /** Dernière ambiance de chaque famille : elle revient autrement. */
  private readonly worn = new Map<string, string>();
  private hand = -1;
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

  /** De quoi continuer le tirage ailleurs. Une inspection en cours sera refaite. */
  save(): DrawingState {
    return { bag: [...this.bag], last: this.last, place: this.place, worn: [...this.worn], hand: this.hand, ready: this.ready };
  }
  load({ worn, ...rest }: DrawingState): void {
    Object.assign(this, rest);
    for (const [kind, place] of worn) this.worn.set(kind, place);
  }

  private pick(): string {
    if (this.only) return this.only;
    if (!this.bag.length) {
      if (this.hand < 0) this.hand = this.random(HANDMADE.length);
      this.bag = [...FAMILY_IDS.filter((f) => FAMILIES[f]!.notFor !== this.seats), HANDMADE[this.hand++ % HANDMADE.length]!];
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
    const fresh = f.places.filter((p) => p !== this.place && p !== this.worn.get(this.kind));
    const places = fresh.length ? fresh : f.places.filter((p) => p !== this.place);
    this.id = terrainId(f.id, places[this.random(places.length)]!, this.random(1_000_000_000), this.seats);
    this.job = inspect(arenaOf({ arena: this.id }), this.seats);
  }

  /** À appeler à chaque tick entre deux manches. Le résultat ne dépend pas du temps, seul le moment où il arrive en dépend. */
  advance(budget = BUDGET): void {
    if (this.ready) return;
    if (!this.job) {
      this.kind = this.pick();
      this.tries = 0;
      if (!FAMILIES[this.kind]) return this.settle(this.kind, this.kind, this.kind);
      this.deal();
    }
    const until = Date.now() + budget;
    do {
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
    } while (Date.now() < until);
  }

  private settle(id: string, kind: string, place: string): void {
    this.ready = id;
    this.last = kind;
    this.place = place;
    this.worn.set(kind, place);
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
