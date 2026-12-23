import { DAYS, DEALS, GAME_TITLES, JourDePaie, MAIL, type JEvent, type JourDePaieMove, type JPlayer, type JView } from "@tripot/shared";
import { sfx } from "../../sound.js";
import { h } from "../../ui/dom.js";
import { BoardScreen, type SeatInfo, type Tag } from "../common/board-screen.js";
import { drawing } from "../common/card-art.js";
import { FAST } from "../common/prefs.js";
import type { GameScreenDeps } from "../registry.js";
import { faceOf } from "./card-art.js";
import type { Calendar3D } from "./calendar3d.js";

/* Écran de Jour de paie : dé, choix, votes et duels ; le calendrier fait le reste. */

const { money, nameOf, describeEvent, DECK_NAMES, NAMES, credit, dealAction, debt, keptValue, nextSaleDay, resalePrice, score } = JourDePaie;
const TONE: Record<JourDePaie.Deck, string> = { courrier: "blue", affaires: "amber", malus: "rose", bonus: "blue" };
/** Options qui reviennent à ne rien faire. */
const PASS = new Set(["rien", "non", "refuser"]);
/** En dessous, une bonne affaire peut passer sous le nez : la banque se propose d'elle-même. */
const SHORT_OF_CASH = 300;
const lcfirst = (s: string) => s[0]!.toLowerCase() + s.slice(1);

