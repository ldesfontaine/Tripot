import { DAYS, DEALS, GAME_TITLES, JourDePaie, MAIL, type JEvent, type JourDePaieMove, type JPlayer, type JView } from "@tripot/shared";
import { sfx } from "../../sound.js";
import { h } from "../../ui/dom.js";
import { BoardScreen, type SeatInfo, type Tag } from "../common/board-screen.js";
import { drawing } from "../common/card-art.js";
import { FAST } from "../common/prefs.js";
import type { GameScreenDeps } from "../registry.js";
import { faceOf } from "./card-art.js";
import type { Calendar3D } from "./calendar3d.js";

/* Écran de Jour de paie : dé, choix, livret, prêts, loterie, jour de paye, enchères ; le calendrier fait le reste. */

const { money, nameOf, describeEvent, itemTitle, DECK_NAMES, NAMES, DUES, LOAN, WITHDRAW_FEE, LAST_SAVING_DAY, BALLOT, BIRTHDAY, LOTTERY_BANK, LOTTERY_STAKE, MAX_STAKE, STAKE_WIN } = JourDePaie;
const { auctionRefusal, billsOf, covers, fairValue, gambleRefusal, handsOn, held, interestOf, loanRefusal, nextBid, nextSaleDay, repayCost, saveRefusal, savingsInterest, score, waitingFor } = JourDePaie;
const TONE: Record<JourDePaie.Deck, string> = { courrier: "blue", affaires: "amber", nouvelles: "mauve" };
/** Options qui reviennent à ne rien faire. */
const PASS = new Set(["refuser"]);
const PRIMARY = new Set(["acheter", "prendre"]);
const lcfirst = (s: string) => s[0]!.toLowerCase() + s.slice(1);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
/** Temps de lecture d'une carte (ms) : la mienne, celle d'un autre, et une lettre sans effet. */
const READ = { mine: 5000, theirs: 1500, quiet: 2600, quietTheirs: 1000 };

const TELLING = new Set<JourDePaie.DayKind>(["concours", "sortie", "caisse", "anniversaire", "bricolage", "shopping"]);

/** Les comptoirs de la banque, ouverts à la demande avant de lancer le dé. */
type Counter = "livret" | "pret" | "besoin";

export class JourDePaieScreen extends BoardScreen<JView, JEvent, JourDePaieMove, Calendar3D> {
  private counter: Counter | null = null;
  constructor(deps: GameScreenDeps) {
    super(deps);
  }

  protected async createBoard(host: HTMLElement): Promise<Calendar3D> {
    const [{ Calendar3D }, pieces] = await Promise.all([import("./calendar3d.js"), FAST ? null : import("../common/three/pieces.js").then((m) => m.loadPieces("jourdepaie", m.JDP_PAWNS))]);
    return new Calendar3D(host, this.me, pieces);
  }

