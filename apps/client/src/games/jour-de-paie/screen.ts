import { DEALS, GAME_TITLES, JourDePaie, MAIL, type JEvent, type JourDePaieMove, type JPlayer, type JView } from "@tripot/shared";
import { sfx } from "../../sound.js";
import { h } from "../../ui/dom.js";
import { BoardScreen, type SeatInfo, type Tag } from "../common/board-screen.js";
import { drawing } from "../common/card-art.js";
import { FAST } from "../common/prefs.js";
import type { GameScreenDeps } from "../registry.js";
import { faceOf } from "./card-art.js";
import type { Calendar3D } from "./calendar3d.js";

/* Écran de Jour de paie : dé, choix, livret, prêts, jour de paye, enchères ; le calendrier fait le reste. */

const { money, nameOf, describeEvent, itemTitle, DECK_NAMES, NAMES, DUES, LOAN, LOAN_MONTHS, WITHDRAW_FEE, SAVINGS_RATE, LAST_SAVING_DAY, BALLOT, DICE_PRIZE, MAX_STAKE, STAKE_WIN, LAST_TURNS } = JourDePaie;
const { billsOf, covers, daysOf, fairValue, gambleRefusal, handsOn, held, interestOf, loanRefusal, loansDue, nextBid, nextSaleDay, rescues, saveRefusal, score } = JourDePaie;
const TONE: Record<JourDePaie.Deck, string> = { courrier: "blue", affaires: "amber", malus: "rose", bonus: "blue" };
/** Options qui reviennent à ne rien faire. */
const PASS = new Set(["rien", "non", "refuser"]);
const PRIMARY = new Set(["acheter", "recevoir", "prendre"]);
const lcfirst = (s: string) => s[0]!.toLowerCase() + s.slice(1);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
/** Temps de lecture d'une carte (ms) : la mienne, celle d'un autre, et une lettre sans effet. */
const READ = { mine: 5000, theirs: 2600, quiet: 2600, quietTheirs: 1300 };

/** Les comptoirs de la banque, ouverts à la demande avant de lancer le dé. */
type Counter = "livret" | "pret" | "besoin";

export class JourDePaieScreen extends BoardScreen<JView, JEvent, JourDePaieMove, Calendar3D> {
  private counter: Counter | null = null;
  /** Se retirer du jeu demande deux clics. */
  private leaving = false;

  constructor(deps: GameScreenDeps) {
    super(deps);
  }

  protected async createBoard(host: HTMLElement): Promise<Calendar3D> {
    const [{ Calendar3D }, pieces] = await Promise.all([import("./calendar3d.js"), FAST ? null : import("../common/three/pieces.js").then((m) => m.loadPieces("jourdepaie", m.JDP_PAWNS))]);
    return new Calendar3D(host, this.me, pieces);
  }

  protected notable(ev: JEvent): boolean {
    // Les cartes, votes et fins de mois ont déjà leur grande carte au centre. Tout ce qui touche à mon argent s'explique.
    if (ev.e === "pay") return (!!ev.from && !!ev.to) || ev.from === this.me || ev.to === this.me;
    return ["pays", "deal", "loan", "repay", "save", "withdraw", "gamble", "bill", "covered", "cover", "need", "auction", "bid", "sold", "skip", "auto", "info"].includes(ev.e);
  }

  protected money = money;
  protected describe = describeEvent;

  // --- Animations --------------------------------------------------------------------------------

  protected suspense(ev: JEvent): boolean {
    return ev.e === "dice" || ev.e === "move" || ev.e === "card";
  }

