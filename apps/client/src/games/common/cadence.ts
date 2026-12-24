import { capPref, ecoPref } from "./prefs.js";
import { Metronome, beatOf, limitOf, type Situation, type Why } from "./rate.js";

/*
 * À quel rythme dessiner, pour tous les jeux. Un écran à 144 Hz réclame 144 images par seconde ; en faire autant chauffe un portable
 * sans que personne n'y gagne. Une boucle demande donc ici, à chaque appel du navigateur, si cette image-là vaut d'être dessinée.
 *  - plafond choisi, 60 par défaut ; « Économe » : 30 ;
 *  - fenêtre visible mais sans focus : quelques images par seconde ; onglet caché : aucune ;
 *  - `wish` : ce que demande le jeu quand presque rien ne bouge.
 */

export { AWAY, ECO, ECO_PIXELS, Metronome, limitOf, type Situation, type Why } from "./rate.js";

export const now = (): Situation => ({ cap: capPref.get() === "sans limite" ? Infinity : Number(capPref.get()), eco: ecoPref.get() === "oui", focus: document.hasFocus(), hidden: document.hidden });

const CHANGED = "tripot:cadence";
/** Un réglage a changé : les scènes ouvertes le relisent. */
export const announce = (): void => void window.dispatchEvent(new Event(CHANGED));

/** Appels entre deux coups d'œil à l'écran où se trouve la fenêtre. */
const LOOK = 12;
/** L'écran où se trouve la fenêtre : sa taille, sa densité, sa place sur le bureau. */
const placeOf = (): string => {
  const { width = 0, height = 0, availLeft = 0, availTop = 0 } = (window.screen ?? {}) as Partial<Screen> & { availLeft?: number; availTop?: number };
  return [width, height, window.devicePixelRatio, availLeft, availTop].join();
};

/** La cadence d'une scène ouverte. */
export class Cadence {
  private readonly beat = new Metronome();
  private state = now();
  private readonly read = (): void => void (this.state = now());
  private readonly changed = (): void => (this.read(), this.apply());
  private readonly on = ["focus", "blur"] as const;

  /** `apply` : le joueur a changé un réglage ; la scène reprend sa qualité. */
  constructor(private readonly apply: () => void = () => {}) {
    for (const e of this.on) window.addEventListener(e, this.read);
    document.addEventListener("visibilitychange", this.read);
    window.addEventListener(CHANGED, this.changed);
  }
  get limit(): { fps: number; why: Why } {
    return limitOf(this.state);
  }
  get eco(): boolean {
    return this.state.eco;
  }
  /** Joue-t-on vraiment ? Sans focus, la lenteur est voulue : elle ne dit rien de la machine. */
  get playing(): boolean {
    return this.state.focus && !this.state.hidden;
  }
  /** Fréquence de l'écran supposée tant qu'elle ne s'est pas mesurée ; 0 : on n'en sait rien. */
  guess = 0;
  private place = placeOf();
  private calls = 0;
  /** Fréquence de l'écran, connue ou supposée. */
  get hz(): number {
    return this.beat.screen || this.guess;
  }
  /** Le temps dont dispose une image (ms) à la limite choisie, fenêtre au premier plan : c'est lui que la qualité automatique partage. */
  get budget(): number {
    return beatOf(this.state.cap, this.hz);
  }
  /** Faut-il dessiner maintenant ? */
  due(at: number, wish = Infinity): boolean {
    // Le navigateur ne prévient pas quand la fenêtre change d'écran.
    if (++this.calls % LOOK === 0) {
      const place = placeOf();
      if (place !== this.place) (this.place = place), (this.guess = this.hz), this.beat.moved();
    }
    return this.beat.due(at, Math.min(this.limit.fps, wish));
  }
  dispose(): void {
    for (const e of this.on) window.removeEventListener(e, this.read);
    document.removeEventListener("visibilitychange", this.read);
    window.removeEventListener(CHANGED, this.changed);
  }
}

interface Timer {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}
/** Une image mesurée de temps en temps suffit, et ne coûte rien aux autres ; un peu plus souvent quand la qualité cherche sa place. */
const EVERY = 10;
const EAGER = 3;
/** Temps passé par la carte graphique sur une image, quand le navigateur veut bien le dire ; 0 sinon. */
export class GpuClock {
  /** Lissé, pour l'affichage. */
  ms = 0;
  eager = false;
  private fresh: number | null = null;
  private readonly ext: Timer | null;
  private query: WebGLQuery | null = null;
  private count = 0;
  constructor(private readonly gl: WebGL2RenderingContext | null) {
    this.ext = (gl?.getExtension("EXT_disjoint_timer_query_webgl2") as Timer | null) ?? null;
  }
  /** La dernière mesure, une seule fois. */
  take(): number | null {
    const { fresh } = this;
    this.fresh = null;
    return fresh;
  }
  /** L'image change de taille ou de qualité : la mesure en route ne parle plus de celle qui vient. */
  forget(): void {
    if (this.query) this.gl!.deleteQuery(this.query);
    this.query = this.fresh = null;
    this.ms = this.count = 0;
  }
  /** `whole` : cette image est entière. Une image partielle ne dit rien de ce que coûte la scène. */
  around(draw: () => void, whole = true): void {
    const { gl, ext } = this;
    if (!gl || !ext) return draw();
    if (this.query) {
      if (gl.getQueryParameter(this.query, gl.QUERY_RESULT_AVAILABLE)) {
        const ms = Number(gl.getQueryParameter(this.query, gl.QUERY_RESULT)) / 1e6;
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT) && ms > 0) (this.fresh = ms), (this.ms = this.ms ? this.ms + (ms - this.ms) * 0.2 : ms);
        gl.deleteQuery(this.query);
        this.query = null;
      }
      return draw();
    }
    if (!whole || ++this.count % (this.eager ? EAGER : EVERY)) return draw();
    this.query = gl.createQuery();
    if (!this.query) return draw();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, this.query);
    try {
      draw();
    } finally {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
    }
  }
}
