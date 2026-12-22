import { NAMES } from "./names.js";
import { announceAuto, type AutoEvent } from "../auto.js";
import type { GameCtx, GamePlayer } from "../types.js";
import { DAYS } from "./board.js";
import { BONUS, DEALS, MAIL, MALUS, MINI_GAMES, luckRule, mailRule, type LuckEffect } from "./cards.js";
import type { JourDePaieMove } from "./moves.js";
import { JourDePaieSettingsSchema, type JourDePaieSettings } from "./settings.js";

/*
 * Moteur de Jour de paie. Fonctions pures : (état, coup, ctx) → nouvel état + événements.
 * Le hasard (dé, pioches, votes à égalité, tombola) vient de ctx.rng côté serveur.
 * Pas de faillite : quand on ne peut pas payer, la banque prête automatiquement (par 100).
 */

export type Deck = "courrier" | "affaires" | "malus" | "bonus";
export type Rps = "pierre" | "feuille" | "ciseaux";

/** Affaire possédée. */
export interface OwnedDeal {
  /** Index de la carte affaire. */
  card: number;
  boughtTurn: number;
  /** Meuble monté. */
  built?: boolean;
  /** Dernier mois où l'on s'est servi de la trottinette. */
  usedMonth?: number;
}

export interface JPlayer {
  id: string;
  name: string;
  color: number;
  cash: number;
  /** Prêt bancaire (avec intérêts mensuels). */
  loan: number;
  /** Prêt à taux zéro (carte bonus). */
  freeLoan: number;
  pos: number;
  month: number;
  finished: boolean;
  /** Tours à passer. */
  skip: number;
  deals: OwnedDeal[];
  /** Poêles en stock (pub en lettres dorées), revendables sur une case de vente. */
  pans: number;
  /** Cases en plus au prochain dé (trottinette). */
  boost: number;
  /** Prêts reçus d'autres joueurs, soldés à son prochain jour de paie. */
  ious: { to: string; amount: number }[];
  /** Factures reçues, payées le jour de paie (index de carte courrier). */
  bills: number[];
  coupons: number;
  /** Factures annulées d'avance (carte bonus). */
  billCancels: number;
  /** Protections contre le prochain malus (offre de matelas). */
  shields: number;
  /** Nombre de tours joués. */
  turns: number;
  /** Tours qui lui restent une fois que quelqu'un a fini (null : pas de limite). */
  lastTurns: number | null;
  left: boolean;
}

export interface Option {
  id: string;
  label: string;
}

export type ChoiceCtx =
  | { c: "buy"; card: number; price: number; refusePenalty: number }
  /** day : vente en passant devant cette case, sans s'y arrêter. */
  | { c: "sell"; again: boolean; day?: number }
  /** D'abord la mise, puis l'adversaire. */
  | { c: "pari"; stake?: number }
  | { c: "beaufrere" }
  | { c: "matelas" }
  | { c: "pizza" }
  | { c: "empoisonne"; target: string }
  | { c: "banque" }
  | { c: "duel"; game: number };

export type VoteCtx = { v: "apero" } | { v: "mauvaisefoi" } | { v: "tribunal"; a: string; b: string };

export type Stage =
  | { k: "roll" }
  | { k: "done" }
  | { k: "choice"; who: string; title: string; text: string; options: Option[]; ctx: ChoiceCtx }
  | { k: "vote"; title: string; text: string; voters: string[]; candidates: string[]; votes: Record<string, string>; ctx: VoteCtx }
  | { k: "rps"; a: string; b: string; picks: Record<string, Rps>; round: number }
  | { k: "ended" };

type Task = { t: "land" } | { t: "mail" } | { t: "malus" } | { t: "bonus" } | { t: "joke" } | { t: "deal"; discount: number; penalty: number; from?: string } | { t: "sell"; again: boolean; day?: number } | { t: "payday" } | { t: "mini" };

export type JEvent =
  | { e: "turn"; p: string }
  /** result : ce que le lancer a donné, en clair (gagné, perdu, effet). */
  | { e: "dice"; p: string; d: number[]; why: string; result?: string }
  | { e: "move"; p: string; from: number; to: number }
  | { e: "pay"; from: string | null; to: string | null; amount: number; why: string; pot?: boolean }
  /** Paiements simultanés (chacun paie, ou chacun reçoit) : une seule animation. */
  | { e: "pays"; list: { from: string | null; to: string | null; amount: number }[]; why: string; pot?: boolean }
  /** Tout le monde a tourné la page du mois ; `first` : le plus endetté, qui joue en premier. */
  | { e: "month"; month: number; first: string | null }
  | { e: "card"; p: string; deck: Deck; title: string; text: string; rule?: string }
  | { e: "deal"; p: string; card: number; price: number; sold: boolean }
  | { e: "loan"; p: string; amount: number; free?: boolean }
  | { e: "repay"; p: string; amount: number }
  | { e: "bill"; p: string; card: number }
  | { e: "payday"; p: string; salary: number; bills: number; interest: number; month: number }
  | { e: "skip"; p: string }
  | AutoEvent
  /** Quelqu'un a fini : chacun des autres n'a plus que `turns` tours. */
  | { e: "lastcall"; p: string; turns: number }
  | { e: "vote"; title: string; winner: string; tally: Record<string, number> }
  | { e: "rps"; a: string; b: string; pa: Rps; pb: Rps; winner: string | null }
  | { e: "info"; text: string }
  | { e: "end"; winner: string };

export interface JState {
  v: 1;
  settings: JourDePaieSettings;
  players: JPlayer[];
  turn: number;
  turnCount: number;
  /** Mois atteint par tous les joueurs encore en jeu. */
  month: number;
  stage: Stage;
  queue: Task[];
  decks: Record<Deck, number[]>;
  /** Cagnotte au centre du plateau. */
  pot: number;
  dice: number[] | null;
  extraTurn: boolean;
  ended: { winner: string; ranking: string[]; scores: Record<string, number> } | null;
  log: JEvent[];
}

/** Vue d'un joueur : l'ordre des pioches et les choix secrets (pierre-feuille-ciseaux) sont masqués. */
export type JView = Omit<JState, "decks" | "queue"> & { deckSizes: Record<Deck, number> };

export type Ctx = GameCtx;
export type MoveResult = { ok: true; state: JState; events: JEvent[] } | { ok: false; error: string };

const LOG_SIZE = 200;
/** Cadeau empoisonné : petit gain sûr pour celui qui choisit, ou malus (83 en moyenne) pour l'autre. */
const GIFT = 40;
/** Prêt bancaire volontaire : plafond total, partout. Seul le prêt d'office (de quoi payer) peut le dépasser. */
export const MAX_LOAN = 1000;
const STAKES = [50, 100, 200];
/** Remise du coupon sur les factures du mois. */
const COUPON = 40;
const GARDEN = new Set(["Barbecue géant", "Four à pizza de jardin"]);

