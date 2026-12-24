import type { ClientState } from "../../net/client.js";
import { sfx } from "../../sound.js";
import { clear, dot, h, typo } from "../../ui/dom.js";
import { modal } from "../../ui/kit.js";
import type { MenuItem } from "../../ui/menu.js";
import { enter, leave, reconcile, same } from "../../ui/motion.js";
import { youTag } from "../../ui/you.js";
import type { GameScreen, GameScreenDeps } from "../registry.js";
import { FAST, SPEEDS, onSetting, sizePref, speedPref } from "./prefs.js";
import type { Stage3D } from "./three/stage3d.js";

/*
 * Écran commun aux jeux de plateau. Le serveur envoie (vue, événements) : on rejoue les événements
 * en animation, dans l'ordre, puis on se cale sur la vue. Un jeu n'apporte que son plateau, ses
 * actions et ses textes.
 *
 * Le plateau occupe toute la surface. Restent affichés, posés sur le décor : à qui le tour, l'argent
 * de chacun, l'action du moment. Le reste vient quand il sert (fiche de décision, offre reçue) ou à la
 * demande (dossier d'un joueur, journal). La caméra se recadre sur la place laissée libre.
 *
 * Une animation ne retient jamais une décision : on décide sur la dernière vue reçue. Seul ce qui la
 * dévoilerait (mes dés, mon pion, ma carte) la garde un instant, et se passe d'un geste.
 */

interface BasePlayer {
  id: string;
  name: string;
  color: number;
  cash: number;
}

export interface BoardView<E> {
  players: BasePlayer[];
  turn: number;
  log: E[];
  ended: { winner: string | null; ranking: string[] } | null;
}

/** Ce que l'écran attend d'un plateau 3D. */
export interface BoardStage<V> extends Stage3D {
  sync(view: V): void;
  /** Portrait du pion d'un joueur, dessiné une fois. */
  portrait(pid: string): HTMLCanvasElement | null;
  /** Les dés retournent à la table : le serveur a refusé le lancer. */
  stopShake(): void;
  celebrate(pid: string): Promise<void>;
  /** Fait ressortir tout ce qui est à un joueur ; null : personne. */
  spotlight?(pid: string | null): void;
}

interface Batch<V, E> {
  view: V;
  events: E[];
  /** Prochain événement à raconter. */
  next: number;
  /** À solder sans animation. */
  skip: boolean;
}

export interface Tag {
  text: string;
  warn?: boolean;
  title?: string;
}

/** Ce qu'on montre d'un joueur : ses alertes en permanence, le reste dans son dossier. */
export interface SeatInfo {
  /** Ce qu'il tient en main, visible sous son argent. */
  hand?: Node | null;
  /** Visibles en permanence, donc rares : absent, retenu, a fini. */
  tags: Tag[];
  out: boolean;
  /** Dossier, au survol ou au clic. */
  worth: string;
  body: (Node | null)[];
  /** Change quand le dossier doit être refait. */
  key: string;
}

interface Seat {
  li: HTMLElement;
  chip: HTMLElement;
  face: HTMLElement;
  tags: HTMLElement;
  cash: HTMLElement;
  worth: HTMLElement;
  body: HTMLElement;
  key: string;
}

/** Lignes de journal gardées à l'écran. */
const LOG_LINES = 120;
/** Vitesse de rattrapage selon le nombre de coups en attente ; un seul coup d'avance ne presse rien. */
const HASTE = [1, 1, 1.35, 1.8, 2.4, 3.2, 4];
/** Un double clic sur « Lancer » ne doit pas passer l'animation qu'il vient de lancer. */
const SKIP_GUARD = 700;
/** Au-delà, on ne rejoue plus : on saute à l'état courant (retour d'un long sommeil). */
const MAX_LAG = 8;
/** Secondes avant le tour automatique d'un joueur inactif où l'avertissement apparaît. */
const IDLE_WARNING = 30;
/** Place gardée libre autour du plateau (px) : colonnes de gauche et de droite, fiche de décision, sous-titre. */
const PLAYERS = 188;
const ACTION = 176;
const SHEET = 348;
const CAPTION = 40;
/** Durée d'affichage du dernier événement (ms). */
const CAPTION_MS = 6500;

