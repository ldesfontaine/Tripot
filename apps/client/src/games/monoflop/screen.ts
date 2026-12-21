import {
  JAIL_FINE,
  buildingsValue,
  groupTilesOf,
  levelCost,
  maxLevel,
  mortgageOf,
  netWorth,
  ownsGroup,
  rentFor,
  theme,
  unmortgageOf,
  type BoardTheme,
  type MonoFlopMove,
  type CEvent,
  type CPlayer,
  type CView,
  type Offer,
} from "@tripot/shared";
import type { ClientState } from "../../net/client.js";
import type { GameScreen, GameScreenDeps } from "../registry.js";
import { sfx } from "../../sound.js";
import { clear, h, hex } from "../../ui/dom.js";
import type { Board3D } from "./board3d.js";
import { animationSpeed, ANIM_SPEEDS, setAnimationSpeed, type AnimSpeed } from "../common/prefs.js";

/*
 * Écran de partie MonoFlop. Le serveur envoie (état, événements) ; on rejoue les événements
 * en animation (dés, pions, pièces, constructions) puis on se cale sur l'état. Pendant
 * l'aller-retour réseau, les dés tournent déjà (lancer optimiste) : la latence ne se voit pas.
 */

/** Monnaie du plateau en cours (¤ ou F). */
let CURRENCY = "¤";
const fmt = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} ${CURRENCY}`;

export class MonoFlopScreen implements GameScreen {
  readonly el: HTMLElement;
  private board: Board3D | null = null;
  private view: CView | null = null;
  private readonly queue: { view: CView; events: CEvent[] }[] = [];
  private busy = false;
  private destroyed = false;
  private readonly cashShown = new Map<string, number>();
  private readonly lines: string[] = [];
  private selected: number | null = null;
  private tradeWith: string | null = null;
  private confirmBankrupt = false;
  private unsub: (() => void)[] = [];
  private timer: number;

  private readonly boardHost = h("div", { class: "cad-board" });
  private readonly turnBox = h("div", { class: "cad-turn" });
  private readonly actions = h("div", { class: "cad-actions" });
  private readonly playersBox = h("ul", { class: "cad-players" });
  private readonly offersBox = h("div", { class: "cad-offers" });
  private readonly logBox = h("ol", { class: "cad-log" });
  private readonly popup = h("div", { class: "cad-popup", attrs: { hidden: true } });
  private readonly cardBox = h("div", { class: "cad-card", attrs: { hidden: true } });
  private readonly modal = h("div", { class: "cad-modal", attrs: { hidden: true } });
  private readonly endBox = h("div", { class: "cad-end", attrs: { hidden: true } });
  private readonly tip = h("div", { class: "cad-tip", attrs: { hidden: true, role: "tooltip" } });
  private readonly hint = h("p", { class: "cad-hint" });
  private readonly speedBox = h("div", { class: "segmented small", attrs: { title: "Vitesse des animations" } });

  /** Plateau (noms, cartes, monnaie) de la partie en cours. */
  private get th(): BoardTheme {
    return theme(this.view?.settings.board);
  }

  constructor(private readonly deps: GameScreenDeps) {
    this.el = h(
      "section",
      { class: "cad" },
      h("div", { class: "cad-left" }, this.boardHost, this.popup, this.cardBox, this.tip),
      h(
        "aside",
        { class: "cad-side" },
        h(
          "div",
          { class: "cad-toolbar" },
          h("button", { class: "btn ghost small", on: { click: () => this.openRules() } }, "Règles"),
          this.speedBox,
          h("button", { class: "btn ghost small danger-text", on: { click: () => this.confirmQuit() } }, "Quitter la partie"),
        ),
        h("div", { class: "cad-status" }, this.turnBox, this.hint),
        this.actions,
        h("h3", {}, "Joueurs"),
        this.playersBox,
        this.offersBox,
        h("h3", {}, "Journal"),
        this.logBox,
      ),
      this.modal,
      this.endBox,
    );
    this.unsub.push(deps.client.onGame((view, events) => this.enqueue(view as CView, events as CEvent[])));
    this.renderSpeed();
    void document.fonts.ready.then(async () => {
      // Three.js n'est chargé qu'à l'entrée en partie : le salon reste léger.
      const { Board3D } = await import("./board3d.js");
      const b = await Board3D.create(this.boardHost);
      if (this.destroyed) return b.destroy();
      this.board = b;
      b.speed = this.baseSpeed();
      b.onTileClick = (i) => this.select(i);
      b.onTileHover = (i, x, y) => this.showTip(i, x, y);
      const g = deps.client.state.game;
      if (g) this.reset(g.view as CView);
      this.pump();
    });
    // Compte à rebours des enchères.
    this.timer = window.setInterval(() => {
      const afk = this.deps.client.state.room?.afk ?? {};
      if (this.view?.stage.k === "auction" || Object.keys(afk).length) this.renderActions();
    }, 250);
    window.addEventListener("keydown", this.onKey);
  }

  private readonly onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === "Escape") {
      this.select(null);
      this.closeModal();
    }
    if (e.key === " " || e.key === "Enter") {
      const btn = this.actions.querySelector<HTMLButtonElement>("button.primary:not(:disabled)");
      if (btn) {
        e.preventDefault();
        btn.click();
      }
    }
  };

  private get me(): string | null {
    return this.deps.client.state.playerId;
  }

  private move(m: MonoFlopMove): void {
    if (m.k === "roll") this.board?.startShake();
    this.deps.client.act({ t: "game.move", move: m });
    this.renderActions();
  }

  // --- File d'animation -------------------------------------------------------

  private enqueue(view: CView, events: CEvent[]): void {
    if (!this.view || events.length === 0) {
      // Premier état ou resynchronisation (reconnexion) : pas d'animation.
      if (!this.busy && this.queue.length === 0) {
        this.reset(view);
        return;
      }
    }
    this.queue.push({ view, events });
    this.pump();
  }

  private reset(view: CView): void {
    this.view = view;
    CURRENCY = theme(view.settings.board).currency;
    this.cashShown.clear();
    this.lines.length = 0;
    clear(this.logBox);
    for (const e of view.log) this.pushLine(e, view);
    this.board?.sync(view, true);
    this.renderAll();
  }

  private async pump(): Promise<void> {
    if (this.busy || !this.board) return;
    this.busy = true;
    while (this.queue.length && !this.destroyed) {
      const item = this.queue.shift()!;
      const b = this.board;
      // En retard (rafale ou reconnexion) : on accélère pour rattraper.
      const base = this.baseSpeed();
      // En retard (rafale, reconnexion) : on accélère pour rattraper, sans jamais sauter d'étape.
      b.speed = this.queue.length > 1 ? Math.max(base, 4) : this.queue.length === 1 ? Math.max(base, 1.8) : base;
      const prev = this.view ?? item.view;
      for (const ev of item.events) {
        this.pushLine(ev, item.view);
        await this.animate(ev, prev, item.view);
        this.renderPlayers(prev);
      }
      this.view = item.view;
      this.cashShown.clear();
      b.sync(item.view);
      this.renderAll();
    }
    this.busy = false;
    this.renderActions();
    if (this.view) this.renderEnd(this.view);
  }

  private name(view: CView, id: string | null): string {
    if (id === null) return "la banque";
    return view.players.find((p) => p.id === id)?.name ?? "?";
  }

  private async animate(ev: CEvent, prev: CView, next: CView): Promise<void> {
    const b = this.board!;
    const cash = (id: string, delta: number) => {
      const base = this.cashShown.get(id) ?? prev.players.find((p) => p.id === id)?.cash ?? 0;
      this.cashShown.set(id, base + delta);
      this.floater(id, delta);
    };
    switch (ev.e) {
      case "turn":
        if (ev.p === this.me) sfx.turn();
        break;
      case "dice":
        await b.showDice(ev.d);
        break;
      case "move":
        if (ev.steps === 0) sfx.jail();
        await b.moveToken(ev.p, ev.from, ev.to, ev.steps);
        break;
      case "pay": {
        const fromTile = ev.from ? b.tokenTile(ev.from) : null;
        const toTile = ev.to ? b.tokenTile(ev.to) : null;
        if (ev.from) cash(ev.from, -ev.amount);
        if (ev.to) cash(ev.to, ev.amount);
        if (ev.to === this.me) sfx.coin();
        else if (ev.from === this.me) sfx.pay();
        await b.coins(fromTile, toTile, ev.amount);
        break;
      }
      case "buy": {
        const p = next.players.find((x) => x.id === ev.p);
        b.setOwner(ev.tile, p?.color ?? null, false);
        sfx.coin();
        await b.pulseTile(ev.tile, p?.color);
        break;
      }
      case "sold":
        if (ev.p) b.setOwner(ev.tile, next.players.find((x) => x.id === ev.p)?.color ?? null, false);
        await b.pulseTile(ev.tile);
        break;
      case "card":
        sfx.card();
        await this.showCard(this.th.deckNames[ev.deck], ev.text, this.name(next, ev.p));
        break;
      case "build":
      case "sell":
        sfx.build();
        await b.buildAnim(ev.tile, ev.houses);
        break;
      case "mortgage":
        b.setOwner(ev.tile, next.players.find((x) => x.id === ev.p)?.color ?? null, ev.on);
        break;
      case "bankrupt":
        sfx.bankrupt();
        this.deps.toast(`${this.name(next, ev.p)} fait faillite !`);
        break;
      case "end":
        sfx.win();
        break;
      default:
        break;
    }
  }

  private showCard(title: string, text: string, who: string): Promise<void> {
    return new Promise((done) => {
      clear(this.cardBox);
      const finish = () => {
        this.cardBox.hidden = true;
        clearTimeout(t);
        done();
      };
      this.cardBox.append(
        h("div", { class: "cad-card-inner" }, h("p", { class: "eyebrow" }, `${title} · ${who}`), h("p", { class: "cad-card-text" }, text), h("p", { class: "muted small" }, "clic pour continuer")),
      );
      this.cardBox.hidden = false;
      this.cardBox.onclick = finish;
      const t = setTimeout(finish, (this.board?.speed ?? 1) >= 50 ? 0 : 2600 / (this.board?.speed ?? 1));
    });
  }

  private floater(pid: string, delta: number): void {
    const row = this.playersBox.querySelector<HTMLElement>(`[data-pid="${CSS.escape(pid)}"] .cad-cash`);
    if (!row) return;
    const f = h("span", { class: `floater ${delta >= 0 ? "plus" : "minus"}` }, `${delta >= 0 ? "+" : "−"}${fmt(Math.abs(delta))}`);
    row.append(f);
    setTimeout(() => f.remove(), 1200);
  }

  private pushLine(ev: CEvent, view: CView): void {
    const n = (id: string | null) => this.name(view, id);
    const T = (i: number) => this.th.tiles[i]!.name;
    let s: string | null = null;
    switch (ev.e) {
      case "turn":
        s = `— Tour ${ev.round} · à ${n(ev.p)} de jouer`;
        break;
      case "dice":
        s = `${n(ev.p)} fait ${ev.d[0]} + ${ev.d[1]}${ev.d[0] === ev.d[1] ? " (double !)" : ""}`;
        break;
      case "pay":
        s = `${n(ev.from)} → ${ev.pot ? (ev.from ? "cagnotte" : n(ev.to)) : n(ev.to)} : ${fmt(ev.amount)} (${ev.why})`;
        break;
      case "buy":
        s = `${n(ev.p)} achète ${T(ev.tile)}`;
        break;
      case "card":
        s = `${n(ev.p)} tire : « ${ev.text} »`;
        break;
      case "jail":
        s = `${n(ev.p)} part en prison (${this.jailName})`;
        break;
      case "free":
        s = `${n(ev.p)} sort de prison`;
        break;
      case "build":
        s = `${n(ev.p)} construit sur ${T(ev.tile)} (${this.levelName(ev.tile, ev.houses)})`;
        break;
      case "sell":
        s = `${n(ev.p)} démolit sur ${T(ev.tile)}`;
        break;
      case "mortgage":
        s = `${n(ev.p)} ${ev.on ? "hypothèque" : "lève l'hypothèque de"} ${T(ev.tile)}`;
        break;
      case "auction":
        s = `Enchère ouverte : ${T(ev.tile)}`;
        break;
      case "bid":
        s = `${n(ev.p)} enchérit ${fmt(ev.amount)}`;
        break;
      case "sold":
        s = ev.p ? `${T(ev.tile)} adjugé à ${n(ev.p)} pour ${fmt(ev.amount)}` : `${T(ev.tile)} : aucun preneur`;
        break;
      case "offer":
        s = `${n(ev.from)} propose un échange à ${n(ev.to)}`;
        break;
      case "trade":
        s = ev.done ? `Échange conclu entre ${n(ev.from)} et ${n(ev.to)}` : `Échange annulé`;
        break;
      case "debt":
        s = `${n(ev.p)} doit ${fmt(ev.amount)} et n'a pas assez`;
        break;
      case "bankrupt":
        s = `${n(ev.p)} fait faillite${ev.to ? ` au profit de ${n(ev.to)}` : ""}`;
        break;
      case "end":
        s = `Fin de partie : ${ev.winner ? `${n(ev.winner)} gagne` : "égalité"}`;
        break;
    }
    if (!s) return;
    this.lines.push(s);
    if (this.lines.length > 200) this.lines.shift();
    this.logBox.prepend(h("li", { class: "new" }, s));
    while (this.logBox.children.length > 200) this.logBox.lastElementChild?.remove();
  }

  // --- Rendu des panneaux ------------------------------------------------------

  update(_s: ClientState): void {
    this.renderActions();
    if (this.view) this.renderPlayers(this.view);
  }

  private renderAll(): void {
    const v = this.view;
    if (!v) return;
    this.renderPlayers(v);
    this.renderActions();
    this.renderOffers(v);
    this.renderPopup();
    this.renderEnd(v);
  }

  private renderPlayers(v: CView): void {
    clear(this.playersBox);
    const room = this.deps.client.state.room;
    const cur = v.players[v.turn]?.id;
    for (const p of v.players) {
      const connected = room?.players.find((x) => x.id === p.id)?.connected ?? false;
      const chips = h("div", { class: "cad-chips" });
      v.tiles.forEach((o, i) => {
        if (o.owner !== p.id) return;
        const t = this.th.tiles[i]!;
        const chip = h("button", {
          class: `chip${o.mortgaged ? " mortgaged" : ""}`,
          attrs: { title: t.name, "data-color": hex(t.group !== undefined ? this.th.quartiers[t.group]!.color : t.kind === "cable" ? 0xded6e0 : 0xaaa1ae) },
          on: { click: () => this.select(i) },
        });
        chips.append(chip);
      });
      const swatch = h("span", { class: "swatch", attrs: { "data-color": hex(p.color) } });
      const li = h(
        "li",
        { class: `cad-player${p.id === cur && !v.ended ? " current" : ""}${p.bankrupt ? " out" : ""}${p.id === this.me ? " me" : ""}`, attrs: { "data-pid": p.id } },
        h(
          "div",
          { class: "row" },
          swatch,
          h("span", { class: "pname" }, p.name),
          p.inJail ? h("span", { class: "tag warn" }, "en prison") : null,
          p.jailCards.length ? h("span", { class: "tag", attrs: { title: "Bons de sortie de prison" } }, `bon ×${p.jailCards.length}`) : null,
          !connected && !p.bankrupt ? h("span", { class: "tag warn" }, "absent") : null,
          p.bankrupt ? h("span", { class: "tag" }, "faillite") : null,
          h("span", { class: "cad-cash" }, fmt(this.cashShown.get(p.id) ?? p.cash)),
        ),
        chips,
        p.id !== this.me && !p.bankrupt && !p.bankrupt && !v.ended && this.me && !v.players.find((x) => x.id === this.me)?.bankrupt
          ? h("button", { class: "btn ghost small", on: { click: () => this.openTrade(p.id) } }, "Proposer un échange")
          : null,
      );
      this.playersBox.append(li);
    }
    this.playersBox.querySelectorAll<HTMLElement>("[data-color]").forEach((el) => {
      el.style.backgroundColor = el.dataset.color ?? "";
    });
  }

  private pendingMove(): boolean {
    return this.deps.client.state.pending.some((p) => p.action.t === "game.move");
  }

  private renderActions(): void {
    const v = this.view;
    clear(this.actions);
    clear(this.turnBox);
    if (!v) return;
    CURRENCY = this.th.currency;
    this.hint.textContent = this.hintFor(v);
    const me = v.players.find((p) => p.id === this.me);
    const cur = v.players[v.turn]!;
    const mine = cur.id === this.me;
    const st = v.stage;
    const wait = this.busy || this.pendingMove();
    const btn = (label: string, m: MonoFlopMove, primary = false, disabled = false) =>
      h("button", { class: `btn${primary ? " primary" : ""}`, attrs: { disabled: disabled || wait }, on: { click: () => this.move(m) } }, label);

    if (v.ended) {
      this.turnBox.append(h("p", { class: "eyebrow" }, "Partie terminée"), h("h2", { class: "display" }, `${this.name(v, v.ended.winner)} gagne`));
      return;
    }
    this.turnBox.append(
      h("p", { class: "eyebrow" }, `Tour ${v.round}${v.settings.maxRounds ? ` / ${v.settings.maxRounds}` : ""}`),
      h("h2", { class: `display${mine ? " mine" : ""}` }, mine ? "À toi de jouer" : `Au tour de ${cur.name}`),
    );
    const afkAt = this.deps.client.state.room?.afk[cur.id];
    if (afkAt !== undefined) {
      const left = Math.ceil((afkAt - this.deps.client.serverNow()) / 1000);
      this.turnBox.append(
        h("p", { class: "cad-afk" }, left > 0 ? `${cur.name} est absent · tour automatique dans ${left} s` : `${cur.name} est absent · tour joué automatiquement (prudemment)`),
      );
    }
    if (!me || me.bankrupt) {
      this.actions.append(h("p", { class: "muted" }, "Tu regardes la partie."));
      return;
    }

    if (st.k === "auction") {
      const t = this.th.tiles[st.tile]!;
      const left = Math.max(0, Math.ceil((st.deadline - this.deps.client.serverNow()) / 1000));
      const active = st.active.includes(me.id);
      const box = h(
        "div",
        { class: "cad-auction" },
        h("p", { class: "eyebrow" }, `Enchère · ${left} s`),
        h("strong", {}, t.name),
        h("p", {}, st.bidder ? `Meilleure offre : ${fmt(st.bid)} par ${this.name(v, st.bidder)}` : "Aucune offre pour l'instant."),
      );
      if (active) {
        const row = h("div", { class: "row wrap" });
        for (const inc of [10, 50, 100]) {
          const amount = st.bid + inc;
          row.append(btn(`${fmt(amount)}`, { k: "bid", amount }, inc === 10, amount > me.cash));
        }
        row.append(btn("Je me retire", { k: "pass" }, false, st.bidder === me.id));
        box.append(row);
      } else box.append(h("p", { class: "muted" }, "Tu t'es retiré."));
      this.actions.append(box);
      return;
    }

    if (!mine) {
      this.actions.append(h("p", { class: "muted" }, `${cur.name} réfléchit…`));
      return;
    }

    if (st.k === "roll") {
      if (me.inJail) {
        this.actions.append(
          h("p", { class: "muted" }, `En prison (${this.jailName}) · essai ${me.jailTurns + 1}/3.`),
          btn("Tenter un double", { k: "roll" }, true),
          btn(`Payer ${fmt(JAIL_FINE)}`, { k: "jailPay" }, false, me.cash < JAIL_FINE),
          me.jailCards.length ? btn("Utiliser un bon", { k: "jailCard" }) : "",
        );
      } else {
        this.actions.append(btn(v.doubles > 0 ? "Relancer (double !)" : "Lancer les dés", { k: "roll" }, true));
      }
    } else if (st.k === "buy") {
      const t = this.th.tiles[st.tile]!;
      this.actions.append(
        h("p", {}, h("strong", {}, t.name), ` · ${fmt(t.price!)}`),
        btn(`Acheter le terrain · ${fmt(t.price!)}`, { k: "buy" }, true, me.cash < t.price!),
      );
      // Règle du projet d'origine : achat direct avec 1 ou 2 maisons.
      if (v.settings.buyWithHouses && t.kind === "street") {
        for (const n of [1, 2] as const) {
          const cost = t.price! + buildingsValue(t, n);
          this.actions.append(btn(`Acheter + ${n} ${n > 1 ? this.th.houses : this.th.house} · ${fmt(cost)}`, { k: "buy", houses: n }, false, me.cash < cost || v.houses < n));
        }
      }
      this.actions.append(btn(v.settings.auctions ? "Ne pas acheter (mise aux enchères)" : "Ne pas acheter", { k: "decline" }));
      if (me.cash < t.price!) this.actions.append(h("p", { class: "muted small" }, "Pas assez : hypothèque un bien (clic sur une case) ou laisse passer."));
    } else if (st.k === "debt") {
      const total = st.debts.reduce((a, d) => a + d.amount, 0);
      const bankruptBtn = h(
        "button",
        {
          class: "btn danger",
          attrs: { disabled: wait },
          on: {
            click: () => {
              if (!this.confirmBankrupt) {
                this.confirmBankrupt = true;
                this.renderActions();
                return;
              }
              this.confirmBankrupt = false;
              this.move({ k: "bankrupt" });
            },
          },
        },
        this.confirmBankrupt ? "Confirmer la faillite" : "Déclarer faillite",
      );
      this.actions.append(
        h("p", { class: "cad-debt" }, `Tu dois ${fmt(total)} (${st.reason}). Il te manque ${fmt(Math.max(0, total - me.cash))}.`),
        h("p", { class: "muted small" }, "Vends des bâtiments ou hypothèque des biens (clic sur une case), ou négocie un échange."),
        btn(`Payer ${fmt(total)}`, { k: "pay" }, true, me.cash < total),
        bankruptBtn,
      );
    } else if (st.k === "done") {
      this.actions.append(btn("Finir le tour", { k: "end" }, true));
    }
  }

  private renderOffers(v: CView): void {
    clear(this.offersBox);
    const mine = v.trades.filter((t) => t.to === this.me || t.from === this.me);
    if (!mine.length) return;
    this.offersBox.append(h("h3", {}, "Échanges"));
    const desc = (o: Offer) =>
      [o.cash ? fmt(o.cash) : "", ...o.tiles.map((i) => this.th.tiles[i]!.name), o.jailCards ? `${o.jailCards} bon(s)` : ""].filter(Boolean).join(", ") || "rien";
    for (const t of mine) {
      const incoming = t.to === this.me;
      this.offersBox.append(
        h(
          "div",
          { class: "cad-offer" },
          h("p", {}, incoming ? `${this.name(v, t.from)} te propose :` : `Ton offre à ${this.name(v, t.to)} :`),
          h("p", { class: "small" }, `Donne : ${desc(t.give)}`),
          h("p", { class: "small" }, `Contre : ${desc(t.get)}`),
          h(
            "div",
            { class: "row" },
            incoming ? h("button", { class: "btn primary small", on: { click: () => this.move({ k: "accept", trade: t.id }) } }, "Accepter") : null,
            incoming
              ? h("button", { class: "btn ghost small", on: { click: () => this.move({ k: "reject", trade: t.id }) } }, "Refuser")
              : h("button", { class: "btn ghost small", on: { click: () => this.move({ k: "cancel", trade: t.id }) } }, "Annuler"),
          ),
        ),
      );
    }
  }

  // --- Fiche d'une case ----------------------------------------------------------

  private select(i: number | null): void {
    this.selected = i;
    this.renderPopup();
  }

  private renderPopup(): void {
    const v = this.view;
    const i = this.selected;
    clear(this.popup);
    if (!v || i === null) {
      this.popup.hidden = true;
      return;
    }
    const t = this.th.tiles[i]!;
    const o = v.tiles[i]!;
    const owner = v.players.find((p) => p.id === o.owner);
    const mine = !!owner && owner.id === this.me && !v.ended;
    const head = h("div", { class: "cad-popup-head" }, h("strong", {}, t.name));
    if (t.group !== undefined) head.dataset.color = hex(this.th.quartiers[t.group]!.color);
    const body = h("div", { class: "cad-popup-body" });
    if (t.group !== undefined) body.append(h("p", { class: "eyebrow" }, this.th.quartiers[t.group]!.name));
    if (t.kind === "street") {
      const top = maxLevel(t);
      const table = h("table", {});
      t.rents!.forEach((r, k) => table.append(h("tr", { class: o.houses === k && o.owner ? "on" : "" }, h("td", {}, this.levelName(i, k, true)), h("td", {}, fmt(r)))));
      const costs = Array.from({ length: top }, (_, k) => fmt(levelCost(t, k + 1))).join(" / ");
      body.append(table, h("p", { class: "small muted" }, `Construction, niveau par niveau : ${costs}`));
      if (v.settings.groupDoubleRent) body.append(h("p", { class: "small muted" }, "Quartier complet : loyer du terrain nu doublé."));
    } else if (t.kind === "cable") {
      body.append(h("p", { class: "small" }, `Loyer selon le nombre de ${this.th.cableName}s possédées : ${this.th.cableRents.map(fmt).join(" / ")}`));
    } else if (t.kind === "utility") {
      body.append(h("p", { class: "small" }, `Loyer : ${this.th.utilityMult[0]} × les dés (une usine), ${this.th.utilityMult[1]} × (les deux).`));
    } else if (t.tax) {
      body.append(h("p", {}, `Taxe : ${fmt(t.tax)}`));
    } else {
      const info: Record<string, string> = {
        start: `Chaque passage rapporte ${fmt(v.settings.laneSalary)}${v.settings.exactStartBonus ? " (le double en s'arrêtant pile dessus)" : ""}.`,
        jail: `Simple visite… ou séjour forcé. Sortie : double, ${fmt(JAIL_FINE)} d'amende, ou bon de sortie.`,
        square: v.settings.squareJackpot ? `Cagnotte actuelle : ${fmt(v.pot)}` : "On s'y repose. Rien ne se passe.",
        gotojail: `Direction ${this.jailName}, sans prime.`,
        rumeur: `Tirez une carte « ${this.th.deckNames.rumeur} ».`,
        arrete: `Tirez une carte « ${this.th.deckNames.arrete} ».`,
      };
      body.append(h("p", {}, info[t.kind] ?? ""));
    }
    if (t.price) {
      body.append(
        h("p", { class: "small" }, `Prix ${fmt(t.price)} · Hypothèque ${fmt(mortgageOf(v.settings.board, i))}`),
        h("p", {}, owner ? `Propriétaire : ${owner.name}${o.mortgaged ? " (hypothéqué)" : ""}` : "À vendre"),
      );
    }
    if (mine) {
      const row = h("div", { class: "row wrap" });
      const act = (label: string, m: MonoFlopMove, ok = true) =>
        row.append(h("button", { class: "btn small", attrs: { disabled: !ok || this.busy }, on: { click: () => this.move(m) } }, label));
      if (t.kind === "street") {
        const full = ownsGroup(v, owner.id, t.group!);
        const myTurn = v.players[v.turn]?.id === this.me;
        const landed = v.settings.buildOnLanding && v.landedOwn === i && myTurn;
        const canBuild = (landed || (full && v.settings.groupBuilding)) && !o.mortgaged && o.houses < maxLevel(t);
        if (canBuild) {
          const cost = levelCost(t, o.houses + 1);
          act(`Construire ${this.levelName(i, o.houses + 1)} · ${fmt(cost)}`, { k: "build", tile: i }, owner.cash >= cost);
        } else if (o.houses < maxLevel(t) && v.settings.buildOnLanding) {
          body.append(h("p", { class: "small muted" }, "On construit ici en s'arrêtant sur la case."));
        }
        if (o.houses > 0) act(`Vendre (+${fmt(Math.floor(levelCost(t, o.houses) / 2))})`, { k: "sell", tile: i });
      }
      const groupBuilt = t.group !== undefined && groupTilesOf(v.settings.board, t.group).some((g) => v.tiles[g]!.houses > 0);
      if (!o.mortgaged && !groupBuilt) act(`Hypothéquer (+${fmt(mortgageOf(v.settings.board, i))})`, { k: "mortgage", tile: i });
      if (o.mortgaged) act(`Lever l'hypothèque (${fmt(unmortgageOf(v.settings.board, i))})`, { k: "unmortgage", tile: i }, owner.cash >= unmortgageOf(v.settings.board, i));
      body.append(row);
    }
    this.popup.append(head, body, h("button", { class: "cad-close", attrs: { "aria-label": "Fermer" }, on: { click: () => this.select(null) } }, "×"));
    this.popup.hidden = false;
    if (head.dataset.color) head.style.borderTopColor = head.dataset.color;
  }

  // --- Échanges ------------------------------------------------------------------

  private openTrade(to: string): void {
    const v = this.view;
    if (!v || !this.me) return;
    this.tradeWith = to;
    const me = v.players.find((p) => p.id === this.me)!;
    const other = v.players.find((p) => p.id === to)!;
    const side = (p: CPlayer, label: string) => {
      const picked = new Set<number>();
      const cash = h("input", { attrs: { type: "number", min: 0, max: p.cash, step: 10, value: 0 } });
      const cards = h("input", { attrs: { type: "number", min: 0, max: p.jailCards.length, value: 0 } });
      const list = h("div", { class: "cad-trade-tiles" });
      v.tiles.forEach((o, i) => {
        if (o.owner !== p.id) return;
        const t = this.th.tiles[i]!;
        const b = h("button", { class: "chip-btn" }, t.name);
        b.addEventListener("click", () => {
          if (picked.has(i)) picked.delete(i);
          else picked.add(i);
          b.classList.toggle("on", picked.has(i));
        });
        list.append(b);
      });
      if (!list.children.length) list.append(h("p", { class: "muted small" }, "Aucun bien."));
      const el = h(
        "div",
        { class: "cad-trade-side" },
        h("h3", {}, label),
        list,
        h("label", { class: "row" }, "Argent", cash),
        p.jailCards.length ? h("label", { class: "row" }, "Bons de sortie", cards) : null,
      );
      const read = (): Offer => ({
        cash: Math.max(0, Math.floor(Number(cash.value) || 0)),
        tiles: [...picked],
        jailCards: Math.max(0, Math.floor(Number(cards.value) || 0)),
      });
      return { el, read };
    };
    const give = side(me, "Tu donnes");
    const get = side(other, `${other.name} donne`);
    clear(this.modal);
    this.modal.append(
      h(
        "div",
        { class: "card cad-trade" },
        h("h2", { class: "display" }, `Échange avec ${other.name}`),
        h("div", { class: "cad-trade-grid" }, give.el, get.el),
        h(
          "div",
          { class: "row end" },
          h("button", { class: "btn ghost", on: { click: () => this.closeModal() } }, "Annuler"),
          h(
            "button",
            {
              class: "btn primary",
              on: {
                click: () => {
                  this.move({ k: "propose", to, give: give.read(), get: get.read() });
                  this.closeModal();
                },
              },
            },
            "Proposer",
          ),
        ),
      ),
    );
    this.modal.hidden = false;
  }

  private closeModal(): void {
    this.tradeWith = null;
    this.modal.hidden = true;
    clear(this.modal);
  }

  private renderEnd(v: CView): void {
    clear(this.endBox);
    if (!v.ended || this.busy) {
      this.endBox.hidden = true;
      return;
    }
    const reason = { last: "Dernier survivant", rounds: "Limite de tours atteinte", time: "Temps écoulé" }[v.ended.reason];
    const list = h("ol", { class: "cad-ranking" });
    for (const id of v.ended.ranking) {
      const p = v.players.find((x) => x.id === id)!;
      list.append(h("li", {}, h("span", { class: "pname" }, p.name), h("span", {}, p.bankrupt ? "faillite" : fmt(netWorth(v, p.id, p.cash)))));
    }
    this.endBox.append(
      h(
        "div",
        { class: "card center" },
        h("p", { class: "eyebrow" }, reason),
        h("h1", { class: "display" }, `${this.name(v, v.ended.winner)} rafle ${this.th.name}`),
        list,
        this.deps.isHost()
          ? h("button", { class: "btn primary", on: { click: () => this.deps.client.act({ t: "room.end" }) } }, "Retour au salon")
          : h("p", { class: "muted" }, "L'hôte peut relancer une partie depuis le salon."),
      ),
    );
    this.endBox.hidden = false;
  }

  // --- Aides d'affichage ------------------------------------------------------------

  private get jailName(): string {
    return this.th.tiles[10]?.name ?? "prison";
  }

  /** « 2 maisons », « hôtel »… selon le plateau et le niveau max de la rue. */
  private levelName(i: number, k: number, capital = false): string {
    const t = this.th.tiles[i]!;
    let s: string;
    if (k === 0) s = "terrain nu";
    else if (k === maxLevel(t)) s = this.th.hotel;
    else s = `${k} ${k > 1 ? this.th.houses : this.th.house}`;
    return capital ? s[0]!.toUpperCase() + s.slice(1) : s;
  }

  private baseSpeed(): number {
    if (location.search.includes("fast")) return 60;
    return ANIM_SPEEDS[animationSpeed()];
  }

  private renderSpeed(): void {
    clear(this.speedBox);
    const cur = animationSpeed();
    for (const k of Object.keys(ANIM_SPEEDS) as AnimSpeed[]) {
      this.speedBox.append(
        h(
          "button",
          {
            class: k === cur ? "seg active" : "seg",
            attrs: { title: `Animations ${k}s` },
            on: {
              click: () => {
                setAnimationSpeed(k);
                if (this.board && !this.busy) this.board.speed = this.baseSpeed();
                this.renderSpeed();
              },
            },
          },
          k[0]!.toUpperCase() + k.slice(1),
        ),
      );
    }
  }

  /** Infobulle de survol d'une case : l'essentiel en un coup d'œil. */
  private showTip(i: number | null, x: number, y: number): void {
    const v = this.view;
    if (i === null || !v) {
      this.tip.hidden = true;
      return;
    }
    const t = this.th.tiles[i]!;
    const o = v.tiles[i]!;
    const owner = v.players.find((p) => p.id === o.owner);
    clear(this.tip);
    const lines: string[] = [];
    if (t.group !== undefined) lines.push(this.th.quartiers[t.group]!.name);
    if (t.price !== undefined) {
      lines.push(owner ? `À ${owner.name}${o.mortgaged ? " · hypothéqué" : ""}` : `À vendre · ${fmt(t.price)}`);
      if (owner && !o.mortgaged) {
        const dice = v.dice ? v.dice[0] + v.dice[1] : 7;
        lines.push(`Loyer actuel : ${fmt(rentFor(v as never, i, dice))}${t.kind === "utility" ? " (selon les dés)" : ""}`);
      }
      if (o.houses > 0) lines.push(this.levelName(i, o.houses, true));
    } else if (t.tax) lines.push(`Taxe : ${fmt(t.tax)}`);
    this.tip.append(h("strong", {}, t.name), ...lines.map((l) => h("span", {}, l)), h("em", {}, "Clic pour le détail"));
    const host = this.boardHost.getBoundingClientRect();
    this.tip.style.left = `${Math.min(host.width - 230, x - host.left + 14)}px`;
    this.tip.style.top = `${Math.max(8, y - host.top - 10)}px`;
    this.tip.hidden = false;
  }

  /** Aide des règles en jeu, adaptée aux options de la partie. */
  private openRules(): void {
    const v = this.view;
    if (!v) return;
    const S = v.settings;
    const yes = (b: boolean) => (b ? "oui" : "non");
    const items: [string, string][] = [
      ["But", "Être le dernier joueur à ne pas faire faillite (ou le plus riche si une limite de tours ou de temps est réglée)."],
      ["Tour", "Lance les dés, avance, puis agis selon la case. Un double fait rejouer ; trois doubles d'affilée envoient en prison."],
      ["Achat", `Sur un terrain libre : l'acheter, ou le laisser${S.auctions ? " (il part alors aux enchères)" : ""}.${S.buyWithHouses ? ` Tu peux l'acheter directement avec 1 ou 2 ${this.th.houses}.` : ""}`],
      [
        "Construire",
        [S.buildOnLanding ? "En t'arrêtant sur ton terrain, tu peux l'améliorer d'un niveau ou plus." : "", S.groupBuilding ? "Avec un quartier complet, tu construis quand tu veux à ton tour." : ""].filter(Boolean).join(" ") +
          ` Le dernier niveau est ${this.th.hotel === "hôtel" ? "l'hôtel" : `la ${this.th.hotel}`}.${S.evenBuilding ? " Construction équilibrée dans le quartier." : ""}`,
      ],
      ["Loyers", `Le visiteur paie selon le niveau de construction.${S.groupDoubleRent ? " Terrain nu : doublé si le quartier est complet." : ""} Pas de loyer sur un bien hypothéqué.${S.jailRent ? "" : " Pas de loyer pour un propriétaire en prison."}`],
      ["Argent", `Départ : ${fmt(S.startingCash)}. Passage au départ : ${fmt(S.laneSalary)}${S.exactStartBonus ? " (doublé en s'arrêtant pile dessus)" : ""}.${S.squareJackpot ? " Taxes et amendes vont dans la cagnotte du parc." : ""}`],
      ["Prison", `${this.jailName} : sortie avec un double, ${fmt(JAIL_FINE)} d'amende ou un bon. Au 3e essai raté, amende obligatoire.`],
      ["Dettes", "Si tu ne peux pas payer : vends, hypothèque (moitié du prix, +10 % pour lever) ou échange. Sinon, faillite."],
      ["Échanges", "À tout moment, propose argent, terrains et bons à un autre joueur (bouton sous son nom)."],
      ["Options", `Enchères : ${yes(S.auctions)} · Cagnotte : ${yes(S.squareJackpot)} · Tour auto d'un absent : ${S.afkSec ? `${S.afkSec} s` : "jamais"} · Si quelqu'un quitte : ${S.leaveMode === "auto" ? "tour auto" : "faillite"}.`],
    ];
    clear(this.modal);
    this.modal.append(
      h(
        "div",
        { class: "card cad-rules" },
        h("h2", { class: "display" }, `Règles · ${this.th.name}`),
        h("dl", {}, ...items.flatMap(([k, d]) => [h("dt", {}, k), h("dd", {}, d)])),
        h("p", { class: "muted small" }, "Raccourcis : Espace / Entrée = action principale · Échap = fermer · M = son."),
        h("div", { class: "row end" }, h("button", { class: "btn primary", on: { click: () => this.closeModal() } }, "Compris")),
      ),
    );
    this.modal.hidden = false;
  }

  /** Quitter à tout moment, sans casser la partie des autres. */
  private confirmQuit(): void {
    const v = this.view;
    const effect =
      !v || v.ended
        ? "Tu retournes à l'accueil."
        : v.settings.leaveMode === "auto"
          ? "La partie continue sans toi : tes tours seront joués automatiquement et prudemment."
          : "Tu fais faillite : tes biens retournent à la banque et la partie continue pour les autres.";
    clear(this.modal);
    this.modal.append(
      h(
        "div",
        { class: "card center" },
        h("h2", { class: "display" }, "Quitter la partie ?"),
        h("p", {}, effect),
        h(
          "div",
          { class: "row end" },
          h("button", { class: "btn ghost", on: { click: () => this.closeModal() } }, "Rester"),
          h(
            "button",
            {
              class: "btn danger",
              on: {
                click: () => {
                  this.closeModal();
                  this.deps.client.act({ t: "room.leave" });
                },
              },
            },
            "Quitter",
          ),
        ),
      ),
    );
    this.modal.hidden = false;
  }

  /** Ce qu'il faut faire maintenant, en une phrase. */
  private hintFor(v: CView): string {
    const cur = v.players[v.turn]!;
    const mine = cur.id === this.me;
    const st = v.stage;
    if (v.ended) return "Partie terminée.";
    if (st.k === "auction") return "Enchère en cours : surenchéris ou retire-toi.";
    if (!mine) return `On attend ${cur.name}.`;
    if (st.k === "roll") return v.players.find((p) => p.id === this.me)?.inJail ? "En prison : tente un double, paie ou utilise un bon." : "Lance les dés (Espace).";
    if (st.k === "buy") return "Achète ce terrain ou laisse-le.";
    if (st.k === "debt") return "Trouve l'argent pour payer, ou déclare faillite.";
    return v.landedOwn != null && v.settings.buildOnLanding ? "Tu peux construire ici (clic sur la case), puis finir ton tour." : "Gère tes biens si tu veux, puis finis ton tour (Espace).";
  }

  destroy(): void {
    this.destroyed = true;
    clearInterval(this.timer);
    window.removeEventListener("keydown", this.onKey);
    this.tip.remove();
    for (const u of this.unsub) u();
    this.board?.destroy();
  }
}
