import { NAMES, money } from "./names.js";
import { announceAuto, type AutoEvent } from "../auto.js";
import type { GameCtx, GamePlayer } from "../types.js";
import { BALLOT, BIRTHDAY, CONTEST, DAYS, DIY, LOTTERY_BANK, LOTTERY_STAKE, OUTING, SHOPPING } from "./board.js";
import { DEALS, MAIL, NEWS, mailRule, newsRule, type MailType } from "./cards.js";
import type { JourDePaieMove } from "./moves.js";
import { JourDePaieSettingsSchema, type JourDePaieSettings } from "./settings.js";

/*
 * Moteur de Jour de paie. Fonctions pures : (état, coup, ctx) → nouvel état + événements.
 * Le hasard (dé, pioches) vient de ctx.rng côté serveur.
 *
 * Les règles sont celles de la grande boîte en euros, et rien d'autre : regles-officielles.test.ts les vérifie une par une. Le tour
 * passe tout seul au suivant dès que la case est jouée.
 */

export type Deck = "courrier" | "affaires" | "nouvelles";
/** Ce qui se paie le 31 : d'abord les intérêts des prêts, puis, une fois qu'on a remboursé ce qu'on voulait, les factures. */
export type Due = "interest" | "bills";
/** Ce qu'un joueur endetté peut mettre aux enchères : une acquisition ou une assurance. */
export type SaleItem = "deal" | "cover";

/** Un prêt, uniforme. */
export const LOAN = 1500;
/** Cartes de prêt de la banque. */
export const LOAN_CARDS = 16;
/** Frais de chaque retrait du livret. */
export const WITHDRAW_FEE = 150;
/** Dernier jour où l'on peut verser sur son livret ; ce jour-là, sans intérêts pour le mois. */
export const LAST_SAVING_DAY = 23;
/** « Besoin d'argent ? » : la mise reste en dessous. */
export const MAX_STAKE = 300;
export const STAKE_WIN = 10;
export const AUCTION_STEP = 100;
const AUCTION_MS = 20_000;
const AUCTION_EXTEND_MS = 8_000;
/** Loterie : le temps de choisir un chiffre. Qui n'a rien dit ne joue pas. */
const LOTTERY_MS = 20_000;

/** Intérêts du mois, d'après le barème du livret : 50 € dès 100 €, puis 50 € de plus par tranche de 500 €. */
export const savingsInterest = (savings: number): number => (savings < 100 ? 0 : 50 * (1 + Math.floor(savings / 500)));

export interface JPlayer {
  id: string;
  name: string;
  color: number;
  cash: number;
  /** Livret d'épargne. */
  savings: number;
  /** Part du livret versée le 23 : pas d'intérêts ce mois-ci. */
  lateSavings: number;
  /** Un élément par carte de prêt : le mois où il a été pris. */
  loans: number[];
  pos: number;
  month: number;
  finished: boolean;
  /** Acquisitions en main (index de carte). */
  deals: number[];
  /** Courrier en main (index de carte) : factures, assurances, « Besoin d'argent ? », cartes postales. */
  mail: number[];
  /** Assurances prises ce mois-ci, prime encore à payer. */
  premiums: number[];
  /** Ce que la banque n'a pas pu lui prêter, à payer avec ses factures. */
  arrears: number;
  /** Il a quitté la partie. */
  left: boolean;
  /** Ordre de sortie, pour le classement. */
  leftAt: number | null;
}

export interface Option {
  id: string;
  label: string;
}

export type ChoiceCtx =
  | { c: "buy"; card: number; price: number }
  | { c: "sell" }
  | { c: "cover"; card: number };

export type Stage =
  | { k: "roll" }
  /** Le moteur travaille : jamais envoyé aux joueurs. */
  | { k: "done" }
  | { k: "choice"; who: string; title: string; text: string; options: Option[]; ctx: ChoiceCtx }
  /** Le 31, il manque de quoi payer. */
  | { k: "need"; who: string; due: Due; amount: number }
  /** Le 31, paye et intérêts passés : prêts à rendre et cartes à vendre, si l'on veut, puis les factures. */
  | { k: "payday"; who: string }
  | { k: "auction"; seller: string; item: SaleItem; card: number; bid: number; bidder: string | null; active: string[]; deadline: number; back: "payday" | Due }
  /** Loterie : chacun mise sur un chiffre libre, ou passe, tous en même temps. */
  | { k: "lottery"; p: string; picks: Record<string, number>; waiting: string[]; deadline: number }
  | { k: "ended" };

type Task = { p: string; t: "land" | "mail" | "news" | "deal" | "sell" | "payday" | "again" };

export type JEvent =
  | { e: "turn"; p: string }
  | { e: "dice"; p: string; d: number }
  /** Après une vente, toute la table lance le dé, et relance entre premiers ex æquo : le plus haut touche la commission. */
  | { e: "commission"; rounds: { p: string; d: number }[][]; winner: string; prize: number }
  | { e: "pick"; p: string; n: number }
  /** `bets` : le chiffre de chacun ; `rolls` : les lancers, jusqu'à ce qu'un chiffre joué sorte. */
  | { e: "lottery"; bets: Record<string, number>; rolls: { p: string; d: number }[]; winner: string; prize: number }
  /** Un 6 rafle la cagnotte. */
  | { e: "jackpot"; p: string; amount: number }
  | { e: "move"; p: string; from: number; to: number }
  /** Changement d'heure : tout le monde recule ensemble. `again` : arrivés sur Départ, ou déjà dessus, ils touchent une paye. */
  | { e: "clock"; p: string; moves: { p: string; from: number; to: number }[]; again: string[] }
  | { e: "pay"; from: string | null; to: string | null; amount: number; why: string; pot?: boolean }
  /** Paiements simultanés (chacun paie, ou chacun reçoit) : une seule animation. */
  | { e: "pays"; list: { from: string | null; to: string | null; amount: number }[]; why: string; pot?: boolean }
  /** Tout le monde a tourné la page du mois. */
  | { e: "month"; month: number }
  | { e: "card"; p: string; deck: Deck; title: string; text: string; rule?: string }
  | { e: "deal"; p: string; card: number; price: number; sold: boolean }
  | { e: "loan"; p: string; amount: number; auto?: boolean }
  | { e: "repay"; p: string; amount: number }
  | { e: "save"; p: string; amount: number }
  | { e: "withdraw"; p: string; amount: number; fee: number; auto?: boolean }
  | { e: "gamble"; p: string; d: number; stake: number; won: boolean }
  | { e: "bill"; p: string; card: number }
  /** L'assurance annule cette facture. */
  | { e: "covered"; p: string; card: number }
  | { e: "cover"; p: string; card: number }
  | { e: "payday"; p: string; salary: number; earned: number; bills: number; interest: number; month: number }
  | { e: "need"; p: string; due: Due; missing: number }
  | { e: "auction"; p: string; item: SaleItem; card: number }
  | { e: "bid"; p: string; amount: number }
  /** p null : personne n'en a voulu, la banque paie. */
  | { e: "sold"; seller: string; p: string | null; item: SaleItem; card: number; amount: number }
  | { e: "done"; p: string }
  | AutoEvent
  | { e: "info"; text: string }
  | { e: "end"; winner: string };

