import type { ClientState } from "../../net/client.js";
import { sfx } from "../../sound.js";
import { clear, dot, h, typo } from "../../ui/dom.js";
import { modal, segmented } from "../../ui/kit.js";
import type { GameScreen, GameScreenDeps } from "../registry.js";
import { FAST, SPEEDS, cameraPref, qualityPref, speedPref } from "./prefs.js";
import type { Stage3D } from "./three/stage3d.js";

/*
 * Écran commun aux jeux de plateau. Le serveur envoie (vue, événements) : on rejoue les événements
 * en animation, dans l'ordre, puis on se cale sur la vue. Un jeu n'apporte que son plateau, ses
 * actions et ses textes.
 *
 * Le plateau occupe toute la surface. Restent affichés, posés sur le décor : à qui le tour, l'argent
 * de chacun, l'action du moment. Le reste vient quand il sert (fiche de décision, offre reçue) ou à la
 * demande (dossier d'un joueur, journal). La caméra se recadre sur la place laissée libre.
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
}

export interface Tag {
  text: string;
  warn?: boolean;
  title?: string;
}

/** Ce qu'on montre d'un joueur : ses alertes en permanence, le reste dans son dossier. */
export interface SeatInfo {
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
/** Au-delà, on ne rejoue plus : on saute à l'état courant (retour d'un long sommeil). */
const MAX_LAG = 12;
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
  private queue: { view: V; events: E[] }[] = [];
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
  private readonly clockBox = h("p", { class: "turn-clock", attrs: { hidden: true } });
  protected readonly actions = h("div", { class: "actions" });
  private readonly seatList = h("ul", { class: "seats" });
  /** Offres reçues, au-dessus de l'action. */
  protected readonly extra = h("div", { class: "offers" });
  private readonly logBox = h("ol", { class: "journal" });
  private readonly journal = h("section", { class: "journal-panel", attrs: { hidden: true, "aria-label": "Journal" } });
  private readonly captionBox = h("button", { class: "caption", attrs: { hidden: true, title: "Ouvrir le journal" }, on: { click: () => this.toggleJournal(true) } });
  private captionTimer = 0;
  private readonly turn = h("div", { class: "turn" });
  private readonly play = h("div", { class: "play" });
  /** À mettre à vrai dans renderActions quand l'action demande une vraie fiche (achat, enchère, vote). */
  protected roomy = false;
  private readonly cardBox = h("div", { class: "drawn-card", attrs: { hidden: true } });
  private readonly tip = h("div", { class: "board-tip", attrs: { hidden: true, role: "tooltip" } });
  /** Fiche d'une case, ouverte à la demande. */
  protected readonly overlay = h("div", { class: "table-overlay" });
  private readonly endBox = h("div", { class: "podium", attrs: { hidden: true } });

  /** Boutons du jeu, rangés dans la barre du haut par la coquille. */
  readonly tools: HTMLElement[];

  protected constructor(protected readonly deps: GameScreenDeps) {
    const tool = (label: string, run: () => void) => h("button", { class: "bar-btn", on: { click: run } }, label);
    this.tools = [tool("Règles", () => this.showRules()), tool("Journal", () => this.toggleJournal()), tool("Affichage", () => this.showDisplay()), tool("Quitter", () => this.confirmQuit())];
    this.journal.append(h("header", {}, h("h3", {}, "Journal"), h("button", { class: "link", on: { click: () => this.toggleJournal(false) } }, "Fermer")), this.logBox);
    this.turn.append(this.turnBox, this.hintBox, this.clockBox);
    this.play.append(this.actions);
    this.el = h(
      "section",
      { class: "table" },
      this.stageBox,
      h("div", { class: "column left" }, this.turn, this.seatList),
      h("div", { class: "column right" }, this.extra, this.journal, this.play),
      this.captionBox,
      this.overlay,
      this.cardBox,
      this.tip,
      this.endBox,
    );
    this.cleanups.push(deps.client.onGame((v, ev) => this.enqueue(v as V, ev as E[])));
    const clock = window.setInterval(() => this.renderClock(), 250);
    this.cleanups.push(() => clearInterval(clock));
    window.addEventListener("keydown", this.onKey);
    this.cleanups.push(() => window.removeEventListener("keydown", this.onKey));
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
  /** Cet événement mérite-t-il le sous-titre ? Le reste se voit sur le plateau, ou se lit dans le journal. */
  protected abstract notable(ev: E): boolean;
  protected abstract tooltip(zone: number, v: V): (Node | null)[];
  protected abstract zoneClicked(zone: number | null): void;
  protected abstract rules(v: V): { title: string; items: [string, string][] };
  protected abstract quitEffect(v: V | null): string;
  protected abstract podium(v: V): { over: string; title: string; how: string; rows: [name: string, score: string][] };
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
    const b = await this.createBoard(this.stageBox);
    performance.measure("plateau prêt");
    if (this.destroyed) return b.destroy();
    this.board = b;
    this.reframe();
    b.onZoneClick = (i) => {
      this.unpin();
      this.zoneClicked(i);
    };
    b.onZoneHover = (i, x, y) => this.showTip(i, x, y);
    const g = this.deps.client.state.game;
    if (g) this.reset(g.view as V);
    void this.pump();
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    // Échap ferme la fenêtre même quand on y remplit un champ.
    if (e.target instanceof HTMLInputElement && !(e.key === "Escape" && this.closeModal)) return;
    if (e.key === "Escape") {
      if (this.closeModal) return this.closeModal();
      this.unpin();
      this.zoneClicked(null);
      this.toggleJournal(false);
    }
    // Un bouton atteint au clavier garde ses touches ; sinon, elles font l'action principale.
    const focused = document.activeElement;
    if (focused instanceof HTMLButtonElement && focused.matches(":focus-visible")) return;
    if ((e.key === " " || e.key === "Enter") && !this.closeModal) {
      e.preventDefault();
      if (!this.cardBox.hidden) this.cardBox.click();
      else this.actions.querySelector<HTMLButtonElement>("button.primary:not(:disabled)")?.click();
    }
  };

