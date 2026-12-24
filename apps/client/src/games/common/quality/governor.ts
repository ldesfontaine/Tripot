import { Pace } from "../three/pace.js";

/*
 * La qualité automatique, sans navigateur : combien de pixels, et quel cran, pour que la carte graphique travaille la moitié du temps dont elle dispose.
 * L'autre moitié, c'est le silence du portable et la marge d'une scène plus chargée.
 *
 * Une seule grandeur commande : le `travail` d'une image, des pixels pesés par ce que coûte leur cran. `plan` le traduit : le plus beau cran qui garde
 * assez de pixels, et tous les pixels que ce travail permet. La mesure dit s'il en faut plus ou moins :
 *  - au début, quelques sauts francs, jusqu'à la bonne taille ;
 *  - ensuite, plus rien ne bouge tant que la carte reste dans une large bande ; en sortir par le haut se corrige vite, par le bas avec patience, et une
 *    montée regrettée rend la suivante plus rare : pas de va-et-vient.
 *
 * Sans temps de carte (le navigateur ne le dit pas, ou il ment), on ne sait que si les images arrivent à l'heure : `Pace` décide, cran par cran.
 * Aucune horloge ici : tout vient des durées reçues.
 */

/** Part du temps d'une image que la carte doit occuper ; au-delà de HOT on allège, en deçà de COOL il y a de quoi faire mieux. */
export const SHARE = 0.5;
const HOT = 0.66;
const COOL = 0.38;
/** Presque plus de marge : on n'attend pas une seconde mesure. */
const HURT = 0.92;
/** Le processeur, lui, se soulage en montrant moins de choses, pas moins de pixels. */
const CPU_HOT = 0.7;
const CPU_COOL = 0.35;
/** Le moins qu'on dessine, même sur la plus faible des cartes. */
export const LEAST = 900_000;

/** Mesures par décision, et durée au moins (ms) : au début, puis en régime. */
const SAMPLES = 8;
const FIRST_MS = 450;
const STEADY_MS = 1600;
/** Après un changement, le temps que la carte se remette en place (ms). */
const SETTLE_MS = 350;
/** Sauts permis au début. */
const LEAPS = 6;
/** Temps passé au frais avant de monter (ms), au moins et au plus ; une descente aussi proche d'une montée la condamne. */
const PATIENCE = 5000;
const PATIENCE_MAX = 600_000;
const REGRET_MS = 90_000;
/** Images sans une seule mesure avant de s'en passer. */
const DEAF = 150;
/** Durée moyenne d'une image au-delà de laquelle le jeu rame, quoi que dise la carte (ms), et fenêtres de suite pour ne plus la croire. */
const PAINFUL = 34;
const LIES = 3;
/** Un écart plus petit ne vaut pas de toucher à l'image. */
const WORTH = 0.08;

/** Un cran, du point de vue du calcul : ce que coûte un de ses pixels, et combien il en faut pour le mériter. */
export interface Rung {
  /** Coût d'un pixel, en gros ; la mesure le corrige. Le plus léger vaut 1. */
  weight: number;
  /** Moins de pixels que cela : mieux vaut le cran d'en dessous, plus net. */
  floor: number;
  /** Pixels sans mesure de la carte. */
  blind: number;
}
export interface Setting {
  rung: number;
  pixels: number;
}
/** Ce qu'on retient d'une partie à l'autre. */
export interface Memory extends Setting {
  /** Temps de la carte à ce réglage (ms), et temps d'une image alors. */
  cost: number;
  beat: number;
  weights: number[];
  /** Fréquence de l'écran d'alors. */
  hz?: number;
}
export interface Move extends Setting {
  /** L'image rame : on n'attend pas un moment calme. */
  urgent: boolean;
}
export interface Beat {
  /** Temps écoulé depuis l'image d'avant (ms). */
  dt: number;
  /** L'image d'avant remonte à ce temps parce que la machine n'a pas fait mieux, et non parce qu'on n'en voulait pas plus. */
  paced: boolean;
  /** Temps de la carte pour une image entière, s'il vient d'arriver (ms). */
  gpu: number | null;
  /** Temps du processeur pour préparer une image (ms). */
  cpu: number;
}

const clamp = (v: number, low: number, high: number): number => Math.max(low, Math.min(high, v));

/**
 * Le réglage pour ce travail. `room` : pixels que chaque cran sait remplir sur cet écran. `now` : le cran en cours, qu'on ne quitte pas pour un rien.
 */
export function plan(work: number, rungs: readonly Rung[], weights: readonly number[], room: readonly number[], now = -1, best = 0): Setting {
  const last = rungs.length - 1;
  for (let i = best; i < last; i++) {
    const pixels = Math.min(room[i]!, work / weights[i]!);
    // Sur un petit écran, les trois quarts de ses pixels suffisent.
    const floor = Math.min(rungs[i]!.floor, room[i]! * 0.75) * (now < 0 ? 1 : i >= now ? 0.85 : 1.08);
    if (pixels >= floor) return { rung: i, pixels };
  }
  return { rung: last, pixels: clamp(work / weights[last]!, Math.min(LEAST, room[last]!), room[last]!) };
}

