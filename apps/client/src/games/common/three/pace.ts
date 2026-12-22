/*
 * Qualité automatique : décide du cran d'après le temps réel entre deux images. Descendre est rapide,
 * remonter est prudent, et une remontée ratée rend la suivante plus rare : jamais de va-et-vient.
 * Aucune horloge ici : tout vient des durées reçues, ce qui vaut pour 60, 120 ou 144 Hz.
 */

/** Au-delà de ce temps moyen par image (ms), l'animation n'est plus fluide. */
const SLOW = 21;
/** Au-delà, une seule fenêtre suffit pour descendre. */
const PAINFUL = 34;
/** En deçà, la machine tient la cadence d'un écran à 60 Hz ou mieux. */
const EASY = 17.6;
/** Une fenêtre de mesure : au moins ce temps et ce nombre d'images. */
const WINDOW_MS = 1000;
const WINDOW_FRAMES = 20;
/** Après un changement, le temps que la carte graphique se mette en place. */
const SETTLE_MS = 1500;
/** Temps de mouvement fluide demandé avant de tenter mieux ; doublé puis encore après un échec. */
const PATIENCE_MS = 25_000;
/** Une descente aussi proche d'une remontée la condamne. */
const REGRET_MS = 20_000;
const TRIES = 2;

export class Pace {
  private ms = 0;
  private frames = 0;
  private slowWindows = 0;
  private good = 0;
  private settle = SETTLE_MS;
  private sinceUp = Infinity;
  private patience = PATIENCE_MS;
  private failures = 0;
  /** Meilleur cran encore permis (0 = le plus beau). */
  private best = 0;

  constructor(
    public level: number,
    private readonly worst: number,
  ) {}

  /** Une image en mouvement a duré `ms`. Rend le cran à prendre s'il doit changer, sinon null. */
  frame(ms: number): { level: number; urgent: boolean } | null {
    this.sinceUp += ms;
    if (this.settle > 0) {
      this.settle -= ms;
      return null;
    }
    this.ms += ms;
    this.frames++;
    if (this.ms < WINDOW_MS || this.frames < WINDOW_FRAMES) {
      // Très lent : inutile d'attendre vingt images pour le savoir.
      if (this.ms < WINDOW_MS * 1.5) return null;
    }
    const mean = this.ms / this.frames;
    const spent = this.ms;
    this.ms = this.frames = 0;
    if (mean > SLOW) {
      this.good = 0;
      this.slowWindows++;
      const urgent = mean > PAINFUL;
      if (this.level < this.worst && (urgent || this.slowWindows >= 2)) return { level: this.level + 1, urgent };
      return null;
    }
    this.slowWindows = 0;
    // Une seconde un peu moins fluide fait reculer la remontée, sans tout effacer.
    this.good = mean <= EASY ? this.good + spent : Math.max(0, this.good - spent);
    return this.good >= this.patience && this.level > this.best ? { level: this.level - 1, urgent: false } : null;
  }

  /** Le cran a vraiment changé (l'écran choisit le moment). */
  moved(level: number): void {
    if (level < this.level) this.sinceUp = 0;
    else if (level > this.level && this.sinceUp < REGRET_MS) {
      this.patience *= 3;
      if (++this.failures >= TRIES) this.best = level;
      this.sinceUp = Infinity;
    }
    this.level = level;
    this.ms = this.frames = this.slowWindows = this.good = 0;
    this.settle = SETTLE_MS;
  }
}

/** Cran de départ d'après le nom de la carte graphique : une puce intégrée part du bas et remonte si elle peut. */
export function firstLevel(gpu: string, worst: number): number {
  if (/swiftshader|llvmpipe|basic render|software/i.test(gpu)) return worst;
  if (/geforce|quadro|rtx|gtx|radeon (rx|pro)|\barc\b.*\b[ab]\d{3}|apple/i.test(gpu)) return 0;
  return /intel|iris|uhd|vega|radeon|adreno|mali|powervr/i.test(gpu) ? worst : Math.min(1, worst);
}

/** Rapport de rendu : densité de l'écran, plafonnée en densité et en nombre de pixels calculés. */
export function pixelRatio(w: number, h: number, dpr: number, cap: { ratio: number; pixels: number }): number {
  return Math.min(dpr, cap.ratio, Math.sqrt(cap.pixels / Math.max(1, w * h)));
}