  protected get me(): string | null {
    return this.deps.client.state.playerId;
  }

  protected get waiting(): boolean {
    return this.busy || this.deps.client.state.pending.some((p) => p.action.t === "game.move");
  }

  protected name(id: string | null): string {
    return id === null ? "la banque" : (this.view?.players.find((p) => p.id === id)?.name ?? "?");
  }

  protected move(m: M): void {
    this.deps.client.act({ t: "game.move", move: m });
    this.renderTurn();
  }

  /** Bouton d'action ; un seul « primary » à la fois (touche Espace). */
  protected button(label: string, m: M, o: { primary?: boolean; disabled?: boolean; danger?: boolean; note?: string; title?: string } = {}): HTMLElement {
    return h(
      "button",
      { class: `btn${o.primary ? " primary" : ""}${o.danger ? " danger" : ""}`, attrs: { disabled: !!o.disabled || this.waiting, ...(o.title ? { title: o.title } : {}) }, on: { click: () => this.move(m) } },
      h("span", {}, label),
      o.note ? h("span", { class: "btn-note" }, o.note) : null,
    );
  }

  private enqueue(view: V, events: E[]): void {
    const idle = !this.busy && this.queue.length === 0;
    if (idle && (!this.view || events.length === 0)) return this.reset(view);
    if (this.queue.length >= MAX_LAG) {
      this.queue = [{ view, events: [] }];
      return;
    }
    this.queue.push({ view, events });
    void this.pump();
  }

  private reset(view: V): void {
    this.view = view;
    this.cashShown.clear();
    clear(this.logBox);
    for (const e of view.log.slice(-LOG_LINES)) this.log(e, view);
    this.board?.sync(view);
    this.renderAll();
  }

  private async pump(): Promise<void> {
    if (this.busy || !this.board) return;
    this.busy = true;
    this.el.setAttribute("aria-busy", "true");
    const b = this.board;
    for (let item = this.queue.shift(); item && !this.destroyed; item = this.queue.shift()) {
      if (item.events.length === 0) this.reset(item.view);
      const prev = this.view ?? item.view;
      for (const ev of item.events) {
        // En retard (rafale, reconnexion) : on accélère pour rattraper, sans sauter d'étape.
        const base = SPEEDS[speedPref.get()];
        b.speed = this.queue.length > 1 ? Math.max(base, 4) : this.queue.length ? Math.max(base, 1.8) : base;
        await this.animate(ev, prev, item.view);
        if (this.destroyed) return;
        // Après l'animation : le journal n'annonce pas les dés avant qu'ils s'arrêtent.
        this.log(ev, item.view);
        this.caption(ev, item.view);
      }
      this.view = item.view;
      this.cashShown.clear();
      b.sync(item.view);
      this.renderAll();
    }
    this.busy = false;
    this.el.setAttribute("aria-busy", "false");
    if (this.destroyed || !this.view) return;
    this.renderTurn();
    this.renderEnd(this.view);
  }

  // --- Effets d'écran ---------------------------------------------------------------------------

  /** Mouvement d'argent affiché tout de suite sur le siège du joueur. */
  protected cash(pid: string, delta: number, prev: V): void {
    const now = (this.cashShown.get(pid) ?? prev.players.find((p) => p.id === pid)?.cash ?? 0) + delta;
    this.cashShown.set(pid, now);
    const seat = this.seats.get(pid);
    if (!seat) return;
    seat.cash.firstChild!.textContent = this.money(now);
    const f = h("span", { class: `floater ${delta >= 0 ? "plus" : "minus"}` }, `${delta >= 0 ? "+" : "−"}${this.money(Math.abs(delta))}`);
    f.addEventListener("animationend", () => f.remove());
    seat.cash.append(f);
  }

