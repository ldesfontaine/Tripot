import { Cadence, ECO_PIXELS, GpuClock } from "../cadence.js";
import { FAST, qualityPref, type Quality } from "../prefs.js";
import { firstLevel } from "../three/pace.js";
import { Governor, readMemory, type Move, type Rung } from "./governor.js";

/*
 * La qualité d'une scène, la même pour les quatre jeux : elle lit le choix du joueur, mesure la carte graphique, demande au régulateur (governor.ts) combien
 * de pixels et quel cran, applique au bon moment et sans saut, et retient le résultat pour la fois suivante. Une scène dit seulement ce que ses crans
 * coûtent à peu près, et sait se mettre à l'un d'eux.
 */

type Level = Exclude<Quality, "auto">;
const LEVELS: readonly Level[] = ["haute", "moyenne", "basse"];
const LIGHT = 2;
/** Choisis à la main : densité au plus, et pixels. « Haute » va jusqu'à la densité propre au jeu. */
const FIXED = [
  { ratio: Infinity, pixels: 9_000_000 },
  { ratio: 1, pixels: 2_100_000 },
  { ratio: 1, pixels: 1_300_000 },
] as const;
const MOST = 9_000_000;
/** Un dessin fait par le processeur : il n'y a pas de carte. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render|software/i;
/** Un changement de cran attend un moment calme, mais pas indéfiniment si l'image rame (ms) ; et le temps laissé à la compilation du cran suivant. */
const HOLD_MS = 4000;
const COMPILE_MS = 800;
const FADE_MS = 450;
/** Au-delà, un changement de taille se verrait : il passe sous un court fondu. */
const JUMP = 1.35;

export interface Scene {
  /** Barreaux, du plus beau au plus léger. Les trois premiers sont haute, moyenne et basse ; les suivants allègent encore la basse. */
  rungs: readonly Rung[];
  /** Noms de ses souvenirs : ce que l'automatique a trouvé, et le cran seul (préchargement). */
  key: string;
  oldKey: string;
  /** Densité d'écran au-delà de laquelle ce jeu n'y gagne rien. */
  density: number;
  /** Cran de départ au plus léger, sans souvenir ni nom de carte connu. */
  humble: number;
  /** Place dans la page. */
  room(): { w: number; h: number };
  /** Prend ce cran et cette taille ; `clean` : la scène peut être agrandie proprement. Rend les pixels réels. */
  set(rung: number, pixels: number, clean: boolean): number;
  /** Prépare un cran sans rien montrer. */
  warm?(rung: number): void;
  /** Redessine l'image en cours, juste avant de la photographier pour le fondu ; absent : le changement est immédiat. */
  redraw?(): void;
}

export class AutoQuality {
  rung = 0;
  pixels = 1;
  readonly cadence: Cadence;
  readonly clock: GpuClock;
  private governor: Governor | null = null;
  private pending: (Move & { since: number; wait: number }) | null = null;
  private mode = "";
  private saved = "";
  /** Temps d'une image pour lequel la taille en cours a été choisie (ms). */
  private beat = 0;

  constructor(
    private readonly scene: Scene,
    private readonly gl: WebGL2RenderingContext | null,
  ) {
    this.clock = new GpuClock(gl);
    this.cadence = new Cadence(() => this.read());
  }

  get level(): Level {
    return LEVELS[Math.min(LIGHT, this.rung)]!;
  }
  /** Le joueur nous laisse choisir. */
  get auto(): boolean {
    return this.mode.startsWith("auto");
  }

  /** Relit le choix du joueur. Le même qu'avant : rien ne repart de zéro, seule la limite d'images a pu changer. */
  read(): void {
    const q = qualityPref.get();
    const eco = this.cadence.eco;
    const mode = `${q}|${eco}`;
    if (mode === this.mode) return this.refit();
    this.mode = mode;
    this.pending = null;
    this.governor = null;
    if (q === "auto" && !eco && !FAST) this.governor = this.begin();
    else this.rung = FAST || eco || q === "auto" ? LIGHT : LEVELS.indexOf(q);
    this.refit();
  }