  protected async animate(ev: JEvent, prev: JView, next: JView): Promise<void> {
    const b = this.board!;
    const n = (id: string | null) => nameOf(next, id);
    /** Billets de la banque vers un joueur, ou l'inverse. */
    const bank = (p: string, amount: number) => {
      if (amount < 0) this.cash(p, amount, prev);
      return b.pay([amount < 0 ? { from: p, to: null } : { from: null, to: p }], Math.abs(amount), false, () => {
        if (amount < 0) return;
        this.cash(p, amount, prev);
        if (p === this.me) sfx.coin();
      });
    };
    switch (ev.e) {
      case "turn":
        b.setTurn(ev.p);
        if (ev.p === this.me) sfx.turn();
        return;
      case "dice":
        if (ev.why === "déplacement") return b.showDie(ev.d[0]!);
        return this.showCard({ over: `${n(ev.p)}, ${ev.why}`, title: ev.d.join(" et "), rule: ev.result, tone: "mauve", ms: 2400 });
      case "move":
        return b.moveToken(ev.p, ev.from, ev.to);
      case "pay":
      case "pays": {
        const list = ev.e === "pays" ? ev.list : [ev];
        for (const x of list) if (x.from) this.cash(x.from, -x.amount, prev);
        if (list.some((x) => x.from === this.me)) sfx.pay();
        const fromPot = !!ev.pot && list.some((x) => x.to);
        if (fromPot) b.setPot(next.pot);
        return b.pay(list, list[0]!.amount, !!ev.pot, () => {
          for (const x of list) if (x.to) this.cash(x.to, x.amount, prev);
          if (list.some((x) => x.to === this.me)) sfx.coin();
          if (ev.pot && !fromPot) b.setPot(next.pot);
        });
      }
      case "card": {
        sfx.card();
        await b.drawCard(ev.deck);
        const { art, sort, amount, plain } = faceOf(ev.deck, ev.title);
        const mine = ev.p === this.me;
        const ms = ev.deck === "courrier" && !ev.rule ? (mine ? READ.quiet : READ.quietTheirs) : mine ? READ.mine : READ.theirs;
        return this.showCard({ art: drawing(art), amount, over: `${sort ?? DECK_NAMES[ev.deck]}, pour ${n(ev.p)}`, title: ev.title, text: ev.text, rule: plain ? undefined : ev.rule, tone: TONE[ev.deck], ms, dealt: true });
      }
      case "payday": {
        await bank(ev.p, ev.salary + ev.earned);
        const lines = [ev.earned ? `Intérêts du livret : ${money(ev.earned)}` : "", ev.interest ? `Intérêts des prêts : ${money(-ev.interest)}` : "", ev.bills ? `Factures : ${money(-ev.bills)}` : "Aucune facture", ev.due ? `Prêts à rendre : ${money(-ev.due)}` : ""];
        return this.showCard({ over: `Fin du mois ${ev.month}`, title: `${n(ev.p)} touche sa paye`, text: `Paye : ${money(ev.salary)}`, rule: lines.filter(Boolean).join("\n"), ms: ev.p === this.me ? 3600 : 2200 });
      }
      case "table": {
        const last = new Map(ev.rounds.flatMap((round) => round.map((x) => [x.p, x.d] as const)));
        const rows = h("ul", { class: "throws" }, ...ev.rounds[0]!.map((x) => h("li", { class: x.p === ev.winner ? "won" : "" }, h("span", {}, n(x.p)), h("span", { class: "faces" }, ...ev.rounds.flatMap((round) => round.filter((y) => y.p === x.p).map((y) => dieFace(y.d)))))));
        sfx.dice();
        b.nudge(ev.winner, 4.5);
        return this.showCard({ over: ev.why === "partie" ? `${NAMES.dice}, toute la table lance` : "Commission, toute la table lance", title: `${n(ev.winner)} gagne ${money(ev.prize)}`, throws: rows, text: ev.rounds.length > 1 ? `Égalité : on relance. ${n(ev.winner)} finit par un ${last.get(ev.winner)}.` : undefined, tone: "mauve", ms: 3000 });
      }
      case "jackpot":
        sfx.win();
        b.setPot(0);
        void this.showCard({ over: "Un 6 !", title: `${n(ev.p)} ramasse la cagnotte`, amount: { text: `+${money(ev.amount)}`, good: true, note: "au centre du plateau" }, ms: 2600 });
        return b.pay([{ from: null, to: ev.p }], ev.amount, true, () => this.cash(ev.p, ev.amount, prev));
      case "clock":
        await this.showCard({ over: NAMES.clock, title: "Tout le monde recule d'une case", text: "Et chacun joue sa nouvelle case.", rule: ev.again.length ? `Déjà sur ${NAMES.start} : une nouvelle paye pour ${ev.again.map(n).join(" et ")}.` : undefined, tone: "mauve", ms: 2400 });
        return b.stepBack(ev.moves);
      case "save":
        return bank(ev.p, -ev.amount);
      case "withdraw":
        return bank(ev.p, ev.amount - ev.fee);
      case "gamble":
        await b.showDie(ev.d);
        await this.showCard({ over: `${NAMES.need}, ${n(ev.p)} mise ${money(ev.stake)}`, title: `${ev.d} : ${ev.won ? "gagné" : "perdu"}`, amount: { text: money(ev.won ? ev.stake * STAKE_WIN : -ev.stake), good: ev.won, note: ev.won ? "payés par la banque" : "à la cagnotte" }, tone: "blue", ms: 2400 });
        if (ev.won) return bank(ev.p, ev.stake * STAKE_WIN);
        this.cash(ev.p, -ev.stake, prev);
        return b.pay([{ from: ev.p, to: null }], ev.stake, true, () => b.setPot(next.pot));
      case "tickets":
        await bank(ev.p, ev.amount);
        return this.showCard({ over: `Le 30, ${lcfirst(NAMES.lottery)}`, title: `${n(ev.p)} a gagné`, text: ev.cards.map((c) => `${MAIL[c]!.titre} : ${money(MAIL[c]!.montant!)}`).join("\n"), amount: { text: `+${money(ev.amount)}`, good: true, note: "payés par la banque" }, tone: "blue", ms: 3000 });
      case "covered":
        return this.showCard({ over: `L'assurance de ${n(ev.p)}`, title: "Facture annulée", text: `${MAIL[ev.card]!.titre} : ${money(MAIL[ev.card]!.montant!)} de moins à payer.`, tone: "blue", ms: ev.p === this.me ? 2400 : 1300 });
      case "cover":
        b.nudge(ev.p, 3);
        return;
      case "need":
        b.nudge(ev.p, -4.5);
        return;
      case "auction":
        sfx.turn();
        return this.showCard({ over: `Enchère, ${n(ev.p)} doit vendre`, title: itemTitle(ev.item, ev.card), text: `Valeur : ${money(fairValue(ev.item, ev.card))}.`, tone: "amber", ms: 1800 });
      case "bid":
        b.nudge(ev.p, 3);
        return;
      case "sold":
        if (ev.p) {
          this.cash(ev.p, -ev.amount, prev);
          return b.pay([{ from: ev.p, to: ev.seller }], ev.amount, false, () => this.cash(ev.seller, ev.amount, prev));
        }
        return bank(ev.seller, ev.amount);
      case "broke":
        sfx.bankrupt();
        b.nudge(ev.p, -6);
        return this.showCard({ over: NAMES.payday, title: `${n(ev.p)} se retire du jeu`, text: "Plus rien à vendre, plus rien à emprunter. La partie continue sans ce joueur.", tone: "rose", ms: 3200 });
      case "done":
        b.nudge(ev.p, 4.5);
        this.deps.toast(`${describeEvent(ev, next)}.`);
        return;
      case "loan":
        return bank(ev.p, ev.amount);
      case "repay":
        return bank(ev.p, -ev.amount);
      case "deal":
        return ev.sold ? bank(ev.p, ev.price) : bank(ev.p, -ev.price);
      case "month":
        await b.turnPage(ev.month, next.settings.months);
        return this.showCard({ over: "Tout le monde a tourné la page", title: `Mois ${ev.month}`, rule: ev.first ? `${n(ev.first)} a le plus de dettes et joue en premier.` : undefined, tone: "mauve", ms: 2600 });
      case "lastcall":
        return this.showCard({ over: `${n(ev.p)} a fini`, title: `Plus que ${ev.turns} tours`, text: "Ensuite, chacun touche sa dernière paye, factures et intérêts déduits.", ms: 4200 });
      case "vote":
        sfx.turn();
        b.nudge(ev.winner, 4.5);
        return this.showCard({ over: ev.title, title: `${n(ev.winner)} l'emporte`, text: Object.entries(ev.tally).map(([id, k]) => `${n(id)} ${k}`).join(", "), tone: "mauve", ms: 2600 });
      case "rps":
        if (ev.winner) b.nudge(ev.winner, 4.5);
        return this.showCard({ over: "Pierre-feuille-facture", title: ev.winner ? `${n(ev.winner)} gagne` : "Égalité", text: `${n(ev.a)} joue ${ev.pa}, ${n(ev.b)} joue ${ev.pb}.`, tone: "mauve", ms: 2400 });
      case "auto":
        this.deps.toast(describeEvent(ev, next));
        return;
      case "skip":
        b.nudge(ev.p, -4.5);
        this.deps.toast(`${n(ev.p)} passe son tour.`);
        return;
      case "bill":
        if (ev.p === this.me) return b.deliver(ev.p);
        b.nudge(ev.p, -3.4);
        return;
      case "end":
        return this.fanfare(ev.winner);
    }
  }