  /** Carte lisible au centre ; un clic (ou Espace) la passe. */
  protected showCard(o: { over: string; title: string; text?: string | undefined; rule?: string | undefined; tone?: string | undefined; ms?: number | undefined }): Promise<void> {
    if (FAST || document.hidden) return Promise.resolve();
    return new Promise((done) => {
      const finish = () => {
        clearTimeout(t);
        this.cardBox.hidden = true;
        clear(this.cardBox);
        this.cardBox.onclick = null;
        done();
      };
      const t = setTimeout(finish, (o.ms ?? 3600) / (this.board?.speed ?? 1));
      this.cardBox.replaceChildren(
        h(
          "article",
          { class: `card-face ${o.tone ?? ""}` },
          h("p", { class: "card-over" }, o.over),
          h("h2", {}, o.title),
          o.text ? h("p", { class: "card-text" }, o.text) : null,
          o.rule ? h("p", { class: "card-rule" }, o.rule) : null,
        ),
      );
      this.cardBox.hidden = false;
      this.cardBox.onclick = finish;
    });
  }

  private log(ev: E, view: V): void {
    const s = this.describe(ev, view);
    if (!s) return;
    this.logBox.prepend(h("li", {}, s));
    while (this.logBox.childElementCount > LOG_LINES) this.logBox.lastElementChild!.remove();
  }

  /** Dernier événement marquant, en sous-titre, le temps de le lire. */
  private caption(ev: E, view: V): void {
    const s = this.notable(ev) ? this.describe(ev, view) : null;
    if (!s) return;
    this.captionBox.textContent = typo(s);
    this.captionBox.hidden = false;
    clearTimeout(this.captionTimer);
    this.captionTimer = window.setTimeout(() => (this.captionBox.hidden = true), CAPTION_MS);
  }

  // --- Place à l'écran --------------------------------------------------------------------------------

  /** La caméra cadre le plateau dans ce que l'interface laisse libre en ce moment. */
  protected reframe(): void {
    // La fiche d'une case s'ouvre à droite, sauf si une décision y est déjà en cours.
    this.overlay.classList.toggle("aside", this.roomy);
    const wide = this.roomy || !this.journal.hidden || this.extra.childElementCount > 0 || this.overlay.childElementCount > 0;
    this.board?.setInsets({ left: PLAYERS, right: wide ? SHEET : ACTION, top: 0, bottom: CAPTION });
  }

  private toggleJournal(open = this.journal.hidden): void {
    this.journal.hidden = !open;
    this.captionBox.hidden = true;
    this.reframe();
  }

  private unpin(): void {
    for (const s of this.seats.values()) s.li.classList.remove("pinned");
  }

  // --- Panneaux -------------------------------------------------------------------------------------

  /** Le client signale chaque ping : on ne redessine que si la salle ou mes actions ont changé. */
  update(s: ClientState): void {
    const key = JSON.stringify([s.pending.length, s.status, s.room?.afk, s.room?.players.map((p) => [p.id, p.connected, p.host])]);
    if (key === this.roomKey) return;
    this.roomKey = key;
    this.renderTurn();
    if (this.view) this.renderSeats(this.view);
  }

  protected renderAll(): void {
    const v = this.view;
    if (!v) return;
    this.renderSeats(v);
    this.renderTurn();
    this.onView(v);
    this.reframe();
    this.renderEnd(v);
  }

  protected renderTurn(): void {
    const v = this.view;
    if (!v) return;
    const t = this.title(v);
    this.turnBox.replaceChildren(h("p", {}, t.over), h("h2", { class: t.mine ? "mine" : "" }, t.title));
    this.hintBox.textContent = typo(t.hint);
    clear(this.actions);
    this.roomy = false;
    if (!v.ended) this.renderActions(v);
    // Une décision : consigne et compte à rebours passent en tête de sa fiche.
    this.play.classList.toggle("sheeted", this.roomy);
    if (this.roomy) this.play.prepend(this.hintBox, this.clockBox);
    else this.turn.append(this.hintBox, this.clockBox);
    this.renderClock();
    this.reframe();
  }

