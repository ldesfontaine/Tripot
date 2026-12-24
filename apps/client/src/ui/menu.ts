import type { GameId } from "@tripot/shared";
import "../styles/menu.css";
import { isChatKey } from "./chat.js";
import { h } from "./dom.js";
import { layer, modal } from "./kit.js";
import { freePointer } from "./pointer.js";
import { settingsPage, type SettingsPage, type Tab } from "./settings.js";

/*
 * Le menu, le même dans les quatre jeux : Échap l'ouvre, le logo aussi quand la souris est libre. À gauche la liste et la salle, à droite la partie, qui
 * continue : un réglage se juge en la regardant. Échap recule d'un cran, puis reprend. Hors partie, seule la page des réglages sert.
 */

export interface MenuItem {
  label: string;
  run: () => void;
  /** Reste ouvert après le clic. */
  stay?: boolean;
}
/** Ce que l'écran d'un jeu apporte au menu. */
export interface MenuGame {
  /** Règles du jeu ; vide : pas de page. */
  rules(): Node[];
  /** Ce qu'on perd en quittant maintenant. */
  leaving(): string;
  /** Boutons propres au jeu : le journal d'un plateau. */
  readonly tools?: readonly MenuItem[];
  /** Le menu vient de s'ouvrir, ou de se fermer : le jeu rend la souris et les touches, puis les reprend. */
  menuOpened?(): void;
  menuClosed?(): void;
}
/** Une partie du menu tenue à jour par quelqu'un d'autre : la salle. */
export interface MenuPart {
  el: HTMLElement;
  update(): void;
}
export interface MenuDeps {
  root: HTMLElement;
  /** Le jeu derrière, ou celui qu'on prépare. */
  game(): GameId | null;
  screen(): MenuGame | null;
  title(): string;
  /** La salle en bref, à côté de la liste ; et sa page, pour qui la mène. */
  room?: { card: () => MenuPart; page: () => MenuPart; leads: () => boolean };
  /** Pause, administration… */
  extra?: () => readonly MenuItem[];
  leave(): void;
  /** À l'entraînement, on part sans rien perdre : ni question, ni « partie ». */
  training?: boolean;
}

type Page = "liste" | "reglages" | "regles" | "salle";

export class GameMenu {
  private box: HTMLElement | null = null;
  private pane: HTMLElement | null = null;
  private page: Page = "liste";
  private settings: SettingsPage | null = null;
  private part: MenuPart | null = null;
  private pop: () => void = () => {};
  private drawn = "";
  /** Ouvert droit sur les réglages : reculer referme. */
  private direct = false;

  constructor(private readonly deps: MenuDeps) {}

  get isOpen(): boolean {
    return this.box !== null;
  }

  open(): void {
    if (this.box) return;
    this.start("liste");
  }

  /** Les réglages, à cet onglet ; d'où que l'on vienne. */
  openSettings(tab: Tab = "video"): void {
    if (this.box && this.page === "reglages") return void this.settings?.show(tab);
    this.tab = tab;
    if (this.box) this.show("reglages");
    else (this.direct = true), this.start("reglages");
  }
  private tab: Tab = "video";
  private from: HTMLElement | null = null;

  private start(page: Page): void {
    freePointer();
    const had = document.activeElement;
    this.from = had instanceof HTMLElement && had.matches(":focus-visible") ? had : null;
    if (had instanceof HTMLElement) had.blur();
    this.pane = h("div", { class: "menu-pane", attrs: { role: "dialog", "aria-modal": "true", "aria-label": "Menu", tabindex: -1 } });
    this.box = h("div", { class: `veil menu${this.deps.screen() ? "" : " alone"}` }, this.pane);
    // Un clic sur la partie : on y retourne.
    this.box.addEventListener("pointerdown", (e) => e.target === this.box && (e.preventDefault(), this.close()));
    this.pane.addEventListener("keydown", (e) => this.onKey(e));
    this.deps.root.append(this.box);
    this.pop = layer(() => this.back());
    this.show(page);
    this.deps.screen()?.menuOpened?.();
  }

  /** Referme tout et rend la main au jeu. */
  close(): void {
    if (!this.box) return;
    this.clear();
    this.pop();
    this.box.remove();
    this.box = this.pane = null;
    this.direct = false;
    // Ouvert au clavier depuis un bouton : la main y revient. Sinon elle est au jeu.
    this.from?.focus({ preventScroll: true });
    this.from = null;
    this.deps.screen()?.menuClosed?.();
  }