  protected notable(ev: JEvent): boolean {
    // Les cartes et fins de mois ont déjà leur grande carte au centre. Tout ce qui touche à mon argent s'explique.
    if (ev.e === "pay") return (!!ev.from && !!ev.to) || ev.from === this.me || ev.to === this.me;
    return ["pays", "deal", "loan", "repay", "save", "withdraw", "gamble", "bill", "covered", "cover", "need", "auction", "bid", "sold", "pick", "auto", "info"].includes(ev.e);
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
        return b.showDie(ev.d);
      case "move": {
        await b.moveToken(ev.p, ev.from, ev.to);
        // Ces cases prennent ou donnent de l'argent sans rien demander : elles disent pourquoi.
        const day = DAYS[ev.to]!;
        if (!TELLING.has(day.kind)) return;
        return this.showCard({ over: `Le ${day.d}, pour ${n(ev.p)}`, title: day.name, text: day.rule, tone: "mauve", ms: ev.p === this.me ? 3000 : 1300 });
      }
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
        const { art, sort, amount, plain } = faceOf(ev.deck, ev.title);
        const mine = ev.p === this.me;
        const ms = ev.deck === "courrier" && !ev.rule ? (mine ? READ.quiet : READ.quietTheirs) : mine ? READ.mine : READ.theirs;
        // Le vol depuis la pioche est pour celui qui tire ; aux autres, la carte se montre et la table avance.
        if (mine) await b.drawCard(ev.deck);
        return this.showCard({ art: drawing(art), amount, over: `${sort ?? DECK_NAMES[ev.deck]}, pour ${n(ev.p)}`, title: ev.title, text: ev.text, rule: plain ? undefined : ev.rule, tone: TONE[ev.deck], ms, dealt: true });
      }
      case "payday": {
        await bank(ev.p, ev.salary + ev.earned);
        const lines = [ev.earned ? `Intérêts du livret : ${money(ev.earned)}` : "", ev.interest ? `Intérêts des prêts : ${money(-ev.interest)}` : "", ev.bills ? `Factures : ${money(-ev.bills)}` : "Aucune facture"];
        return this.showCard({ over: `Fin du mois ${ev.month}`, title: `${n(ev.p)} touche sa paye`, text: `Paye : ${money(ev.salary)}`, rule: lines.filter(Boolean).join("\n"), ms: ev.p === this.me ? 3600 : 1600 });
      }
      case "commission": {
        const last = new Map(ev.rounds.flatMap((round) => round.map((x) => [x.p, x.d] as const)));
        const rows = h("ul", { class: "throws" }, ...ev.rounds[0]!.map((x) => h("li", { class: x.p === ev.winner ? "won" : "" }, h("span", {}, n(x.p)), h("span", { class: "faces" }, ...ev.rounds.flatMap((round) => round.filter((y) => y.p === x.p).map((y) => dieFace(y.d)))))));
        sfx.dice();
        b.nudge(ev.winner, 4.5);
        return this.showCard({ over: "Commission, toute la table lance", title: `${n(ev.winner)} gagne ${money(ev.prize)}`, throws: rows, text: ev.rounds.length > 1 ? `Égalité : on relance. ${n(ev.winner)} finit par un ${last.get(ev.winner)}.` : undefined, tone: "mauve", ms: 3000 });
      }
      case "jackpot":
        sfx.win();
        b.setPot(0);
        void this.showCard({ over: "Un 6 !", title: `${n(ev.p)} rafle la cagnotte`, amount: { text: `+${money(ev.amount)}`, good: true, note: "au centre du plateau" }, ms: 2600 });
        return b.pay([{ from: null, to: ev.p }], ev.amount, true, () => this.cash(ev.p, ev.amount, prev));
      case "clock":
        await this.showCard({ over: NAMES.clock, title: "Tout le monde recule d'une case", text: "Et chacun joue sa nouvelle case.", rule: ev.again.length ? `Sur ${NAMES.start} : une paye de plus pour ${ev.again.map(n).join(" et ")}.` : undefined, tone: "mauve", ms: 2400 });
        return b.stepBack(ev.moves);
      case "save":
        return bank(ev.p, -ev.amount);
      case "withdraw":
        if (ev.auto) await this.forced(ev.p, n(ev.p), `${money(ev.amount)} pris sur ton livret`, `${money(ev.amount)} pris sur son livret`, `Il manquait d'argent en poche. Dont ${money(ev.fee)} de frais.`);
        return bank(ev.p, ev.amount - ev.fee);
      case "gamble":
        await b.showDie(ev.d);
        await this.showCard({ over: `« ${NAMES.need} », ${n(ev.p)} mise ${money(ev.stake)}`, title: `${ev.d} : ${ev.won ? "gagné" : "perdu"}`, amount: { text: money(ev.won ? ev.stake * STAKE_WIN : -ev.stake), good: ev.won, note: ev.won ? "payés par la banque" : "à la cagnotte" }, tone: "blue", ms: 2400 });
        if (ev.won) return bank(ev.p, ev.stake * STAKE_WIN);
        this.cash(ev.p, -ev.stake, prev);
        return b.pay([{ from: ev.p, to: null }], ev.stake, true, () => b.setPot(next.pot));
      case "pick":
        b.nudge(ev.p, 3);
        return;
      case "lottery": {
        const bets = Object.entries(ev.bets);
        const rows = h("ul", { class: "throws" }, ...bets.map(([id, d]) => h("li", { class: id === ev.winner ? "won" : "" }, h("span", {}, n(id)), h("span", { class: "faces" }, dieFace(d)))));
        const out = ev.rolls.map((x) => x.d);
        sfx.dice();
        await b.showDie(out.at(-1)!);
        await this.showCard({ over: `${NAMES.lottery}, ${plural(out.length, "lancer")}`, title: `Le ${out.at(-1)} ! ${n(ev.winner)} rafle tout`, throws: rows, text: out.length > 1 ? `Sortis avant, sans gagnant : ${out.slice(0, -1).join(", ")}.` : undefined, amount: { text: `+${money(ev.prize)}`, good: true, note: "les mises, et la part de la banque" }, tone: "mauve", ms: 3400 });
        for (const [id] of bets) this.cash(id, -LOTTERY_STAKE, prev);
        return bank(ev.winner, ev.prize);
      }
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
        return this.showCard({ over: `Enchère, ${n(ev.p)} a trop de dettes`, title: itemTitle(ev.item, ev.card), text: `${worthText(ev.item, ev.card)}.`, tone: "amber", ms: 1800 });
      case "bid":
        b.nudge(ev.p, 3);
        return;
      case "sold":
        if (ev.p) {
          this.cash(ev.p, -ev.amount, prev);
          return b.pay([{ from: ev.p, to: ev.seller }], ev.amount, false, () => this.cash(ev.seller, ev.amount, prev));
        }
        return bank(ev.seller, ev.amount);
      case "done":
        b.nudge(ev.p, 4.5);
        this.deps.toast(`${describeEvent(ev, next)}.`);
        return;
      case "loan":
        if (ev.auto) await this.forced(ev.p, n(ev.p), `La banque te prête ${money(ev.amount)}`, `La banque lui prête ${money(ev.amount)}`, "Il manquait d'argent pour payer, et le livret n'y suffisait pas.");
        return bank(ev.p, ev.amount);
      case "repay":
        return bank(ev.p, -ev.amount);
      case "deal":
        return ev.sold ? bank(ev.p, ev.price) : bank(ev.p, -ev.price);
      case "month":
        await b.turnPage(ev.month, next.settings.months);
        return;
      case "auto":
        this.deps.toast(describeEvent(ev, next));
        return;
      case "bill":
        if (ev.p === this.me) return b.deliver(ev.p);
        b.nudge(ev.p, -3.4);
        return;
      case "end":
        return this.fanfare(ev.winner);
    }
  }

  /** L'argent trouvé d'office pour payer une case : à moi, on l'explique ; chez un autre, le sous-titre suffit. */
  private forced(p: string, name: string, mine: string, theirs: string, why: string): Promise<void> {
    if (p === this.me) return this.showCard({ over: "Pas assez d'argent en poche", title: mine, text: why, tone: "rose", ms: 3600 });
    this.deps.toast(`${name} : ${lcfirst(theirs)}.`);
    return Promise.resolve();
  }

  // --- Tour ------------------------------------------------------------------------------------------

  protected title(v: JView): { over: string; title: string; mine: boolean; hint: string } {
    const cur = v.players[v.turn]!;
    if (v.ended) return { over: "Partie terminée", title: `${nameOf(v, v.ended.winner)} gagne`, mine: false, hint: "" };
    const mine = cur.id === this.me;
    const rank = v.players.filter((p) => !p.left).sort((a, b) => score(b) - score(a)).findIndex((p) => p.id === this.me) + 1;
    const over = `Mois ${cur.month} sur ${v.settings.months}${v.pot ? `, cagnotte ${money(v.pot)}` : ""}${rank ? `\nTu es ${rank === 1 ? "en tête" : `${rank}e`}` : ""}`;
    // Un changement d'heure ou une enchère peut m'attendre pendant le tour d'un autre.
    const asked = !mine && waitingFor(v).includes(this.me ?? "");
    return { over, title: mine ? "À toi de jouer" : asked ? "À toi de choisir" : `Au tour de ${cur.name}`, mine: mine || asked, hint: this.hint(v) };
  }

  private hint(v: JView): string {
    const st = v.stage;
    const p = v.players.find((x) => x.id === this.me);
    // Au dernier mois, une acquisition invendue est perdue : on le dit tant qu'il est temps.
    if (st.k === "roll" && p && p.deals.length && !p.finished && p.month >= v.settings.months) {
      const sale = nextSaleDay(p.pos);
      return sale ? `Dernier mois : encore « ${NAMES.sell} » le ${sale}.` : "Plus de vente possible : tes acquisitions seront perdues.";
    }
    const me = this.me ?? "";
    const who = "who" in st ? nameOf(v, st.who) : "";
    if (st.k === "choice") return st.who === me ? st.title : `${who} choisit : ${lcfirst(st.title)}.`;
    if (st.k === "need") return st.who === me ? "Il te manque de quoi payer" : `${who} cherche de quoi payer ${DUES[st.due]}.`;
    if (st.k === "payday") return st.who === me ? NAMES.payday : `${who} fait ses comptes de fin de mois.`;
    if (st.k === "auction") return `Enchère : ${itemTitle(st.item, st.card)}`;
    if (st.k === "lottery") return `${NAMES.lottery} : ${money(LOTTERY_BANK)} offerts par la banque`;
    return "";
  }

  protected override gameClock(v: JView, now: number): string | null {
    const st = v.stage;
    if (st.k !== "auction" && st.k !== "lottery") return null;
    return `${st.k === "auction" ? "Fin de l'enchère" : "On lance"} dans ${Math.max(0, Math.ceil((st.deadline - now) / 1000))} s`;
  }

  protected override move(m: JourDePaieMove): void {
    // On verse souvent en plusieurs fois : le livret reste ouvert. Le reste ferme son comptoir.
    if (m.k !== "save" && m.k !== "withdraw") this.counter = null;
    super.move(m);
  }

  protected override anticipate(m: JourDePaieMove): void {
    if (m.k === "roll") this.board?.startShake();
  }

  protected renderActions(v: JView): void {
    const box = this.actions;
    const me = v.players.find((p) => p.id === this.me);
    if (!me) return void box.append(h("p", { class: "muted" }, "Tu regardes la partie."));
    if (me.left) return void box.append(h("p", { class: "muted" }, "Tu regardes la partie."));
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
      case "lottery":
        return this.lottery(v, me, st);
      case "roll": {
        if (!handsOn(v, me.id)) return void (this.counter = null);
        box.append(this.button("Lancer le dé", { k: "roll" }, { primary: true }));
        if (this.counter) return this.showCounter(v, me, this.counter);
        // Le livret et la banque gardent leur place ; fermés, ils disent pourquoi.
        box.append(this.openCounter(me.savings ? `Livret, ${money(me.savings)}` : "Livret d'épargne", "livret"));
        box.append(this.openCounter(me.loans.length ? `Prêts, ${money(me.loans.length * LOAN)}` : "Emprunter", "pret"));
        if (!gambleRefusal(me)) box.append(this.openCounter(NAMES.need, "besoin"));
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
      const no = loanRefusal(v);
      box.append(h("p", {}, `Un prêt vaut toujours ${money(LOAN)}. Garde-le ce mois-ci sans rien payer ; ensuite, ${this.loanCost(v)}. Tu le rends quand tu veux, un 31.`));
      if (me.loans.length) box.append(h("p", {}, `${plural(me.loans.length, "prêt")} en cours : ${money(me.loans.length * LOAN)} à rendre, ou déduits de ton bilan à la fin.`));
      box.append(no ? h("p", { class: "accent" }, no) : this.button(`Emprunter ${money(LOAN)}`, { k: "borrow" }));
    }
    if (counter === "besoin") box.append(...this.stakes(me));
    box.append(h("button", { class: "btn ghost", on: { click: () => ((this.counter = null), this.renderTurn()) } }, "Fermer"));
  }

  private loanCost(v: JView): string {
    return `${money((LOAN * v.settings.loanRate) / 100)} d'intérêts chaque 31`;
  }

  /** Verser et retirer, en sommes rondes. */
  private savings(v: JView, me: JPlayer): HTMLElement[] {
    const out: HTMLElement[] = [];
    const no = saveRefusal(v, me);
    const late = me.pos === LAST_SAVING_DAY;
    out.push(h("p", {}, h("strong", {}, `Livret : ${money(me.savings)}.`), ` Chaque 31, il rapporte 50 € dès 100 €, 100 € dès 500 €, 150 € dès 1 000 €, et ainsi de suite${me.savings ? ` : ${money(savingsInterest(me.savings - me.lateSavings))} pour toi` : ""}. Chaque retrait coûte ${money(WITHDRAW_FEE)}.`));
    const round = (max: number, small: number[]) => [...small.filter((n) => n < max), max];
    if (no) out.push(h("p", { class: "muted small" }, no));
    else {
      if (late) out.push(h("p", { class: "accent" }, "Attention : versé le 23, l'argent ne rapportera rien le 31. Mieux vaut attendre le mois prochain."));
      out.push(h("p", { class: "row-label" }, "Verser"), h("div", { class: "bids" }, ...round(me.cash, [500, 1000]).map((amount) => this.button(amount === me.cash ? "Tout" : money(amount), { k: "save", amount }))));
    }
    if (me.savings + me.cash >= WITHDRAW_FEE && me.savings > 0) {
      out.push(h("p", { class: "row-label" }, "Retirer"), h("div", { class: "bids" }, ...round(me.savings, [1000, 2000]).map((amount) => this.button(amount === me.savings ? "Tout" : money(amount), { k: "withdraw", amount }, { disabled: me.cash + amount < WITHDRAW_FEE }))));
    }
    return out;
  }

  /** « En cas de besoin » : trois mises, et ce qu'elles peuvent rapporter. */
  private stakes(me: JPlayer): HTMLElement[] {
    // Toujours sous la limite : la plus haute mise proposée est la plus haute permise, en sommes rondes.
    const list = [100, 200, MAX_STAKE - 10].filter((n) => n <= me.cash);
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
      const note = st.ctx.c === "sell" ? `puis ${money(DEALS[me.deals[Number(o.id)]!]!.commission)} au plus haut dé` : blocked ? `il manque ${money(short)}` : undefined;
      box.append(this.button(o.label, { k: "choose", option: o.id }, { primary: PRIMARY.has(o.id), disabled: blocked, ...(note ? { note } : {}) }));
    }
  }

  /** De quoi compléter : le livret s'il suffit, sinon un prêt, ou les deux. */
  private fund(v: JView, me: JPlayer, short: number): HTMLElement[] {
    const out: HTMLElement[] = [];
    const need = short + WITHDRAW_FEE;
    if (me.savings > WITHDRAW_FEE) {
      const amount = Math.min(me.savings, need);
      out.push(this.button(`Retirer ${money(amount)} du livret`, { k: "withdraw", amount }, { note: `dont ${money(WITHDRAW_FEE)} de frais${amount < need ? `, il manquera ${money(need - amount)}` : ""}` }));
    }
    if (!loanRefusal(v)) out.push(this.button(`Emprunter ${money(LOAN)}`, { k: "borrow" }, { note: `rien ce mois-ci, puis ${this.loanCost(v)}` }));
    return out;
  }

  /** Le 31, à court : chaque façon de trouver l'argent. */
  private need(v: JView, me: JPlayer, st: Extract<JView["stage"], { k: "need" }>): void {
    this.roomy = true;
    const box = this.actions;
    const short = st.amount - me.cash;
    box.append(h("p", { class: "debt" }, `Tu dois ${money(st.amount)} pour ${DUES[st.due]}. Il manque ${money(short)}.`));
    box.append(...this.fund(v, me, short), ...this.sales(v, me));
    if (!gambleRefusal(me)) box.append(...this.stakes(me));
  }

  /** Trop de dettes : ses cartes, à mettre aux enchères. */
  private sales(v: JView, me: JPlayer): HTMLElement[] {
    if (auctionRefusal(v, me)) return [];
    return [
      h("p", { class: "row-label" }, "Trop de dettes ? Aux enchères, ou à la banque à moitié prix :"),
      ...me.deals.map((c, index) => this.button(DEALS[c]!.titre, { k: "auction", item: "deal", index }, { note: money(fairValue("deal", c)), title: "Ce que la banque en donne si personne n'en veut" })),
      ...covers(me).map((c, index) => this.button(MAIL[c]!.titre, { k: "auction", item: "cover", index }, { note: money(fairValue("cover", c)), title: "Ce que la banque en donne si personne n'en veut" })),
    ];
  }

  /** Paye et intérêts passés : prêts à rendre, cartes à vendre, puis le bouton principal règle les factures. */
  private payday(v: JView, me: JPlayer): void {
    this.roomy = true;
    const box = this.actions;
    const bills = billsOf(me);
    const next = me.month >= v.settings.months ? "finir" : `passer au mois ${me.month + 1}`;
    box.append(this.button(bills ? `Payer ${money(bills)} de factures et ${next}` : `${next[0]!.toUpperCase()}${next.slice(1)}`, { k: "end" }, { primary: true }));
    box.append(...this.receipt(v, me));
    if (me.loans.length) {
      const S = v.settings;
      let all = 0;
      while (all < me.loans.length && repayCost(me, all + 1, S) <= me.cash) all++;
      box.append(h("p", {}, `${plural(me.loans.length, "prêt")} en cours : ${money((me.loans.length * LOAN * S.loanRate) / 100)} d'intérêts chaque 31. ${all ? "" : `Il faut ${money(repayCost(me, 1, S))} en poche pour en rendre un.`}`));
      if (all) box.append(this.button(`Rendre un prêt, ${money(repayCost(me, 1, S))}`, { k: "repay", loans: 1 }, repayCost(me, 1, S) > LOAN ? { note: `dont ${money(repayCost(me, 1, S) - LOAN)} d'intérêts, puisque tu l'as pris ce mois-ci` } : {}));
      if (all > 1) box.append(this.button(`Rendre ${all} prêts, ${money(repayCost(me, all, S))}`, { k: "repay", loans: all }));
    }
    box.append(...this.sales(v, me));
    if (me.savings > WITHDRAW_FEE && bills > me.cash) box.append(...this.savings(v, me));
    if (!gambleRefusal(me)) box.append(...this.stakes(me));
  }

  /** Loterie : un chiffre libre, ou rien, tous en même temps. */
  private lottery(v: JView, me: JPlayer, st: Extract<JView["stage"], { k: "lottery" }>): void {
    this.roomy = true;
    const box = this.actions;
    const taken = new Map(Object.entries(st.picks).map(([id, d]) => [d, id]));
    const mine = st.picks[me.id];
    const asked = st.waiting.includes(me.id);
    const pot = LOTTERY_BANK + (taken.size + (asked ? 1 : 0)) * LOTTERY_STAKE;
    box.append(h("p", {}, mine ? h("strong", {}, `Tu as misé sur le ${mine}. `) : null, asked ? `Mise ${money(LOTTERY_STAKE)} sur un chiffre. On lance le dé jusqu'à ce qu'un chiffre joué sorte : il rafle tout, ${money(pot)} pour l'instant.` : `${money(pot)} en jeu.`));
    if (asked) {
      const row = h("div", { class: "bids" });
      for (let d = 1; d <= 6; d++) row.append(this.button(String(d), { k: "pick", n: d }, { disabled: taken.has(d), ...(taken.has(d) ? { note: nameOf(v, taken.get(d)!) } : {}) }));
      box.append(row, this.button("Je ne joue pas", { k: "pick", n: 0 }));
    } else {
      for (const [d, id] of taken) if (id !== me.id) box.append(h("p", { class: "muted small" }, `${nameOf(v, id)} : le ${d}`));
      if (st.waiting.length) box.append(h("p", { class: "muted" }, `On attend ${st.waiting.map((id) => nameOf(v, id)).join(", ")}.`));
    }
  }

  /** Ce que ce 31 a rapporté et coûté, ligne par ligne. */
  private receipt(v: JView, me: JPlayer): HTMLElement[] {
    const e = v.log.filter((x) => x.e === "payday" && x.p === me.id).at(-1);
    if (e?.e !== "payday") return [];
    const lines: [string, number][] = [["Paye", e.salary], ["Intérêts du livret", e.earned], ["Intérêts des prêts", -e.interest]];
    return [h("ul", { class: "receipt" }, ...lines.filter(([, n]) => n).map(([what, n]) => h("li", {}, h("span", {}, what), h("span", {}, `${n > 0 ? "+" : "−"}${money(Math.abs(n))}`))))];
  }

  private auction(v: JView, me: JPlayer, st: Extract<JView["stage"], { k: "auction" }>): void {
    this.roomy = true;
    const box = this.actions;
    const min = nextBid(st);
    const sale = nextSaleDay(me.pos);
    box.append(h("p", {}, st.bidder ? h("strong", {}, `${nameOf(v, st.bidder)} tient à ${money(st.bid)}.`) : "Aucune offre.", ` ${worthText(st.item, st.card)}.`));
    if (st.seller === me.id) return void box.append(h("p", { class: "muted" }, "Ta carte part au plus offrant. Si personne n'en veut, la banque te la reprend à moitié prix."));
    if (st.bidder === me.id) return void box.append(h("p", { class: "accent" }, "Tu as la meilleure offre."));
    if (!st.active.includes(me.id)) return void box.append(h("p", { class: "muted" }, me.finished ? "Tu as fini : cette enchère ne te concerne plus." : "Tu ne participes pas, ou plus."));
    if (st.item === "deal") box.append(h("p", { class: "muted small" }, sale ? `Prochaine case de vente : le ${sale}.` : me.month >= v.settings.months ? "Attention : il ne te reste plus de case de vente." : "Prochaine case de vente : le mois prochain."));
    const row = h("div", { class: "bids" });
    [0, 400, 900].forEach((inc, k) => row.append(this.button(money(min + inc), { k: "bid", amount: min + inc }, { primary: k === 0, disabled: min + inc > me.cash })));
    box.append(row, this.button("Je passe", { k: "pass" }));
  }

  // --- Joueurs ------------------------------------------------------------------------------------------

  protected seat(p: JPlayer, v: JView): SeatInfo {
    const tags: Tag[] = p.finished ? [{ text: "a fini" }] : [];
    const where = p.finished ? "A fini" : p.pos ? `Le ${p.pos}${v.settings.months > 1 ? `, mois ${p.month}` : ""}` : `${NAMES.start} du mois ${p.month}`;
    const bills = billsOf(p);
    // Le rang se joue au bilan : on le montre dès qu'il diffère de l'argent en poche.
    if (!p.left && score(p) !== p.cash) tags.push({ text: `bilan ${money(score(p))}`, title: "Argent et livret, moins les prêts et les factures" });
    const due = p.id === this.me && !p.left ? [...p.mail.filter((c) => ["facture", "medecin", "garage"].includes(MAIL[c]!.type)), ...p.premiums] : [];
    if (p.id === this.me && (p.deals.length || p.mail.length)) tags.push({ text: "voir mes cartes" });
    const interest = interestOf(p, v.settings);
    const rows: [string, string][] = [
      ["Livret d'épargne", p.savings ? money(p.savings) : ""],
      [plural(p.loans.length, "prêt"), p.loans.length ? money(p.loans.length * LOAN) : ""],
      ["À payer le 31", !p.finished && bills + interest ? money(bills + interest) : ""],
    ];
    const notes = [
      ...(held(p, "assurance-medecin").length ? ["Assurance maladie"] : []),
      ...(held(p, "assurance-garage").length ? ["Assurance auto"] : []),
      ...(held(p, "besoin").length ? [`« ${NAMES.need} »${held(p, "besoin").length > 1 ? ` × ${held(p, "besoin").length}` : ""}`] : []),
    ];
    const sale = nextSaleDay(p.pos);
    const line = (a: string, b: string, title = "") => h("li", { attrs: { title } }, h("span", {}, a), h("span", { class: "muted" }, b));
    const full = rows.filter(([, b]) => b);
    const deals = p.deals.map((c) => line(DEALS[c]!.titre, money(DEALS[c]!.prix_revente), `Achetée ${money(DEALS[c]!.prix_achat)}`));
    return {
      tags,
      worth: p.left ? "" : `${where}. Bilan, si tout s'arrêtait maintenant : ${money(score(p))}`,
      out: p.left,
      body: [
        !p.left && (full.length || notes.length || deals.length)
          ? h(
              "div",
              { class: "ledger" },
              full.length ? h("ul", {}, ...full.map(([a, b]) => line(a, b))) : null,
              due.length ? h("p", { class: "row-label" }, "Factures et primes à payer le 31") : null,
              due.length ? h("ul", {}, ...due.map((c) => line(MAIL[c]!.titre, money(MAIL[c]!.montant!)))) : null,
              notes.length ? h("p", {}, `${notes.join(", ")}.`) : null,
              deals.length ? h("p", { class: "row-label" }, `${NAMES.deals[0]!.toUpperCase()}${NAMES.deals.slice(1)}, à leur valeur réelle`) : null,
              deals.length ? h("ul", {}, ...deals) : null,
              deals.length && p.id === this.me ? h("p", { class: "muted" }, sale ? `Prochaine case de vente : le ${sale}. Il faut s'y arrêter.` : "Plus de vente avant le mois prochain.") : null,
            )
          : null,
      ],
      key: JSON.stringify([rows, notes, due, p.deals, sale, p.month, p.left]),
    };
  }

  // --- Aide ------------------------------------------------------------------------------------------------

  protected tooltip(d: number, v: JView): (Node | null)[] {
    const day = DAYS[d]!;
    const here = v.players.filter((p) => p.pos === d && !p.left).map((p) => p.name);
    return [h("strong", {}, d ? `Le ${d}, ${lcfirst(day.name)}` : day.name), h("span", {}, day.rule), d && d < (v.players.find((p) => p.id === this.me)?.pos ?? 0) ? h("span", { class: "muted" }, "Déjà passé pour toi.") : null, here.length ? h("span", { class: "muted" }, `Ici : ${here.join(", ")}`) : null];
  }

  /** L'infobulle dit déjà tout d'un jour : rien de plus au clic. */
  protected zoneClicked(): void {}

  protected rules(v: JView): { title: string; items: [string, string][] } {
    const S = v.settings;
    const sales = DAYS.filter((d) => d.kind === "acheteur").map((d) => d.d).join(", ").replace(/, (\d+)$/, " et $1");
    return {
      title: GAME_TITLES["jour-de-paie"],
      items: [
        ["Gagner", `Être le plus riche après ${S.months > 1 ? `${S.months} mois` : "un mois"} : argent et livret, moins les prêts. Une ${NAMES.aDeal} gardée ne vaut rien.`],
        ["Ton tour", "Un dé, tu avances d'autant de jours, tu joues la case. Le tour passe ensuite tout seul. On s'arrête toujours au 31. Avant de lancer, tu peux verser sur ton livret, y retirer de l'argent ou emprunter."],
        ["Cagnotte", "Quand c'est à toi de lancer le dé et que tu fais un 6, tu rafles toute la cagnotte, au centre. Seule exception : un 6 sorti à la loterie n'y donne pas droit."],
        [NAMES.ballot, `Le 8, tout le monde verse ${money(BALLOT)} dans la cagnotte. Le bricolage du 15 et certains évènements la remplissent aussi.`],
        [NAMES.deal, `Achète, puis revends en t'arrêtant sur « ${NAMES.sell} » (le ${sales}) : une carte à chaque fois. Après une vente, chacun lance le dé, et la banque verse une commission au plus haut.`],
        [NAMES.news, `Le 13 et le 22, tu pioches un évènement : de l'argent pour toi, ou pour la cagnotte.`],
        [NAMES.birthday, `Le 10, chaque joueur t'offre ${money(BIRTHDAY)}.`],
        [NAMES.lottery, `Le 30, la banque met ${money(LOTTERY_BANK)}. Qui veut mise ${money(LOTTERY_STAKE)} sur un chiffre, chacun le sien. On lance jusqu'à ce qu'un chiffre joué sorte : il rafle tout.`],
        ["Courrier", "Les factures se paient le 31. Les cartes postales et les publicités sont là pour rire. Une assurance maladie annule tes factures de médecin, une assurance auto celles du garage : prime unique, le 31."],
        [NAMES.need, `Garde cette carte et joue-la à ton tour : mise moins de ${money(MAX_STAKE)}. Sur un 5 ou un 6, la banque te paie ${STAKE_WIN} fois ta mise. Sinon, elle va à la cagnotte.`],
        [NAMES.clock, `Le 26, tout le monde recule d'une case et la joue. Qui se retrouve sur ${NAMES.start} touche une paye de plus.`],
        ["Livret", `Chaque 31, il rapporte 50 € dès 100 €, 100 € dès 500 €, 150 € dès 1 000 €, et ainsi de suite, pour l'argent versé avant le ${LAST_SAVING_DAY}. Ensuite, plus de versement jusqu'au mois suivant. Chaque retrait coûte ${money(WITHDRAW_FEE)}.`],
        ["Prêts", `Toujours ${money(LOAN)}. Rien à payer le mois où tu empruntes si tu le gardes, puis ${S.loanRate} % d'intérêts chaque 31. Tu en rends quand tu veux, le 31 ; ceux que tu gardes sont déduits à la fin.`],
        [NAMES.payday, `Dans l'ordre : ta paye de ${money(S.payday)}, les intérêts du livret, ceux des prêts, les prêts que tu veux rendre, puis tes factures.`],
        ["Trop de dettes", `Le 31, si tu ne peux pas tout payer, tu peux mettre tes ${NAMES.deals} et tes assurances aux enchères. Sans offre, la banque les reprend à moitié prix. Personne n'est éliminé.`],
        ["Fin de partie", "Chacun finit ses mois à son rythme. Qui a fini joue encore à la loterie, et paie encore les anniversaires et la caisse électorale."],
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
        return [`${p.name}${id === this.me ? " (toi)" : ""}`, p.left ? "a quitté" : money(end.scores[id] ?? 0)];
      }),
    };
  }
}

/** Ce que vaut une carte mise aux enchères, pour qui l'achète. */
const worthText = (item: JourDePaie.SaleItem, card: number): string => (item === "deal" ? `Valeur réelle ${money(DEALS[card]!.prix_revente)}` : `Prime d'origine ${money(MAIL[card]!.montant!)}`);

/** Une face de dé, dessinée. */
function dieFace(d: number): HTMLElement {
  const at: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  return h("span", { class: "die", attrs: { role: "img", "aria-label": String(d) } }, ...Array.from({ length: 9 }, (_, k) => h("i", { class: at[d]!.includes(k) ? "on" : "" })));
}