export class JourDePaieScreen extends BoardScreen<JView, JEvent, JourDePaieMove, Calendar3D> {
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
    return ["pays", "deal", "loan", "repay", "bill", "skip", "auto"].includes(ev.e);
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
        return this.showCard({ art: drawing(art), amount, over: `${sort ?? DECK_NAMES[ev.deck]}, pour ${n(ev.p)}`, title: ev.title, text: ev.text, rule: plain ? undefined : ev.rule, tone: TONE[ev.deck], ms: 5000, dealt: true });
      }
      case "payday":
        await bank(ev.p, ev.salary);
        return this.showCard({ over: `Fin du mois ${ev.month}`, title: `${n(ev.p)} touche sa paye`, text: `Salaire ${money(ev.salary)}.`, rule: [ev.bills ? `Factures ${money(ev.bills)}` : "Aucune facture", ev.interest ? `intérêts ${money(ev.interest)}` : ""].filter(Boolean).join(", "), ms: 3400 });
      case "loan":
        return bank(ev.p, ev.amount);
      case "repay":
        return bank(ev.p, -ev.amount);
      case "deal":
        return ev.sold ? bank(ev.p, ev.price) : b.nudge(ev.p, 3);
      case "month":
        await b.turnPage(ev.month, next.settings.months);
        return this.showCard({ over: "Tout le monde a tourné la page", title: `Mois ${ev.month}`, rule: ev.first ? `${n(ev.first)} a le plus de dettes et joue en premier.` : undefined, tone: "mauve", ms: 2600 });
      case "lastcall":
        return this.showCard({ over: `${n(ev.p)} a fini`, title: `Plus que ${ev.turns} tours`, text: "Ensuite, chacun touche sa dernière paye, factures et intérêts déduits.", ms: 4200 });
      case "vote":
        sfx.notice();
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
        return b.deliver(ev.p);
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
    const last = mine && cur.lastTurns !== null ? ` Il te reste ${cur.lastTurns} tour${cur.lastTurns > 1 ? "s" : ""}.` : "";
    if (st.k === "choice") return st.who === me ? st.title : `${nameOf(v, st.who)} choisit : ${lcfirst(st.title)}.`;
    if (st.k === "vote") return st.voters.includes(me) && !st.votes[me] ? "À toi de voter." : `On attend le vote de ${st.voters.filter((x) => !st.votes[x]).map((x) => nameOf(v, x)).join(", ")}.`;
    if (st.k === "rps") return `Pierre-feuille-facture : ${nameOf(v, st.a)} contre ${nameOf(v, st.b)}.`;
    if (st.k === "done" && mine && v.extraTurn) return "Tu rejoues juste après ce tour.";
    return last.trim();
  }

  protected override anticipate(m: JourDePaieMove): void {
    if (m.k === "roll") this.board?.startShake();
  }

  protected renderActions(v: JView): void {
    const box = this.actions;
    const me = v.players.find((p) => p.id === this.me);
    if (!me || me.left) return void box.append(h("p", { class: "muted" }, "Tu regardes la partie."));
    const st = v.stage;
    if (st.k === "choice") {
      if (st.who !== me.id) return;
      this.roomy = true;
      box.append(h("p", {}, st.text));
      // Passer son tour d'agir vient en dernier ; seul un choix qui fait avancer mérite le bouton principal.
      const options = [...st.options].sort((a, b) => Number(PASS.has(a.id)) - Number(PASS.has(b.id)));
      for (const o of options) box.append(this.button(o.label, { k: "choose", option: o.id }, { primary: o.id === "acheter" || o.id === "recevoir" }));
      return;
    }
    if (st.k === "vote") {
      if (!st.voters.includes(me.id) || st.votes[me.id]) return;
      this.roomy = true;
      box.append(h("p", {}, st.text));
      for (const c of st.candidates) if (c !== me.id || st.candidates.length === 1) box.append(this.button(nameOf(v, c), { k: "vote", for: c }));
      return;
    }
    if (st.k === "rps") {
      if (st.a !== me.id && st.b !== me.id) return;
      this.roomy = true;
      if (st.picks[me.id]) return void box.append(h("p", { class: "muted" }, "C'est noté. On attend l'autre."));
      box.append(h("p", {}, "Choix secret. Le perdant paie 25."));
      const row = h("div", { class: "bids" });
      for (const pick of ["pierre", "feuille", "ciseaux"] as const) row.append(this.button(pick[0]!.toUpperCase() + pick.slice(1), { k: "rps", pick }));
      box.append(row);
      return;
    }
    if (v.players[v.turn]!.id !== me.id || (st.k !== "roll" && st.k !== "done")) return;
    box.append(st.k === "roll" ? this.button("Lancer le dé", { k: "roll" }, { primary: true }) : this.button("Finir le tour", { k: "end" }, { primary: true }));
    me.deals.forEach((_, k) => {
      const label = dealAction(v, me, k);
      if (label) box.append(this.button(label, { k: "use", deal: k }));
    });
    // La banque ne se montre ici que si elle rend service ; sinon, elle attend dans mon dossier.
    const back = Math.min(debt(me), me.cash);
    if (me.cash < SHORT_OF_CASH && credit(me) >= 500) box.append(this.button("Emprunter 500", { k: "borrow", amount: 500 }));
    if (back > 0 && back === debt(me)) box.append(this.button(`Rembourser ${back}`, { k: "repay", amount: back }));
  }

  /** La banque, dans mon propre dossier : ouverte pendant mon tour. */
  private bank(v: JView, me: JPlayer): HTMLElement | null {
    const open = v.players[v.turn] === me && (v.stage.k === "roll" || v.stage.k === "done");
    const back = Math.min(debt(me), me.cash);
    const go = (label: string, m: JourDePaieMove) => h("button", { class: "btn", on: { click: () => this.move(m) } }, label);
    const offers = [credit(me) >= 500 ? go("Emprunter 500", { k: "borrow", amount: 500 }) : null, back > 0 ? go(`Rembourser ${back}`, { k: "repay", amount: back }) : null];
    if (!open) return h("p", { class: "muted small" }, "La banque ouvre pendant ton tour.");
    return offers.some(Boolean) ? h("div", { class: "bank" }, ...offers) : null;
  }

  // --- Joueurs ------------------------------------------------------------------------------------------

  protected seat(p: JPlayer, v: JView): SeatInfo {
    const tags: Tag[] = p.finished ? [{ text: "a fini" }] : [];
    const where = p.finished ? "A fini" : p.pos ? `Le ${p.pos}${v.settings.months > 1 ? `, mois ${p.month}` : ""}` : `${NAMES.start} du mois ${p.month}`;
    if (p.skip) tags.push({ text: "passe un tour", warn: true });
    const bills = p.bills.reduce((a, i) => a - MAIL[i]!.effet.montant, 0);
    const notes = [
      bills ? `Factures à venir ${money(bills)}` : "",
      p.loan ? `prêt ${money(p.loan)}` : "",
      p.freeLoan ? `prêt sans intérêt ${money(p.freeLoan)}` : "",
      p.shields ? `matelas contre un mauvais ${NAMES.anEvent}` : "",
      p.billCancels ? "prochaine facture annulée" : "",
      p.coupons ? `${p.coupons} coupon${p.coupons > 1 ? "s" : ""}` : "",
      p.pans ? "poêle dorée" : "",
    ].filter(Boolean);
    const sale = nextSaleDay(p.pos);
    const deals = p.deals.map((d) => {
      const c = DEALS[d.card]!;
      return h("li", { attrs: { title: `${c.notes ?? ""} Invendue à la fin : ${keptValue(d.card)}.` } }, h("span", {}, c.titre), h("span", { class: "muted" }, money(resalePrice(p, d, v.settings.months))));
    });
    return {
      tags,
      worth: p.left ? "" : `${where}. Score, si tout s'arrêtait maintenant : ${money(score(p))}`,
      out: p.left,
      body: [
        notes.length || deals.length
          ? h(
              "div",
              { class: "ledger" },
              notes.length ? h("p", {}, `${notes.join(", ")}.`) : null,
              deals.length ? h("ul", {}, ...deals) : null,
              deals.length && p.id === this.me ? h("p", { class: "muted" }, sale ? `Prochaine vente le ${sale}, même en passant.` : "Plus de vente avant le mois prochain.") : null,
            )
          : null,
        p.id === this.me && !p.left && !v.ended ? this.bank(v, p) : null,
      ],
      key: JSON.stringify([notes, p.deals, sale, p.month, p.id === this.me && [v.turn, v.stage.k, p.cash, !!v.ended]]),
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
    return {
      title: GAME_TITLES["jour-de-paie"],
      items: [
        ["Gagner", `Avoir le meilleur score après ${S.months > 1 ? `${S.months} mois` : "un mois"} : argent, plus la moitié de la valeur des ${NAMES.deals} gardées, moins les prêts.`],
        ["Ton tour", "Un dé, tu avances d'autant de jours, tu joues la case. On s'arrête toujours au 31. Les jours barrés en rouge sont ceux que tu as déjà passés."],
        [NAMES.payday, `Le 31 : ${money(S.payday)}, moins tes factures en attente et ${S.loanRate} % d'intérêts sur ton prêt.${S.months > 1 ? ` Puis retour au ${NAMES.start}.` : ""}`],
        ["Courrier", "Les factures attendent le jour de paye. Amendes, cadeaux et demandes d'argent tombent tout de suite."],
        [NAMES.deal, `Achète bas, revends sur « ${NAMES.sell} » (le 6, le 13, le 24) ou « ${NAMES.sellAll} » (le 15), en t'arrêtant ou en passant. Certaines se jouent au dé ou rapportent en attendant.`],
        [NAMES.news, `Tu pioches un ${NAMES.anEvent} : mauvais sur les cases rouges, bon sur les bleues.`],
        ["Banque", `Pendant ton tour, emprunte jusqu'à ${JourDePaie.MAX_LOAN} en tout et rembourse quand tu veux. S'il te manque de quoi payer, elle prête d'office par 100. Pour voir ses boutons, survole ton nom, à gauche.`],
        ["Fin de partie", S.lastTurns ? `Quand un joueur a fini, les autres ont encore ${S.lastTurns} tours. Ensuite chacun touche sa dernière paye, factures et intérêts déduits.` : "Chacun finit ses mois à son rythme."],
        ["À la table", "Votes, duels et pierre-feuille-ciseaux s'affichent à droite quand c'est à toi. Racontez vos histoires dans le chat."],
        ["Reculer", "Une carte qui te fait reculer ne fait pas jouer la case d'arrivée."],
        ...(S.months > 1 ? [["Nouveau mois", "Quand tout le monde a tourné la page, le plus endetté joue en premier."] as [string, string]] : []),
        ["Monnaie", "¤ est la monnaie du jeu."],
      ],
    };
  }

  protected quitEffect(v: JView | null): string {
    if (!v || v.ended) return "Tu retournes à l'accueil.";
    return v.settings.leaveMode === "auto" ? "La partie continue : tes tours seront joués automatiquement et prudemment." : "Tu abandonnes : tu seras classé dernier et la partie continue.";
  }

  protected podium(v: JView): { over: string; title: string; how: string; rows: [string, string][] } {
    const end = v.ended!;
    return {
      over: v.settings.months > 1 ? `Après ${v.settings.months} mois` : "Fin du mois",
      title: `${nameOf(v, end.winner)} a le plus gros bas de laine`,
      how: `Score : argent, moitié de la valeur des ${NAMES.deals} gardées, moins les prêts.`,
      rows: end.ranking.map((id) => {
        const p = v.players.find((x) => x.id === id)!;
        return [`${p.name}${id === this.me ? " (toi)" : ""}`, p.left ? "a quitté" : money(end.scores[id] ?? 0)];
      }),
    };
  }
}