  // --- Tour ------------------------------------------------------------------------------------------

  protected title(v: JView): { over: string; title: string; mine: boolean; hint: string } {
    const cur = v.players[v.turn]!;
    if (v.ended) return { over: "Partie terminée", title: `${nameOf(v, v.ended.winner)} gagne`, mine: false, hint: "" };
    const mine = cur.id === this.me;
    const rank = v.players.filter((p) => !p.left).sort((a, b) => score(b) - score(a)).findIndex((p) => p.id === this.me) + 1;
    const over = `Mois ${cur.month} sur ${v.settings.months}${v.pot ? `, cagnotte ${money(v.pot)}` : ""}${rank ? `\nTu es ${rank === 1 ? "en tête" : `${rank}e`}` : ""}`;
    return { over, title: mine ? "À toi de jouer" : `Au tour de ${cur.name}`, mine, hint: this.hint(v, cur, mine) };
  }

  private hint(v: JView, cur: JPlayer, mine: boolean): string {
    const st = v.stage;
    const me = this.me ?? "";
    const who = "who" in st ? nameOf(v, st.who) : "";
    if (st.k === "choice") return st.who === me ? st.title : `${who} choisit : ${lcfirst(st.title)}.`;
    if (st.k === "need") return st.who === me ? "Il te manque de quoi payer" : `${who} cherche de quoi payer ${DUES[st.due]}.`;
    if (st.k === "payday") return st.who === me ? `${NAMES.payday}, tout est réglé` : `${who} fait ses comptes de fin de mois.`;
    if (st.k === "auction") return `Enchère : ${itemTitle(st.item, st.card)}`;
    if (st.k === "vote") return st.voters.includes(me) && !st.votes[me] ? "À toi de voter." : `On attend le vote de ${st.voters.filter((x) => !st.votes[x]).map((x) => nameOf(v, x)).join(", ")}.`;
    if (st.k === "rps") return `Pierre-feuille-facture : ${nameOf(v, st.a)} contre ${nameOf(v, st.b)}.`;
    if (mine && cur.lastTurns !== null) return `Il te reste ${plural(cur.lastTurns, "tour")}.`;
    return "";
  }