export abstract class BoardScreen<V extends BoardView<E>, E, M extends { k: string }, B extends BoardStage<V>> implements GameScreen {
  readonly el: HTMLElement;
  protected board: B | null = null;
  protected view: V | null = null;
  protected busy = false;
  private destroyed = false;
  private queue: Batch<V, E>[] = [];
  private current: Batch<V, E> | null = null;
  private movedAt = 0;
  private passCard: (() => void) | null = null;
  private cheered = false;
  private readonly rolls = new Map<string, number>();
  private readonly cashShown = new Map<string, number>();
  private readonly seats = new Map<string, Seat>();
  private readonly cleanups: (() => void)[] = [];
  private roomKey = "";
  private closeModal: (() => void) | null = null;
  private endShown = false;

  protected readonly stageBox = h("div", { class: "table-stage" });
  private readonly turnBox = h("div", { class: "turn-title" });
  /** Consigne : sous le titre, ou en tête de la fiche quand il y a une décision à prendre. */
  private readonly hintBox = h("p", { class: "turn-hint" });
  /** Compte à rebours (absence, enchère) : seul ce texte change à chaque seconde. */
  private readonly alarm = h("p", { class: "idle-alarm", attrs: { role: "alert", hidden: true } });
  private readonly clockBox = h("p", { class: "turn-clock", attrs: { hidden: true } });
  private readonly live = h("div", { class: "actions" });
  /** Où `renderActions` dépose ses boutons : un brouillon, comparé ensuite à ce qui est affiché. */
  protected actions = this.live;
  private readonly seatList = h("ul", { class: "seats" });
  /** Ce que la table entière doit voir : la banque, par exemple. */
  private readonly noteBox = h("p", { class: "table-note" });
  /** Offres reçues, au-dessus de l'action. */
  protected readonly extra = h("div", { class: "offers" });
  private readonly logBox = h("ol", { class: "journal" });
  private readonly journal = h("section", { class: "journal-panel", attrs: { hidden: true, "aria-label": "Journal" } });
  private readonly captionBox = h("button", { class: "caption", attrs: { hidden: true, title: "Ouvrir le journal" }, on: { click: () => this.toggleJournal(true) } });
  private captionTimer = 0;
  private announced = false;
  private readonly turn = h("div", { class: "turn" });
  private readonly play = h("div", { class: "play" });
  /** À mettre à vrai dans renderActions quand l'action demande une vraie fiche (achat, enchère, vote). */
  protected roomy = false;
  private readonly cardBox = h("div", { class: "drawn-card", attrs: { hidden: true } });
  private readonly tip = h("div", { class: "board-tip", attrs: { hidden: true, role: "tooltip" } });
  /** Remplace le contenu d'un panneau sans rejouer l'entrée de ce qui n'a pas changé. */
  protected fill(box: HTMLElement, content: HTMLElement[]): void {
    reconcile(box, content, box === this.overlay && this.overlay.classList.contains("aside") ? "left" : "right");
  }

  /** Fiche d'une case, ouverte à la demande. */
  protected readonly overlay = h("div", { class: "table-overlay" });
  private readonly endBox = h("div", { class: "podium", attrs: { hidden: true } });

  readonly tools: readonly MenuItem[] = [{ label: "Journal", run: () => this.toggleJournal() }];

  protected constructor(protected readonly deps: GameScreenDeps) {
    this.journal.append(h("header", {}, h("h3", {}, "Journal"), h("button", { class: "link", on: { click: () => this.toggleJournal(false) } }, "Fermer")), this.logBox);
    this.turn.append(this.turnBox, this.hintBox, this.clockBox);
    this.play.append(this.live);
    this.el = h(
      "section",
      { class: "table" },
      this.stageBox,
      h("div", { class: "column left" }, this.turn, this.seatList, this.noteBox),
      h("div", { class: "column right" }, this.extra, this.journal, this.play),
      this.captionBox,
      this.overlay,
      this.cardBox,
      this.tip,
      this.endBox,
      this.alarm,
    );
    this.cleanups.push(deps.client.onError(() => this.board?.stopShake()));
    this.cleanups.push(deps.client.onGame((v, ev) => this.enqueue(v as V, ev as E[])));
    const clock = window.setInterval(() => this.renderClock(), 250);
    this.cleanups.push(() => clearInterval(clock));
    window.addEventListener("keydown", this.onKey);
    this.cleanups.push(() => window.removeEventListener("keydown", this.onKey), onSetting(() => this.reframe()));
    void this.open();
  }

  // --- À fournir par chaque jeu --------------------------------------------------------------