  private begin(): Governor | null {
    const { rungs, key, oldKey, humble } = this.scene;
    const { gl } = this;
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    const card = String(gl?.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
    const old = localStorage.getItem(oldKey);
    const known = old !== null && Number(old) in LEVELS ? Number(old) : null;
    // Pas de carte : le plus léger, pour de bon.
    if (SOFTWARE.test(card) && (known ?? LIGHT) >= LIGHT) return (this.rung = rungs.length - 1), null;
    const memory = readMemory(localStorage.getItem(key), rungs.length);
    if (memory?.hz) this.cadence.guess = memory.hz;
    const g = new Governor(rungs, known ?? Math.min(humble, firstLevel(card, LIGHT)), memory);
    this.rung = g.rung;
    return g;
  }

  /** Pixels que ce cran sait remplir ici. */
  private roomOf(ratio: number, pixels: number): number {
    const { w, h } = this.scene.room();
    return Math.min(MOST, pixels, w * h * Math.min(window.devicePixelRatio || 1, this.scene.density, ratio) ** 2);
  }

  /** La place dans la page, la limite d'images ou le choix ont changé : tout se remet à la bonne taille. */
  refit(): void {
    const { governor: g, scene } = this;
    if (g) {
      this.beat = this.cadence.budget;
      const s = g.fit(scene.rungs.map(() => this.roomOf(Infinity, MOST)), this.beat);
      return this.apply(s.rung, s.pixels);
    }
    const tier = Math.min(LIGHT, this.rung);
    const { ratio, pixels } = FIXED[tier]!;
    this.apply(this.rung, this.roomOf(ratio, this.cadence.eco ? ECO_PIXELS : pixels));
  }

  private apply(rung: number, pixels: number): void {
    const was = this.rung;
    this.rung = rung;
    this.pixels = this.scene.set(rung, pixels, rung < LIGHT && !FAST);
    this.clock.forget();
    this.governor?.moved({ rung, pixels: this.pixels });
    if (this.governor && was !== rung) localStorage.setItem(this.scene.oldKey, String(Math.min(LIGHT, rung)));
  }

  /** Un autre lieu : la carte n'a plus le même travail, on vérifie sans attendre. */
  search(): void {
    this.governor?.search();
  }

  /**
   * Avant de dessiner une image. `paced` : elle vient aussi vite que la machine et la limite le permettent ; `whole` : celle d'avant était entière, elle a
   * pu se mesurer ; `quiet` : rien d'important ne se joue ; `cpu` : temps du processeur par image (ms).
   */
  step(now: number, o: { dt: number; paced: boolean; whole: boolean; quiet: boolean; cpu: number }): void {
    const g = this.governor;
    if (!g) return;
    if (this.pending) return this.settle(now, o.quiet);
    // L'écran vient d'être connu, plus rapide qu'on ne croyait.
    if (Math.abs(this.cadence.budget / this.beat - 1) > 0.05) return this.refit();
    if (!o.whole) return;
    if (!this.cadence.playing) return void this.clock.take();
    const move = g.frame({ dt: o.dt, paced: o.paced, gpu: this.clock.take(), cpu: o.cpu });
    this.clock.eager = g.searching;
    if (!move) return this.keep();
    const jump = Math.max(move.pixels / this.pixels, this.pixels / move.pixels);
    // Sous la basse, un barreau s'efface déjà en fondu : ce n'est pas un autre cran.
    const same = Math.min(LIGHT, move.rung) === Math.min(LIGHT, this.rung);
    if (!this.scene.redraw || (same && jump < JUMP)) return this.apply(move.rung, move.pixels);
    const warm = !same && !!this.scene.warm;
    if (warm) this.scene.warm!(move.rung);
    this.pending = { ...move, since: now, wait: warm ? COMPILE_MS : 0 };
  }
  /** Une image encore à faire : la scène ne doit pas s'endormir avant. */
  get waiting(): boolean {
    return this.pending !== null;
  }

  /** Change entre deux images, sous un court fondu, à un moment calme ; une image qui rame n'attend pas. */
  private settle(now: number, quiet: boolean): void {
    const p = this.pending!;
    if (now - p.since < p.wait) return;
    const lighter = p.rung > this.rung || (p.rung === this.rung && p.pixels < this.pixels);
    if (!quiet && !(lighter && (p.urgent || now - p.since > HOLD_MS))) return;
    this.pending = null;
    const live = this.gl!.canvas as HTMLCanvasElement;
    this.scene.redraw!();
    const still = document.createElement("canvas");
    still.width = live.width;
    still.height = live.height;
    still.getContext("2d")!.drawImage(live, 0, 0);
    Object.assign(still.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" });
    live.after(still);
    void still.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: "ease-out" }).finished.finally(() => still.remove());
    this.apply(p.rung, p.pixels);
  }

  /** Retient ce qui a été trouvé ; de petits écarts ne valent pas d'écrire. */
  private keep(): void {
    const found = this.governor!.recall();
    if (!found) return;
    const m = { ...found, hz: this.cadence.hz };
    const rough = `${m.hz}|${m.rung}|${Math.round(Math.log(m.pixels) * 20)}|${Math.round(m.cost)}|${Math.round(m.beat)}`;
    if (rough === this.saved) return;
    this.saved = rough;
    localStorage.setItem(this.scene.key, JSON.stringify(m));
  }

  dispose(): void {
    this.cadence.dispose();
  }
}