export class Governor {
  rung: number;
  pixels: number;
  /** Il cherche encore sa place : les changements sont francs, et la carte se mesure plus souvent. */
  searching = true;
  private readonly weights: number[];
  /** Crans dont le poids vient d'une mesure, ici ou la fois d'avant. */
  private readonly weighed = new Set<number>();
  private room: number[] = [];
  private beat = 1000 / 60;

  private samples: number[] = [];
  private elapsed = 0;
  private settle = SETTLE_MS;
  private leaps = 0;
  /** Une bonne taille est déjà connue. */
  private sure: boolean;
  private hot = 0;
  private cool = 0;
  private patience = PATIENCE;
  private sinceUp = Infinity;
  private unseen = 0;
  /** Temps entre deux images, et du processeur : sommes de la fenêtre en cours. */
  private paced = { ms: 0, cpu: 0, n: 0 };
  private lies = 0;
  private busy = 0;
  private idle = 0;
  /** Meilleur cran permis par le processeur. */
  private best = 0;
  /** Coût d'avant le dernier changement de cran, pour apprendre ce que pèse le nouveau. */
  private before: { rung: number; each: number } | null = null;
  private cost = 0;
  /** Sans mesure : la cadence seule décide. */
  private pace: Pace | null = null;

  /** `start` : cran de départ sans souvenir. */
  constructor(
    private readonly rungs: readonly Rung[],
    start: number,
    private readonly memory: Memory | null = null,
  ) {
    this.weights = rungs.map((r, i) => (memory && memory.weights.length === rungs.length ? clamp(memory.weights[i]!, r.weight * 0.4, r.weight * 4) : r.weight));
    this.rung = memory ? clamp(Math.round(memory.rung), 0, rungs.length - 1) : start;
    this.pixels = memory?.pixels ?? rungs[start]!.blind;
    this.sure = memory !== null;
    if (memory) rungs.forEach((_, i) => this.weighed.add(i));
  }

  /** Vrai quand la carte ne dit pas son temps, ou qu'on ne la croit plus. */
  get blind(): boolean {
    return this.pace !== null;
  }

  /** L'écran, ou la limite d'images, vient d'être connu ou de changer. Rend le réglage à prendre tout de suite. */
  fit(room: readonly number[], beat: number): Setting {
    const first = this.room.length === 0;
    const was = this.beat;
    this.room = [...room];
    this.beat = beat;
    if (this.pace) return this.take({ rung: this.rung, pixels: Math.min(this.rungs[this.rung]!.blind, room[this.rung]!) });
    if (first && this.memory) {
      const { cost } = this.memory;
      const { work } = this;
      // La même carte, peut-être pour une autre limite d'images : son coût connu dit le reste.
      const settled = !cost || (cost / beat > COOL && cost / beat < HOT);
      this.take(settled ? this.keep(this.pixels) : plan(work * clamp((SHARE * beat) / cost, 0.25, 4), this.rungs, this.weights, room));
      this.cost = (cost * this.work) / work;
    } else if (!first && Math.abs(beat / was - 1) > 0.05) {
      this.search();
      // Rien de mesuré encore : on garde, la mesure dira.
      this.take(this.cost ? plan(this.work * clamp((SHARE * beat) / this.cost, 0.25, 4), this.rungs, this.weights, room, this.rung, this.best) : this.keep(this.pixels));
    } else this.take(this.keep(this.pixels));
    return { rung: this.rung, pixels: this.pixels };
  }
  private keep(pixels: number): Setting {
    return { rung: this.rung, pixels: clamp(pixels, Math.min(LEAST, this.room[this.rung]!), this.room[this.rung]!) };
  }
  private take(s: Setting): Setting {
    if (s.rung !== this.rung || Math.abs(s.pixels / this.pixels - 1) > 0.02) this.reset();
    this.rung = s.rung;
    this.pixels = s.pixels;
    return s;
  }

  /** Un autre lieu, une autre scène : ce qu'on sait reste, mais on vérifie plus vite. */
  search(): void {
    this.searching = true;
    this.leaps = 0;
    this.reset();
  }

  private get work(): number {
    return this.weights[this.rung]! * this.pixels;
  }