  /** Charge et crée le plateau (import dynamique : le salon reste léger). */
  protected abstract createBoard(host: HTMLElement): Promise<B>;
  protected abstract animate(ev: E, prev: V, next: V): Promise<void>;
  protected abstract describe(ev: E, view: V): string | null;
  /** Titre du tour : (surtitre, titre, consigne). */
  protected abstract title(v: V): { over: string; title: string; mine: boolean; hint: string };
  /** Remplit `this.actions` pour le joueur local. */
  protected abstract renderActions(v: V): void;
  protected abstract seat(p: V["players"][number], v: V): SeatInfo;
  /** Cet événement dévoile-t-il la décision qui le suit (dés, trajet, carte) ? */
  protected abstract suspense(ev: E): boolean;
  /** Réaction immédiate à mon coup, avant la réponse du serveur. */
  protected anticipate(_m: M): void {}
  /** Cet événement mérite-t-il le sous-titre ? Le reste se voit sur le plateau, ou se lit dans le journal. */
  protected abstract notable(ev: E): boolean;
  protected abstract tooltip(zone: number, v: V): (Node | null)[];
  protected abstract zoneClicked(zone: number | null): void;
  protected abstract rulesOf(v: V): { title: string; items: [string, string][] };
  protected abstract quitEffect(v: V | null): string;
  protected abstract podium(v: V): { over: string; title: string; how: string; rows: [name: string, score: string, me: boolean][] };
  protected abstract money(n: number): string;
  /** Échéance propre au jeu (enchère) : texte du compte à rebours, ou null. */
  protected gameClock(_v: V, _now: number): string | null {
    return null;
  }
  /** Limite de temps de la partie, affichée quand rien de plus pressant ne l'est. */
  protected limitClock(_v: V, _now: number): string | null {
    return null;
  }
  protected onView(_v: V): void {}

  // --- Ouverture et file d'animation ------------------------------------------------------------

  private async open(): Promise<void> {
    await document.fonts.ready;
    await this.raise();
    performance.measure("plateau prêt");
  }

  /** La carte graphique a été perdue puis rendue : le plateau est à refaire. */
  private stale = false;

  /**
   * Après une perte, les dessins envoyés à la carte puis effacés d'ici, les reflets et les ombres n'existent plus : le plateau
   * reviendrait noir. On le refait entier, comme à une reprise, une fois l'animation en cours soldée.
   */
  private rebuild(): void {
    if (this.busy || !this.board) return;
    this.stale = false;
    this.unpin();
    this.board.destroy();
    this.board = null;
    void this.raise();
  }