  protected override gameClock(v: JView, now: number): string | null {
    return v.stage.k === "auction" ? `Fin de l'enchère dans ${Math.max(0, Math.ceil((v.stage.deadline - now) / 1000))} s` : null;
  }

  protected override move(m: JourDePaieMove): void {
    this.leaving = false;
    // Un comptoir se referme quand on en a fini ; le dé et les choix ferment tout.
    this.counter = null;
    super.move(m);
  }

  protected override anticipate(m: JourDePaieMove): void {
    if (m.k === "roll") this.board?.startShake();
  }

  protected renderActions(v: JView): void {
    const box = this.actions;
    const me = v.players.find((p) => p.id === this.me);
    if (!me) return void box.append(h("p", { class: "muted" }, "Tu regardes la partie."));
    if (me.left) return void box.append(h("p", { class: "muted" }, me.broke ? "Tu t'es retiré du jeu. Regarde la fin, ou quitte : la partie continue sans toi." : "Tu regardes la partie."));
    const st = v.stage;
    switch (st.k) {
      case "choice":
        if (st.who === me.id) this.choice(v, me, st);
        return;
      case "need":
        if (st.who === me.id) this.need(v, me, st);
        return;
      case "payday":
        if (st.who === me.id) this.payday(v, me);
        return;
      case "auction":
        return this.auction(v, me, st);
      case "vote":
        if (!st.voters.includes(me.id) || st.votes[me.id]) return;
        this.roomy = true;
        box.append(h("p", {}, st.text));
        for (const c of st.candidates) if (c !== me.id || st.candidates.length === 1) box.append(this.button(nameOf(v, c), { k: "vote", for: c }));
        return;
      case "rps": {
        if (st.a !== me.id && st.b !== me.id) return;
        this.roomy = true;
        if (st.picks[me.id]) return void box.append(h("p", { class: "muted" }, "C'est noté. On attend l'autre."));
        box.append(h("p", {}, "Choix secret. Le perdant paie 25."));
        const row = h("div", { class: "bids" });
        for (const pick of ["pierre", "feuille", "ciseaux"] as const) row.append(this.button(pick[0]!.toUpperCase() + pick.slice(1), { k: "rps", pick }));
        box.append(row);
        return;
      }
      case "roll": {
        if (!handsOn(v, me.id)) return void (this.counter = null);
        box.append(this.button("Lancer le dé", { k: "roll" }, { primary: true }));
        if (this.counter) return this.showCounter(v, me, this.counter);
        // Chaque comptoir ne se montre que s'il peut servir.
        if (me.savings > 0 || !saveRefusal(v, me)) box.append(this.openCounter(me.savings ? `Livret, ${money(me.savings)}` : "Livret d'épargne", "livret"));
        if (!loanRefusal(v, me)) box.append(this.openCounter("Emprunter", "pret"));
        if (!gambleRefusal(v, me)) box.append(this.openCounter(NAMES.need, "besoin"));
      }
    }
  }

  private openCounter(label: string, counter: Counter): HTMLElement {
    return h("button", { class: "btn", attrs: { "data-open": counter }, on: { click: () => ((this.counter = counter), this.renderTurn()) } }, label);
  }

  private showCounter(v: JView, me: JPlayer, counter: Counter): void {
    this.roomy = true;
    const box = this.actions;
    if (counter === "livret") box.append(...this.savings(v, me));
    if (counter === "pret") {
      box.append(
        h("p", {}, `Un prêt vaut toujours ${money(LOAN)}. Il coûte ${money((LOAN * v.settings.loanRate) / 100)} d'intérêts à chaque jour de paye. Celui-ci sera à rendre au plus tard ${this.dueMonth(v, me.month)}.`),
        this.button(`Emprunter ${money(LOAN)}`, { k: "borrow" }),
      );
    }
    if (counter === "besoin") box.append(...this.stakes(me));
    box.append(h("button", { class: "btn ghost", on: { click: () => ((this.counter = null), this.renderTurn()) } }, "Fermer"));
  }