  /** Une image vient de se dessiner. Rend le réglage à prendre, s'il doit changer. */
  frame(b: Beat): Move | null {
    if (b.dt > 400 || !this.room.length) return null;
    this.sinceUp += b.dt;
    if (this.settle > 0) {
      this.settle -= b.dt;
      return null;
    }
    if (this.pace) return b.paced ? this.byPace(b) : null;
    this.elapsed += b.dt;
    if (b.paced) (this.paced.ms += b.dt), (this.paced.cpu += b.cpu), this.paced.n++;
    if (b.gpu !== null && b.gpu > 0) this.samples.push(b.gpu), (this.unseen = 0);
    else if (++this.unseen > DEAF) return this.goBlind();
    if (this.elapsed < (this.searching ? FIRST_MS : STEADY_MS) || this.samples.length < SAMPLES) return this.overdue();
    return this.judge();
  }

  /** Le jeu rame au point que les mesures tardent : inutile d'en attendre huit pour savoir que c'est trop. */
  private overdue(): Move | null {
    const { ms, n } = this.paced;
    return this.elapsed > STEADY_MS && this.samples.length >= 3 && n > 0 && ms / n > PAINFUL ? this.judge() : null;
  }

  private judge(): Move | null {
    // Trois images sur quatre tiennent dans ce temps : pour choisir une taille ou monter, une carte irrégulière se juge sur ses mauvais moments.
    const sorted = this.samples.sort((x, y) => x - y);
    const at = (k: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * k))]!;
    const cost = at(0.75);
    const load = cost / this.beat;
    // Pour descendre, c'est l'image ordinaire qui compte : une scène lourde qui passe n'y suffit pas.
    const usual = at(0.5) / this.beat;
    const spent = this.elapsed;
    const { ms, cpu, n } = this.paced;
    const mean = n ? ms / n : 0;
    const cpuLoad = n ? cpu / n / this.beat : 0;
    this.samples = [];
    this.elapsed = 0;
    this.paced = { ms: 0, cpu: 0, n: 0 };
    this.cost = cost;
    this.learn(cost);

    // Le jeu rame, et ni la carte ni le processeur ne disent pourquoi : sa mesure ne vaut rien ici.
    this.lies = n > 5 && mean > Math.max(PAINFUL, this.beat * 1.6) && load < 0.6 && cpuLoad < 0.6 ? this.lies + 1 : 0;
    if (this.lies >= LIES) return this.goBlind();

    const relief = this.relieve(cpuLoad, n > 5, spent);
    if (relief) return relief;
    return this.searching ? this.leap(load) : this.hold(load, usual, spent);
  }

  /** Ce que pèse vraiment le cran où l'on vient d'arriver, d'après celui d'où l'on vient. */
  private learn(cost: number): void {
    const each = cost / this.pixels;
    if (this.before && this.before.rung !== this.rung && this.before.each > 0) {
      const { weight } = this.rungs[this.rung]!;
      const was = this.weights[this.rung]!;
      const seen = this.weights[this.before.rung]! * (each / this.before.each);
      const now = clamp(Math.sqrt(was * seen), weight * 0.4, weight * 4);
      this.weighed.add(this.rung).add(this.before.rung);
      // Les crans jamais essayés gardent leur rapport avec celui-ci.
      this.weights.forEach((w, i) => !this.weighed.has(i) && (this.weights[i] = (w * now) / was));
      this.weights[this.rung] = now;
    }
    this.before = { rung: this.rung, each };
  }

  /** Au début : droit au but, d'après la mesure. */
  private leap(load: number): Move | null {
    // Une taille déjà trouvée, la fois d'avant ou dans le lieu d'avant, est bonne si elle tombe dans la bande ; sinon, on vise plus juste.
    const [low, high] = this.sure && !this.leaps ? [COOL, HOT] : [SHARE * 0.91, SHARE * 1.12];
    const top = this.rung <= this.best && this.pixels >= this.room[this.rung]! * 0.99;
    const bottom = this.rung === this.rungs.length - 1 && this.pixels <= Math.min(LEAST, this.room[this.rung]!) * 1.01;
    if ((load < low && top) || (load > high && bottom) || ++this.leaps > LEAPS) return this.found();
    const right = load >= low && load <= high;
    // La bonne taille, reste à savoir si un plus beau cran la mérite. Il se choisit ici sans égard pour celui qu'on a : où qu'on parte, on arrive au même endroit.
    if (right && ((this.sure && this.leaps === 1) || plan(this.work, this.rungs, this.weights, this.room, -1, this.best).rung === this.rung)) return this.found();
    // Le coût n'est jamais tout à fait proportionnel aux pixels : en montant, on garde un peu de réserve.
    const k = right ? 1 : SHARE / load;
    const next = plan(this.work * clamp(k > 1 ? k ** 0.85 : k, 0.2, 3), this.rungs, this.weights, this.room, -1, this.best);
    return this.worth(next) ? { ...next, urgent: load > HURT } : this.found();
  }
  private found(): null {
    this.searching = false;
    this.sure = true;
    return null;
  }

  /** En régime : une large bande où rien ne bouge. */
  private hold(load: number, usual: number, spent: number): Move | null {
    if (usual > HOT) {
      this.cool = 0;
      if (++this.hot < 2 && usual <= HURT) return null;
      this.hot = 0;
      if (this.sinceUp < REGRET_MS) this.patience = Math.min(PATIENCE_MAX, this.patience * 3);
      this.sinceUp = Infinity;
      return this.go(clamp(SHARE / load, 0.4, 1), usual > HURT);
    }
    this.hot = 0;
    if (load >= COOL) {
      this.cool = Math.max(0, this.cool - spent);
      return null;
    }
    this.cool += spent;
    if (this.cool < this.patience) return null;
    this.cool = 0;
    const move = this.go(Math.min(1.45, (SHARE / load) ** 0.85), false, true);
    if (move) this.sinceUp = 0;
    return move;
  }

  /** `k` : combien de travail en plus ou en moins. `gentle` : un cran à la fois. */
  private go(k: number, urgent: boolean, gentle = false): Move | null {
    let next = plan(this.work * k, this.rungs, this.weights, this.room, this.rung, this.best);
    if (gentle && next.rung < this.rung - 1) next = { rung: this.rung - 1, pixels: Math.min(this.room[this.rung - 1]!, (this.work * k) / this.weights[this.rung - 1]!) };
    return this.worth(next) ? { ...next, urgent } : null;
  }
  /** De quoi toucher à l'image ? Un petit écart, non, sauf s'il ne manquait qu'un rien pour être à la pleine finesse. */
  private worth(s: Setting): boolean {
    if (s.rung !== this.rung || Math.abs(s.pixels / this.pixels - 1) >= WORTH) return true;
    return s.pixels > this.pixels * 1.01 && s.pixels >= this.room[this.rung]! * 0.999;
  }

  /** Le processeur est à la peine : un cran plus léger lui donne moins de choses à dessiner. */
  private relieve(load: number, known: boolean, spent: number): Move | null {
    if (!known) return null;
    this.busy = load > CPU_HOT ? this.busy + 1 : 0;
    this.idle = load < CPU_COOL ? this.idle + spent : 0;
    if (this.best > 0 && this.idle > 60_000) this.best--, (this.idle = 0);
    if (this.busy < 2 || this.rung >= this.rungs.length - 1) return null;
    this.busy = 0;
    this.best = this.rung + 1;
    return { rung: this.best, pixels: Math.min(this.room[this.best]!, this.pixels), urgent: load > 1.2 };
  }

  private goBlind(): Move | null {
    this.pace = new Pace(this.rung, this.rungs.length - 1);
    this.searching = false;
    const pixels = Math.min(this.room[this.rung]!, this.rungs[this.rung]!.blind);
    return Math.abs(pixels / this.pixels - 1) > 0.02 ? { rung: this.rung, pixels, urgent: false } : null;
  }
  private byPace(b: Beat): Move | null {
    // Au-delà de 60 images par seconde, on ne demande pas mieux : la cadence ne dit rien de la marge.
    const beat = Math.max(1000 / 60, this.beat);
    const next = this.pace!.frame(b.dt, beat, b.cpu / beat);
    return next && { rung: next.level, pixels: Math.min(this.room[next.level]!, this.rungs[next.level]!.blind), urgent: next.urgent };
  }

  /** Le réglage est vraiment en place ; `pixels` : ce que l'écran a pu en faire. */
  moved(s: Setting): void {
    if (this.pace && s.rung !== this.rung) this.pace.moved(s.rung);
    this.rung = s.rung;
    this.pixels = s.pixels;
    this.reset();
  }
  private reset(): void {
    this.samples = [];
    this.elapsed = this.hot = this.cool = this.unseen = 0;
    this.paced = { ms: 0, cpu: 0, n: 0 };
    this.settle = SETTLE_MS;
  }

  /** À retenir, une fois la place trouvée ; null tant qu'il cherche. */
  recall(): Memory | null {
    return this.searching ? null : { rung: this.rung, pixels: Math.round(this.pixels), cost: this.pace ? 0 : Number(this.cost.toFixed(2)), beat: Number(this.beat.toFixed(2)), weights: this.weights.map((w) => Number(w.toFixed(3))) };
  }
}

/** Un souvenir gardé en texte ; illisible, ou d'une version qui rangeait ses crans autrement : aucun. */
export function readMemory(text: string | null, rungs: number): Memory | null {
  try {
    const m = JSON.parse(text ?? "null") as Memory | null;
    const sound = m && [m.rung, m.pixels, m.cost, m.beat, ...m.weights].every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0);
    return sound && m.weights.length === rungs && m.weights.every((w) => w > 0) && m.rung < rungs && m.pixels > 100_000 && m.beat > 1 ? m : null;
  } catch {
    return null;
  }
}