  /** Échap : la page d'avant, sinon la partie. */
  back(): void {
    if (this.page === "liste" || this.direct || !this.deps.screen()) this.close();
    else this.show("liste");
  }

  /** La salle a changé. */
  update(): void {
    if (!this.box) return;
    if (this.page === "liste") this.list();
    this.part?.update();
  }

  private clear(): void {
    this.settings?.destroy();
    this.settings = null;
    this.part = null;
    this.drawn = "";
  }

  private show(page: Page): void {
    this.clear();
    this.page = page;
    const pane = this.pane!;
    pane.dataset.page = page;
    const heading = (title: string): HTMLElement =>
      h("header", { class: "menu-head" }, h("h1", {}, title), h("button", { class: "link", attrs: { type: "button", title: "Échap" }, on: { click: () => this.back() } }, this.direct || !this.deps.screen() ? "Fermer" : "Retour"));
    if (page === "reglages") {
      this.settings = settingsPage({ game: this.deps.game(), playing: this.deps.screen() !== null, tab: this.tab });
      pane.replaceChildren(heading("Réglages"), this.settings.el);
    } else if (page === "regles") {
      pane.replaceChildren(heading("Règles"), h("div", { class: "menu-body" }, ...(this.deps.screen()?.rules() ?? [])));
    } else if (page === "salle") {
      this.part = this.deps.room?.page() ?? null;
      pane.replaceChildren(heading("Salle"), h("div", { class: "menu-body" }, this.part?.el ?? null));
      this.part?.update();
    } else {
      this.part = this.deps.room?.card() ?? null;
      pane.replaceChildren(h("header", { class: "menu-head" }, h("img", { attrs: { src: "/logo.svg", alt: "", width: 34, height: 34 } }), h("h1", {}, this.deps.title())), h("div", { class: "menu-main" }, h("nav", { class: "menu-list" }), this.part?.el ?? null));
      this.list();
      this.part?.update();
    }
    // Le clavier part du haut de la page, sans rien faire défiler.
    (pane.querySelector<HTMLElement>('.menu-item, [role="tab"][aria-selected="true"]') ?? pane).focus({ preventScroll: true });
  }

  private items(): (MenuItem & { last?: boolean })[] {
    const game = this.deps.screen();
    return [
      { label: "Reprendre", run: () => {} },
      { label: "Réglages", run: () => ((this.tab = "video"), this.show("reglages")), stay: true },
      { label: "Commandes", run: () => ((this.tab = "commandes"), this.show("reglages")), stay: true },
      { label: "Règles", run: () => this.show("regles"), stay: true },
      ...(game?.tools ?? []),
      ...(this.deps.room?.leads() ? [{ label: "Salle", run: () => this.show("salle"), stay: true }] : []),
      ...(this.deps.extra?.() ?? []),
      this.deps.training ? { label: "Quitter l'entraînement", run: () => this.deps.leave(), last: true } : { label: "Quitter la partie", run: () => this.quit(), stay: true, last: true },
    ];
  }

  private list(): void {
    const items = this.items();
    const key = items.map((i) => i.label).join("|");
    if (key === this.drawn) return;
    this.drawn = key;
    const nav = this.pane!.querySelector(".menu-list")!;
    const was = nav.contains(document.activeElement) ? document.activeElement!.textContent : null;
    nav.replaceChildren(
      ...items.map((i) =>
        h("button", { class: `menu-item${i.last ? " last" : ""}`, attrs: { type: "button" }, on: { click: () => (i.stay || this.close(), i.run()) } }, i.label),
      ),
    );
    if (was !== null) [...nav.children].find((b): b is HTMLElement => b.textContent === was)?.focus({ preventScroll: true });
  }

  private quit(): void {
    const close = modal(this.deps.root, "", [
      h("h2", {}, "Quitter la partie ?"),
      h("p", {}, this.deps.screen()?.leaving() || "Tu retournes à l'accueil."),
      h("div", { class: "row end" }, h("button", { class: "btn", on: { click: () => close() } }, "Rester"), h("button", { class: "btn danger", on: { click: () => (close(), this.deps.leave()) } }, "Quitter")),
    ]);
  }

  private onKey(e: KeyboardEvent): void {
    if (this.page !== "liste") return;
    // Le chat s'ouvre d'une touche, d'ici aussi : le menu s'efface devant lui.
    if (isChatKey(e)) return this.close();
    const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    const all = [...this.pane!.querySelectorAll<HTMLElement>(".menu-item")];
    const at = all.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    all[at < 0 ? 0 : (at + d + all.length) % all.length]!.focus();
  }
}
