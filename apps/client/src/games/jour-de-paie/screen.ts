import { ADAPTATIONS, DAYS, DEALS, MAIL, type JEvent, type JourDePaieMove, type JPlayer, type JView } from "@tripot/shared";
import type { ClientState } from "../../net/client.js";
import { sfx } from "../../sound.js";
import { clear, h, hex } from "../../ui/dom.js";
import { ANIM_SPEEDS, animationSpeed, setAnimationSpeed, type AnimSpeed } from "../common/prefs.js";
import type { GameScreen, GameScreenDeps } from "../registry.js";
import type { Calendar3D } from "./calendar3d.js";

/*
 * Écran de Jour de paie. Comme MonoFlop : le serveur envoie (vue, événements), on rejoue les
 * événements en animation (dé qui roule, pion de jour en jour, lettres, billets), puis on se
 * cale sur l'état. Choix, votes et pierre-feuille-ciseaux s'affichent dans le panneau d'actions.
 */

const fmt = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} ¤`;
const DECK_LABEL: Record<string, string> = { courrier: "Courrier", affaires: "Affaire", malus: "Malus", bonus: "Bonus" };

export class JourDePaieScreen implements GameScreen {
  readonly el: HTMLElement;
  private board: Calendar3D | null = null;
  private view: JView | null = null;
  private readonly queue: { view: JView; events: JEvent[] }[] = [];
  private busy = false;
  private destroyed = false;
  private readonly unsub: (() => void)[] = [];
  private readonly cashShown = new Map<string, number>();
  private timer: number;
  private readonly boardHost = h("div", { class: "cad-board" });
  private readonly turnBox = h("div", { class: "cad-turn" });
  private readonly hint = h("p", { class: "cad-hint" });
  private readonly actions = h("div", { class: "cad-actions" });
  private readonly playersBox = h("ul", { class: "cad-players" });
  private readonly logBox = h("ol", { class: "cad-log" });
  private readonly cardBox = h("div", { class: "cad-card", attrs: { hidden: true } });
  private readonly tip = h("div", { class: "cad-tip", attrs: { hidden: true } });
  private readonly modal = h("div", { class: "cad-modal", attrs: { hidden: true } });
  private readonly endBox = h("div", { class: "cad-end", attrs: { hidden: true } });
  private readonly speedBox = h("div", { class: "segmented small" });

  constructor(private readonly deps: GameScreenDeps) {
    this.el = h(
      "section",
      { class: "cad" },
      h("div", { class: "cad-left" }, this.boardHost, this.cardBox, this.tip),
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
        h("h3", {}, "Journal"),
        this.logBox,
      ),
      this.modal,
      this.endBox,
    );
    this.renderSpeed();
    this.unsub.push(deps.client.onGame((v, ev) => this.enqueue(v as JView, ev as JEvent[])));
    void document.fonts.ready.then(async () => {
      const { Calendar3D } = await import("./calendar3d.js");
      const b = await Calendar3D.create(this.boardHost);
      if (this.destroyed) return b.destroy();
      this.board = b;
      b.speed = this.baseSpeed();
      b.onDayHover = (d, x, y) => this.showTip(d, x, y);
      b.onDayClick = (d) => this.showDay(d);
      const g = deps.client.state.game;
      if (g) this.reset(g.view as JView);
      void this.pump();
    });
    this.timer = window.setInterval(() => {
      if (Object.keys(this.deps.client.state.room?.afk ?? {}).length) this.renderActions();
    }, 500);
    window.addEventListener("keydown", this.onKey);
  }

  private readonly onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === "Escape") this.closeModal();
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

  private name(id: string | null): string {
    return id === null ? "la banque" : (this.view?.players.find((p) => p.id === id)?.name ?? "?");
  }

  private baseSpeed(): number {
    return location.search.includes("fast") ? 60 : ANIM_SPEEDS[animationSpeed()];
  }

  private move(m: JourDePaieMove): void {
    if (m.k === "roll") this.board?.startShake();
    this.deps.client.act({ t: "game.move", move: m });
    this.renderActions();
  }

  // --- File d'animation -----------------------------------------------------------------

  private enqueue(view: JView, events: JEvent[]): void {
    if ((!this.view || events.length === 0) && !this.busy && this.queue.length === 0) {
      this.reset(view);
      return;
    }
    this.queue.push({ view, events });
    void this.pump();
  }

  private reset(view: JView): void {
    this.view = view;
    this.cashShown.clear();
    clear(this.logBox);
    for (const e of view.log) this.pushLine(e, view);
    this.board?.sync(view);
    this.renderAll();
  }

  private async pump(): Promise<void> {
    if (this.busy || !this.board) return;
    this.busy = true;
    while (this.queue.length && !this.destroyed) {
      const item = this.queue.shift()!;
      const b = this.board;
      const base = this.baseSpeed();
      b.speed = this.queue.length > 1 ? Math.max(base, 4) : this.queue.length === 1 ? Math.max(base, 1.8) : base;
      const prev = this.view ?? item.view;
      for (const ev of item.events) {
        this.pushLine(ev, item.view);
        await this.animate(ev, prev);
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

  private async animate(ev: JEvent, prev: JView): Promise<void> {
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
        if (ev.why === "déplacement") await b.showDie(ev.d[0]!);
        else await this.showCard("Dés", `${this.name(ev.p)} · ${ev.why}`, `Résultat : ${ev.d.join(" et ")}`, 1400);
        break;
      case "move":
        await b.moveToken(ev.p, ev.from, ev.to);
        break;
      case "pay":
        if (ev.from) cash(ev.from, -ev.amount);
        if (ev.to) cash(ev.to, ev.amount);
        if (ev.to === this.me) sfx.coin();
        else if (ev.from === this.me) sfx.pay();
        await b.bills(ev.from, ev.to, ev.amount, !!ev.pot);
        break;
      case "card":
        if (ev.deck === "courrier") await b.letter(ev.p);
        sfx.card();
        await this.showCard(`${DECK_LABEL[ev.deck] ?? ""} · ${this.name(ev.p)}`, ev.title, `${ev.text}${ev.rule ? `\n${ADAPTATIONS[ev.title] ?? ev.rule}` : ""}`);
        break;
      case "payday":
        sfx.win();
        await this.showCard(
          `Jour de paie · mois ${ev.month}`,
          `${this.name(ev.p)} touche son salaire !`,
          `Salaire +${fmt(ev.salary)}${ev.bills ? ` · factures −${fmt(ev.bills)}` : " · aucune facture"}${ev.interest ? ` · intérêts −${fmt(ev.interest)}` : ""}`,
          2600,
        );
        if (ev.p) cash(ev.p, ev.salary);
        break;
      case "loan":
        cash(ev.p, ev.amount);
        await this.showCard("Banque", `${this.name(ev.p)} emprunte ${fmt(ev.amount)}`, ev.free ? "Prêt à taux zéro." : `Intérêts au jour de paie (${prev.settings.loanRate} % par mois).`, 1300);
        break;
      case "vote":
        sfx.win();
        await this.showCard(ev.title, `${this.name(ev.winner)} l'emporte !`, Object.entries(ev.tally).map(([id, n]) => `${this.name(id)} : ${n} voix`).join(" · "), 2000);
        break;
      case "rps":
        await this.showCard("Pierre-feuille-facture", ev.winner ? `${this.name(ev.winner)} gagne !` : "Égalité, on rejoue", `${this.name(ev.a)} : ${ev.pa} · ${this.name(ev.b)} : ${ev.pb}`, 1800);
        break;
      case "skip":
        await this.showCard("Tour passé", `${this.name(ev.p)} passe son tour`, "", 1000);
        break;
      case "bill":
        b.pulseDay(prev.players.find((p) => p.id === ev.p)?.pos ?? 0, 0xb999c7);
        break;
      case "end":
        sfx.win();
        break;
      default:
        break;
    }
  }

  private showCard(eyebrow: string, title: string, text: string, ms = 3000): Promise<void> {
    return new Promise((done) => {
      clear(this.cardBox);
      const finish = () => {
        this.cardBox.hidden = true;
        clearTimeout(t);
        done();
      };
      this.cardBox.append(
        h("div", { class: "cad-card-inner" }, h("p", { class: "eyebrow" }, eyebrow), h("p", { class: "cad-card-text" }, title), ...text.split("\n").filter(Boolean).map((l) => h("p", { class: "small" }, l)), h("p", { class: "muted small" }, "clic pour continuer")),
      );
      this.cardBox.hidden = false;
      this.cardBox.onclick = finish;
      const speed = this.board?.speed ?? 1;
      const t = setTimeout(finish, speed >= 50 ? 0 : ms / speed);
    });
  }

  private floater(pid: string, delta: number): void {
    const row = this.playersBox.querySelector<HTMLElement>(`[data-pid="${CSS.escape(pid)}"] .cad-cash`);
    if (!row) return;
    const f = h("span", { class: `floater ${delta >= 0 ? "plus" : "minus"}` }, `${delta >= 0 ? "+" : "−"}${fmt(Math.abs(delta))}`);
    row.append(f);
    setTimeout(() => f.remove(), 1200);
  }

  private pushLine(ev: JEvent, v: JView): void {
    const n = (id: string | null) => (id === null ? "la banque" : (v.players.find((p) => p.id === id)?.name ?? "?"));
    const lines: Partial<Record<JEvent["e"], () => string>> = {
      turn: () => `— à ${n((ev as { p: string }).p)}`,
    };
    let s: string | null = lines[ev.e]?.() ?? null;
    switch (ev.e) {
      case "dice":
        s = `${n(ev.p)} · ${ev.why} : ${ev.d.join(" + ")}`;
        break;
      case "move":
        s = `${n(ev.p)} → ${DAYS[ev.to]!.d === 0 ? "début du mois" : `le ${ev.to} (${DAYS[ev.to]!.name})`}`;
        break;
      case "pay":
        s = `${n(ev.from)} → ${ev.pot && !ev.to ? "cagnotte" : n(ev.to)} : ${fmt(ev.amount)} (${ev.why})`;
        break;
      case "card":
        s = `${n(ev.p)} · ${DECK_LABEL[ev.deck] ?? ""} : « ${ev.title} »`;
        break;
      case "deal":
        s = ev.sold ? `${n(ev.p)} revend ${DEALS[ev.card]!.titre} ${fmt(ev.price)}` : `${n(ev.p)} acquiert ${DEALS[ev.card]!.titre}${ev.price ? ` (${fmt(ev.price)})` : " (gratuit)"}`;
        break;
      case "loan":
        s = `${n(ev.p)} emprunte ${fmt(ev.amount)}${ev.free ? " (taux zéro)" : ""}`;
        break;
      case "repay":
        s = `${n(ev.p)} rembourse ${fmt(ev.amount)}`;
        break;
      case "bill":
        s = `${n(ev.p)} reçoit une facture : ${MAIL[ev.card]!.titre}`;
        break;
      case "payday":
        s = `Jour de paie de ${n(ev.p)} (mois ${ev.month}) : +${fmt(ev.salary)}, factures ${fmt(ev.bills)}, intérêts ${fmt(ev.interest)}`;
        break;
      case "skip":
        s = `${n(ev.p)} passe son tour`;
        break;
      case "vote":
        s = `${ev.title} : ${n(ev.winner)} l'emporte`;
        break;
      case "rps":
        s = ev.winner ? `Pierre-feuille-facture : ${n(ev.winner)} gagne` : "Pierre-feuille-facture : égalité";
        break;
      case "info":
        s = ev.text;
        break;
      case "end":
        s = `Fin de partie : ${n(ev.winner)} gagne`;
        break;
    }
    if (!s) return;
    this.logBox.prepend(h("li", { class: "new" }, s));
    while (this.logBox.children.length > 200) this.logBox.lastElementChild?.remove();
  }

  // --- Panneaux ---------------------------------------------------------------------------

  update(_s: ClientState): void {
    this.renderActions();
    if (this.view) this.renderPlayers(this.view);
  }

  private renderAll(): void {
    const v = this.view;
    if (!v) return;
    this.renderPlayers(v);
    this.renderActions();
    this.renderEnd(v);
  }

  private renderPlayers(v: JView): void {
    clear(this.playersBox);
    const room = this.deps.client.state.room;
    const cur = v.players[v.turn]?.id;
    for (const p of v.players) {
      const connected = room?.players.find((x) => x.id === p.id)?.connected ?? false;
      const billsTotal = p.bills.reduce((a, i) => a - MAIL[i]!.effet.montant, 0);
      const li = h(
        "li",
        { class: `cad-player${p.id === cur && !v.ended ? " current" : ""}${p.left ? " out" : ""}${p.id === this.me ? " me" : ""}`, attrs: { "data-pid": p.id } },
        h(
          "div",
          { class: "row" },
          h("span", { class: "swatch", attrs: { "data-color": hex(p.color) } }),
          h("span", { class: "pname" }, p.name),
          p.finished ? h("span", { class: "tag" }, "fini") : h("span", { class: "tag" }, `mois ${p.month} · le ${p.pos || "1er"}`),
          p.skip ? h("span", { class: "tag warn" }, "passe son tour") : null,
          !connected && !p.left ? h("span", { class: "tag warn" }, "absent") : null,
          h("span", { class: "cad-cash" }, fmt(this.cashShown.get(p.id) ?? p.cash)),
        ),
        h(
          "p",
          { class: "small muted jdp-line" },
          [
            p.loan ? `prêt ${fmt(p.loan)}` : "",
            p.freeLoan ? `prêt à 0 % ${fmt(p.freeLoan)}` : "",
            p.bills.length ? `${p.bills.length} facture(s) en attente : ${fmt(billsTotal)}` : "",
            p.deals.length ? `affaires : ${p.deals.map((d) => DEALS[d.card]!.titre).join(", ")}` : "",
            p.shields ? "matelas anti-malus" : "",
            p.coupons ? `${p.coupons} coupon(s)` : "",
          ]
            .filter(Boolean)
            .join(" · ") || "rien en attente",
        ),
      );
      this.playersBox.append(li);
    }
    this.playersBox.querySelectorAll<HTMLElement>("[data-color]").forEach((el) => (el.style.backgroundColor = el.dataset.color ?? ""));
  }

  private pending(): boolean {
    return this.deps.client.state.pending.some((p) => p.action.t === "game.move");
  }

  private hintFor(v: JView): string {
    const st = v.stage;
    const me = this.me;
    const cur = v.players[v.turn]!;
    if (v.ended) return "Partie terminée.";
    if (st.k === "choice") return st.who === me ? `À toi de choisir : ${st.title}.` : `${this.name(st.who)} choisit (${st.title}).`;
    if (st.k === "vote") return me && st.voters.includes(me) && !st.votes[me] ? "Vote ! (racontez-vous d'abord dans le chat)" : `Vote en cours : ${st.voters.filter((x) => !st.votes[x]).map((x) => this.name(x)).join(", ")}.`;
    if (st.k === "rps") return me && (st.a === me || st.b === me) && !st.picks[me] ? "Pierre, feuille ou ciseaux ? (choix secret)" : `Pierre-feuille-facture entre ${this.name(st.a)} et ${this.name(st.b)}.`;
    if (cur.id !== me) return `On attend ${cur.name}.`;
    if (st.k === "roll") return "Lance le dé (Espace).";
    return "Emprunte ou rembourse si besoin, puis finis ton tour (Espace).";
  }

  private renderActions(): void {
    const v = this.view;
    clear(this.actions);
    clear(this.turnBox);
    if (!v) return;
    const me = v.players.find((p) => p.id === this.me);
    const cur = v.players[v.turn]!;
    const mine = cur.id === this.me;
    const wait = this.busy || this.pending();
    const btn = (label: string, m: JourDePaieMove, primary = false, disabled = false) =>
      h("button", { class: `btn${primary ? " primary" : ""}`, attrs: { disabled: disabled || wait }, on: { click: () => this.move(m) } }, label);
    this.hint.textContent = this.hintFor(v);
    if (v.ended) {
      this.turnBox.append(h("p", { class: "eyebrow" }, "Partie terminée"), h("h2", { class: "display" }, `${this.name(v.ended.winner)} gagne`));
      return;
    }
    this.turnBox.append(
      h("p", { class: "eyebrow" }, `${cur.name} · mois ${cur.month} / ${v.settings.months}${v.pot ? ` · cagnotte ${fmt(v.pot)}` : ""}`),
      h("h2", { class: `display${mine ? " mine" : ""}` }, mine ? "À toi de jouer" : `Au tour de ${cur.name}`),
    );
    const afkAt = this.deps.client.state.room?.afk[cur.id];
    if (afkAt !== undefined) {
      const left = Math.ceil((afkAt - this.deps.client.serverNow()) / 1000);
      this.turnBox.append(h("p", { class: "cad-afk" }, left > 0 ? `${cur.name} est absent · tour automatique dans ${left} s` : `${cur.name} est absent · tour joué automatiquement`));
    }
    if (!me || me.left) {
      this.actions.append(h("p", { class: "muted" }, "Tu regardes la partie."));
      return;
    }
    const st = v.stage;
    if (st.k === "choice") {
      this.actions.append(h("p", {}, h("strong", {}, st.title)), h("p", { class: "small" }, st.text));
      if (st.who === me.id) st.options.forEach((o, k) => this.actions.append(btn(o.label, { k: "choose", option: o.id }, k === 0)));
      else this.actions.append(h("p", { class: "muted" }, `${this.name(st.who)} choisit…`));
      return;
    }
    if (st.k === "vote") {
      this.actions.append(h("p", {}, h("strong", {}, st.title)), h("p", { class: "small" }, st.text));
      if (st.voters.includes(me.id) && !st.votes[me.id]) {
        for (const c of st.candidates) if (c !== me.id || st.candidates.length === 1) this.actions.append(btn(`Voter pour ${this.name(c)}`, { k: "vote", for: c }));
      } else this.actions.append(h("p", { class: "muted" }, "Vote enregistré, on attend les autres."));
      return;
    }
    if (st.k === "rps") {
      this.actions.append(h("p", {}, h("strong", {}, `Pierre-feuille-facture · manche ${st.round}`)), h("p", { class: "small" }, "Le perdant paie 25 au gagnant. Ton choix reste secret jusqu'à ce que l'autre ait choisi."));
      if ((st.a === me.id || st.b === me.id) && !st.picks[me.id]) for (const p of ["pierre", "feuille", "ciseaux"] as const) this.actions.append(btn(p[0]!.toUpperCase() + p.slice(1), { k: "rps", pick: p }));
      else this.actions.append(h("p", { class: "muted" }, "En attente du choix de l'autre joueur."));
      return;
    }
    if (!mine) {
      this.actions.append(h("p", { class: "muted" }, `${cur.name} joue…`));
      return;
    }
    if (st.k === "roll") this.actions.append(btn("Lancer le dé", { k: "roll" }, true));
    if (st.k === "done") this.actions.append(btn("Finir le tour", { k: "end" }, true));
    const bank = h("div", { class: "row wrap" }, h("span", { class: "small muted" }, "Banque :"), btn("Emprunter 500", { k: "borrow", amount: 500 }), btn("Emprunter 1000", { k: "borrow", amount: 1000 }));
    if (me.loan > 0) bank.append(btn(`Rembourser ${fmt(Math.min(me.loan, me.cash))}`, { k: "repay", amount: Math.min(me.loan, me.cash) }, false, me.cash <= 0));
    this.actions.append(bank);
  }

  // --- Aide, survol, quitter, fin ------------------------------------------------------------

  private renderSpeed(): void {
    clear(this.speedBox);
    const cur = animationSpeed();
    for (const k of Object.keys(ANIM_SPEEDS) as AnimSpeed[]) {
      this.speedBox.append(
        h(
          "button",
          {
            class: k === cur ? "seg active" : "seg",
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

  private showTip(d: number | null, x: number, y: number): void {
    if (d === null) {
      this.tip.hidden = true;
      return;
    }
    const day = DAYS[d]!;
    clear(this.tip);
    const here = this.view?.players.filter((p) => p.pos === d).map((p) => p.name) ?? [];
    this.tip.append(h("strong", {}, d ? `Le ${d} · ${day.name}` : day.name), h("span", {}, ADAPTATIONS[day.name] ?? day.rule), here.length ? h("span", {}, `Ici : ${here.join(", ")}`) : "", h("em", {}, "Clic pour le détail"));
    const host = this.boardHost.getBoundingClientRect();
    this.tip.style.left = `${Math.min(host.width - 230, x - host.left + 14)}px`;
    this.tip.style.top = `${Math.max(8, y - host.top - 10)}px`;
    this.tip.hidden = false;
  }

  private showDay(d: number): void {
    const day = DAYS[d]!;
    void this.showCard(d ? `Le ${d} du mois` : "Case de départ", day.name, ADAPTATIONS[day.name] ?? day.rule, 4000);
  }

  private openRules(): void {
    const v = this.view;
    if (!v) return;
    const S = v.settings;
    const items: [string, string][] = [
      ["But", `Finir les ${S.months} mois avec le plus d'argent net (argent + moitié de la revente de vos affaires − prêts).`],
      ["Tour", "Lance un dé et avance d'autant de jours (on s'arrête au 31). Résous la case, puis finis ton tour."],
      ["Jour de paie", `Le 31 : salaire de ${fmt(S.payday)}, puis toutes tes factures en attente et ${S.loanRate} % d'intérêts sur ton prêt. Tu repars au début du mois suivant.`],
      ["Courrier", "Les factures attendent le jour de paie ; amendes, pubs, cadeaux et demandes d'argent s'appliquent tout de suite."],
      ["Affaires", "Achète une affaire sur une case « Bonne affaire » (ou en soldes), revends-la sur une case « Acheteur » ou au vide-grenier. Certaines reventes se jouent aux dés."],
      ["Banque", `Emprunte par 500 ou 1000 pendant ton tour, rembourse quand tu veux. Si tu ne peux pas payer, la banque prête d'office par tranches de 100.`],
      ["Malus / bonus", "Tuiles et coups de chance du pack : argent, tours passés, reculer, avancer, rejouer…"],
      ["Spécial", "Loterie (double = 200), dimanche (passe ton tour, +30), pari sportif, soldes, vide-grenier, contrôle fiscal, apéro (vote), pause café, cadeau empoisonné, journée de la banque."],
      ["Mini-jeux", "Les actions « en vrai » se jouent en ligne : votes (racontez dans le chat), dés, pierre-feuille-ciseaux à choix secrets, tombola."],
      ["Options", `Loterie : ${S.lottery ? "oui" : "non"} · Pari : ${S.bets ? "oui" : "non"} · Mini-jeux : ${S.miniGames ? "oui" : "non"} · Tour auto d'un absent : ${S.afkSec ? `${S.afkSec} s` : "jamais"}.`],
    ];
    clear(this.modal);
    this.modal.append(
      h(
        "div",
        { class: "card cad-rules" },
        h("h2", { class: "display" }, "Règles · Jour de paie"),
        h("dl", {}, ...items.flatMap(([k, d]) => [h("dt", {}, k), h("dd", {}, d)])),
        h("p", { class: "muted small" }, "Survole un jour du calendrier pour sa règle. Espace / Entrée = action principale · Échap = fermer · M = son."),
        h("div", { class: "row end" }, h("button", { class: "btn primary", on: { click: () => this.closeModal() } }, "Compris")),
      ),
    );
    this.modal.hidden = false;
  }

  private confirmQuit(): void {
    const v = this.view;
    const effect = !v || v.ended ? "Tu retournes à l'accueil." : v.settings.leaveMode === "auto" ? "La partie continue sans toi : tes tours seront joués automatiquement et prudemment." : "Tu abandonnes : tu seras classé dernier, la partie continue pour les autres.";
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
          h("button", { class: "btn danger", on: { click: () => (this.closeModal(), this.deps.client.act({ t: "room.leave" })) } }, "Quitter"),
        ),
      ),
    );
    this.modal.hidden = false;
  }

  private closeModal(): void {
    this.modal.hidden = true;
    clear(this.modal);
  }

  private renderEnd(v: JView): void {
    clear(this.endBox);
    if (!v.ended || this.busy) {
      this.endBox.hidden = true;
      return;
    }
    const list = h(
      "ol",
      { class: "cad-ranking" },
      ...v.ended.ranking.map((id) => {
        const p = v.players.find((x) => x.id === id) as JPlayer;
        return h("li", {}, h("span", { class: "pname" }, p.name), h("span", {}, p.left ? "a quitté" : fmt(v.ended!.scores[id] ?? 0)));
      }),
    );
    this.endBox.append(
      h(
        "div",
        { class: "card center" },
        h("p", { class: "eyebrow" }, v.settings.months > 1 ? `Fin des ${v.settings.months} mois` : "Fin du mois"),
        h("h1", { class: "display" }, `${this.name(v.ended.winner)} a le plus gros bas de laine`),
        list,
        this.deps.isHost() ? h("button", { class: "btn primary", on: { click: () => this.deps.client.act({ t: "room.end" }) } }, "Retour au salon") : h("p", { class: "muted" }, "L'hôte peut relancer depuis le salon."),
      ),
    );
    this.endBox.hidden = false;
  }

  destroy(): void {
    this.destroyed = true;
    clearInterval(this.timer);
    window.removeEventListener("keydown", this.onKey);
    for (const u of this.unsub) u();
    this.tip.remove();
    this.board?.destroy();
  }
}