  private dueMonth(v: JView, taken: number): string {
    const due = taken + LOAN_MONTHS;
    return due > v.settings.months ? "à la fin de la partie, où il sera déduit de ton bilan" : `le 31 du mois ${due}`;
  }

  /** Verser et retirer, en sommes rondes. */
  private savings(v: JView, me: JPlayer): HTMLElement[] {
    const out: HTMLElement[] = [];
    const no = saveRefusal(v, me);
    const late = v.stage.k !== "payday" && me.pos === LAST_SAVING_DAY;
    out.push(h("p", {}, h("strong", {}, `Livret : ${money(me.savings)}.`), ` ${SAVINGS_RATE} % d'intérêts chaque jour de paye. Chaque retrait coûte ${money(WITHDRAW_FEE)}.`));
    const round = (max: number, small: number[]) => [...small.filter((n) => n < max), max];
    if (no) out.push(h("p", { class: "muted small" }, no));
    else {
      if (late) out.push(h("p", { class: "muted small" }, "Versé le 23, l'argent ne rapporte rien ce mois-ci."));
      out.push(h("p", { class: "row-label" }, "Verser"), h("div", { class: "bids" }, ...round(me.cash, [500, 1000]).map((amount) => this.button(amount === me.cash ? `Tout, ${money(amount)}` : money(amount), { k: "save", amount }))));
    }
    if (me.savings + me.cash >= WITHDRAW_FEE && me.savings > 0) {
      out.push(h("p", { class: "row-label" }, "Retirer"), h("div", { class: "bids" }, ...round(me.savings, [1000, 2000]).map((amount) => this.button(amount === me.savings ? `Tout, ${money(amount)}` : money(amount), { k: "withdraw", amount }, { disabled: me.cash + amount < WITHDRAW_FEE }))));
    }
    return out;
  }

  /** « En cas de besoin » : trois mises, et ce qu'elles peuvent rapporter. */
  private stakes(me: JPlayer): HTMLElement[] {
    const top = MAX_STAKE - 10;
    const list = [100, 300, top].filter((n) => n <= me.cash);
    return [
      h("p", {}, h("strong", {}, `${NAMES.need}.`), ` Sur un 5 ou un 6, la banque te paie ${STAKE_WIN} fois ta mise. Sinon, elle va à la cagnotte. La carte ne sert qu'une fois.`),
      h("div", { class: "bids" }, ...(list.length ? list : [me.cash]).map((amount) => this.button(`Miser ${money(amount)}`, { k: "gamble", amount }))),
    ];
  }

  private choice(v: JView, me: JPlayer, st: Extract<JView["stage"], { k: "choice" }>): void {
    this.roomy = true;
    const box = this.actions;
    const buying = st.ctx.c === "buy" ? st.ctx.price : 0;
    const short = Math.max(0, buying - me.cash);
    box.append(h("p", {}, st.text));
    // Passer son tour d'agir vient en dernier ; seul un choix qui fait avancer mérite le bouton principal.
    const options = [...st.options].sort((a, b) => Number(PASS.has(a.id)) - Number(PASS.has(b.id)));
    for (const o of options) {
      const blocked = o.id === "acheter" && short > 0;
      if (o.id === "refuser" && short) box.append(...this.fund(v, me, short));
      const note = st.ctx.c === "sell" && o.id !== "rien" ? `commission ${money(JourDePaie.commission(me.deals[Number(o.id)]!))}` : blocked ? `il manque ${money(short)}` : undefined;
      box.append(this.button(o.label, { k: "choose", option: o.id }, { primary: PRIMARY.has(o.id), disabled: blocked, ...(note ? { note } : {}) }));
    }
    if (st.ctx.c === "banque" && !loanRefusal(v, me)) box.append(this.button(`Emprunter ${money(LOAN)}`, { k: "borrow" }));
  }

  /** De quoi compléter : le livret s'il suffit, sinon un prêt, ou les deux. */
  private fund(v: JView, me: JPlayer, short: number): HTMLElement[] {
    const out: HTMLElement[] = [];
    const need = short + WITHDRAW_FEE;
    if (me.savings > WITHDRAW_FEE) {
      const amount = Math.min(me.savings, need);
      out.push(this.button(`Retirer ${money(amount)} du livret`, { k: "withdraw", amount }, { note: `dont ${money(WITHDRAW_FEE)} de frais${amount < need ? `, il manquera ${money(need - amount)}` : ""}` }));
    }
    if (!loanRefusal(v, me)) out.push(this.button(`Emprunter ${money(LOAN)}`, { k: "borrow" }, { note: `à rendre ${this.dueMonth(v, me.month)}` }));
    return out;
  }