export interface JState {
  v: 3;
  settings: JourDePaieSettings;
  players: JPlayer[];
  turn: number;
  turnCount: number;
  /** Mois atteint par tous les joueurs encore en jeu. */
  month: number;
  stage: Stage;
  queue: Task[];
  /** Pioches, la première carte au-dessus ; les cartes en main n'y sont pas. */
  decks: Record<Deck, number[]>;
  /** Talons : les cartes utilisées, remélangées quand leur pioche est vide. */
  used: Record<Deck, number[]>;
  /** Cagnotte au centre du plateau. */
  pot: number;
  ended: { winner: string; ranking: string[]; scores: Record<string, number> } | null;
  log: JEvent[];
}

/** Vue d'un joueur : l'ordre des pioches est masqué. */
export type JView = Omit<JState, "decks" | "queue" | "used"> & { deckSizes: Record<Deck, number> };

export type Ctx = GameCtx;
export type MoveResult = { ok: true; state: JState; events: JEvent[] } | { ok: false; error: string };

const LOG_SIZE = 200;
function mixed(list: number[], rng: Ctx["rng"]): number[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
const shuffle = (n: number, rng: Ctx["rng"]): number[] => mixed(Array.from({ length: n }, (_, i) => i), rng);

export function createGame(players: GamePlayer[], settings: JourDePaieSettings, ctx: Ctx): JState {
  return {
    v: 3,
    settings,
    players: shuffle(players.length, ctx.rng).map((i) => ({
      ...players[i]!,
      ...{ cash: settings.startingCash, savings: 0, lateSavings: 0, loans: [], pos: 0, month: 1, finished: false, deals: [], mail: [], premiums: [], arrears: 0 },
      ...{ left: false, leftAt: null },
    })),
    turn: 0,
    turnCount: 0,
    month: 1,
    stage: { k: "roll" },
    queue: [],
    decks: { courrier: shuffle(MAIL.length, ctx.rng), affaires: shuffle(DEALS.length, ctx.rng), nouvelles: shuffle(NEWS.length, ctx.rng) },
    used: { courrier: [], affaires: [], nouvelles: [] },
    pot: 0,
    ended: null,
    log: [],
  };
}

export function toView(s: JState): JView {
  const { decks, queue: _q, used: _u, ...rest } = s;
  return structuredClone({ ...rest, deckSizes: { courrier: decks.courrier.length, affaires: decks.affaires.length, nouvelles: decks.nouvelles.length } });
}

/**
 * Une partie d'une autre édition n'a ni les mêmes cartes, ni les mêmes cases, ni les mêmes prix : elle ne peut pas continuer.
 * null : la salle revient au salon, joueurs compris, prête à relancer.
 */
export function upgradeState(s: JState): JState | null {
  return (s.v as number) === 3 ? { ...s, settings: JourDePaieSettingsSchema.parse(s.settings) } : null;
}

type Table = Pick<JState, "players" | "stage" | "settings">;

export const current = (s: { players: JPlayer[]; turn: number }) => s.players[s.turn]!;
export const player = (s: { players: JPlayer[] }, id: string | null) => (id ? s.players.find((p) => p.id === id) : undefined);

// --- Ce qu'un joueur a, doit et peut faire (moteur, écran et robots) -------------------------------

const COVERS: Partial<Record<MailType, MailType>> = { medecin: "assurance-medecin", garage: "assurance-garage" };
const isBill = (card: number): boolean => ["facture", "medecin", "garage"].includes(MAIL[card]!.type);
const price = (card: number): number => MAIL[card]!.montant ?? 0;
const sum = (list: number[]): number => list.reduce((a, b) => a + b, 0);
/** Cartes de courrier d'une sorte, dans sa main. */
export const held = (p: Pick<JPlayer, "mail">, ...types: MailType[]): number[] => p.mail.filter((i) => types.includes(MAIL[i]!.type));
export const covers = (p: Pick<JPlayer, "mail">): number[] => held(p, "assurance-medecin", "assurance-garage");
const covered = (p: Pick<JPlayer, "mail">, card: number): boolean => {
  const by = COVERS[MAIL[card]!.type];
  return !!by && held(p, by).length > 0;
};
/** Factures en attente et primes d'assurance, à payer le 31. */
export const billsOf = (p: JPlayer): number => sum(p.mail.filter((i) => isBill(i) && !covered(p, i)).map(price)) + sum(p.premiums.map(price)) + p.arrears;
/** Intérêts des prêts, sauf ceux obtenus ce mois-ci. */
export const interestOf = (p: Pick<JPlayer, "loans" | "month">, S: Pick<JourDePaieSettings, "loanRate">): number => Math.round((p.loans.filter((m) => m < p.month).length * LOAN * S.loanRate) / 100);
/** Ce que coûte de rendre ses `n` plus anciens prêts : ceux obtenus ce mois-ci n'ont pas encore payé leurs intérêts. */
export const repayCost = (p: Pick<JPlayer, "loans" | "month">, n: number, S: Pick<JourDePaieSettings, "loanRate">): number => {
  const given = p.loans.slice(0, n);
  return given.length * LOAN + Math.round((given.filter((m) => m === p.month).length * LOAN * S.loanRate) / 100);
};
/** Tout ce qu'il doit. */
export const debt = (p: JPlayer): number => p.loans.length * LOAN + billsOf(p);
export const loansLeft = (s: Pick<JState, "players">): number => LOAN_CARDS - sum(s.players.map((p) => p.loans.length));

/** Bilan : argent et livret, moins prêts et factures. Les acquisitions gardées ne comptent pas. */
export const score = (p: JPlayer): number => p.cash + p.savings - debt(p);

/** Prochain jour du mois où l'on peut vendre (null : plus avant le mois prochain). */
export const nextSaleDay = (pos: number): number | null => DAYS.find((x) => x.d > pos && x.kind === "acheteur")?.d ?? null;

/** Peut-il s'occuper de son argent maintenant ? À son tour, ou quand la partie attend une décision de lui. */
export function handsOn(s: Pick<JState, "players" | "turn" | "stage">, pid: string): boolean {
  const st = s.stage;
  if (st.k === "roll") return current(s).id === pid;
  return (st.k === "choice" || st.k === "need" || st.k === "payday") && st.who === pid;
}

/** Pourquoi il ne peut pas verser sur son livret, ou null. */
export function saveRefusal(s: Pick<JState, "stage">, p: JPlayer): string | null {
  if (s.stage.k === "need" || s.stage.k === "payday" || p.pos > LAST_SAVING_DAY) return `Après le ${LAST_SAVING_DAY}, le livret n'accepte plus d'argent avant le mois prochain.`;
  return p.cash > 0 ? null : "Tu n'as pas d'argent à y mettre.";
}

/** Pourquoi la banque ne lui prête pas, ou null. */
export const loanRefusal = (s: Pick<JState, "players">): string | null => (loansLeft(s) > 0 ? null : "La banque a déjà prêté ses seize cartes de prêt.");

/** Pourquoi il ne peut pas jouer « Besoin d'argent ? », ou null. */
export function gambleRefusal(p: JPlayer): string | null {
  if (!held(p, "besoin").length) return `Tu n'as pas de carte « ${NAMES.need} ».`;
  return p.cash > 0 ? null : "Tu n'as rien à miser.";
}

/** Son livret suffit-il à payer `amount`, frais compris ? */
const savedEnough = (p: JPlayer, amount: number): boolean => p.cash + Math.max(0, p.savings - WITHDRAW_FEE) >= amount;

/** Pourquoi il ne peut pas mettre ses cartes aux enchères, ou null : c'est pour qui ne peut pas payer toutes ses dettes, le 31. */
export function auctionRefusal(s: Table, p: JPlayer): string | null {
  const st = s.stage;
  if ((st.k !== "payday" && st.k !== "need") || st.who !== p.id) return "Les enchères sont pour le 31, quand on a trop de dettes.";
  if (savedEnough(p, debt(p) + (st.k === "need" && st.due === "interest" ? st.amount : 0))) return "Tu as de quoi payer toutes tes dettes : pas d'enchère.";
  return p.deals.length + covers(p).length ? null : "Tu n'as ni acquisition ni assurance à vendre.";
}

export const nextBid = (st: Extract<Stage, { k: "auction" }>): number => st.bid + AUCTION_STEP;
/** Ce que la banque paie une carte dont personne ne veut : la moitié de son prix. */
export const fairValue = (item: SaleItem, card: number): number => Math.floor((item === "deal" ? DEALS[card]!.prix_achat : price(card)) / 2);

class Engine {
  readonly ev: JEvent[] = [];
  /** Cagnottes ramassées, à raconter après le dé qui les a gagnées. */
  private jackpots: JEvent[] = [];
  constructor(
    readonly s: JState,
    readonly ctx: Ctx,
  ) {}

  emit(e: JEvent): void {
    this.ev.push(e);
    if (e.e === "dice" || e.e === "commission" || e.e === "gamble") this.ev.push(...this.jackpots.splice(0));
  }

  get cur(): JPlayer {
    return current(this.s);
  }

  others(p: JPlayer): JPlayer[] {
    return this.s.players.filter((q) => q !== p && !q.left);
  }

  /** Toute la table encore en jeu, dans l'ordre, à partir de p. */
  around(p: JPlayer): JPlayer[] {
    const k = this.s.players.indexOf(p);
    return [...this.s.players.slice(k), ...this.s.players.slice(0, k)].filter((q) => !q.left);
  }

  /** Un lancer. Un 6 rafle la cagnotte, peu importe pourquoi on lance ; seule la loterie n'y donne pas droit. */
  die(p: JPlayer): number {
    const d = this.ctx.rng(6) + 1;
    if (d === 6 && this.s.pot > 0) {
      this.jackpots.push({ e: "jackpot", p: p.id, amount: this.s.pot });
      p.cash += this.s.pot;
      this.s.pot = 0;
    }
    return d;
  }

  // --- Argent -------------------------------------------------------------------------

  /** De quoi payer sans attendre le 31 : d'abord le livret s'il suffit, sinon un prêt. Rend ce qu'il peut verser. */
  ensure(p: JPlayer, amount: number): number {
    const short = amount - p.cash;
    if (short <= 0) return amount;
    if (p.savings >= short + WITHDRAW_FEE) this.withdraw(p, short + WITHDRAW_FEE, true);
    while (p.cash < amount && loansLeft(this.s) > 0) this.borrow(p, true);
    const paid = Math.min(amount, p.cash);
    // Plus une carte de prêt à la banque : le reste attend avec ses factures.
    p.arrears += amount - paid;
    return paid;
  }

  pay(from: JPlayer | null, to: JPlayer | null, amount: number, why: string, pot = false): void {
    if (amount <= 0) return;
    this.settleOne(from, to, amount, pot);
    this.emit({ e: "pay", from: from?.id ?? null, to: to?.id ?? null, amount, why, ...(pot ? { pot } : {}) });
  }

  private settleOne(from: JPlayer | null, to: JPlayer | null, amount: number, pot: boolean): void {
    if (from) {
      // D'abord trouver l'argent : ensure() change la caisse.
      const paid = this.ensure(from, amount);
      from.cash -= paid;
    }
    if (to) to.cash += amount;
    else if (pot) this.s.pot += amount;
  }

  /** Paiements simultanés : mêmes règles que pay(), un seul événement. */
  payMany(list: { from: JPlayer | null; to: JPlayer | null; amount: number }[], why: string, pot = false): void {
    const real = list.filter((x) => x.amount > 0);
    if (!real.length) return;
    for (const { from, to, amount } of real) this.settleOne(from, to, amount, pot);
    this.emit({ e: "pays", list: real.map((x) => ({ from: x.from?.id ?? null, to: x.to?.id ?? null, amount: x.amount })), why, ...(pot ? { pot } : {}) });
  }

  borrow(p: JPlayer, auto = false): void {
    p.loans.push(p.month);
    p.cash += LOAN;
    this.emit({ e: "loan", p: p.id, amount: LOAN, ...(auto ? { auto } : {}) });
  }

  /** Rend les prêts les plus anciens. */
  repay(p: JPlayer, loans: number): void {
    const amount = repayCost(p, loans, this.s.settings);
    p.loans.splice(0, loans);
    p.cash -= amount;
    this.emit({ e: "repay", p: p.id, amount });
  }

  save(p: JPlayer, amount: number): void {
    p.cash -= amount;
    p.savings += amount;
    if (p.pos === LAST_SAVING_DAY) p.lateSavings += amount;
    this.emit({ e: "save", p: p.id, amount });
  }

  withdraw(p: JPlayer, amount: number, auto = false): void {
    p.savings -= amount;
    p.lateSavings = Math.max(0, p.lateSavings - amount);
    p.cash += amount - WITHDRAW_FEE;
    this.emit({ e: "withdraw", p: p.id, amount, fee: WITHDRAW_FEE, ...(auto ? { auto } : {}) });
  }

  gamble(p: JPlayer, stake: number): void {
    this.discard(p, held(p, "besoin").slice(0, 1));
    const d = this.die(p);
    const won = d >= 5;
    if (won) p.cash += stake * STAKE_WIN;
    else {
      p.cash -= stake;
      this.s.pot += stake;
    }
    this.emit({ e: "gamble", p: p.id, d, stake, won });
  }

  // --- Cartes -------------------------------------------------------------------------

  draw(deck: Deck): number | undefined {
    const { decks, used } = this.s;
    if (!decks[deck].length) decks[deck] = mixed(used[deck].splice(0), this.ctx.rng);
    return decks[deck].shift();
  }

  private drop(p: JPlayer, cards: number[]): void {
    for (const c of cards) p.mail.splice(p.mail.indexOf(c), 1);
  }

  /** Lettres utilisées ou refusées : sur le talon. */
  discard(p: JPlayer, cards: number[]): void {
    this.drop(p, cards);
    this.s.used.courrier.push(...cards);
  }

  /** Ses assurances annulent les factures qu'elles couvrent. */
  cover(p: JPlayer): void {
    for (const c of p.mail.filter((i) => isBill(i) && covered(p, i))) {
      this.discard(p, [c]);
      this.emit({ e: "covered", p: p.id, card: c });
    }
  }

  // --- File de résolution -------------------------------------------------------------

  /** Traite les tâches en attente jusqu'à ce qu'une décision soit nécessaire, puis passe la main. */
  drain(): void {
    while (this.s.stage.k === "done" && this.s.queue.length) this.run(this.s.queue.shift()!);
    if (this.s.stage.k === "done") this.nextTurn();
  }

  run(t: Task): void {
    const p = player(this.s, t.p)!;
    if (p.left || p.finished) return;
    switch (t.t) {
      case "land":
        return this.land(p);
      case "mail":
        return this.mail(p);
      case "news":
        return this.news(p);
      case "deal":
        return this.offerDeal(p);
      case "sell":
        return this.offerSell(p);
      case "payday":
        return this.payday(p);
      case "again":
        return this.pay(null, p, this.s.settings.payday, `${NAMES.clock.toLowerCase()}, une paye de plus`);
    }
  }

  /** Avance, sans jamais dépasser le 31, et joue la case d'arrivée. */
  advance(p: JPlayer, n: number): void {
    const from = p.pos;
    p.pos = Math.min(31, from + n);
    this.emit({ e: "move", p: p.id, from, to: p.pos });
    this.s.queue.unshift({ t: "land", p: p.id });
  }

  land(p: JPlayer): void {
    const day = DAYS[p.pos]!;
    const next = (...tasks: Task[]) => void this.s.queue.unshift(...tasks);
    const id = p.id;
    switch (day.kind) {
      case "courrier":
        return next(...Array.from({ length: day.letters ?? 1 }, (): Task => ({ t: "mail", p: id })));
      case "affaire":
        return next({ t: "deal", p: id });
      case "acheteur":
        return next({ t: "sell", p: id });
      case "nouvelle":
        return next({ t: "news", p: id });
      case "dimanche":
      case "start":
        return;
      case "concours":
        return this.pay(null, p, CONTEST, day.name.toLowerCase());
      case "sortie":
        return this.pay(p, null, OUTING, day.name.toLowerCase());
      case "shopping":
        return this.pay(p, null, SHOPPING, "shopping");
      case "bricolage":
        return this.pay(p, null, DIY, day.name.toLowerCase(), true);
      case "caisse":
        return this.payMany(this.around(p).map((o) => ({ from: o, to: null, amount: BALLOT })), day.name.toLowerCase(), true);
      case "anniversaire":
        return this.payMany(this.others(p).map((o) => ({ from: o, to: p, amount: BIRTHDAY })), `anniversaire de ${p.name}`);
      case "loterie":
        return this.lottery(p);
      case "heure":
        return this.clock(p);
      case "paie":
        return next({ t: "payday", p: id });
    }
  }

  /** Tout le monde recule d'un jour et joue sa nouvelle case, à partir de celui qui est tombé dessus. */
  clock(p: JPlayer): void {
    const moves: { p: string; from: number; to: number }[] = [];
    const again: string[] = [];
    const tasks: Task[] = [];
    for (const q of this.around(p)) {
      if (q.finished) continue;
      const from = q.pos;
      q.pos = Math.max(0, q.pos - 1);
      if (DAYS[q.pos]!.kind === "heure") q.pos--;
      if (from) moves.push({ p: q.id, from, to: q.pos });
      if (!q.pos) again.push(q.id);
      tasks.push({ t: q.pos ? "land" : "again", p: q.id });
    }
    this.emit({ e: "clock", p: p.id, moves, again });
    this.s.queue.unshift(...tasks);
  }

  /** Toute la table lance, joueurs qui ont fini compris ; les ex æquo relancent. */
  commission(first: JPlayer, prize: number): void {
    const rounds: { p: string; d: number }[][] = [];
    let left = this.around(first);
    while (left.length > 1 && rounds.length < 12) {
      const round = left.map((q) => ({ p: q.id, d: this.die(q) }));
      rounds.push(round);
      const top = Math.max(...round.map((x) => x.d));
      left = left.filter((_, k) => round[k]!.d === top);
    }
    const winner = left[0]!;
    this.emit({ e: "commission", rounds, winner: winner.id, prize });
    this.pay(null, winner, prize, "commission");
  }

  // --- Loterie ------------------------------------------------------------------------

  /** Chacun choisit en même temps, joueurs qui ont fini compris ; il faut avoir la mise en main. */
  lottery(p: JPlayer): void {
    const waiting = this.around(p).filter((q) => q.cash >= LOTTERY_STAKE).map((q) => q.id);
    this.s.stage = { k: "lottery", p: p.id, picks: {}, waiting, deadline: this.ctx.now + LOTTERY_MS };
    this.checkLottery();
  }

  /** Tout le monde a choisi, ou le temps est passé : on lance, le joueur arrivé sur la case le premier. */
  checkLottery(): void {
    const st = this.s.stage;
    if (st.k !== "lottery" || (st.waiting.length && this.ctx.now < st.deadline)) return;
    this.s.stage = { k: "done" };
    const bets = Object.entries(st.picks);
    if (!bets.length) return this.emit({ e: "info", text: "Personne ne joue à la loterie : la banque reprend sa mise." });
    const table = this.around(player(this.s, st.p)!);
    const rolls: { p: string; d: number }[] = [];
    let winner: string | undefined;
    while (!winner && rolls.length < 60) {
      const d = this.ctx.rng(6) + 1;
      rolls.push({ p: table[rolls.length % table.length]!.id, d });
      winner = bets.find(([, n]) => n === d)?.[0];
    }
    winner ??= bets[0]![0];
    const prize = LOTTERY_BANK + bets.length * LOTTERY_STAKE;
    for (const [id] of bets) player(this.s, id)!.cash -= LOTTERY_STAKE;
    player(this.s, winner)!.cash += prize;
    this.emit({ e: "lottery", bets: st.picks, rolls, winner, prize });
  }

  // --- Cartes tirées --------------------------------------------------------------------

  news(p: JPlayer): void {
    const i = this.draw("nouvelles")!;
    const c = NEWS[i]!;
    this.s.used.nouvelles.push(i);
    this.emit({ e: "card", p: p.id, deck: "nouvelles", title: c.titre, text: c.texte, rule: newsRule(c) });
    if (c.montant > 0) this.pay(null, p, c.montant, c.titre);
    else this.pay(p, null, -c.montant, c.titre, true);
  }

  ask(who: JPlayer, title: string, text: string, options: Option[], ctx: ChoiceCtx): void {
    this.s.stage = { k: "choice", who: who.id, title, text, options, ctx };
  }

  mail(p: JPlayer): void {
    const i = this.draw("courrier");
    if (i === undefined) return this.emit({ e: "info", text: "Toutes les lettres sont déjà chez quelqu'un : le facteur repart." });
    const c = MAIL[i]!;
    p.mail.push(i);
    this.emit({ e: "card", p: p.id, deck: "courrier", title: c.titre, text: c.texte, rule: mailRule(c) });
    if (isBill(i)) {
      if (!covered(p, i)) return this.emit({ e: "bill", p: p.id, card: i });
      return this.cover(p);
    }
    if (c.type !== "assurance-medecin" && c.type !== "assurance-garage") return;
    if (held(p, c.type).length > 1) {
      this.discard(p, [i]);
      return this.emit({ e: "info", text: `${p.name} a déjà cette assurance : la carte va au talon.` });
    }
    this.ask(p, c.titre, `${mailRule(c)}`, [{ id: "prendre", label: `S'assurer (${money(c.montant!)} le 31)` }, { id: "refuser", label: "Non merci" }], { c: "cover", card: i });
  }

  offerDeal(p: JPlayer): void {
    const i = this.draw("affaires");
    if (i === undefined) return this.emit({ e: "info", text: `Toutes les ${NAMES.deals} sont déjà en main : rien à proposer.` });
    const c = DEALS[i]!;
    this.emit({ e: "card", p: p.id, deck: "affaires", title: c.titre, text: c.texte });
    this.ask(p, c.titre, `Achat ${money(c.prix_achat)}, valeur réelle ${money(c.prix_revente)}. À vendre en t'arrêtant sur « ${NAMES.sell} ». Gardée jusqu'à la fin, elle ne vaut rien.`, [
      { id: "acheter", label: `Acheter (${money(c.prix_achat)})` },
      { id: "refuser", label: "Refuser" },
    ], { c: "buy", card: i, price: c.prix_achat });
  }

  offerSell(p: JPlayer): void {
    if (!p.deals.length) return this.emit({ e: "info", text: `${p.name} n'a aucune ${NAMES.aDeal} à vendre.` });
    this.ask(p, NAMES.sell, `Vends une de tes ${NAMES.deals} à la banque. Ensuite, chacun lance le dé : la banque verse en plus une commission au plus haut.`, [
      ...p.deals.map((d, k) => ({ id: String(k), label: `${DEALS[d]!.titre} (${money(DEALS[d]!.prix_revente)})` })),
    ], { c: "sell" });
  }

  // --- Jour de paye ---------------------------------------------------------------------

  /** Paye, intérêts du livret, intérêts des prêts ; puis le joueur rembourse ce qu'il veut avant ses factures. */
  payday(p: JPlayer): void {
    const S = this.s.settings;
    this.cover(p);
    const earned = savingsInterest(p.savings - p.lateSavings);
    p.cash += S.payday + earned;
    this.emit({ e: "payday", p: p.id, salary: S.payday, earned, bills: billsOf(p), interest: interestOf(p, S), month: p.month });
    this.settle(p, "interest");
  }

  /** Paie les intérêts, ou les factures, puis passe à la suite ; s'il manque de l'argent, le joueur doit en trouver. */
  settle(p: JPlayer, due: Due): void {
    const amount = due === "interest" ? interestOf(p, this.s.settings) : billsOf(p);
    // Ni livret ni prêt possible : ce qui manque reste dû et rejoint les factures du mois suivant.
    if (p.cash < amount && (savedEnough(p, amount) || loansLeft(this.s) > 0)) {
      this.s.stage = { k: "need", who: p.id, due, amount };
      return this.emit({ e: "need", p: p.id, due, missing: amount - p.cash });
    }
    const paid = Math.min(p.cash, amount);
    if (due === "bills") {
      p.premiums = [];
      p.arrears = 0;
      this.discard(p, p.mail.filter(isBill));
    }
    p.arrears += amount - paid;
    this.pay(p, null, paid, due === "interest" ? "intérêts des prêts" : "factures du mois");
    if (due === "bills") return this.turnMonth(p);
    this.s.stage = { k: "payday", who: p.id };
    // Au dernier jour de la partie, rembourser ne change plus rien : on ne s'arrête que s'il y a des cartes à sauver.
    if (p.month >= this.s.settings.months && auctionRefusal(this.s, p)) this.settle(p, "bills");
  }

  /** Le courrier rendu, retour au Départ, ou fin de la partie pour lui. */
  turnMonth(p: JPlayer): void {
    this.s.stage = { k: "done" };
    this.discard(p, held(p, "postale", "publicite"));
    p.lateSavings = 0;
    if (p.month < this.s.settings.months) {
      p.month++;
      this.emit({ e: "move", p: p.id, from: p.pos, to: 0 });
      p.pos = 0;
      return;
    }
    p.finished = true;
    this.s.used.affaires.push(...p.deals.splice(0));
    this.emit({ e: "done", p: p.id });
  }

  /** Sort de la partie : ses cartes et ses prêts retournent à la banque. */
  retire(p: JPlayer): void {
    const s = this.s;
    p.left = true;
    p.leftAt = 1 + s.players.filter((q) => q.leftAt !== null).length;
    s.used.affaires.push(...p.deals.splice(0));
    this.discard(p, [...p.mail]);
    Object.assign(p, { loans: [], premiums: [], arrears: 0, cash: 0, savings: 0, lateSavings: 0 });
    s.queue = s.queue.filter((t) => t.p !== p.id);
    if (s.players.filter((q) => !q.left).length <= 1) this.endGame();
  }

  // --- Enchères ------------------------------------------------------------------------

  startAuction(p: JPlayer, item: SaleItem, card: number, back: "payday" | Due): void {
    const active = this.others(p).filter((o) => !o.finished && o.cash >= AUCTION_STEP).map((o) => o.id);
    this.s.stage = { k: "auction", seller: p.id, item, card, bid: 0, bidder: null, active, deadline: this.ctx.now + AUCTION_MS, back };
    this.emit({ e: "auction", p: p.id, item, card });
    this.checkAuction();
  }

  checkAuction(): void {
    const st = this.s.stage;
    if (st.k !== "auction") return;
    // Qui n'a plus de quoi monter ne fait pas attendre.
    st.active = st.active.filter((id) => id === st.bidder || player(this.s, id)!.cash >= nextBid(st));
    if (st.active.some((id) => id !== st.bidder) && this.ctx.now < st.deadline) return;
    const seller = player(this.s, st.seller)!;
    const winner = player(this.s, st.bidder);
    const amount = winner ? st.bid : fairValue(st.item, st.card);
    this.s.stage = { k: "done" };
    if (winner) winner.cash -= amount;
    seller.cash += amount;
    if (st.item === "deal") {
      seller.deals.splice(seller.deals.indexOf(st.card), 1);
      (winner?.deals ?? this.s.used.affaires).push(st.card);
    } else if (winner) {
      this.drop(seller, [st.card]);
      winner.mail.push(st.card);
    } else this.discard(seller, [st.card]);
    this.emit({ e: "sold", seller: seller.id, p: winner?.id ?? null, item: st.item, card: st.card, amount });
    if (winner) this.cover(winner);
    if (st.back === "payday") this.s.stage = { k: "payday", who: seller.id };
    else this.settle(seller, st.back);
  }

  resolveChoice(who: JPlayer, st: Extract<Stage, { k: "choice" }>, option: string): string | null {
    if (!st.options.some((o) => o.id === option)) return "Option inconnue.";
    const cx = st.ctx;
    if (cx.c === "buy" && option === "acheter" && who.cash < cx.price) return `Il te manque ${money(cx.price - who.cash)} : retire de ton livret ou emprunte, puis achète.`;
    this.s.stage = { k: "done" };
    switch (cx.c) {
      case "buy":
        if (option === "acheter") {
          who.cash -= cx.price;
          who.deals.push(cx.card);
          this.emit({ e: "deal", p: who.id, card: cx.card, price: cx.price, sold: false });
        } else this.s.used.affaires.push(cx.card);
        break;
      case "sell": {
        const [card] = who.deals.splice(Number(option), 1) as [number];
        who.cash += DEALS[card]!.prix_revente;
        this.s.used.affaires.push(card);
        this.emit({ e: "deal", p: who.id, card, price: DEALS[card]!.prix_revente, sold: true });
        this.commission(who, DEALS[card]!.commission);
        break;
      }
      case "cover":
        if (option === "prendre") {
          who.premiums.push(cx.card);
          this.emit({ e: "cover", p: who.id, card: cx.card });
          this.cover(who);
        } else this.discard(who, [cx.card]);
        break;
    }
    return null;
  }

  // --- Tours -----------------------------------------------------------------------------

  roll(): void {
    const p = this.cur;
    const d = this.die(p);
    this.emit({ e: "dice", p: p.id, d });
    this.s.stage = { k: "done" };
    this.advance(p, d);
  }

  /** Un joueur s'en va : la décision en cours continue sans lui, ou s'annule si elle le visait. */
  dropFromStage(pid: string): void {
    const st = this.s.stage;
    if (st.k === "auction") {
      if (st.seller === pid) this.s.stage = { k: "done" };
      else {
        st.active = st.active.filter((x) => x !== pid);
        if (st.bidder === pid) Object.assign(st, { bidder: null, bid: 0 });
        this.checkAuction();
      }
    } else if (st.k === "lottery") {
      st.waiting = st.waiting.filter((x) => x !== pid);
      delete st.picks[pid];
      this.checkLottery();
    } else if ("who" in st && st.who === pid) this.s.stage = { k: "done" };
  }

  /** Passe au joueur suivant qui n'a pas fini, ou termine la partie. */
  nextTurn(): void {
    const s = this.s;
    this.closeMonth();
    if (s.players.every((q) => q.finished || q.left)) return this.endGame();
    do s.turn = (s.turn + 1) % s.players.length;
    while (this.cur.finished || this.cur.left);
    this.startTurn();
  }

  /** Chacun avance à son rythme ; quand le dernier a touché sa paye, le mois est clos pour tout le monde. */
  closeMonth(): void {
    const s = this.s;
    const active = s.players.filter((p) => !p.left && !p.finished);
    const month = Math.min(...active.map((p) => p.month));
    if (!active.length || month <= s.month) return;
    s.month = month;
    this.emit({ e: "month", month });
  }

  startTurn(): void {
    this.s.stage = { k: "roll" };
    this.s.turnCount++;
    this.emit({ e: "turn", p: this.cur.id });
  }

  /** Les plus riches d'abord ; ceux qui ont quitté la table, du dernier parti au premier. */
  endGame(): void {
    const s = this.s;
    const scores = Object.fromEntries(s.players.map((p) => [p.id, score(p)]));
    const ranking = [...s.players].sort((a, b) => Number(a.left) - Number(b.left) || (a.left ? b.leftAt! - a.leftAt! : scores[b.id]! - scores[a.id]!)).map((p) => p.id);
    s.ended = { winner: ranking[0]!, ranking, scores };
    s.stage = { k: "ended" };
    s.queue = [];
    this.emit({ e: "end", winner: ranking[0]! });
  }
}

export function applyMove(state: JState, pid: string, move: JourDePaieMove, ctx: Ctx): MoveResult {
  if (state.ended) return { ok: false, error: "La partie est terminée." };
  const s = structuredClone(state);
  const g = new Engine(s, ctx);
  const p = player(s, pid);
  if (!p || p.left) return { ok: false, error: "Tu ne joues plus dans cette partie." };
  const err = (e: string): MoveResult => ({ ok: false, error: e });
  const st = s.stage;
  /** L'argent a bougé : si on attendait de quoi payer, on regarde si c'est bon. */
  const retry = () => {
    if (st.k !== "need") return;
    s.stage = { k: "done" };
    g.settle(p, st.due);
    g.drain();
  };
  switch (move.k) {
    case "roll":
      if (current(s).id !== pid) return err("Ce n'est pas ton tour.");
      if (st.k !== "roll") return err("Une décision est en attente.");
      g.roll();
      g.drain();
      break;
    case "end":
      if (st.k !== "payday" || st.who !== pid) return err(st.k === "need" && st.who === pid ? "Trouve d'abord de quoi payer." : "Rien à terminer.");
      s.stage = { k: "done" };
      g.settle(p, "bills");
      g.drain();
      break;
    case "choose": {
      if (st.k !== "choice") return err("Aucun choix en attente.");
      if (st.who !== pid) return err("Ce choix revient à un autre joueur.");
      const e = g.resolveChoice(p, st, move.option);
      if (e) return err(e);
      g.drain();
      break;
    }
    case "save": {
      if (!handsOn(s, pid)) return err("Ton livret s'ouvre pendant ton tour.");
      const no = saveRefusal(s, p);
      if (no) return err(no);
      if (move.amount > p.cash) return err("Tu n'as pas cette somme.");
      g.save(p, move.amount);
      break;
    }
    case "withdraw":
      if (!handsOn(s, pid)) return err("Ton livret s'ouvre pendant ton tour.");
      if (move.amount > p.savings) return err("Ton livret ne contient pas cette somme.");
      if (p.cash + move.amount < WITHDRAW_FEE) return err(`Chaque retrait coûte ${money(WITHDRAW_FEE)} : retire davantage.`);
      g.withdraw(p, move.amount);
      retry();
      break;
    case "borrow": {
      if (!handsOn(s, pid)) return err("Emprunte pendant ton tour.");
      const no = loanRefusal(s);
      if (no) return err(no);
      g.borrow(p);
      retry();
      break;
    }
    case "repay":
      if (st.k !== "payday" || st.who !== pid) return err("Les prêts se rendent le jour de paye.");
      if (move.loans > p.loans.length) return err("Tu n'as pas autant de prêts.");
      if (p.cash < repayCost(p, move.loans, s.settings)) return err("Pas assez d'argent.");
      g.repay(p, move.loans);
      break;
    case "gamble": {
      if (!handsOn(s, pid)) return err("Joue cette carte pendant ton tour.");
      const no = gambleRefusal(p);
      if (no) return err(no);
      if (move.amount >= MAX_STAKE) return err(`Mise moins de ${money(MAX_STAKE)}.`);
      if (move.amount > p.cash) return err("Tu n'as pas cette somme.");
      g.gamble(p, move.amount);
      retry();
      break;
    }
    case "auction": {
      const no = auctionRefusal(s, p);
      if (no) return err(no);
      const card = (move.item === "deal" ? p.deals : covers(p))[move.index];
      if (card === undefined) return err("Tu n'as pas cette carte.");
      g.startAuction(p, move.item, card, st.k === "need" ? st.due : "payday");
      g.drain();
      break;
    }
    case "bid":
      if (st.k !== "auction") return err("Pas d'enchère en cours.");
      if (!st.active.includes(pid)) return err("Tu ne participes pas, ou plus, à cette enchère.");
      if (move.amount < nextBid(st)) return err(`Mise minimale : ${money(nextBid(st))}.`);
      if (move.amount > p.cash) return err("Tu n'as pas cette somme.");
      Object.assign(st, { bid: move.amount, bidder: pid, deadline: Math.max(st.deadline, ctx.now + AUCTION_EXTEND_MS) });
      g.emit({ e: "bid", p: pid, amount: move.amount });
      g.checkAuction();
      g.drain();
      break;
    case "pass":
      if (st.k !== "auction") return err("Pas d'enchère en cours.");
      if (!st.active.includes(pid)) return err("Tu ne participes pas, ou plus, à cette enchère.");
      if (st.bidder === pid) return err("Tu as la meilleure offre : impossible de te retirer.");
      st.active = st.active.filter((x) => x !== pid);
      g.checkAuction();
      g.drain();
      break;
    case "pick":
      if (st.k !== "lottery") return err("Pas de loterie en cours.");
      if (!st.waiting.includes(pid)) return err(p.cash < LOTTERY_STAKE ? `Il faut ${money(LOTTERY_STAKE)} pour jouer.` : "Tu as déjà choisi.");
      if (move.n && Object.values(st.picks).includes(move.n)) return err(`Le ${move.n} est déjà pris.`);
      st.waiting = st.waiting.filter((x) => x !== pid);
      if (move.n) {
        st.picks[pid] = move.n;
        g.emit({ e: "pick", p: pid, n: move.n });
      }
      g.checkLottery();
      g.drain();
      break;
  }
  return { ok: true, ...finish(g) };
}

function finish(g: Engine): { state: JState; events: JEvent[] } {
  g.s.log = [...g.s.log, ...g.ev].slice(-LOG_SIZE);
  return { state: g.s, events: g.ev };
}

const timed = (s: JState) => (s.stage.k === "auction" || s.stage.k === "lottery" ? s.stage : null);

/** Fin d'une enchère ou des paris de la loterie, à l'échéance. */
export function tick(state: JState, ctx: Ctx): { state: JState; events: JEvent[] } | null {
  const st = timed(state);
  if (state.ended || !st || ctx.now < st.deadline) return null;
  const g = new Engine(structuredClone(state), ctx);
  if (st.k === "auction") g.checkAuction();
  else g.checkLottery();
  g.drain();
  return finish(g);
}

/** Décale l'échéance en cours après une pause. */
export function shiftTime(state: JState, ms: number): JState {
  const st = timed(state);
  return st ? { ...state, stage: { ...st, deadline: st.deadline + ms } } : state;
}

/** Joueurs dont la partie attend une décision. */
export function waitingFor(s: Pick<JState, "ended" | "stage" | "players" | "turn">): string[] {
  const st = s.stage;
  if (s.ended) return [];
  if (st.k === "choice" || st.k === "need" || st.k === "payday") return [st.who];
  if (st.k === "auction") return st.active.filter((id) => id !== st.bidder);
  if (st.k === "lottery") return [...st.waiting];
  return [current(s).id];
}

/** De quoi payer le 31 : le livret s'il suffit, sinon un prêt ; il y en a toujours un des deux (voir settle). */
export const needMove = (p: JPlayer, st: Extract<Stage, { k: "need" }>): JourDePaieMove => (savedEnough(p, st.amount) ? { k: "withdraw", amount: st.amount - p.cash + WITHDRAW_FEE } : { k: "borrow" });

/** La carte qui part le mieux aux enchères : celle que la banque reprend le plus cher. */
export function bestSale(p: JPlayer): JourDePaieMove {
  const all = [...p.deals.map((c, index) => ({ item: "deal" as const, index, v: fairValue("deal", c) })), ...covers(p).map((c, index) => ({ item: "cover" as const, index, v: fairValue("cover", c) }))];
  const { item, index } = all.sort((a, b) => b.v - a.v)[0]!;
  return { k: "auction", item, index };
}

/** Coup prudent pour un absent : ni achat, ni assurance, ni enchère, ni loterie ; il vend, règle ses dettes et rend ses prêts s'il le peut. */
export function autoMove(s: Table & Pick<JState, "turn" | "ended">, pid: string): JourDePaieMove | null {
  const st = s.stage;
  const p = player(s, pid);
  if (!p || !waitingFor(s).includes(pid)) return null;
  switch (st.k) {
    case "choice": {
      if (st.ctx.c === "sell") {
        const best = p.deals.reduce((a, d, k) => (DEALS[d]!.prix_revente > DEALS[p.deals[a]!]!.prix_revente ? k : a), 0);
        return { k: "choose", option: String(best) };
      }
      return { k: "choose", option: "refuser" };
    }
    case "need":
      return needMove(p, st);
    case "payday": {
      // Au dernier jour, une carte gardée ne vaut plus rien : autant la vendre si on le peut.
      if (p.month >= s.settings.months && !auctionRefusal(s, p)) return bestSale(p);
      return p.loans.length && p.loans[0]! < p.month && p.cash - billsOf(p) - 300 >= LOAN ? { k: "repay", loans: 1 } : { k: "end" };
    }
    case "auction":
      return { k: "pass" };
    case "lottery":
      return { k: "pick", n: 0 };
    default:
      return { k: "roll" };
  }
}

export function autoPlay(s: JState, pid: string, ctx: Ctx): { state: JState; events: JEvent[] } | null {
  const m = autoMove(s, pid);
  if (!m) return null;
  const r = applyMove(s, pid, m, ctx);
  if (!r.ok) return null;
  return announceAuto(s, r, pid, LOG_SIZE) as { state: JState; events: JEvent[] };
}

/** Un joueur quitte la partie (option abandon) : il est retiré du jeu et classé après ceux qui restent. */
export function forfeit(state: JState, pid: string, ctx: Ctx): { state: JState; events: JEvent[] } | null {
  const before = player(state, pid);
  if (state.ended || !before || before.left) return null;
  const g = new Engine(structuredClone(state), ctx);
  const { s } = g;
  g.emit({ e: "info", text: `${before.name} quitte la partie.` });
  // L'acquisition qu'on lui proposait va au talon.
  const st = s.stage;
  if (st.k === "choice" && st.who === pid && st.ctx.c === "buy") s.used.affaires.push(st.ctx.card);
  g.retire(player(s, pid)!);
  if (!s.ended) {
    g.dropFromStage(pid);
    if (s.players[s.turn]!.id === pid && s.stage.k === "roll") s.stage = { k: "done" };
    g.drain();
  }
  return finish(g);
}