function shuffle(n: number, rng: Ctx["rng"]): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = rng(i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export function createGame(players: GamePlayer[], settings: JourDePaieSettings, ctx: Ctx): JState {
  return {
    v: 1,
    settings,
    players: shuffle(players.length, ctx.rng).map((i) => {
      const p = players[i]!;
      return { ...p, cash: settings.startingCash, loan: 0, freeLoan: 0, pos: 0, month: 1, finished: false, skip: 0, deals: [], pans: 0, boost: 0, ious: [], bills: [], coupons: 0, billCancels: 0, shields: 0, turns: 0, lastTurns: null, left: false };
    }),
    turn: 0,
    turnCount: 0,
    month: 1,
    stage: { k: "roll" },
    queue: [],
    decks: { courrier: shuffle(MAIL.length, ctx.rng), affaires: shuffle(DEALS.length, ctx.rng), malus: shuffle(MALUS.length, ctx.rng), bonus: shuffle(BONUS.length, ctx.rng) },
    pot: 0,
    dice: null,
    extraTurn: false,
    ended: null,
    log: [],
  };
}

export function toView(s: JState, viewer?: string): JView {
  const { decks, queue: _q, ...rest } = s;
  const view = structuredClone({ ...rest, deckSizes: { courrier: decks.courrier.length, affaires: decks.affaires.length, malus: decks.malus.length, bonus: decks.bonus.length } });
  // Pierre-feuille-ciseaux : on ne voit que son propre choix (et si l'autre a choisi).
  if (view.stage.k === "rps") {
    for (const id of Object.keys(view.stage.picks)) if (id !== viewer) view.stage.picks[id] = "cache" as Rps;
  }
  return view;
}

export const current = (s: { players: JPlayer[]; turn: number }) => s.players[s.turn]!;
export const player = (s: { players: JPlayer[] }, id: string | null) => (id ? s.players.find((p) => p.id === id) : undefined);

/** Une partie sauvegardée par une version précédente reçoit les champs apparus depuis. */
export function upgradeState(s: JState): JState {
  return {
    ...s,
    settings: JourDePaieSettingsSchema.parse(s.settings),
    month: s.month ?? 1,
    players: s.players.map((p) => ({ ...p, pans: p.pans ?? 0, boost: p.boost ?? 0, ious: p.ious ?? [], lastTurns: p.lastTurns ?? null })),
  };
}

/** Tout ce qui se rembourse à la banque, prêt à taux zéro compris. */
export const debt = (p: Pick<JPlayer, "loan" | "freeLoan">): number => p.loan + p.freeLoan;
/** Ce que la banque accepte encore de prêter. */
export const credit = (p: Pick<JPlayer, "loan">): number => Math.max(0, MAX_LOAN - p.loan);
/** « Ana 2, Bob 6 : perdu ». */
const versus = (a: JPlayer, da: number, b: JPlayer, db: number, end: string): string => `${a.name} ${da}, ${b.name} ${db} : ${end}`;

const titleOf = (d: OwnedDeal) => DEALS[d.card]!.titre;
const owns = (p: JPlayer, titre: string) => p.deals.filter((d) => titleOf(d) === titre).length;

/** Ce que le joueur courant peut faire maintenant de son affaire n° k (libellé du bouton), ou null. */
export function dealAction(s: Pick<JState, "stage">, p: JPlayer, k: number): string | null {
  const d = p.deals[k];
  if (!d || (s.stage.k !== "roll" && s.stage.k !== "done")) return null;
  switch (titleOf(d)) {
    case "Vélo électrique d'occasion":
      return p.turns > d.boughtTurn ? `Revendre le vélo (+${DEALS[d.card]!.prix_revente})` : null;
    case "Trottinette d'enfant (adulte)":
      return s.stage.k === "roll" && p.boost === 0 && d.usedMonth !== p.month ? "Prendre la trottinette (+2 cases)" : null;
    case "Meuble à monter soi-même":
      return d.built ? null : "Monter le meuble (passe le prochain tour)";
    default:
      return null;
  }
}

/** Une affaire gardée jusqu'au bout compte pour la moitié de son prix d'achat ou de revente, le plus bas des deux. */
export const keptValue = (card: number): number => Math.floor(Math.min(DEALS[card]!.prix_achat, DEALS[card]!.prix_revente) / 2);

/** Score : argent + valeur des affaires gardées − prêts − factures en attente. À la fin, il n'y a plus de factures. */
export function score(p: JPlayer): number {
  const bills = p.bills.reduce((a, i) => a - MAIL[i]!.effet.montant, 0);
  return p.cash + p.deals.reduce((a, d) => a + keptValue(d.card), 0) - p.loan - p.freeLoan - bills;
}

/** Prix de revente du moment, hors dés. */
export function resalePrice(p: Pick<JPlayer, "pos" | "month">, d: OwnedDeal, months: number): number {
  const c = DEALS[d.card]!;
  switch (c.titre) {
    case "Machine à pain":
      return p.pos <= 15 ? c.prix_revente : 45;
    case "Appareil à raclette 12 personnes":
      return p.month === months ? 120 : c.prix_revente;
    case "Meuble à monter soi-même":
      return d.built ? c.prix_revente : 40;
    default:
      return c.prix_revente;
  }
}

/** Prochain jour du mois où l'on peut vendre (null : plus avant le mois prochain). */
export const nextSaleDay = (pos: number): number | null => DAYS.find((x) => x.d > pos && (x.kind === "acheteur" || x.kind === "vide-grenier"))?.d ?? null;

class Engine {
  readonly ev: JEvent[] = [];
  constructor(
    readonly s: JState,
    readonly ctx: Ctx,
  ) {}

  emit(e: JEvent): void {
    this.ev.push(e);
  }

  get cur(): JPlayer {
    return current(this.s);
  }

  others(p: JPlayer): JPlayer[] {
    return this.s.players.filter((q) => q !== p && !q.left);
  }

  die(): number {
    return this.ctx.rng(6) + 1;
  }

  /** Emprunt automatique si besoin, par tranches de 100. */
  ensure(p: JPlayer, amount: number): void {
    if (p.cash >= amount) return;
    const need = Math.ceil((amount - p.cash) / 100) * 100;
    p.loan += need;
    p.cash += need;
    this.emit({ e: "loan", p: p.id, amount: need });
  }

  pay(from: JPlayer | null, to: JPlayer | null, amount: number, why: string, pot = false): void {
    if (amount <= 0) return;
    if (from) {
      this.ensure(from, amount);
      from.cash -= amount;
    }
    if (to) to.cash += amount;
    else if (pot) this.s.pot += amount;
    this.emit({ e: "pay", from: from?.id ?? null, to: to?.id ?? null, amount, why, ...(pot ? { pot } : {}) });
  }

  /** Paiements simultanés : mêmes règles que pay(), un seul événement. */
  payMany(list: { from: JPlayer | null; to: JPlayer | null; amount: number }[], why: string, pot = false): void {
    const real = list.filter((x) => x.amount > 0);
    if (!real.length) return;
    for (const { from, to, amount } of real) {
      if (from) {
        this.ensure(from, amount);
        from.cash -= amount;
      }
      if (to) to.cash += amount;
      else if (pot) this.s.pot += amount;
    }
    this.emit({ e: "pays", list: real.map((x) => ({ from: x.from?.id ?? null, to: x.to?.id ?? null, amount: x.amount })), why, ...(pot ? { pot } : {}) });
  }

  /** Chaque autre joueur paie `amount` à p. */
  collect(p: JPlayer, amount: number, why: string): void {
    this.payMany(this.others(p).map((o) => ({ from: o, to: p, amount })), why);
  }

  /** Une affaire entre dans la collection d'un joueur. */
  acquire(p: JPlayer, card: number, price: number): void {
    p.deals.push({ card, boughtTurn: p.turns });
    this.emit({ e: "deal", p: p.id, card, price, sold: false });
    if (DEALS[card]!.titre === "Lot de 200 mugs de congrès") this.payMany(this.others(p).slice(0, 3).map((o) => ({ from: o, to: p, amount: 10 })), "un mug de congrès chacun");
  }

  draw(deck: Deck): number {
    let pile = this.s.decks[deck];
    if (!pile.length) {
      const n = { courrier: MAIL.length, affaires: DEALS.length, malus: MALUS.length, bonus: BONUS.length }[deck];
      pile = this.s.decks[deck] = shuffle(n, this.ctx.rng);
    }
    const idx = pile.shift()!;
    pile.push(idx);
    return idx;
  }

  moveBy(p: JPlayer, n: number): void {
    const from = p.pos;
    const to = Math.max(0, Math.min(31, from + n));
    if (to === from) return;
    p.pos = to;
    this.emit({ e: "move", p: p.id, from, to });
  }

  /** Avance et joue la case d'arrivée ; en passant devant une case de vente, on peut vendre une affaire. */
  advance(p: JPlayer, n: number): void {
    const from = p.pos;
    this.moveBy(p, n);
    const day = nextSaleDay(from);
    const passed = day !== null && day < p.pos && (p.deals.length > 0 || p.pans > 0);
    this.s.queue.unshift(...(passed ? [{ t: "sell" as const, again: false, day }] : []), { t: "land" });
  }

  // --- File de résolution -------------------------------------------------------------

  /** Traite les tâches en attente jusqu'à ce qu'une décision soit nécessaire. */
  drain(): void {
    while (this.s.stage.k === "done" && this.s.queue.length) {
      const t = this.s.queue.shift()!;
      this.run(t);
    }
  }

  run(t: Task): void {
    const p = this.cur;
    switch (t.t) {
      case "land":
        return this.land(p);
      case "mail":
        return this.mail(p);
      case "malus":
        return this.malus(p);
      case "bonus":
        return this.bonus(p);
      case "deal":
        return this.offerDeal(p, t.discount, t.penalty, t.from);
      case "sell":
        return this.offerSell(p, t.again, t.day);
      case "joke":
        return this.joke(p);
      case "payday":
        return this.payday(p);
      case "mini":
        return this.mini(p);
    }
  }

  land(p: JPlayer): void {
    const day = DAYS[p.pos]!;
    const q = this.s.queue;
    const S = this.s.settings;
    switch (day.kind) {
      case "courrier":
        for (let k = 0; k < (day.letters ?? 1); k++) q.push({ t: "mail" });
        break;
      case "affaire":
        q.push({ t: "deal", discount: 0, penalty: 0 });
        break;
      case "acheteur":
        q.push({ t: "sell", again: false });
        break;
      case "vide-grenier":
        q.push({ t: "sell", again: true });
        break;
      case "malus":
        q.push({ t: "malus" });
        break;
      case "bonus":
        q.push({ t: "bonus" });
        break;
      case "mini":
        q.push(S.miniGames ? { t: "mini" } : { t: "bonus" });
        break;
      case "loterie": {
        if (!S.lottery) {
          q.push({ t: "mail" });
          break;
        }
        this.pay(p, null, 20, `mise, ${NAMES.lottery.toLowerCase()}`);
        const d = [this.die(), this.die()];
        const won = d[0] === d[1];
        this.emit({ e: "dice", p: p.id, d, why: "loterie", result: won ? `double ${d[0]} : gagné, 200` : `${d.join(" et ")}, pas de double : perdu` });
        if (won) this.pay(null, p, 200, "double à la loterie");
        break;
      }
      case "dimanche":
        if (!owns(p, "Canapé en cuir")) p.skip++;
        else this.emit({ e: "info", text: `${p.name} fait la sieste sur son canapé : pas de tour passé.` });
        this.pay(null, p, 30, "paix intérieure du dimanche");
        for (const o of this.others(p)) this.pay(p, o, 20 * owns(o, "Casque de réalité virtuelle"), "location du casque de réalité virtuelle");
        break;
      case "pari": {
        const others = this.others(p);
        if (!S.bets || !others.length) {
          q.push({ t: "bonus" });
          break;
        }
        this.ask(p, day.name, day.rule, [{ id: "non", label: "Ne pas jouer" }, ...STAKES.filter((s) => s <= p.cash).map((s) => ({ id: String(s), label: `Miser ${s}` }))], { c: "pari" });
        break;
      }
      case "soldes":
        q.push({ t: "deal", discount: 0.2, penalty: 10, from: day.name });
        break;
      case "fisc":
        this.pay(p, null, Math.ceil((Math.max(0, p.cash) * 0.05) / 10) * 10, `contrôle fiscal, 5 % de ${p.cash}`);
        break;
      case "apero": {
        const guests = this.s.players.filter((x) => !x.left);
        this.payMany(guests.map((o) => ({ from: o, to: null, amount: 15 })), NAMES.ballot.toLowerCase(), true);
        for (const o of guests) this.pay(null, o, 15 * (guests.length - 1) * owns(o, "Barbecue géant"), "grillades du barbecue géant");
        this.startVote(day.name, day.rule, { v: "apero" });
        break;
      }
      case "cafe": {
        // Le bonus d'abord, la blague ensuite.
        q.unshift({ t: "bonus" }, { t: "joke" });
        break;
      }
      case "empoisonne": {
        const idx = this.s.players.indexOf(p);
        const n = this.s.players.length;
        let left: JPlayer | undefined;
        for (let k = 1; k < n; k++) {
          const c = this.s.players[(idx + k) % n]!;
          if (!c.left) {
            left = c;
            break;
          }
        }
        if (!left) break;
        this.ask(left, "Cadeau empoisonné", `${left.name}, à toi de choisir : ${p.name} te donne ${GIFT}, ou pioche un mauvais ${NAMES.anEvent}.`, [
          { id: "recevoir", label: `Recevoir ${GIFT} de ${p.name}` },
          { id: "malus", label: `${p.name} pioche un mauvais ${NAMES.anEvent}` },
        ], { c: "empoisonne", target: p.id });
        break;
      }
      case "banque":
        this.ask(p, "Journée de la banque", `Emprunte (${MAX_LOAN} en tout au plus, intérêts ${S.loanRate} % par mois) ou rembourse sans pénalité.`, [
          { id: "rien", label: "Rien, merci" },
          ...[500, 1000].filter((n) => n <= credit(p)).map((n) => ({ id: `e${n}`, label: `Emprunter ${n}` })),
          ...(debt(p) > 0 && p.cash > 0 ? [{ id: "rembourser", label: `Rembourser ${Math.min(debt(p), p.cash)}` }] : []),
        ], { c: "banque" });
        break;
      case "paie":
        q.unshift({ t: "payday" });
        break;
      case "start":
        break;
    }
  }

  ask(who: JPlayer, title: string, text: string, options: Option[], ctx: ChoiceCtx): void {
    this.s.stage = { k: "choice", who: who.id, title, text, options, ctx };
  }

  startVote(title: string, text: string, ctx: VoteCtx, candidates?: string[], voters?: string[]): void {
    const alive = this.s.players.filter((x) => !x.left).map((x) => x.id);
    this.s.stage = { k: "vote", title, text, voters: voters ?? alive, candidates: candidates ?? alive, votes: {}, ctx };
  }

  mail(p: JPlayer): void {
    const i = this.draw("courrier");
    const c = MAIL[i]!;
    this.emit({ e: "card", p: p.id, deck: "courrier", title: c.titre, text: c.texte, rule: mailRule(c) });
    const m = c.effet.montant;
    switch (c.titre) {
      case "Taxe sur le barbecue":
        p.bills.push(i);
        if (p.deals.some((d) => GARDEN.has(DEALS[d.card]!.titre))) p.bills.push(i); // payée deux fois
        this.emit({ e: "bill", p: p.id, card: i });
        return;
      case "Offre exceptionnelle de matelas":
        this.ask(p, c.titre, `Payer 100 maintenant pour annuler ton prochain mauvais ${NAMES.anEvent} ?`, [
          { id: "non", label: "Non merci" },
          { id: "oui", label: "Payer 100" },
        ], { c: "matelas" });
        return;
      case "Catalogue de jardinage":
        this.s.queue.unshift({ t: "deal", discount: 0.2, penalty: 0, from: c.titre });
        return;
      case "Coupon de réduction":
        p.coupons++;
        return;
      case "Vous avez gagné (peut-être) !":
        this.pay(p, null, 80, "une poêle dorée");
        p.pans++;
        return;
      case "Pizzeria en promo": {
        this.pay(p, null, 30, c.titre);
        const others = this.others(p);
        if (others.length) this.ask(p, c.titre, "Avec qui partages-tu la pizza ? L'heureux élu te rembourse 15.", others.map((o) => ({ id: o.id, label: o.name })), { c: "pizza" });
        return;
      }
      case "Tapage nocturne": {
        const others = this.others(p);
        const share = Math.floor(70 / Math.max(1, others.length));
        this.payMany(others.map((o) => ({ from: p, to: o, amount: share })), "excuses aux voisins");
        this.pay(p, null, 70 - share * others.length, c.titre);
        return;
      }
      case "Pub pour une salle de sport":
        this.pay(p, null, 40, c.titre);
        this.moveBy(p, -1);
        return;
      case "Excès de vitesse":
        this.pay(p, null, 90, c.titre);
        p.skip++;
        return;
      case "Feu rouge ignoré":
        this.pay(p, null, 135, c.titre);
        this.moveBy(p, -2);
        return;
      case "Cagnotte pour le pot de départ":
        this.pay(p, null, 20, c.titre, true);
        return;
      case "Beau-frère en difficulté": {
        // Un joueur qui a fini ses mois n'aura plus de jour de paie pour rendre l'argent.
        const others = this.others(p).filter((o) => !o.finished);
        this.ask(p, c.titre, mailRule(c), [{ id: "refuser", label: "Refuser poliment (50)" }, ...others.map((o) => ({ id: o.id, label: `Prêter 200 à ${o.name}` }))], { c: "beaufrere" });
        return;
      }
      case "Cotisation du club de pétanque": {
        this.pay(p, null, 60, c.titre);
        for (const o of this.others(p)) {
          const d = [this.die(), this.die()];
          const won = d[0]! > d[1]!;
          this.emit({ e: "dice", p: p.id, d, why: `pétanque contre ${o.name}`, result: versus(p, d[0]!, o, d[1]!, won ? "gagné, 10" : "perdu") });
          if (won) this.pay(null, p, 10, `victoire à la pétanque contre ${o.name}`);
        }
        return;
      }
      case "Mariage d'un ami":
        this.pay(p, null, 150, c.titre);
        this.advance(p, 4);
        return;
      case "Déménagement d'un pote":
        p.skip++;
        this.pay(null, p, 30, "pizza du déménagement");
        return;
      case "Grève des trains":
        this.pay(p, null, 20, c.titre);
        this.moveBy(p, -3);
        return;
      case "Covoiturage réussi":
        this.pay(p, null, 10, c.titre);
        this.advance(p, 5);
        return;
      case "Week-end chez belle-maman":
        this.pay(p, null, 60, c.titre);
        p.skip++;
        this.pay(null, p, 10, "part de tarte");
        return;
    }
    if (c.type === "facture") {
      p.bills.push(i);
      this.emit({ e: "bill", p: p.id, card: i });
    } else if (m > 0) this.pay(null, p, m, c.titre);
    else if (m < 0) this.pay(p, null, -m, c.titre);
  }

  luck(p: JPlayer, deck: "malus" | "bonus"): void {
    const i = this.draw(deck);
    const c = (deck === "malus" ? MALUS : BONUS)[i]!;
    this.emit({ e: "card", p: p.id, deck, title: c.titre, text: c.texte, rule: luckRule(c.effet) });
    if (deck === "malus" && p.shields > 0) {
      p.shields--;
      this.emit({ e: "info", text: `Le matelas de ${p.name} amortit le coup.` });
      return;
    }
    this.applyLuck(p, c.effet, c.titre);
  }

  /** Pause café, après le bonus. */
  joke(p: JPlayer): void {
    const d = this.die();
    const flat = d <= 2;
    this.emit({ e: "dice", p: p.id, d: [d], why: "blague de la pause café", result: `${d}, ${flat ? "elle tombe à plat : 2 cases en arrière" : "tout le monde rit"}` });
    if (flat) this.moveBy(p, -2);
  }

  malus(p: JPlayer): void {
    this.luck(p, "malus");
  }

  bonus(p: JPlayer): void {
    this.luck(p, "bonus");
  }

  applyLuck(p: JPlayer, f: LuckEffect, why: string): void {
    if (f.montant && f.montant > 0) this.pay(null, p, f.montant, why);
    if (f.montant && f.montant < 0) this.pay(p, null, -f.montant, why);
    if (f.passer_tour) p.skip += f.passer_tour;
    if (f.donner_aux_autres) this.payMany(this.others(p).map((o) => ({ from: p, to: o, amount: f.donner_aux_autres! })), why);
    if (f.prendre_aux_autres) this.collect(p, f.prendre_aux_autres, why);
    if (f.annuler_facture) {
      if (p.bills.length) {
        const worst = [...p.bills].sort((a, b) => MAIL[a]!.effet.montant - MAIL[b]!.effet.montant)[0]!;
        p.bills.splice(p.bills.indexOf(worst), 1);
        this.emit({ e: "info", text: `${p.name} n'aura pas à payer « ${MAIL[worst]!.titre} ».` });
      } else p.billCancels++;
    }
    if (f.pret_banque) {
      p.freeLoan += f.pret_banque;
      p.cash += f.pret_banque;
      this.emit({ e: "loan", p: p.id, amount: f.pret_banque, free: true });
    }
    if (f.rejouer) this.s.extraTurn = true;
    if (f.reculer) this.moveBy(p, -f.reculer);
    if (f.avancer) this.advance(p, f.avancer);
  }

  offerDeal(p: JPlayer, discount: number, penalty: number, from?: string): void {
    const i = this.draw("affaires");
    const c = DEALS[i]!;
    const price = Math.round(c.prix_achat * (1 - discount));
    this.emit({ e: "card", p: p.id, deck: "affaires", title: c.titre, text: c.texte, rule: c.notes });
    this.ask(p, from ? `${from} : ${c.titre}` : c.titre, `Achat ${price}${price < c.prix_achat ? ` au lieu de ${c.prix_achat}` : ""}, revente annoncée ${c.prix_revente}. ${c.notes ?? ""}`, [
      { id: "acheter", label: `Acheter (${price})` },
      { id: "refuser", label: penalty ? `Refuser (${penalty} de regrets)` : "Refuser" },
    ], { c: "buy", card: i, price, refusePenalty: penalty });
  }

  offerSell(p: JPlayer, again: boolean, day?: number): void {
    if (!p.deals.length && !p.pans) {
      if (again) this.emit({ e: "info", text: `${p.name} n'a aucune ${NAMES.aDeal} à vendre.` });
      else if (day === undefined) this.offerDeal(p, 0.1, 0, DAYS[p.pos]!.name);
      return;
    }
    const where = DAYS[day ?? p.pos]!.name;
    const text = day ? `Tu passes devant le ${day} sans t'arrêter : tu peux vendre une ${NAMES.aDeal} au passage.` : again ? `Vends tout ce que tu veux, une ${NAMES.aDeal} après l'autre.` : `Vends une de tes ${NAMES.deals} (certaines se jouent au dé).`;
    this.ask(p, day ? `En passant : ${where}` : where, text, [
      { id: "rien", label: "Ne rien vendre" },
      ...p.deals.map((d, k) => ({ id: String(k), label: `${DEALS[d.card]!.titre} (revente ${resalePrice({ ...p, pos: day ?? p.pos }, d, this.s.settings.months)})` })),
      ...(p.pans ? [{ id: "poele", label: "La poêle dorée (revente 20)" }] : []),
    ], { c: "sell", again, ...(day ? { day } : {}) });
  }

  /** Vente à la banque, avec les règles particulières du pack (dés à la place des actions en vrai). */
  sellDeal(p: JPlayer, k: number, day = p.pos): void {
    const d = p.deals[k]!;
    const c = DEALS[d.card]!;
    let price = resalePrice({ ...p, pos: day }, d, this.s.settings.months);
    /** Un dé : à partir de `from`, la vente rapporte `good`, sinon `bad`. */
    const roll = (why: string, from: number, good: [price: number, text: string], bad: [price: number, text: string]): number => {
      const v = this.die();
      const [won, text] = v >= from ? good : bad;
      this.emit({ e: "dice", p: p.id, d: [v], why, result: `${v}, ${text} : vendu ${won}` });
      return won;
    };
    switch (c.titre) {
      case "Montre « de marque »":
        price = roll("contrefaçon ?", 4, [200, "une vraie"], [price, "une contrefaçon"]);
        break;
      case "Collection de timbres":
        price = roll("expertise des timbres", 6, [300, "la rareté y est"], [price, "pas de rareté"]);
        break;
      case "Aquarium avec poissons":
        price = roll("Kevin a-t-il grandi ?", 4, [160, "Kevin a grandi"], [price, "Kevin n'a pas grandi"]);
        break;
      case "Vieux vinyles de disco":
        price = roll("refrain en chœur", 5, [price + 50, "tout le monde chante"], [price, "personne ne chante"]);
        break;
      case "Guitare de collection":
        price = roll("petit air de guitare", 5, [price + 30, "l'air a plu"], [price, "l'air n'a pas pris"]);
        break;
      case "Costume de mascotte":
        price = roll("défilé en mascotte", 6, [price * 2, "défilé triomphal"], [price, "défilé discret"]);
        break;
    }
    p.deals.splice(k, 1);
    p.cash += price;
    this.emit({ e: "deal", p: p.id, card: d.card, price, sold: true });
  }

  /** Se servir d'une affaire pendant son tour (voir dealAction). */
  useDeal(p: JPlayer, k: number): void {
    const d = p.deals[k]!;
    switch (titleOf(d)) {
      case "Vélo électrique d'occasion":
        this.sellDeal(p, k);
        break;
      case "Trottinette d'enfant (adulte)":
        d.usedMonth = p.month;
        p.boost = 2;
        this.emit({ e: "info", text: `${p.name} sort la trottinette : 2 cases de plus au prochain dé.` });
        break;
      case "Meuble à monter soi-même":
        d.built = true;
        p.skip++;
        this.emit({ e: "info", text: `${p.name} monte le meuble. Il manque une vis, mais ça tient.` });
        break;
    }
  }

  /** Le beau-frère rembourse… s'il s'en souvient. */
  settleIous(p: JPlayer): void {
    for (const iou of p.ious) {
      const lender = player(this.s, iou.to);
      if (!lender || lender.left) continue;
      const d = this.die();
      this.emit({ e: "dice", p: p.id, d: [d], why: `se souvient-on du prêt de ${lender.name} ?`, result: `${d}, ${d > 2 ? `remboursé ${iou.amount}` : "oublié"}` });
      if (d > 2) this.pay(p, lender, iou.amount, "remboursement du beau-frère");
      else this.emit({ e: "info", text: `${p.name} a complètement oublié l'argent de ${lender.name}.` });
    }
    p.ious = [];
  }

  payday(p: JPlayer): void {
    const S = this.s.settings;
    let bills = p.bills.reduce((a, i) => a - MAIL[i]!.effet.montant, 0);
    while (p.billCancels > 0 && p.bills.length) {
      p.billCancels--;
      bills += MAIL[p.bills.pop()!]!.effet.montant;
    }
    bills = Math.max(0, bills - p.coupons * COUPON);
    p.coupons = 0;
    p.bills = [];
    const interest = Math.ceil((p.loan * S.loanRate) / 100 / 10) * 10;
    p.cash += S.payday;
    this.emit({ e: "payday", p: p.id, salary: S.payday, bills, interest, month: p.month });
    if (bills) this.pay(p, null, bills, "factures du mois");
    if (interest) this.pay(p, null, interest, "intérêts du prêt");
    this.settleIous(p);
    this.collect(p, 20 * owns(p, "Four à pizza de jardin"), "une pizza chacun");
    if (p.month < S.months) {
      p.month++;
      this.emit({ e: "move", p: p.id, from: p.pos, to: 0 });
      p.pos = 0;
    } else {
      p.finished = true;
      // Son mois est clos : plus aucune carte ni aucune case ne le concerne.
      this.s.queue = [];
      this.emit({ e: "info", text: `${p.name} a fini ${S.months > 1 ? `ses ${S.months} mois` : "son mois"}.` });
      this.lastCall(p);
    }
  }

  /** Le premier arrivé ferme la marche : personne ne joue seul pendant dix tours. */
  lastCall(p: JPlayer): void {
    const turns = this.s.settings.lastTurns;
    const late = this.others(p).filter((o) => !o.finished && o.lastTurns === null);
    if (!turns || !late.length) return;
    for (const o of late) o.lastTurns = turns;
    this.emit({ e: "lastcall", p: p.id, turns });
  }

  /** Plus de tours : ses paies restantes tombent d'un coup, factures et intérêts compris. */
  rushHome(p: JPlayer): void {
    this.emit({ e: "info", text: `${p.name} n'a plus de tours : la fin du mois tombe.` });
    while (!p.finished) {
      if (p.pos < DAYS.length - 1) this.moveBy(p, DAYS.length - 1 - p.pos);
      this.payday(p);
    }
  }

  mini(p: JPlayer): void {
    const g = this.ctx.rng(MINI_GAMES.length);
    const game = MINI_GAMES[g]!;
    this.emit({ e: "card", p: p.id, deck: "bonus", title: `Mini-jeu : ${game.nom}`, text: game.regle });
    const others = this.others(p);
    if (!others.length) return;
    switch (g) {
      case 0:
      case 2:
      case 4:
        this.ask(p, game.nom, game.regle, others.map((o) => ({ id: o.id, label: o.name })), { c: "duel", game: g });
        return;
      case 1:
        this.startVote(game.nom, game.regle, { v: "mauvaisefoi" });
        return;
      case 3: {
        const all = this.s.players.filter((x) => !x.left);
        let best: JPlayer[] = [];
        let top = 0;
        for (const o of all) {
          const d = this.die();
          this.emit({ e: "dice", p: o.id, d: [d], why: "dictée du banquier", result: `${o.name} fait ${d}` });
          if (d > top) {
            top = d;
            best = [o];
          } else if (d === top) best.push(o);
        }
        this.pay(null, best[this.ctx.rng(best.length)]!, 30, "dictée du banquier");
        return;
      }
      case 5: {
        const all = this.s.players.filter((x) => !x.left);
        this.payMany(all.map((o) => ({ from: o, to: null, amount: 10 })), "tombola du frigo");
        const w = all[this.ctx.rng(all.length)]!;
        this.pay(null, w, 10 * all.length, "ticket gagnant de la tombola");
        return;
      }
    }
  }

  resolveChoice(who: JPlayer, st: Extract<Stage, { k: "choice" }>, option: string): string | null {
    if (!st.options.some((o) => o.id === option)) return "Option inconnue.";
    const p = this.cur;
    const cx = st.ctx;
    this.s.stage = { k: "done" };
    switch (cx.c) {
      case "buy":
        if (option === "acheter") {
          this.pay(p, null, cx.price, `achat : ${DEALS[cx.card]!.titre}`);
          this.acquire(p, cx.card, cx.price);
        } else if (cx.refusePenalty) this.pay(p, null, cx.refusePenalty, "regrets des soldes");
        break;
      case "sell":
        if (option === "rien") break;
        if (option === "poele") {
          p.pans--;
          this.pay(null, p, 20, "vente de la poêle dorée");
        } else this.sellDeal(p, Number(option), cx.day);
        if (cx.again && (p.deals.length || p.pans)) this.offerSell(p, true);
        break;
      case "pizza":
        this.pay(player(this.s, option)!, p, 15, "sa part de pizza");
        break;
      case "pari": {
        if (option === "non") break;
        if (cx.stake === undefined) {
          const stake = Number(option);
          this.ask(p, st.title, `${stake} en jeu. Contre qui ? Un dé chacun : plus haut, tu touches ${stake * 2} ; égalité, ta mise te revient.`, this.others(p).map((o) => ({ id: o.id, label: o.name })), { c: "pari", stake });
          break;
        }
        const rival = player(this.s, option)!;
        const d = [this.die(), this.die()];
        const [mine, his] = d as [number, number];
        this.pay(p, null, cx.stake, `${NAMES.dice.toLowerCase()} contre ${rival.name}`);
        this.emit({ e: "dice", p: p.id, d, why: `${NAMES.dice.toLowerCase()} contre ${rival.name}`, result: versus(p, mine, rival, his, mine > his ? `gagné, ${cx.stake * 2}` : mine === his ? "égalité, mise rendue" : "perdu") });
        if (mine >= his) this.pay(null, p, mine > his ? cx.stake * 2 : cx.stake, mine > his ? `${NAMES.dice.toLowerCase()} gagnée` : "mise rendue");
        break;
      }
      case "beaufrere":
        if (option === "refuser") this.pay(p, null, 50, "refus poli au beau-frère");
        else {
          const o = player(this.s, option)!;
          this.pay(p, o, 200, "prêt au beau-frère");
          o.ious.push({ to: p.id, amount: 240 });
        }
        break;
      case "matelas":
        if (option === "oui") {
          this.pay(p, null, 100, "matelas exceptionnel");
          p.shields++;
        }
        break;
      case "empoisonne": {
        const target = player(this.s, cx.target)!;
        if (option === "recevoir") this.pay(target, who, GIFT, "cadeau empoisonné");
        else this.luck(target, "malus");
        break;
      }
      case "banque":
        if (option === "e500" || option === "e1000") this.borrow(p, option === "e500" ? 500 : 1000);
        if (option === "rembourser") this.repay(p, Math.min(debt(p), Math.max(0, p.cash)));
        break;
      case "duel": {
        const o = player(this.s, option)!;
        if (cx.game === 2) {
          this.s.stage = { k: "rps", a: p.id, b: o.id, picks: {}, round: 1 };
          return null;
        }
        if (cx.game === 4) {
          const jury = this.s.players.filter((x) => !x.left && x !== p && x !== o).map((x) => x.id);
          if (jury.length) {
            this.startVote("Le tribunal des voisins", `${p.name} accuse ${o.name} de tapage. Jurés, votez pour le camp qui a raison : le perdant paie 40.`, { v: "tribunal", a: p.id, b: o.id }, [p.id, o.id], jury);
            return null;
          }
        }
        // Duel de dés (marchandage express, ou tribunal sans jurés).
        let a = 0;
        let b = 0;
        while (a === b) {
          a = this.die();
          b = this.die();
        }
        const [w, l] = a > b ? [p, o] : [o, p];
        this.emit({ e: "dice", p: p.id, d: [a, b], why: `duel contre ${o.name}`, result: versus(p, a, o, b, `${w.name} l'emporte`) });
        if (cx.game === 0) {
          const i = this.draw("affaires");
          this.acquire(w, i, 0);
        } else this.pay(l, w, 40, "verdict du tribunal");
        break;
      }
    }
    return null;
  }

  finishVote(st: Extract<Stage, { k: "vote" }>): void {
    const tally: Record<string, number> = {};
    for (const c of st.candidates) tally[c] = 0;
    for (const v of Object.values(st.votes)) tally[v] = (tally[v] ?? 0) + 1;
    const max = Math.max(...Object.values(tally));
    const top = Object.keys(tally).filter((k) => tally[k] === max);
    const winner = top[this.ctx.rng(top.length)]!;
    this.emit({ e: "vote", title: st.title, winner, tally });
    this.s.stage = { k: "done" };
    const w = player(this.s, winner)!;
    if (st.ctx.v === "apero") {
      const pot = this.s.pot;
      this.s.pot = 0;
      w.cash += pot;
      this.emit({ e: "pay", from: null, to: w.id, amount: pot, why: NAMES.ballot.toLowerCase(), pot: true });
    } else if (st.ctx.v === "mauvaisefoi") {
      this.collect(w, 20, "concours de mauvaise foi");
    } else {
      const loser = player(this.s, winner === st.ctx.a ? st.ctx.b : st.ctx.a)!;
      this.pay(loser, w, 40, "verdict du tribunal");
    }
  }

  finishRps(st: Extract<Stage, { k: "rps" }>): void {
    const pa = st.picks[st.a]!;
    const pb = st.picks[st.b]!;
    const beats: Record<Rps, Rps> = { pierre: "ciseaux", feuille: "pierre", ciseaux: "feuille" };
    let winner = pa === pb ? null : beats[pa] === pb ? st.a : st.b;
    this.emit({ e: "rps", a: st.a, b: st.b, pa, pb, winner });
    if (!winner && st.round >= 3) {
      // Trois égalités d'affilée : un dé départage (sinon deux têtus bloqueraient la partie).
      let da = 0;
      let db = 0;
      while (da === db) {
        da = this.die();
        db = this.die();
      }
      winner = da > db ? st.a : st.b;
      const [a, b] = [player(this.s, st.a)!, player(this.s, st.b)!];
      this.emit({ e: "dice", p: st.a, d: [da, db], why: "départage après trois égalités", result: versus(a, da, b, db, `${player(this.s, winner)!.name} l'emporte`) });
    }
    if (!winner) {
      this.s.stage = { k: "rps", a: st.a, b: st.b, picks: {}, round: st.round + 1 };
      return;
    }
    this.s.stage = { k: "done" };
    const loser = winner === st.a ? st.b : st.a;
    this.pay(player(this.s, loser)!, player(this.s, winner)!, 25, "pierre-feuille-facture");
  }

  borrow(p: JPlayer, amount: number): void {
    p.loan += amount;
    p.cash += amount;
    this.emit({ e: "loan", p: p.id, amount });
  }

  repay(p: JPlayer, amount: number): void {
    if (amount <= 0) return;
    // Le prêt qui coûte des intérêts d'abord, puis celui à taux zéro.
    const paid = Math.min(p.loan, amount);
    p.loan -= paid;
    p.freeLoan -= amount - paid;
    p.cash -= amount;
    this.emit({ e: "repay", p: p.id, amount });
  }

  roll(): void {
    const p = this.cur;
    const d = this.die();
    this.s.dice = [d];
    this.emit({ e: "dice", p: p.id, d: [d], why: "déplacement" });
    this.s.stage = { k: "done" };
    const steps = d + p.boost;
    p.boost = 0;
    this.advance(p, steps);
    this.drain();
  }

  /** Un joueur s'en va : la décision en cours continue sans lui, ou s'annule si elle le visait. */
  dropFromStage(pid: string): void {
    const st = this.s.stage;
    if (st.k === "vote") {
      st.voters = st.voters.filter((v) => v !== pid);
      st.candidates = st.candidates.filter((c) => c !== pid);
      delete st.votes[pid];
      for (const [v, c] of Object.entries(st.votes)) if (c === pid) delete st.votes[v];
      if (st.ctx.v === "tribunal" ? st.candidates.length < 2 || !st.voters.length : !st.candidates.length) this.s.stage = { k: "done" };
      else if (st.voters.every((v) => st.votes[v])) this.finishVote(st);
    } else if (st.k === "rps") {
      if (st.a === pid || st.b === pid) this.s.stage = { k: "done" };
    } else if (st.k === "choice") {
      st.options = st.options.filter((o) => o.id !== pid);
      if (st.who === pid || !st.options.length) this.s.stage = { k: "done" };
    }
  }

  /** Passe au joueur suivant (tours passés, joueurs finis), ou termine la partie. */
  nextTurn(): void {
    const s = this.s;
    s.dice = null;
    if (s.extraTurn && !this.cur.finished) {
      s.extraTurn = false;
      s.stage = { k: "roll" };
      this.startTurn();
      return;
    }
    s.extraTurn = false;
    if (this.cur.lastTurns !== null && !this.cur.finished && !this.cur.left && --this.cur.lastTurns <= 0) this.rushHome(this.cur);
    this.closeMonth();
    const n = s.players.length;
    for (let guard = 0; guard < n * 12; guard++) {
      if (s.players.every((p) => p.finished || p.left)) return this.endGame();
      s.turn = (s.turn + 1) % n;
      const p = this.cur;
      if (p.finished || p.left) continue;
      if (p.skip > 0) {
        p.skip--;
        this.emit({ e: "skip", p: p.id });
        continue;
      }
      s.stage = { k: "roll" };
      this.startTurn();
      return;
    }
    // Tout le monde passe son tour : on rejoue le tour suivant directement.
    s.stage = { k: "roll" };
    this.startTurn();
  }

  /**
   * Chacun avance à son rythme ; quand le dernier a touché sa paie, le mois est clos pour tout le
   * monde et le plus endetté joue en premier (personne n'attend, il gagne juste la main).
   */
  closeMonth(): void {
    const s = this.s;
    const active = s.players.filter((p) => !p.left && !p.finished);
    if (!active.length) return;
    const month = Math.min(...active.map((p) => p.month));
    if (month <= s.month) return;
    s.month = month;
    const first = active.filter((p) => debt(p) > 0 && p.skip === 0).sort((a, b) => debt(b) - debt(a) || a.cash - b.cash)[0];
    if (first) s.turn = (s.players.indexOf(first) - 1 + s.players.length) % s.players.length;
    this.emit({ e: "month", month, first: first?.id ?? null });
  }

  startTurn(): void {
    const p = this.cur;
    p.turns++;
    this.s.turnCount++;
    this.emit({ e: "turn", p: p.id });
    this.pay(null, p, 5 * owns(p, "Poule pondeuse"), "œufs de la poule pondeuse");
    this.collect(p, 5 * owns(p, "Table de ping-pong"), "une partie de ping-pong");
  }

  endGame(): void {
    const s = this.s;
    const scores: Record<string, number> = {};
    for (const p of s.players) scores[p.id] = p.left ? -Infinity : score(p);
    const ranking = [...s.players].sort((a, b) => scores[b.id]! - scores[a.id]!).map((p) => p.id);
    for (const p of s.players) if (p.left) scores[p.id] = score(p);
    s.ended = { winner: ranking[0]!, ranking, scores };
    s.stage = { k: "ended" };
    this.emit({ e: "end", winner: ranking[0]! });
  }
}

export function applyMove(state: JState, pid: string, move: JourDePaieMove, ctx: Ctx): MoveResult {
  if (state.ended) return { ok: false, error: "La partie est terminée." };
  const s = structuredClone(state);
  const g = new Engine(s, ctx);
  const p = player(s, pid);
  if (!p || p.left) return { ok: false, error: "Tu ne joues pas dans cette partie." };
  const err = (e: string): MoveResult => ({ ok: false, error: e });
  const mine = current(s).id === pid;
  const st = s.stage;
  switch (move.k) {
    case "roll":
      if (!mine) return err("Ce n'est pas ton tour.");
      if (st.k !== "roll") return err("Tu as déjà lancé le dé.");
      g.roll();
      break;
    case "end":
      if (!mine) return err("Ce n'est pas ton tour.");
      if (st.k !== "done") return err(st.k === "roll" ? "Lance d'abord le dé." : "Une décision est en attente.");
      g.nextTurn();
      break;
    case "choose": {
      if (st.k !== "choice") return err("Aucun choix en attente.");
      if (st.who !== pid) return err("Ce choix revient à un autre joueur.");
      const e = g.resolveChoice(p, st, move.option);
      if (e) return err(e);
      g.drain();
      break;
    }
    case "vote": {
      if (st.k !== "vote") return err("Aucun vote en cours.");
      if (!st.voters.includes(pid)) return err("Tu ne votes pas cette fois.");
      if (st.votes[pid]) return err("Tu as déjà voté.");
      if (!st.candidates.includes(move.for)) return err("Candidat inconnu.");
      if (move.for === pid && st.candidates.length > 1) return err("Pas le droit de voter pour soi.");
      st.votes[pid] = move.for;
      if (st.voters.every((v) => st.votes[v])) {
        g.finishVote(st);
        g.drain();
      }
      break;
    }
    case "rps": {
      if (st.k !== "rps") return err("Pas de pierre-feuille-ciseaux en cours.");
      if (pid !== st.a && pid !== st.b) return err("Ce duel ne te concerne pas.");
      if (st.picks[pid]) return err("Tu as déjà choisi.");
      st.picks[pid] = move.pick;
      if (st.picks[st.a] && st.picks[st.b]) {
        g.finishRps(st);
        g.drain();
      }
      break;
    }
    case "use":
      if (!mine) return err("Ce n'est pas ton tour.");
      if (!dealAction(s, p, move.deal)) return err(`Rien à faire de cette ${NAMES.aDeal} maintenant.`);
      g.useDeal(p, move.deal);
      break;
    case "borrow":
      if (!mine || (st.k !== "roll" && st.k !== "done")) return err("Emprunte pendant ton tour.");
      if (move.amount > credit(p)) return err(credit(p) ? `La banque ne te prête plus que ${credit(p)} (${MAX_LOAN} en tout).` : `Tu as déjà emprunté le maximum (${MAX_LOAN}).`);
      g.borrow(p, move.amount);
      break;
    case "repay": {
      if (!mine || (st.k !== "roll" && st.k !== "done")) return err("Rembourse pendant ton tour.");
      const amount = Math.min(move.amount, debt(p));
      if (amount <= 0) return err("Aucun prêt à rembourser.");
      if (p.cash < amount) return err("Pas assez d'argent.");
      g.repay(p, amount);
      break;
    }
  }
  s.log = [...s.log, ...g.ev].slice(-LOG_SIZE);
  return { ok: true, state: s, events: g.ev };
}

/** Joueurs dont la partie attend une décision. */
export function waitingFor(s: JState): string[] {
  const st = s.stage;
  if (s.ended) return [];
  if (st.k === "choice") return [st.who];
  if (st.k === "vote") return st.voters.filter((v) => !st.votes[v]);
  if (st.k === "rps") return [st.a, st.b].filter((v) => !st.picks[v]);
  return [current(s).id];
}

/** Coup prudent pour un absent : lancer, refuser les achats, ne rien vendre, voter, finir. */
export function autoMove(s: JState, pid: string, ctx: Ctx): JourDePaieMove | null {
  const st = s.stage;
  if (s.ended) return null;
  if (st.k === "choice" && st.who === pid) {
    const safe = ["refuser", "rien", "non", "recevoir"].find((id) => st.options.some((o) => o.id === id));
    return { k: "choose", option: safe ?? st.options[0]!.id };
  }
  if (st.k === "vote" && st.voters.includes(pid) && !st.votes[pid]) {
    const c = st.candidates.filter((x) => x !== pid);
    return { k: "vote", for: c[ctx.rng(c.length)] ?? st.candidates[0]! };
  }
  if (st.k === "rps" && (st.a === pid || st.b === pid) && !st.picks[pid]) return { k: "rps", pick: (["pierre", "feuille", "ciseaux"] as const)[ctx.rng(3)]! };
  if (current(s).id !== pid) return null;
  if (st.k === "roll") return { k: "roll" };
  if (st.k === "done") return { k: "end" };
  return null;
}

export function autoPlay(s: JState, pid: string, ctx: Ctx): { state: JState; events: JEvent[] } | null {
  const m = autoMove(s, pid, ctx);
  if (!m) return null;
  const r = applyMove(s, pid, m, ctx);
  if (!r.ok) return null;
  return announceAuto(s, r, pid, LOG_SIZE) as { state: JState; events: JEvent[] };
}

/** Un joueur quitte la partie (option abandon) : il est retiré du jeu et classé dernier. */
export function forfeit(state: JState, pid: string, ctx: Ctx): { state: JState; events: JEvent[] } | null {
  const p = player(state, pid);
  if (state.ended || !p || p.left) return null;
  const s = structuredClone(state);
  const g = new Engine(s, ctx);
  const q = player(s, pid)!;
  q.left = true;
  g.emit({ e: "info", text: `${q.name} quitte la partie.` });
  if (s.players.filter((x) => !x.left).length <= 1) g.endGame();
  else {
    const mine = current(s).id === pid;
    g.dropFromStage(pid);
    if (mine) {
      s.queue = [];
      s.extraTurn = false;
      g.nextTurn();
    } else if (s.players.every((x) => x.finished || x.left)) g.endGame();
    else g.drain();
  }
  s.log = [...s.log, ...g.ev].slice(-LOG_SIZE);
  return { state: s, events: g.ev };
}