  /** Le 31, à court : chaque façon de trouver l'argent, dans l'ordre où la notice les donne. */
  private need(v: JView, me: JPlayer, st: Extract<JView["stage"], { k: "need" }>): void {
    this.roomy = true;
    const box = this.actions;
    const can = rescues(v, me, st.amount);
    const short = st.amount - me.cash;
    box.append(h("p", { class: "debt" }, `Tu dois ${money(st.amount)} pour ${DUES[st.due]}. Il manque ${money(short)}.`));
    box.append(...this.fund(v, me, short));
    if (me.noBorrow) box.append(h("p", { class: "muted small" }, "Un prêt arrive à échéance : la banque n'en accorde pas d'autre aujourd'hui."));
    if (can.sell) {
      box.append(h("p", { class: "row-label" }, "Mettre aux enchères (à défaut d'offre, la banque paie la valeur)"));
      me.deals.forEach((c, index) => box.append(this.button(DEALS[c]!.titre, { k: "auction", item: "deal", index }, { note: `vaut ${money(fairValue("deal", c))}` })));
      covers(me).forEach((c, index) => box.append(this.button(MAIL[c]!.titre, { k: "auction", item: "cover", index }, { note: `vaut ${money(fairValue("cover", c))}` })));
    }
    if (can.gamble) box.append(...this.stakes(me));
    if (can.withdraw || can.borrow || can.sell) return;
    if (this.leaving) box.append(this.button("Oui, me retirer du jeu", { k: "giveup" }, { danger: true }));
    else box.append(h("button", { class: "btn danger", on: { click: () => ((this.leaving = true), this.renderTurn()) } }, "Me retirer du jeu"));
  }

  /** Étapes 5 et 6 du jour de paye, facultatives : le bouton principal les passe toutes. */
  private payday(v: JView, me: JPlayer): void {
    this.roomy = true;
    const box = this.actions;
    box.append(this.button(`Commencer le mois ${me.month + 1}`, { k: "end" }, { primary: true }));
    if (me.loans.length) {
      const all = Math.min(me.loans.length, Math.floor(me.cash / LOAN));
      box.append(h("p", {}, `${plural(me.loans.length, "prêt")} en cours. Le plus ancien est à rendre ${this.dueMonth(v, me.loans[0]!)}.`));
      if (all) box.append(this.button(`Rendre un prêt, ${money(LOAN)}`, { k: "repay", loans: 1 }));
      if (all > 1) box.append(this.button(`Rendre ${all} prêts, ${money(all * LOAN)}`, { k: "repay", loans: all }));
    }
    box.append(...this.savings(v, me));
  }

  private auction(v: JView, me: JPlayer, st: Extract<JView["stage"], { k: "auction" }>): void {
    this.roomy = true;
    const box = this.actions;
    const min = nextBid(st);
    const sale = nextSaleDay(me.pos, v.settings.houseRules);
    box.append(h("p", {}, st.bidder ? h("strong", {}, `${nameOf(v, st.bidder)} tient à ${money(st.bid)}.`) : "Aucune offre.", ` ${st.item === "deal" ? "Valeur réelle" : "Prime"} ${money(fairValue(st.item, st.card))}.`));
    if (st.seller === me.id) return void box.append(h("p", { class: "muted" }, "Ta carte part au plus offrant. Si personne n'en veut, la banque te paie sa valeur."));
    if (st.bidder === me.id) return void box.append(h("p", { class: "accent" }, "Tu as la meilleure offre."));
    if (!st.active.includes(me.id)) return void box.append(h("p", { class: "muted" }, me.finished ? "Tu as fini : cette enchère ne te concerne plus." : "Tu ne participes pas, ou plus."));
    if (st.item === "deal") box.append(h("p", { class: "muted small" }, sale ? `Prochaine case de vente : le ${sale}.` : me.month >= v.settings.months ? "Attention : il ne te reste plus de case de vente." : "Prochaine case de vente : le mois prochain."));
    const row = h("div", { class: "bids" });
    [0, 400, 900].forEach((inc, k) => row.append(this.button(money(min + inc), { k: "bid", amount: min + inc }, { primary: k === 0, disabled: min + inc > me.cash })));
    box.append(row, this.button("Je passe", { k: "pass" }));
  }

  // --- Joueurs ------------------------------------------------------------------------------------------