  /** Bâtit le plateau et le met à jour. */
  private async raise(): Promise<void> {
    const b = await this.createBoard(this.stageBox);
    if (this.destroyed) return b.destroy();
    this.board = b;
    b.onRestored = () => {
      this.stale = true;
      this.catchUp();
      this.rebuild();
    };
    b.paused = !!this.deps.client.state.room?.paused;
    this.reframe();
    b.onZoneClick = (i) => {
      this.unpin();
      this.zoneClicked(i);
    };
    b.onZoneHover = (i, x, y) => this.showTip(i, x, y);
    b.onNear = (near) => this.el.classList.toggle("near", near);
    const g = this.deps.client.state.game;
    if (g) this.reset(g.view as V);
    void this.pump();
    // Prise pour les mesures, les parcours de test et le showcase : rejoue n'importe quel événement.
    if (location.search.includes("debug")) Object.assign(window, { __plateau: { board: b, view: () => structuredClone(this.view), play: (view: V, events: E[]) => this.enqueue(view, events), busy: () => this.busy } });
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement) return;
    // Un bouton atteint au clavier garde ses touches ; sinon, elles font l'action principale.
    const focused = document.activeElement;
    if (focused instanceof HTMLButtonElement && focused.matches(":focus-visible")) return;
    if ((e.key === " " || e.key === "Enter") && !document.querySelector(".veil")) {
      e.preventDefault();
      // Une touche gardée enfoncée ne joue pas toute seule.
      if (e.repeat) return;
      if (this.passCard) this.passCard();
      else this.live.querySelector<HTMLButtonElement>("button:is(.primary, .pass):not(:disabled)")?.click();
    }
  };

  /** Échap referme ce qui est ouvert : dossier, fiche d'une case, journal. */
  escape(): boolean {
    const open = !this.journal.hidden || !!this.seatList.querySelector(".pinned") || !!this.overlay.querySelector(":scope > :not(.ghost)");
    this.unpin();
    this.zoneClicked(null);
    this.toggleJournal(false);
    return open;
  }

  protected get me(): string | null {
    return this.deps.client.state.playerId;
  }

  /** Un coup est parti, le serveur n'a pas encore répondu. */
  protected get waiting(): boolean {
    return this.deps.client.state.pending.some((p) => p.action.t === "game.move");
  }

  /** Dernière vue reçue : c'est elle qui compte pour agir. */
  private get latest(): V | null {
    return (this.queue.at(-1) ?? this.current)?.view ?? this.view;
  }

  /** La suite en dit-elle trop sur la décision à prendre ? */
  private get held(): boolean {
    const b = this.queue.at(-1) ?? this.current;
    return !!b && b.events.some((ev, k) => k >= b.next && this.suspense(ev));
  }

  protected name(id: string | null): string {
    return id === null ? "la banque" : (this.view?.players.find((p) => p.id === id)?.name ?? "?");
  }

  protected move(m: M): void {
    const late = this.busy;
    this.catchUp();
    this.movedAt = performance.now();
    this.deps.client.act({ t: "game.move", move: m });
    this.renderTurn();
    // Le retard se solde avant la prochaine image ; ma réaction vient juste après.
    if (late) setTimeout(() => this.anticipate(m));
    else this.anticipate(m);
  }

  /** Quelque chose se raconte encore à l'écran, et n'a pas été passé. */
  private get animating(): boolean {
    return this.busy && [this.current, ...this.queue].some((b) => !!b && !b.skip && b.next < b.events.length);
  }

  /** Solde ce qui reste à raconter : tout va droit au but, sans rien perdre du journal. */
  protected catchUp(): void {
    if (!this.busy || !this.board) return;
    for (const b of this.queue) b.skip = true;
    if (this.current) this.current.skip = true;
    this.board.hurry = true;
    this.passCard?.();
  }

  /** Bouton d'action ; un seul « primary » à la fois (touche Espace). */
  protected button(label: string, m: M, o: { primary?: boolean; disabled?: boolean; danger?: boolean; note?: string; title?: string; /** Possible pendant le tour d'un autre : ce n'est pas une décision qu'on attend de moi. */ aside?: boolean } = {}): HTMLElement {
    return h(
      "button",
      { class: `btn${o.primary ? " primary" : ""}${o.danger ? " danger" : ""}${o.aside ? " aside" : ""}`, attrs: { "data-m": JSON.stringify(m), disabled: !!o.disabled || this.waiting, ...(o.title ? { title: o.title } : {}) }, on: { click: () => this.move(m) } },
      h("span", {}, label),
      o.note ? h("span", { class: "btn-note" }, o.note) : null,
    );
  }

  private enqueue(view: V, events: E[]): void {
    const idle = !this.busy && this.queue.length === 0;
    if (idle && (!this.view || events.length === 0)) return this.reset(view);
    if (this.queue.length >= MAX_LAG) {
      this.queue = [{ view, events: [], next: 0, skip: true }];
      this.catchUp();
      return;
    }
    this.queue.push({ view, events, next: 0, skip: false });
    if (this.busy) this.renderTurn();
    else void this.pump();
  }

  private reset(view: V): void {
    this.view = view;
    this.cashShown.clear();
    clear(this.logBox);
    for (const e of view.log.slice(-LOG_LINES)) this.log(e, view);
    this.board?.sync(view);
    this.renderAll();
  }

  /** Un événement que l'écran ne sait pas montrer ne le fige pas : l'état qui le suit, lui, est bon. */
  private async pump(): Promise<void> {
    try {
      await this.unroll();
    } catch (e) {
      console.error(e);
      const { latest } = this;
      this.busy = false;
      this.current = null;
      this.queue = [];
      this.el.setAttribute("aria-busy", "false");
      if (!this.destroyed && latest) this.reset(latest);
    }
  }

  private async unroll(): Promise<void> {
    if (this.busy || !this.board) return;
    this.busy = true;
    this.el.setAttribute("aria-busy", "true");
    const b = this.board;
    for (let item = this.queue.shift(); item && !this.destroyed; item = this.queue.shift()) {
      this.current = item;
      if (item.events.length === 0) this.reset(item.view);
      else this.renderTurn();
      const prev = this.view ?? item.view;
      for (const ev of item.events) {
        b.hurry = item.skip;
        // En retard (rafale, reconnexion) : on presse le pas, sans sauter d'étape.
        b.speed = SPEEDS[speedPref.get()] * HASTE[Math.min(HASTE.length - 1, this.queue.length)]!;
        this.announced = false;
        if (!item.skip) await this.animate(ev, prev, item.view);
        if (this.destroyed) return;
        const wasHeld = this.held;
        item.next++;
        // Après l'animation : le journal n'annonce pas les dés avant qu'ils s'arrêtent.
        this.log(ev, item.view);
        if (!this.announced) this.caption(ev, item.view);
        if (wasHeld && !this.held) this.renderTurn();
      }
      b.hurry = false;
      this.view = item.view;
      this.current = null;
      this.cashShown.clear();
      b.sync(item.view);
      this.renderAll();
    }
    this.busy = false;
    this.el.setAttribute("aria-busy", "false");
    if (this.destroyed || !this.view) return;
    if (this.stale) return this.rebuild();
    this.renderTurn();
    this.renderEnd(this.view);
  }

  // --- Effets d'écran ---------------------------------------------------------------------------

  /** Mouvement d'argent sur le siège du joueur : le compte défile, la somme s'envole. */
  protected cash(pid: string, delta: number, prev: V): void {
    const was = this.cashShown.get(pid) ?? prev.players.find((p) => p.id === pid)?.cash ?? 0;
    const now = was + delta;
    this.cashShown.set(pid, now);
    const seat = this.seats.get(pid);
    if (!seat || !this.board) return;
    const roll = (this.rolls.get(pid) ?? 0) + 1;
    this.rolls.set(pid, roll);
    void this.board.count(620, (k) => {
      if (this.rolls.get(pid) === roll) seat.cash.firstChild!.textContent = this.money(k < 1 ? Math.round(was + delta * (1 - (1 - k) ** 3)) : now);
    });
    if (FAST || document.hidden || this.board.hurry) return;
    const f = h("span", { class: `floater ${delta >= 0 ? "plus" : "minus"}` }, `${delta >= 0 ? "+" : "−"}${this.money(Math.abs(delta))}`);
    f.addEventListener("animationend", () => f.remove());
    seat.cash.append(f);
  }

  /** Carte lisible au centre ; un clic (ou Espace) la passe. */
  protected showCard(o: { over: string; title: string; text?: string | undefined; rule?: string | undefined; tone?: string | undefined; ms?: number | undefined; /** Le dessin, et la somme en grand. */ art?: Element | undefined; /** Les lancers de toute la table. */ throws?: Element | undefined; amount?: { text: string; good: boolean; note: string } | undefined; /** Elle prend la place d'une carte du plateau, déjà devant l'objectif. */ dealt?: boolean }): Promise<void> {
    if (FAST || document.hidden || this.board?.hurry) {
      // La pioche avait rapproché la caméra : sans carte à lire, elle repart tout de suite.
      this.board?.home();
      return Promise.resolve();
    }
    return new Promise((done) => {
      const card = h(
        "article",
        { class: `card-face ${o.tone ?? ""}${o.dealt ? " dealt" : ""}` },
        h("p", { class: "card-over" }, o.over),
        h("h2", {}, o.title),
        o.art ? h("div", { class: "card-frame" }, o.art as HTMLElement) : null,
        (o.throws as HTMLElement | undefined) ?? null,
        o.text ? h("p", { class: "card-text" }, o.text) : null,
        o.amount ? h("p", { class: `card-amount ${o.amount.good ? "good" : "bad"}` }, h("strong", {}, o.amount.text), h("span", {}, o.amount.note)) : null,
        o.rule ? h("p", { class: "card-rule" }, o.rule) : null,
      );
      const finish = () => {
        clearTimeout(t);
        document.removeEventListener("visibilitychange", finish);
        this.passCard = null;
        leave(card, "card", 260);
        // La copie sortante a besoin de sa boîte : elle se cache une fois vide.
        card.remove();
        this.cardBox.hidden = !this.cardBox.childElementCount;
        if (!this.cardBox.hidden) setTimeout(() => (this.cardBox.hidden = !this.cardBox.childElementCount), 300);
        this.cardBox.classList.remove("open");
        this.cardBox.onclick = null;
        this.board?.home();
        done();
      };
      const t = setTimeout(finish, (o.ms ?? 3600) / (this.board?.speed ?? 1));
      document.addEventListener("visibilitychange", finish);
      this.passCard = finish;
      this.cardBox.replaceChildren(card);
      this.cardBox.hidden = false;
      this.cardBox.classList.add("open");
      this.cardBox.onclick = finish;
      enter(card, o.dealt ? "fade" : "pop", o.dealt ? 140 : 420);
    });
  }

  /** Quelqu'un a gagné : le plateau fête ça avant le classement. */
  protected fanfare(pid: string | null): Promise<void> {
    this.cheered = true;
    sfx.win();
    return pid && this.board ? this.board.celebrate(pid) : Promise.resolve();
  }

  private log(ev: E, view: V): void {
    const s = this.describe(ev, view);
    if (!s) return;
    this.logBox.prepend(h("li", {}, s));
    while (this.logBox.childElementCount > LOG_LINES) this.logBox.lastElementChild!.remove();
  }

  /** Dernier événement marquant, en sous-titre, le temps de le lire. */
  /** Message en haut de l'écran : le sous-titre du bas ne le redit pas. */
  protected announce(text: string): void {
    this.announced = true;
    this.deps.toast(text);
  }

  private caption(ev: E, view: V): void {
    const s = this.notable(ev) ? this.describe(ev, view) : null;
    if (!s) return;
    this.captionBox.textContent = typo(s);
    this.captionBox.hidden = false;
    enter(this.captionBox, "up", 260);
    clearTimeout(this.captionTimer);
    this.captionTimer = window.setTimeout(() => this.hideCaption(), CAPTION_MS);
  }

  private hideCaption(): void {
    if (this.captionBox.hidden) return;
    leave(this.captionBox, "fade", 260);
    this.captionBox.hidden = true;
  }

  // --- Place à l'écran --------------------------------------------------------------------------------

  /** La caméra cadre le plateau dans ce que l'interface laisse libre en ce moment. */
  protected reframe(): void {
    // La fiche d'une case s'ouvre à droite, sauf si une décision y est déjà en cours.
    this.overlay.classList.toggle("aside", this.roomy);
    const wide = this.roomy || !this.journal.hidden || !!this.extra.querySelector(":scope > :not(.ghost)") || !!this.overlay.querySelector(":scope > :not(.ghost)");
    // Les colonnes suivent la taille du texte.
    const k = Number(sizePref.get()) / 100;
    this.board?.setInsets({ left: PLAYERS * k, right: (wide ? SHEET : ACTION) * k, top: 0, bottom: CAPTION * k });
  }

  private toggleJournal(open = this.journal.hidden): void {
    if (open === !this.journal.hidden) return;
    if (!open) leave(this.journal, "right");
    this.journal.hidden = !open;
    if (open) {
      // Toujours sur les dernières lignes, même s'il avait été déroulé.
      this.logBox.scrollTop = 0;
      enter(this.journal, "right");
    }
    this.hideCaption();
    this.reframe();
  }

  private unpin(): void {
    for (const s of this.seats.values()) s.li.classList.remove("pinned");
  }

  // --- Panneaux -------------------------------------------------------------------------------------

  /** Le client signale chaque ping : on ne redessine que si la salle ou mes actions ont changé. */
  update(s: ClientState): void {
    if (this.board) this.board.paused = !!s.room?.paused;
    const key = JSON.stringify([s.pending.length, s.status, s.room?.afk, s.room?.players.map((p) => [p.id, p.connected, p.host])]);
    if (key === this.roomKey) return;
    this.roomKey = key;
    this.renderTurn();
    if (!this.view) return;
    this.renderSeats(this.view);
    // La fiche ouverte aussi : ses boutons se rallument quand le serveur a répondu.
    this.onView(this.view);
  }

  protected renderAll(): void {
    const v = this.view;
    if (!v) return;
    this.renderSeats(v);
    this.noteBox.textContent = typo(this.tableNote(v));
    this.renderTurn();
    this.onView(v);
    this.reframe();
    this.renderEnd(v);
  }

  protected renderTurn(): void {
    const held = this.held;
    // Le nom du gagnant attend, lui aussi, la fin des derniers mouvements.
    const v = held || (this.busy && this.latest?.ended) ? this.view : this.latest;
    if (!v) return;
    const t = this.title(v);
    const title = h("div", {}, h("p", {}, t.over), h("h2", { class: t.mine ? "mine" : "" }, t.title));
    if (!same(title, this.turnBox)) this.turnBox.replaceChildren(...title.childNodes);
    const hint = typo(t.hint);
    if (this.hintBox.textContent !== hint) this.hintBox.textContent = hint;
    const was = this.roomy;
    this.roomy = false;
    this.actions = h("div");
    const next = this.latest!;
    if (!next.ended) this.renderActions(next);
    if (held) {
      // La suite est à décider, mais les dés roulent encore : elle ne se montre pas avant eux.
      this.roomy = false;
      this.actions = h("div");
    }
    // Mon tour ou celui d'un autre, libre à moi de ne pas attendre : seul mon écran saute à la fin, la partie n'en sait rien.
    if (this.animating) {
      const skip = () => {
        if (performance.now() - this.movedAt <= SKIP_GUARD) return;
        this.catchUp();
        this.renderTurn();
      };
      this.actions.append(h("button", { class: "btn pass", on: { click: skip } }, "Passer l'animation"));
    }
    const box = this.actions;
    this.actions = this.live;
    const changed = !same(box, this.live);
    if (was && !this.roomy) leave(this.play, "right");
    // Un bouton inchangé reste en place : un clic à cheval sur une mise à jour n'est pas perdu.
    if (changed) this.live.replaceChildren(...box.childNodes);
    // Une décision : consigne et compte à rebours passent en tête de sa fiche.
    this.play.classList.toggle("sheeted", this.roomy);
    const home = this.roomy ? this.play : this.turn;
    if (this.hintBox.parentElement !== home) this.roomy ? home.prepend(this.hintBox, this.clockBox) : home.append(this.hintBox, this.clockBox);
    if (this.roomy && !was) enter(this.play, "right");
    this.renderClock();
    this.reframe();
  }

  private renderClock(): void {
    const v = this.held ? this.view : this.latest;
    if (!v || v.ended) {
      this.clockBox.hidden = true;
      return;
    }
    const now = this.deps.client.serverNow();
    let text = this.gameClock(v, now);
    let mineIdle = false;
    if (!text) {
      const afk = this.deps.client.state.room?.afk ?? {};
      const here = (id: string) => this.deps.client.state.room?.players.find((x) => x.id === id)?.connected ?? false;
      const leftFor = (id: string) => Math.ceil(((afk[id] ?? Infinity) - now) / 1000);
      // Un absent s'annonce tout de suite ; un joueur connecté n'est prévenu qu'à la fin de son délai.
      const who = v.players.find((p) => leftFor(p.id) < (here(p.id) ? IDLE_WARNING : Infinity));
      if (who) {
        const left = leftFor(who.id);
        const mine = who.id === this.me;
        mineIdle = mine;
        text = left > 0 ? `${mine ? "Toujours là ? Tour automatique" : `${who.name} ne joue pas : tour automatique`} dans ${left} s` : `Tour de ${who.name} joué automatiquement, prudemment`;
      }
    }
    // Une fenêtre ouverte (règles, échange) cache la consigne : l'alerte passe alors devant.
    this.alarm.hidden = !(mineIdle && this.closeModal);
    if (!this.alarm.hidden && this.alarm.textContent !== text) this.alarm.textContent = text;
    const calm = !text;
    text ??= this.limitClock(v, now);
    this.clockBox.classList.toggle("muted", calm);
    this.clockBox.hidden = !text;
    if (text && this.clockBox.textContent !== text) this.clockBox.textContent = text;
  }

  protected tableNote(_v: V): string {
    return "";
  }

  /** Signe du joueur, au coin de son portrait, quand le plateau s'en sert aussi. */
  protected badge(_p: V["players"][number], _v: V): Node | null {
    return null;
  }

  private renderSeats(v: V): void {
    const room = this.deps.client.state.room;
    const cur = v.players[v.turn]?.id;
    for (const p of v.players) {
      let s = this.seats.get(p.id);
      if (!s) {
        const cash = h("span", { class: "cash" }, " ");
        const chip = h("button", { class: "chip", attrs: { "aria-label": `Dossier de ${p.name}` }, on: { click: () => this.pin(p.id) } });
        const made: Seat = { li: h("li", { class: "seat", attrs: { "data-pid": p.id } }), chip, face: h("span", { class: "face" }, dot(p.color)), tags: h("span", { class: "tags" }), cash, worth: h("p", { class: "worth" }), body: h("div", { class: "dossier-body" }), key: "" };
        // Survoler un joueur soulève ses terrains sur le plateau.
        for (const [ev, on] of [["pointerenter", p.id], ["focusin", p.id], ["pointerleave", null], ["focusout", null]] as const) made.li.addEventListener(ev, () => this.board?.spotlight?.(on));
        chip.append(made.face, h("span", { class: "who" }, h("span", { class: "pname" }, p.name), p.id === this.me ? youTag() : null), cash, made.tags);
        const badge = this.badge(p, v);
        if (badge) chip.append(badge);
        made.li.append(chip, h("div", { class: "dossier" }, h("div", { class: "dossier-card" }, h("h3", {}, p.name), made.worth, made.body)));
        this.seatList.append(made.li);
        this.seats.set(p.id, made);
        s = made;
      }
      if (this.board && !s.face.querySelector("canvas")) {
        const c = this.board.portrait(p.id);
        if (c) s.face.replaceChildren(c);
      }
      const connected = room?.players.find((x) => x.id === p.id)?.connected ?? false;
      const x = this.seat(p, v);
      const flags = { current: p.id === cur && !v.ended, out: x.out, me: p.id === this.me };
      for (const [k, on] of Object.entries(flags)) s.li.classList.toggle(k, on);
      if (!this.cashShown.has(p.id)) {
        this.rolls.set(p.id, 0);
        s.cash.firstChild!.textContent = this.money(p.cash);
      }
      s.worth.textContent = typo(x.worth);
      const tags = [...(!connected && !x.out ? [{ text: "absent", warn: true }] : []), ...x.tags];
      const key = JSON.stringify([tags, x.key]);
      if (key === s.key) continue;
      s.key = key;
      s.tags.replaceChildren(...tags.map((t) => h("span", { class: t.warn ? "tag warn" : "tag", attrs: { title: t.title ?? "" } }, t.text)));
      s.chip.querySelector(":scope > .hand")?.remove();
      if (x.hand) s.chip.append(x.hand);
      s.body.replaceChildren(...x.body.filter((n): n is Node => n !== null));
    }
  }

  /** Le clic garde le dossier ouvert ; un second clic, un clic sur le plateau ou Échap le referme. */
  private pin(pid: string): void {
    const li = this.seats.get(pid)!.li;
    const open = !li.classList.contains("pinned");
    this.unpin();
    li.classList.toggle("pinned", open);
  }

  private showTip(i: number | null, x: number, y: number): void {
    const v = this.view;
    if (i === null || !v) {
      this.tip.hidden = true;
      return;
    }
    if (this.tip.dataset.zone !== String(i) || this.tip.hidden) {
      this.tip.replaceChildren(...this.tooltip(i, v).filter((n): n is Node => n !== null));
      this.tip.dataset.zone = String(i);
    }
    const host = this.stageBox.getBoundingClientRect();
    if (this.tip.hidden) {
      this.tip.hidden = false;
      enter(this.tip, "fade", 120);
    }
    this.tip.style.left = `${Math.min(host.width - 266, x - host.left + 16)}px`;
    this.tip.style.top = `${Math.min(host.height - this.tip.offsetHeight - 12, Math.max(8, y - host.top + 14))}px`;
  }

  // --- Fenêtres -----------------------------------------------------------------------------------------

  protected openModal(cls: string, ...content: (Node | null)[]): void {
    this.closeModal?.();
    this.closeModal = modal(this.el, cls, content, () => (this.closeModal = null));
  }

  protected dismissModal(): void {
    this.closeModal?.();
  }

  rules(): Node[] {
    return this.view ? [h("dl", { class: "rules" }, ...this.rulesOf(this.view).items.flatMap(([k, d]) => [h("dt", {}, k), h("dd", {}, d)]))] : [];
  }

  leaving(): string {
    return this.quitEffect(this.view);
  }

  private renderEnd(v: V): void {
    const show = !!v.ended && !this.busy;
    if (show === this.endShown) return;
    this.endShown = show;
    if (!show) leave(this.endBox, "fade");
    this.endBox.hidden = !show;
    if (!show) return clear(this.endBox);
    if (!this.cheered) sfx.win();
    const p = this.podium(v);
    this.endBox.append(
      h(
        "div",
        { class: "podium-card" },
        h("p", { class: "muted" }, p.over),
        h("h1", {}, p.title),
        h("ol", { class: "ranking" }, ...p.rows.map(([name, score, me]) => h("li", {}, h("span", { class: "pname" }, name), me ? youTag() : null, h("span", { class: "score" }, score)))),
        h("p", { class: "muted small" }, p.how),
        this.deps.isHost()
          ? h("button", { class: "btn primary", on: { click: () => this.deps.client.act({ t: "room.end" }) } }, "Retour à la salle")
          : h("p", { class: "muted" }, "L'hôte peut relancer une partie depuis la salle."),
      ),
    );
  }

  destroy(): void {
    this.destroyed = true;
    clearTimeout(this.captionTimer);
    this.passCard?.();
    this.queue = [];
    this.closeModal?.();
    for (const f of this.cleanups) f();
    this.board?.destroy();
    this.board = null;
    if (location.search.includes("debug")) delete (window as unknown as { __plateau?: unknown }).__plateau;
    this.seats.clear();
  }
}
