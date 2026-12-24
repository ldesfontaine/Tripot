/*
 * La souris du jeu et le plein écran, avec ce que le navigateur se réserve (étude : docs/etudes/reglages-et-menu.md).
 *  - Souris capturée, Échap la libère sans que la page voie la touche : seul le changement de capture le dit.
 *  - Chrome refuse ensuite de la rendre pendant 1,25 s, sauf si c'est la page qui l'a libérée. Redemander en boucle aggrave.
 *  - Échap ne vaut pas un geste du joueur ; une autre touche ou un clic, si.
 */

/** Un peu plus que l'attente de Chrome : trop tôt, elle repart. */
const COOLDOWN = 1350;
/** Sans capture au bout de ce temps, on le dit au joueur plutôt que de faire semblant. */
const GIVE_UP = 6000;

let byPage = false;
/** Rend la souris au joueur. À passer toujours par ici : c'est ce qui distingue notre geste de la touche Échap. */
export function freePointer(): void {
  if (!document.pointerLockElement) return;
  byPage = true;
  document.exitPointerLock();
}

export class Capture {
  private escaped = -Infinity;
  private since = 0;
  private wanted = false;
  private asking = false;
  private timer = 0;

  /** `freed` : la souris n'est plus au jeu ; vrai si c'est le joueur qui l'a voulu, par Échap. */
  constructor(
    private readonly el: HTMLElement,
    private readonly freed: (byPlayer: boolean) => void,
  ) {
    document.addEventListener("pointerlockchange", this.changed);
  }

  get held(): boolean {
    return document.pointerLockElement === this.el;
  }
  /** Le jeu suit déjà la souris, curseur caché, en attendant que le navigateur la rende. */
  get coming(): boolean {
    return this.wanted && !this.held && performance.now() - this.since < GIVE_UP;
  }

  /** La souris va au jeu, dès que le navigateur le permet. */
  take(): void {
    if (this.held) return;
    if (!this.wanted) this.since = performance.now();
    this.wanted = true;
    this.ask();
  }

  /** Une touche ou un clic du joueur : le moment de redemander, si le premier essai a été refusé. */
  gesture(): void {
    if (this.wanted && !this.held) this.ask();
  }

  drop(): void {
    this.wanted = false;
    clearTimeout(this.timer);
    if (this.held) freePointer();
  }

  private ask(): void {
    const wait = this.escaped + COOLDOWN - performance.now();
    clearTimeout(this.timer);
    if (wait > 0) return void (this.timer = window.setTimeout(() => this.wanted && this.ask(), wait));
    if (this.asking) return;
    this.asking = true;
    // La souris telle quelle, sans l'accélération du système, là où le navigateur sait le faire. Les anciens ne rendent rien : le changement de capture le dira.
    const lock = (raw: boolean): Promise<void> => Promise.resolve(this.el.requestPointerLock(raw ? { unadjustedMovement: true } : undefined) as unknown as Promise<void>);
    void lock(true)
      .catch((e: unknown) => (e instanceof DOMException && e.name === "NotSupportedError" ? lock(false) : undefined))
      .catch(() => {})
      .finally(() => (this.asking = false));
  }

  private readonly changed = (): void => {
    if (this.held) {
      byPage = false;
      this.wanted = false;
      return;
    }
    // Le joueur a pressé Échap, ou il est passé sur une autre fenêtre.
    const player = !byPage;
    byPage = false;
    if (player) this.escaped = performance.now();
    this.freed(player && document.hasFocus());
  };

  destroy(): void {
    this.drop();
    document.removeEventListener("pointerlockchange", this.changed);
  }
}

// --- Plein écran ----------------------------------------------------------------------------------------------

interface Keyboard {
  lock?(codes: string[]): Promise<void>;
  unlock?(): void;
}
const keyboard = (): Keyboard | undefined => (navigator as unknown as { keyboard?: Keyboard }).keyboard;

export const fullscreen = (): boolean => document.fullscreenElement !== null;
let leaving = false;

/** En plein écran, Échap revient à la page là où le navigateur le permet : une pression ouvre le menu, une longue sort du plein écran. */
export async function setFullscreen(on: boolean): Promise<void> {
  try {
    if (!on) {
      if (!fullscreen()) return;
      leaving = true;
      keyboard()?.unlock?.();
      return void (await document.exitFullscreen());
    }
    await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    await keyboard()?.lock?.(["Escape"]);
  } catch {
    // Refusé, ou touche Échap gardée par le navigateur : on joue très bien sans.
  }
}

/** Le joueur a quitté le plein écran par Échap : sans verrou du clavier, la page n'a pas vu la touche. */
export function onFullscreenEscape(run: () => void): void {
  document.addEventListener("fullscreenchange", () => {
    if (fullscreen()) return;
    if (!leaving) run();
    leaving = false;
  });
}