  protected seat(p: JPlayer, v: JView): SeatInfo {
    const house = v.settings.houseRules;
    const tags: Tag[] = p.finished ? [{ text: "a fini" }] : [];
    const where = p.finished ? "A fini" : p.pos ? `Le ${p.pos}${v.settings.months > 1 ? `, mois ${p.month}` : ""}` : `${NAMES.start} du mois ${p.month}`;
    if (p.skip) tags.push({ text: "passe un tour", warn: true });
    if (loansDue(p) && !p.finished) tags.push({ text: "prêt à rendre", warn: true, title: `${money(loansDue(p) * LOAN)} à rendre le 31` });
    const bills = billsOf(p);
    const tickets = held(p, "loterie");
    const interest = interestOf(p, v.settings);
    const rows: [string, string][] = [
      ["Livret d'épargne", p.savings ? money(p.savings) : ""],
      [plural(p.loans.length, "prêt"), p.loans.length ? money(p.loans.length * LOAN) : ""],
      ["Prêt sans intérêt", p.freeLoan ? money(p.freeLoan) : ""],
      ["À payer le 31", !p.finished && bills + interest ? money(bills + interest) : ""],
      [plural(tickets.length, "billet de loterie", "billets de loterie"), tickets.length ? `${money(tickets.reduce((a, c) => a + MAIL[c]!.montant!, 0))} le 30` : ""],
    ];
    const notes = [
      ...(p.loans.length ? [`Premier prêt à rendre ${this.dueMonth(v, p.loans[0]!)}`] : []),
      ...(held(p, "assurance-medecin").length ? ["Assurance maladie"] : []),
      ...(held(p, "assurance-garage").length ? ["Assurance auto"] : []),
      ...(held(p, "besoin").length ? [`« ${NAMES.need} »${held(p, "besoin").length > 1 ? ` × ${held(p, "besoin").length}` : ""}`] : []),
      ...(p.billCancels ? ["Prochaine facture annulée"] : []),
    ];
    const sale = nextSaleDay(p.pos, house);
    const line = (a: string, b: string, title = "") => h("li", { attrs: { title } }, h("span", {}, a), h("span", { class: "muted" }, b));
    const full = rows.filter(([, b]) => b);
    const deals = p.deals.map((c) => line(DEALS[c]!.titre, money(DEALS[c]!.prix_revente), `Achetée ${money(DEALS[c]!.prix_achat)}`));
    return {
      tags,
      worth: p.left ? (p.broke ? "S'est retiré du jeu, insolvable." : "") : `${where}. Bilan, si tout s'arrêtait maintenant : ${money(score(p))}`,
      out: p.left,
      body: [
        !p.left && (full.length || notes.length || deals.length)
          ? h(
              "div",
              { class: "ledger" },
              full.length ? h("ul", {}, ...full.map(([a, b]) => line(a, b))) : null,
              notes.length ? h("p", {}, `${notes.join(", ")}.`) : null,
              deals.length ? h("p", { class: "row-label" }, `${NAMES.deals[0]!.toUpperCase()}${NAMES.deals.slice(1)}, à leur valeur réelle`) : null,
              deals.length ? h("ul", {}, ...deals) : null,
              deals.length && p.id === this.me ? h("p", { class: "muted" }, sale ? `Prochaine case de vente : le ${sale}. Il faut s'y arrêter.` : "Plus de vente avant le mois prochain.") : null,
            )
          : null,
      ],
      key: JSON.stringify([rows, notes, p.deals, sale, p.month, p.left]),
    };
  }

  // --- Aide ------------------------------------------------------------------------------------------------

  protected tooltip(d: number, v: JView): (Node | null)[] {
    const day = daysOf(v.settings.houseRules)[d]!;
    const here = v.players.filter((p) => p.pos === d && !p.left).map((p) => p.name);
    return [h("strong", {}, d ? `Le ${d}, ${lcfirst(day.name)}` : day.name), h("span", {}, day.rule), d && d < (v.players.find((p) => p.id === this.me)?.pos ?? 0) ? h("span", { class: "muted" }, "Déjà passé pour toi.") : null, here.length ? h("span", { class: "muted" }, `Ici : ${here.join(", ")}`) : null];
  }

  /** L'infobulle dit déjà tout d'un jour : rien de plus au clic. */
  protected zoneClicked(): void {}

