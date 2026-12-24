/*
 * Le calcul de la cadence, sans navigateur : combien d'images par seconde selon la situation, et lesquelles. Qui s'en sert : cadence.ts.
 */

/** Sans focus, on jette un œil, on ne joue pas. */
export const AWAY = 12;
export const ECO = 30;
/** Pixels calculés au plus en « Mode économie ». */
export const ECO_PIXELS = 1_000_000;

export interface Situation {
  /** Images par seconde choisies ; Infinity : celles de l'écran. */
  cap: number;
  eco: boolean;
  focus: boolean;
  hidden: boolean;
}
export type Why = "plafond" | "économe" | "sans focus" | "onglet caché" | "libre";
export function limitOf(s: Situation): { fps: number; why: Why } {
  if (s.hidden) return { fps: 0, why: "onglet caché" };
  if (!s.focus) return { fps: Math.min(AWAY, s.cap), why: "sans focus" };
  if (s.eco) return { fps: Math.min(ECO, s.cap), why: "économe" };
  return { fps: s.cap, why: s.cap === Infinity ? "libre" : "plafond" };
}

/** Au plus, ce qu'un rythme peut dépasser la limite choisie. */
const OVER = 1.26;
/**
 * Une image sur combien, pour un écran à `hz` et `fps` demandées ? Toujours à intervalle égal : alterner deux et trois rafraîchissements tiendrait le compte
 * juste, mais le décor avancerait par pas inégaux dès que la caméra tourne. On prend donc le rythme régulier le plus proche de la demande, d'un quart au plus
 * au-dessus : 60 donnent 72 sur un écran à 144 Hz, 75 sur 75 Hz, 55 sur 165 Hz.
 */
export function everyOf(hz: number, fps: number): number {
  const n = Math.max(1, Math.ceil(hz / fps - 0.05));
  const [below, above] = [hz / n, hz / (n - 1)];
  return n > 1 && above <= fps * OVER && above / fps < fps / below ? n - 1 : n;
}

/** « Sans limite » : autant que l'écran, mais personne ne demande à une carte de tenir 240 images avec la moitié de ses forces. */
const FREE = 120;
/**
 * Le temps dont dispose une image (ms), au rythme qu'elle suivra vraiment. `cap` : la limite choisie ; `hz` : la fréquence de l'écran, 0 si on ne la connaît
 * pas encore. On ne descend pas sous 60 : une carte à la peine fait croire à un écran lent, et on lui laisserait alors tout son temps.
 */
export function beatOf(cap: number, hz: number): number {
  const screen = Math.max(60, hz);
  return cap === Infinity ? 1000 / Math.min(FREE, screen) : (everyOf(screen, cap) * 1000) / screen;
}

/** Appels observés pour connaître l'écran. */
const SEEN = 24;
/** Relevés de suite avant de croire que la fenêtre est passée sur un écran plus lent. */
const SURE = 4;
/** Décide, à chaque appel du navigateur, si cette image se dessine. */
export class Metronome {
  private last = -Infinity;
  private prev = NaN;
  private gaps: number[] = [];
  /** Durée d'un rafraîchissement (ms) ; 0 tant qu'on ne la connaît pas. */
  private tick = 0;
  private slower = 0;

  /** Fréquence des appels telle qu'elle se mesure, 0 au début. Elle baisse quand la page rame. */
  get hz(): number {
    return this.tick ? 1000 / this.tick : 0;
  }
  /** Fréquence de l'écran, arrondie ; 0 au début. Une page qui rame n'en fait pas un écran lent. */
  screen = 0;

  /** La fenêtre a changé d'écran : tout est à réapprendre. */
  moved(): void {
    this.gaps = [];
    this.tick = this.screen = this.slower = 0;
  }

  private learn(): void {
    // Autour de la médiane, la moyenne : un appel perdu ne compte pas, le tremblement s'efface.
    const { gaps } = this;
    this.gaps = [];
    const mid = [...gaps].sort((a, b) => a - b)[SEEN >> 1]!;
    const near = gaps.filter((g) => Math.abs(g - mid) < mid * 0.25);
    this.tick = near.reduce((n, g) => n + g, 0) / near.length;
    // Des appels réguliers seulement : un chargement haché ne dit rien de l'écran.
    if (near.length <= SEEN * 0.6) return;
    const hz = Math.round(1000 / this.tick);
    const part = this.screen / hz;
    // Une page qui rame saute des rafraîchissements entiers : la moitié ou le tiers de l'écran connu, c'est elle ; autre chose, c'est un autre écran.
    const other = part > 1.04 && Math.abs(part - Math.round(part)) > 0.06;
    this.slower = other ? this.slower + 1 : 0;
    // Au-delà d'un hertz ou deux de tremblement.
    if (hz > this.screen + 2 || this.slower >= SURE) (this.screen = hz), (this.slower = 0);
  }

  due(now: number, fps: number): boolean {
    const gap = now - this.prev;
    this.prev = now;
    if (gap > 0 && gap < 60 && this.gaps.push(gap) === SEEN) this.learn();
    if (fps <= 0) return false;
    if (fps === Infinity) return (this.last = now), true;
    // L'heure de l'écran tremble un peu : une demi-durée de marge, et l'on ne saute jamais une image pour une milliseconde.
    const beat = this.tick ? everyOf(1000 / this.tick, fps) * this.tick : 1000 / fps;
    if (now - this.last < beat - (this.tick ? this.tick / 2 : Math.min(2, beat / 8))) return false;
    this.last = now;
    return true;
  }
}