  private renderClock(): void {
    const v = this.view;
    if (!v || v.ended) {
      this.clockBox.hidden = true;
      return;
    }
    const now = this.deps.client.serverNow();
    let text = this.gameClock(v, now);
    if (!text) {
      const afk = this.deps.client.state.room?.afk ?? {};
      const here = (id: string) => this.deps.client.state.room?.players.find((x) => x.id === id)?.connected ?? false;
      const leftFor = (id: string) => Math.ceil(((afk[id] ?? Infinity) - now) / 1000);
      // Un absent s'annonce tout de suite ; un joueur connecté n'est prévenu qu'à la fin de son délai.
      const who = v.players.find((p) => leftFor(p.id) < (here(p.id) ? IDLE_WARNING : Infinity));
      if (who) {
        const left = leftFor(who.id);
        const mine = who.id === this.me;
        text = left > 0 ? `${mine ? "Toujours là ? Tour automatique" : `${who.name} ne joue pas : tour automatique`} dans ${left} s` : `Tour de ${who.name} joué automatiquement, prudemment`;
      }
    }
    const calm = !text;
    text ??= this.limitClock(v, now);
    this.clockBox.classList.toggle("muted", calm);
    this.clockBox.hidden = !text;
    if (text && this.clockBox.textContent !== text) this.clockBox.textContent = text;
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
        chip.append(made.face, h("span", { class: "pname" }, p.name), cash, made.tags);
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
      s.cash.firstChild!.textContent = this.money(this.cashShown.get(p.id) ?? p.cash);
      s.worth.textContent = typo(x.worth);
      const tags = [...(!connected && !x.out ? [{ text: "absent", warn: true }] : []), ...x.tags];
      const key = JSON.stringify([tags, x.key]);
      if (key === s.key) continue;
      s.key = key;
      s.tags.replaceChildren(...tags.map((t) => h("span", { class: t.warn ? "tag warn" : "tag", attrs: { title: t.title ?? "" } }, t.text)));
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
    this.tip.hidden = false;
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

  private showRules(): void {
    if (!this.view) return;
    const r = this.rules(this.view);
    this.openModal(
      "wide",
      h("h2", {}, r.title),
      h("dl", { class: "rules" }, ...r.items.flatMap(([k, d]) => [h("dt", {}, k), h("dd", {}, d)])),
      h("p", { class: "muted small" }, "Espace ou Entrée : action principale. Échap : fermer. M : son. F2 : mesures de rendu."),
      h("div", { class: "row end" }, h("button", { class: "btn primary", on: { click: () => this.dismissModal() } }, "Compris")),
    );
  }

  private showDisplay(): void {
    const row = (label: string, hint: string, control: HTMLElement) => h("div", { class: "field" }, h("div", {}, h("span", { class: "field-label" }, label), h("p", { class: "muted small" }, hint)), control);
    this.openModal(
      "",
      h("h2", {}, "Affichage"),
      row("Animations", "Lente par défaut, pour savourer.", segmented(["lente", "normale", "rapide"], speedPref.get(), speedPref.set)),
      row("Caméra", "Cinéma : elle suit les dés et les pions.", segmented(["cinéma", "fixe"], cameraPref.get(), cameraPref.set)),
      row("Qualité 3D", `Auto : s'adapte à la machine.${this.board && qualityPref.get() === "auto" ? ` En ce moment : ${this.board.qualityName}.` : ""}`, segmented(["auto", "haute", "moyenne", "basse"], qualityPref.get(), (q) => (qualityPref.set(q), this.board?.applyQuality()))),
      h("p", { class: "muted small" }, "Molette : zoom. Glisser : tourner autour de la table. Double clic : recentrer."),
      h("div", { class: "row end" }, h("button", { class: "btn primary", on: { click: () => this.dismissModal() } }, "Fermer")),
    );
  }

  /** Quitter à tout moment, sans casser la partie des autres. */
  private confirmQuit(): void {
    this.openModal(
      "",
      h("h2", {}, "Quitter la partie ?"),
      h("p", {}, this.quitEffect(this.view)),
      h(
        "div",
        { class: "row end" },
        h("button", { class: "btn ghost", on: { click: () => this.dismissModal() } }, "Rester"),
        h("button", { class: "btn danger", on: { click: () => this.deps.client.act({ t: "room.leave" }) } }, "Quitter"),
      ),
    );
  }

  private renderEnd(v: V): void {
    const show = !!v.ended && !this.busy;
    if (show === this.endShown) return;
    this.endShown = show;
    this.endBox.hidden = !show;
    if (!show) return clear(this.endBox);
    sfx.win();
    const p = this.podium(v);
    this.endBox.append(
      h(
        "div",
        { class: "podium-card" },
        h("p", { class: "muted" }, p.over),
        h("h1", {}, p.title),
        h("ol", { class: "ranking" }, ...p.rows.map(([name, score]) => h("li", {}, h("span", { class: "pname" }, name), h("span", { class: "score" }, score)))),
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
    this.queue = [];
    this.closeModal?.();
    for (const f of this.cleanups) f();
    this.board?.destroy();
    this.board = null;
    this.seats.clear();
  }
}