  protected rules(v: JView): { title: string; items: [string, string][] } {
    const S = v.settings;
    const days = daysOf(S.houseRules);
    const list = (kind: JourDePaie.DayKind) => days.filter((d) => d.kind === kind).map((d) => d.d).join(", ").replace(/, (\d+)$/, " et $1");
    return {
      title: GAME_TITLES["jour-de-paie"],
      items: [
        ["Gagner", `Être le plus riche après ${S.months > 1 ? `${S.months} mois` : "un mois"} : argent et livret, moins les prêts. Une ${NAMES.aDeal} gardée ne vaut rien.`],
        ["Ton tour", "Un dé, tu avances d'autant de jours, tu joues la case. Le tour passe ensuite tout seul. On s'arrête toujours au 31. Avant de lancer, tu peux verser sur ton livret, y retirer de l'argent ou emprunter."],
        ["Cagnotte", `Le 8, tout le monde verse ${money(BALLOT)} au centre.${S.houseRules ? " Le plus drôle au vote la rafle." : ""} Le premier qui fait un 6 au dé, peu importe pourquoi il lance, ramasse tout.`],
        [NAMES.dice, `Le 10, toute la table lance. Le plus haut gagne ${money(DICE_PRIZE)}, payés par la banque. À égalité, on relance.`],
        [NAMES.deal, `Achète, puis revends en t'arrêtant sur « ${NAMES.sell} » (le ${list("acheteur")}) : une seule carte à la fois. Après une vente, chacun lance le dé, et le plus haut touche la commission, 10 % du prix d'achat.`],
        ["Courrier", "Les factures se paient le 31. Les cartes postales et les publicités sont là pour rire. Une assurance maladie annule tes factures de médecin, une assurance auto celles du garage : prime unique, le 31."],
        [NAMES.need, `Un jour de dettes, mise moins de ${money(MAX_STAKE)} : sur un 5 ou un 6, la banque te paie ${STAKE_WIN} fois ta mise. Sinon, elle va à la cagnotte.`],
        ["Loterie", "Garde tes billets : ils sont payés si tu t'arrêtes sur le 30. Le 31, ils sont perdus."],
        [NAMES.clock, `Le 26, tout le monde recule d'une case et la joue. Qui est sur ${NAMES.start} touche une nouvelle paye.`],
        ["Livret", `${SAVINGS_RATE} % d'intérêts le 31, pour l'argent versé avant le ${LAST_SAVING_DAY}. Après, plus de versement jusqu'au 31. Chaque retrait coûte ${money(WITHDRAW_FEE)}.`],
        ["Prêts", `Toujours ${money(LOAN)}, avec ${S.loanRate} % d'intérêts chaque 31. À rendre au plus tard le 31 du deuxième mois suivant, sans nouveau prêt ce jour-là. La banque refuse si ton livret suffit.`],
        [NAMES.payday, `Dans l'ordre : ta paye de ${money(S.payday)}, les intérêts du livret, ceux des prêts, tes factures, puis tes prêts et ton livret comme tu veux.`],
        ["Plus d'argent", `Le 31, si tu ne peux pas payer, tes ${NAMES.deals} et assurances partent aux enchères, sinon à la banque. Si cela ne suffit pas, tu te retires du jeu.`],
        ...(S.houseRules
          ? ([
              ["Règles maison", `${NAMES.news} (le ${list("malus")} et le ${list("bonus")}), mini-jeu, soldes, contrôle fiscal, pause café, cadeau empoisonné, journée de la banque. Survole une case pour lire sa règle.`],
              ["Fin de partie", `Quand un joueur a fini, les autres ont encore ${LAST_TURNS} tours, puis leur fin de mois tombe.`],
            ] as [string, string][])
          : ([["Fin de partie", "Chacun finit ses mois à son rythme. Qui a fini verse encore à la caisse électorale et lance encore le dé avec la table."]] as [string, string][])),
        ["Monnaie", "¤ est la monnaie du jeu."],
      ],
    };
  }

  protected quitEffect(v: JView | null): string {
    if (!v || v.ended) return "Tu retournes à l'accueil.";
    if (v.players.find((p) => p.id === this.me)?.left) return "Tu es déjà hors jeu : la partie continue sans toi.";
    return v.settings.leaveMode === "auto" ? "La partie continue : tes tours seront joués automatiquement et prudemment." : "Tu abandonnes : tu seras classé dernier et la partie continue.";
  }

  protected podium(v: JView): { over: string; title: string; how: string; rows: [string, string][] } {
    const end = v.ended!;
    return {
      over: v.settings.months > 1 ? `Après ${v.settings.months} mois` : "Fin du mois",
      title: `${nameOf(v, end.winner)} ${(end.scores[end.winner] ?? 0) < 0 ? "est le moins endetté" : "a le plus gros bas de laine"}`,
      how: `Bilan : argent et livret, moins les prêts. Les ${NAMES.deals} gardées ne comptent pas.`,
      rows: end.ranking.map((id) => {
        const p = v.players.find((x) => x.id === id)!;
        return [`${p.name}${id === this.me ? " (toi)" : ""}`, p.left ? (p.broke ? "insolvable" : "a quitté") : money(end.scores[id] ?? 0)];
      }),
    };
  }
}

/** Une face de dé, dessinée. */
function dieFace(d: number): HTMLElement {
  const at: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  return h("span", { class: "die", attrs: { role: "img", "aria-label": String(d) } }, ...Array.from({ length: 9 }, (_, k) => h("i", { class: at[d]!.includes(k) ? "on" : "" })));
}
