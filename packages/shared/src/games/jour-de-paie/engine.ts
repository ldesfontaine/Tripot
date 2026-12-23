import { NAMES } from "./names.js";
import { announceAuto, type AutoEvent } from "../auto.js";
import type { GameCtx, GamePlayer } from "../types.js";
import { daysOf } from "./board.js";
import { BONUS, DEALS, MAIL, MALUS, MINI_GAMES, commission, luckRule, mailRule, type LuckEffect, type MailType } from "./cards.js";
import type { JourDePaieMove } from "./moves.js";
import { JourDePaieSettingsSchema, type JourDePaieSettings } from "./settings.js";

/*
 * Moteur de Jour de paie. Fonctions pures : (état, coup, ctx) → nouvel état + événements.
 * Le hasard (dé, pioches, votes à égalité, tombola) vient de ctx.rng côté serveur.
 *
 * Les règles sont celles de la notice de 1996, vérifiées par regles-officielles.test.ts. L'option « Règles maison » y ajoute nos
 * cases et nos évènements. Le tour passe tout seul au suivant dès que la case est jouée.
 */

export type Deck = "courrier" | "affaires" | "malus" | "bonus";
export type Rps = "pierre" | "feuille" | "ciseaux";
/** Ce qu'on doit le 31, dans l'ordre : intérêts des prêts, factures, prêts à échéance. */
export type Due = "interest" | "bills" | "loans";
/** Ce qu'un joueur à court peut mettre aux enchères : une transaction ou une assurance. */
export type SaleItem = "deal" | "cover";

/** Un prêt, uniforme : 10 000 F. */
export const LOAN = 3000;
/** Cartes de prêt de la banque. */
export const LOAN_CARDS = 16;
/** Frais de chaque retrait du livret : 1 000 F. */
export const WITHDRAW_FEE = 300;
/** Intérêts du livret (%). */
export const SAVINGS_RATE = 10;
/** Dernier jour où l'on peut verser sur son livret ; ce jour-là, sans intérêts pour le mois. */
export const LAST_SAVING_DAY = 23;
/** Caisse électorale, par joueur : 1 000 F. */
export const BALLOT = 300;
/** Partie de dé : 2 000 F. */
export const DICE_PRIZE = 600;
/** « En cas de besoin » : la mise reste en dessous de 2 000 F. */
export const MAX_STAKE = 600;
export const STAKE_WIN = 10;
/** Un prêt se rend au plus tard le 31 du deuxième mois qui suit. */
export const LOAN_MONTHS = 2;
export const AUCTION_STEP = 100;
const AUCTION_MS = 20_000;
const AUCTION_EXTEND_MS = 8_000;
/** Règles maison : tours restants pour les autres quand un joueur a fini. */
export const LAST_TURNS = 3;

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
  /** Transactions en main (index de carte). */
  deals: number[];
  /** Courrier en main (index de carte) : factures, billets, assurances, « En cas de besoin », cartes postales. */
  mail: number[];
  /** Assurances prises ce mois-ci, prime encore à payer. */
  premiums: number[];
  /** Ce que la banque n'a pas pu lui prêter, à payer avec ses factures. */
  arrears: number;
  /** Un de ses prêts échoit ce 31 : plus d'emprunt d'ici au mois suivant. */
  noBorrow: boolean;
  left: boolean;
  /** Il s'est retiré, insolvable. */
  broke: boolean;
  /** Ordre de sortie, pour le classement. */
  leftAt: number | null;
  // Règles maison
  /** Prêt à taux zéro (évènement). */
  freeLoan: number;
  /** Factures annulées d'avance (évènement). */
  billCancels: number;
  /** Tours à passer. */
  skip: number;
  /** Tours qui lui restent une fois que quelqu'un a fini (null : pas de limite). */
  lastTurns: number | null;
}

export interface Option {
  id: string;
  label: string;
}

export type ChoiceCtx =
  | { c: "buy"; card: number; price: number; refusePenalty: number }
  | { c: "sell" }
  | { c: "cover"; card: number }
  | { c: "empoisonne"; target: string }
  | { c: "banque" }
  | { c: "duel"; game: number };

export type VoteCtx = { v: "apero" } | { v: "mauvaisefoi" } | { v: "tribunal"; a: string; b: string };

export type Stage =
  | { k: "roll" }
  /** Le moteur travaille : jamais envoyé aux joueurs. */
  | { k: "done" }
  | { k: "choice"; who: string; title: string; text: string; options: Option[]; ctx: ChoiceCtx }
  /** Le 31, il manque de quoi payer. */
  | { k: "need"; who: string; due: Due; amount: number }
  /** Le 31, tout est réglé : prêts à rendre et livret, si l'on veut. */
  | { k: "payday"; who: string }
  | { k: "auction"; seller: string; item: SaleItem; card: number; bid: number; bidder: string | null; active: string[]; deadline: number; due: Due }
  | { k: "vote"; title: string; text: string; voters: string[]; candidates: string[]; votes: Record<string, string>; ctx: VoteCtx }
  | { k: "rps"; a: string; b: string; picks: Record<string, Rps>; round: number }
  | { k: "ended" };

type Task = { p: string } & ({ t: "land" } | { t: "mail" } | { t: "luck"; deck: "malus" | "bonus" } | { t: "joke" } | { t: "deal"; discount: number; penalty: number; from?: string } | { t: "sell" } | { t: "payday" } | { t: "mini" } | { t: "again" });

export type JEvent =
  | { e: "turn"; p: string }
  /** result : ce que le lancer a donné, en clair (gagné, perdu, effet). */
  | { e: "dice"; p: string; d: number[]; why: string; result?: string }
  /** Toute la table lance le dé, et relance entre premiers ex æquo : le plus haut touche `prize` de la banque. */
  | { e: "table"; why: "partie" | "commission"; rounds: { p: string; d: number }[][]; winner: string; prize: number }
  /** Le premier 6 ramasse la cagnotte. */
  | { e: "jackpot"; p: string; amount: number }
  | { e: "move"; p: string; from: number; to: number }
  /** Changement d'heure : tout le monde recule ensemble. `again` : déjà sur Départ, ils touchent une paye. */
  | { e: "clock"; p: string; moves: { p: string; from: number; to: number }[]; again: string[] }
  | { e: "pay"; from: string | null; to: string | null; amount: number; why: string; pot?: boolean }
  /** Paiements simultanés (chacun paie, ou chacun reçoit) : une seule animation. */
  | { e: "pays"; list: { from: string | null; to: string | null; amount: number }[]; why: string; pot?: boolean }
  /** Tout le monde a tourné la page du mois ; `first` (règles maison) : le plus endetté, qui joue en premier. */
  | { e: "month"; month: number; first: string | null }
  | { e: "card"; p: string; deck: Deck; title: string; text: string; rule?: string }
  | { e: "deal"; p: string; card: number; price: number; sold: boolean }
  | { e: "loan"; p: string; amount: number; free?: boolean; auto?: boolean }
  | { e: "repay"; p: string; amount: number; auto?: boolean }
  | { e: "save"; p: string; amount: number }
  | { e: "withdraw"; p: string; amount: number; fee: number; auto?: boolean }
  | { e: "gamble"; p: string; d: number; stake: number; won: boolean }
  | { e: "bill"; p: string; card: number }
  /** L'assurance annule cette facture. */
  | { e: "covered"; p: string; card: number }
  | { e: "cover"; p: string; card: number }
  | { e: "tickets"; p: string; cards: number[]; amount: number }
  | { e: "payday"; p: string; salary: number; earned: number; bills: number; interest: number; due: number; month: number }
  | { e: "need"; p: string; due: Due; missing: number }
  | { e: "auction"; p: string; item: SaleItem; card: number }
  | { e: "bid"; p: string; amount: number }
  /** p null : personne n'en a voulu, la banque paie. */
  | { e: "sold"; seller: string; p: string | null; item: SaleItem; card: number; amount: number }
  | { e: "broke"; p: string }
  | { e: "done"; p: string }
  | { e: "skip"; p: string }
  | AutoEvent
  /** Quelqu'un a fini : chacun des autres n'a plus que `turns` tours. */
  | { e: "lastcall"; p: string; turns: number }
  | { e: "vote"; title: string; winner: string; tally: Record<string, number> }
  | { e: "rps"; a: string; b: string; pa: Rps; pb: Rps; winner: string | null }
  | { e: "info"; text: string }
  | { e: "end"; winner: string };

export interface JState {
  v: 2;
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
  /** Courrier utilisé, remélangé avec le reste quand la pioche est épuisée. */
  used: number[];
  /** Cartes encore à voir avant celles remises sous le paquet : à zéro, la pioche est épuisée et tout se remélange. */
  fresh: { courrier: number; affaires: number };
  /** Cagnotte au centre du plateau. */
  pot: number;
  dice: number[] | null;
  extraTurn: boolean;
  ended: { winner: string; ranking: string[]; scores: Record<string, number> } | null;
  log: JEvent[];
}

/** Vue d'un joueur : l'ordre des pioches et les choix secrets (pierre-feuille-ciseaux) sont masqués. */
export type JView = Omit<JState, "decks" | "queue" | "used" | "fresh"> & { deckSizes: Record<Deck, number> };

export type Ctx = GameCtx;
export type MoveResult = { ok: true; state: JState; events: JEvent[] } | { ok: false; error: string };

const LOG_SIZE = 200;
/** Cadeau empoisonné : petit gain sûr pour celui qui choisit, ou malus (83 en moyenne) pour l'autre. */
const GIFT = 40;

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
    v: 2,
    settings,
    players: shuffle(players.length, ctx.rng).map((i) => ({
      ...players[i]!,
      ...{ cash: settings.startingCash, savings: 0, lateSavings: 0, loans: [], pos: 0, month: 1, finished: false, deals: [], mail: [], premiums: [], arrears: 0, noBorrow: false },
      ...{ left: false, broke: false, leftAt: null, freeLoan: 0, billCancels: 0, skip: 0, lastTurns: null },
    })),
    turn: 0,
    turnCount: 0,
    month: 1,
    stage: { k: "roll" },
    queue: [],
    decks: { courrier: shuffle(MAIL.length, ctx.rng), affaires: shuffle(DEALS.length, ctx.rng), malus: shuffle(MALUS.length, ctx.rng), bonus: shuffle(BONUS.length, ctx.rng) },
    used: [],
    fresh: { courrier: MAIL.length, affaires: DEALS.length },
    pot: 0,
    dice: null,
    extraTurn: false,
    ended: null,
    log: [],
  };
}

export function toView(s: JState, viewer?: string): JView {
  const { decks, queue: _q, used: _u, fresh: _f, ...rest } = s;
  const view = structuredClone({ ...rest, deckSizes: { courrier: decks.courrier.length, affaires: decks.affaires.length, malus: decks.malus.length, bonus: decks.bonus.length } });
  // Pierre-feuille-ciseaux : on ne voit que son propre choix (et si l'autre a choisi).
  if (view.stage.k === "rps") {
    for (const id of Object.keys(view.stage.picks)) if (id !== viewer) view.stage.picks[id] = "cache" as Rps;
  }
  return view;
}

/**
 * Une partie d'avant les vraies règles n'a ni livret, ni prêts datés, ni les mêmes cartes : elle ne peut pas continuer.
 * null : la salle revient au salon, joueurs compris, prête à relancer.
 */
export function upgradeState(s: JState): JState | null {
  return (s.v as number) === 2 ? { ...s, settings: JourDePaieSettingsSchema.parse(s.settings) } : null;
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
export const interestOf = (p: Pick<JPlayer, "loans">, S: Pick<JourDePaieSettings, "loanRate">): number => Math.round((p.loans.length * LOAN * S.loanRate) / 100);
/** Prêts à rendre à la fin de ce mois. */
export const loansDue = (p: Pick<JPlayer, "loans" | "month">): number => p.loans.filter((m) => m + LOAN_MONTHS <= p.month).length;
/** Tout ce qu'il doit, prêt à taux zéro compris. */
export const debt = (p: JPlayer): number => p.loans.length * LOAN + p.freeLoan + billsOf(p);
export const loansLeft = (s: Pick<JState, "players">): number => LOAN_CARDS - sum(s.players.map((p) => p.loans.length));

/** Bilan : argent et livret, moins prêts et factures. Les transactions gardées ne comptent pas. */
export const score = (p: JPlayer): number => p.cash + p.savings - debt(p);

/** Prochain jour du mois où l'on peut vendre (null : plus avant le mois prochain). */
export const nextSaleDay = (pos: number, house = false): number | null => daysOf(house).find((x) => x.d > pos && x.kind === "acheteur")?.d ?? null;

/** Peut-il s'occuper de son argent maintenant ? À son tour, ou quand la partie attend une décision de lui. */
export function handsOn(s: Pick<JState, "players" | "turn" | "stage">, pid: string): boolean {
  const st = s.stage;
  if (st.k === "roll") return current(s).id === pid;
  if (st.k === "choice") return st.who === pid && ["buy", "sell", "cover", "banque"].includes(st.ctx.c);
  return (st.k === "need" || st.k === "payday") && st.who === pid;
}

/** Pourquoi il ne peut pas verser sur son livret, ou null. */
export function saveRefusal(s: Pick<JState, "stage">, p: JPlayer): string | null {
  if (s.stage.k === "need") return "Règle d'abord ce que tu dois.";
  if (s.stage.k !== "payday" && p.pos > LAST_SAVING_DAY) return `Après le ${LAST_SAVING_DAY}, le livret n'accepte plus d'argent avant le jour de paye.`;
  return p.cash > 0 ? null : "Tu n'as pas d'argent à y mettre.";
}

/** Pourquoi la banque ne lui prête pas, ou null. */
export function loanRefusal(s: Table, p: JPlayer): string | null {
  if (p.noBorrow) return "Un prêt arrive à échéance : pas de nouvel emprunt aujourd'hui.";
  if (loansLeft(s) <= 0) return "La banque a déjà prêté ses seize cartes de prêt.";
  const st = s.stage;
  const wanted = st.k === "choice" && st.who === p.id && st.ctx.c === "buy" ? st.ctx.price : 0;
  const interest = st.k === "need" && st.due === "interest" ? st.amount : 0;
  if (p.savings > 0 && p.savings >= debt(p) + wanted + interest) return "Ton livret suffit : retires-en l'argent avant d'emprunter.";
  return null;
}

/** Pourquoi il ne peut pas jouer « En cas de besoin », ou null. */
export function gambleRefusal(s: Pick<JState, "stage">, p: JPlayer): string | null {
  if (!held(p, "besoin").length) return `Tu n'as pas de carte « ${NAMES.need} ».`;
  if (!debt(p) && s.stage.k !== "need") return "Cette carte attend que tu aies des dettes : une facture ou un prêt.";
  return p.cash > 0 ? null : "Tu n'as rien à miser.";
}

/** À court le 31 : son livret suffit-il ? */
const savedEnough = (p: JPlayer, amount: number): boolean => p.cash + p.savings - WITHDRAW_FEE >= amount;

/** Moyens de payer qui restent à un joueur à court. Aucun : il se retire. */
export function rescues(s: Table, p: JPlayer, amount: number): { withdraw: boolean; borrow: boolean; sell: boolean; gamble: boolean } {
  return {
    withdraw: p.savings > WITHDRAW_FEE,
    borrow: !loanRefusal(s, p),
    // Les enchères sont pour qui ne peut plus faire face autrement : ni livret, ni prêt.
    sell: !savedEnough(p, amount) && (p.noBorrow || loansLeft(s) <= 0) && p.deals.length + covers(p).length > 0,
    gamble: !gambleRefusal(s, p),
  };
}

export const nextBid = (st: Extract<Stage, { k: "auction" }>): number => st.bid + AUCTION_STEP;
/** Ce que la banque paie une carte dont personne ne veut. */
export const fairValue = (item: SaleItem, card: number): number => (item === "deal" ? DEALS[card]!.prix_revente : price(card));

/** « Ana 2, Bob 6 : perdu ». */
const versus = (a: JPlayer, da: number, b: JPlayer, db: number, end: string): string => `${a.name} ${da}, ${b.name} ${db} : ${end}`;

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
    if (e.e === "dice" || e.e === "table" || e.e === "gamble") this.ev.push(...this.jackpots.splice(0));
  }

  get cur(): JPlayer {
    return current(this.s);
  }

  get house(): boolean {
    return this.s.settings.houseRules;
  }

  others(p: JPlayer): JPlayer[] {
    return this.s.players.filter((q) => q !== p && !q.left);
  }

  /** Toute la table encore en jeu, dans l'ordre, à partir de p. */
  around(p: JPlayer): JPlayer[] {
    const k = this.s.players.indexOf(p);
    return [...this.s.players.slice(k), ...this.s.players.slice(0, k)].filter((q) => !q.left);
  }

  /** Un lancer. « Ce pot va au premier joueur qui, avec le dé, fait un 6 » : peu importe pourquoi il lance. */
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

  /** Chaque autre joueur paie `amount` à p. */
  collect(p: JPlayer, amount: number, why: string): void {
    this.payMany(this.others(p).map((o) => ({ from: o, to: p, amount })), why);
  }

  borrow(p: JPlayer, auto = false): void {
    p.loans.push(p.month);
    p.cash += LOAN;
    this.emit({ e: "loan", p: p.id, amount: LOAN, ...(auto ? { auto } : {}) });
  }

  /** Rend les prêts les plus anciens. */
  repay(p: JPlayer, loans: number, auto = false): void {
    p.loans.splice(0, loans);
    p.cash -= loans * LOAN;
    this.emit({ e: "repay", p: p.id, amount: loans * LOAN, ...(auto ? { auto } : {}) });
  }

  save(p: JPlayer, amount: number): void {
    p.cash -= amount;
    p.savings += amount;
    if (this.s.stage.k !== "payday" && p.pos === LAST_SAVING_DAY) p.lateSavings += amount;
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
    const { decks } = this.s;
    if (deck === "courrier" || deck === "affaires") {
      const { fresh } = this.s;
      if (fresh[deck] <= 0 || !decks[deck].length) {
        decks[deck] = mixed([...decks[deck], ...(deck === "courrier" ? this.s.used.splice(0) : [])], this.ctx.rng);
        fresh[deck] = decks[deck].length;
      }
      fresh[deck]--;
    }
    const card = decks[deck].shift();
    // Les évènements ne restent jamais en main.
    if (card !== undefined && (deck === "malus" || deck === "bonus")) decks[deck].push(card);
    return card;
  }

  private drop(p: JPlayer, cards: number[]): void {
    for (const c of cards) p.mail.splice(p.mail.indexOf(c), 1);
  }

  /** Lettres utilisées : au banquier, qui les remélangera. */
  discard(p: JPlayer, cards: number[]): void {
    this.drop(p, cards);
    this.s.used.push(...cards);
  }

  /** Lettres remises sous le paquet. */
  under(p: JPlayer, cards: number[]): void {
    this.drop(p, cards);
    this.s.decks.courrier.push(...cards);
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
      case "luck":
        return this.luck(p, t.deck);
      case "deal":
        return this.offerDeal(p, t.discount, t.penalty, t.from);
      case "sell":
        return this.offerSell(p);
      case "joke":
        return this.joke(p);
      case "payday":
        return this.payday(p);
      case "mini":
        return this.mini(p);
      case "again":
        return this.pay(null, p, this.s.settings.payday, `${NAMES.clock.toLowerCase()}, une nouvelle paye`);
    }
  }

  moveBy(p: JPlayer, n: number): void {
    const from = p.pos;
    const to = Math.max(0, Math.min(31, from + n));
    if (to === from) return;
    p.pos = to;
    this.emit({ e: "move", p: p.id, from, to });
  }

  /** Avance, sans jamais dépasser le 31, et joue la case d'arrivée. */
  advance(p: JPlayer, n: number): void {
    this.moveBy(p, n);
    this.s.queue.unshift({ t: "land", p: p.id });
  }

  land(p: JPlayer): void {
    const day = daysOf(this.house)[p.pos]!;
    const next = (...tasks: Task[]) => void this.s.queue.unshift(...tasks);
    const id = p.id;
    switch (day.kind) {
      case "courrier":
        return next(...Array.from({ length: day.letters ?? 1 }, (): Task => ({ t: "mail", p: id })));
      case "affaire":
        return next({ t: "deal", p: id, discount: 0, penalty: 0 });
      case "acheteur":
        return next({ t: "sell", p: id });
      case "loterie": {
        const tickets = held(p, "loterie");
        if (!tickets.length) return;
        const amount = sum(tickets.map(price));
        p.cash += amount;
        this.under(p, tickets);
        return this.emit({ e: "tickets", p: id, cards: tickets, amount });
      }
      case "dimanche":
      case "start":
        return;
      case "pari":
        return this.tableDice(p, "partie", DICE_PRIZE);
      case "apero": {
        const all = this.around(p);
        this.payMany(all.map((o) => ({ from: o, to: null, amount: BALLOT })), NAMES.ballot.toLowerCase(), true);
        if (this.house) this.startVote(day.name, day.rule, { v: "apero" });
        return;
      }
      case "heure":
        return this.clock(p);
      case "paie":
        return next({ t: "payday", p: id });
      case "malus":
      case "bonus":
        return next({ t: "luck", p: id, deck: day.kind });
      case "mini":
        return next({ t: "mini", p: id });
      case "soldes":
        return next({ t: "deal", p: id, discount: 0.2, penalty: 10, from: day.name });
      case "fisc":
        return this.pay(p, null, Math.ceil((Math.max(0, p.cash) * 0.05) / 10) * 10, `contrôle fiscal, 5 % de ${p.cash}`);
      case "cafe":
        // Le bonus d'abord, la blague ensuite.
        return next({ t: "luck", p: id, deck: "bonus" }, { t: "joke", p: id });
      case "empoisonne": {
        const left = this.around(p)[1];
        if (!left) return;
        return this.ask(left, day.name, `${left.name}, à toi de choisir : ${p.name} te donne ${GIFT}, ou pioche un mauvais ${NAMES.anEvent}.`, [
          { id: "recevoir", label: `Recevoir ${GIFT} de ${p.name}` },
          { id: "malus", label: `${p.name} pioche un mauvais ${NAMES.anEvent}` },
        ], { c: "empoisonne", target: id });
      }
      case "banque":
        return this.ask(p, day.name, `Emprunte ${LOAN}, ou rends un prêt sans attendre le 31.`, this.bankOptions(p), { c: "banque" });
    }
  }

  bankOptions(p: JPlayer): Option[] {
    return [...(p.loans.length && p.cash >= LOAN ? [{ id: "rembourser", label: `Rendre un prêt (${LOAN})` }] : []), { id: "rien", label: "Rien, merci" }];
  }

  /** Tout le monde recule d'un jour et joue sa nouvelle case, à partir de celui qui est tombé dessus. */
  clock(p: JPlayer): void {
    const days = daysOf(this.house);
    const moves: { p: string; from: number; to: number }[] = [];
    const again: string[] = [];
    const tasks: Task[] = [];
    for (const q of this.around(p)) {
      if (q.finished) continue;
      if (q.pos === 0) {
        again.push(q.id);
        tasks.push({ t: "again", p: q.id });
        continue;
      }
      const from = q.pos;
      q.pos--;
      if (days[q.pos]!.kind === "heure") q.pos--;
      moves.push({ p: q.id, from, to: q.pos });
      if (q.pos > 0) tasks.push({ t: "land", p: q.id });
    }
    this.emit({ e: "clock", p: p.id, moves, again });
    this.s.queue.unshift(...tasks);
  }

  /** Toute la table lance, joueurs qui ont fini compris ; les ex æquo relancent. */
  tableDice(first: JPlayer, why: "partie" | "commission", prize: number): void {
    const rounds: { p: string; d: number }[][] = [];
    let left = this.around(first);
    while (left.length > 1 && rounds.length < 12) {
      const round = left.map((q) => ({ p: q.id, d: this.die(q) }));
      rounds.push(round);
      const top = Math.max(...round.map((x) => x.d));
      left = left.filter((_, k) => round[k]!.d === top);
    }
    const winner = left[0]!;
    this.emit({ e: "table", why, rounds, winner: winner.id, prize });
    this.pay(null, winner, prize, why === "partie" ? NAMES.dice.toLowerCase() : "commission");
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
      this.under(p, [i]);
      return this.emit({ e: "info", text: `${p.name} a déjà cette assurance : la carte retourne sous le paquet.` });
    }
    this.ask(p, c.titre, `${mailRule(c)}`, [{ id: "prendre", label: `S'assurer (${c.montant} le 31)` }, { id: "refuser", label: "Non merci" }], { c: "cover", card: i });
  }

  offerDeal(p: JPlayer, discount: number, penalty: number, from?: string): void {
    const i = this.draw("affaires");
    if (i === undefined) return this.emit({ e: "info", text: `Toutes les ${NAMES.deals} sont déjà en main : rien à proposer.` });
    const c = DEALS[i]!;
    const cost = Math.round(c.prix_achat * (1 - discount));
    this.emit({ e: "card", p: p.id, deck: "affaires", title: c.titre, text: c.texte });
    this.ask(p, from ? `${from} : ${c.titre}` : c.titre, `Achat ${cost}${cost < c.prix_achat ? ` au lieu de ${c.prix_achat}` : ""}, valeur réelle ${c.prix_revente}. À vendre en t'arrêtant sur « ${NAMES.sell} ». Gardée jusqu'à la fin, elle ne vaut rien.`, [
      { id: "acheter", label: `Acheter (${cost})` },
      { id: "refuser", label: penalty ? `Refuser (${penalty} de regrets)` : "Refuser" },
    ], { c: "buy", card: i, price: cost, refusePenalty: penalty });
  }

  offerSell(p: JPlayer): void {
    if (!p.deals.length) return this.emit({ e: "info", text: `${p.name} n'a aucune ${NAMES.aDeal} à vendre.` });
    this.ask(p, NAMES.sell, `Vends une de tes ${NAMES.deals} à la banque. Ensuite, chacun lance le dé : le plus haut touche la commission.`, [
      ...p.deals.map((d, k) => ({ id: String(k), label: `${DEALS[d]!.titre} (${DEALS[d]!.prix_revente})` })),
      { id: "rien", label: "Ne rien vendre" },
    ], { c: "sell" });
  }

  // --- Jour de paye ---------------------------------------------------------------------

  /** Étapes 1 et 2, puis les dettes dans l'ordre : intérêts, factures, prêts échus. */
  payday(p: JPlayer): void {
    const S = this.s.settings;
    this.cover(p);
    while (p.billCancels > 0 && p.mail.some(isBill)) {
      p.billCancels--;
      this.discard(p, [this.worstBill(p)!]);
    }
    const earned = Math.floor(((p.savings - p.lateSavings) * SAVINGS_RATE) / 100);
    p.cash += S.payday + earned;
    p.noBorrow = loansDue(p) > 0;
    this.emit({ e: "payday", p: p.id, salary: S.payday, earned, bills: billsOf(p), interest: interestOf(p, S), due: loansDue(p) * LOAN, month: p.month });
    this.settle(p, "interest");
  }

  worstBill(p: JPlayer): number | undefined {
    return p.mail.filter(isBill).sort((a, b) => price(b) - price(a))[0];
  }

  private owed(p: JPlayer, due: Due): number {
    return due === "interest" ? interestOf(p, this.s.settings) : due === "bills" ? billsOf(p) : loansDue(p) * LOAN;
  }

  /** Paie ce qui est dû à partir de l'étape `from` ; s'il manque de l'argent, le joueur doit en trouver. */
  settle(p: JPlayer, from: Due): void {
    const steps: Due[] = ["interest", "bills", "loans"];
    for (const due of steps.slice(steps.indexOf(from))) {
      const amount = this.owed(p, due);
      if (p.cash < amount) {
        this.s.stage = { k: "need", who: p.id, due, amount };
        if (Object.values(rescues(this.s, p, amount)).some(Boolean)) return this.emit({ e: "need", p: p.id, due, missing: amount - p.cash });
        return this.broke(p);
      }
      if (due === "bills") {
        p.premiums = [];
        p.arrears = 0;
        this.discard(p, p.mail.filter(isBill));
      }
      if (!amount) continue;
      if (due === "loans") this.repay(p, loansDue(p), true);
      else this.pay(p, null, amount, due === "interest" ? "intérêts des prêts" : "factures du mois");
    }
    // Étapes 5 et 6 : rendre, épargner ou retirer n'a plus de sens au dernier jour de la partie.
    if (p.month >= this.s.settings.months || this.rushed(p)) return this.turnMonth(p);
    this.s.stage = { k: "payday", who: p.id };
  }

  private rushed(p: JPlayer): boolean {
    return p.lastTurns !== null && p.lastTurns <= 0;
  }

  /** Étapes 7 et 8 : billets, cartes postales et publicités rendus, puis retour au Départ. */
  turnMonth(p: JPlayer): void {
    const S = this.s.settings;
    this.s.stage = { k: "done" };
    this.under(p, held(p, "loterie"));
    this.discard(p, held(p, "postale", "publicite"));
    p.lateSavings = 0;
    p.noBorrow = false;
    if (p.month < S.months) {
      p.month++;
      this.emit({ e: "move", p: p.id, from: p.pos, to: 0 });
      p.pos = 0;
      if (this.rushed(p)) this.rushHome(p);
      return;
    }
    p.finished = true;
    this.s.decks.affaires.push(...p.deals.splice(0));
    this.emit({ e: "done", p: p.id });
    this.lastCall(p);
  }

  /** Il ne peut plus payer : il se retire, et rend tout à la banque. */
  broke(p: JPlayer): void {
    this.emit({ e: "broke", p: p.id });
    p.broke = true;
    this.s.stage = { k: "done" };
    this.retire(p);
  }

  /** Sort de la partie : ses cartes et ses prêts retournent à la banque. */
  retire(p: JPlayer): void {
    const s = this.s;
    p.left = true;
    p.leftAt = 1 + s.players.filter((q) => q.leftAt !== null).length;
    s.decks.affaires.push(...p.deals.splice(0));
    this.discard(p, [...p.mail]);
    Object.assign(p, { loans: [], premiums: [], arrears: 0, cash: 0, savings: 0, lateSavings: 0, freeLoan: 0 });
    s.queue = s.queue.filter((t) => t.p !== p.id);
    if (s.players.filter((q) => !q.left).length <= 1) this.endGame();
  }

  // --- Enchères ------------------------------------------------------------------------

  startAuction(p: JPlayer, item: SaleItem, card: number, due: Due): void {
    const active = this.others(p).filter((o) => !o.finished && o.cash >= AUCTION_STEP).map((o) => o.id);
    this.s.stage = { k: "auction", seller: p.id, item, card, bid: 0, bidder: null, active, deadline: this.ctx.now + AUCTION_MS, due };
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
      (winner?.deals ?? this.s.decks.affaires).push(st.card);
    } else if (winner) {
      this.drop(seller, [st.card]);
      winner.mail.push(st.card);
    } else this.under(seller, [st.card]);
    this.emit({ e: "sold", seller: seller.id, p: winner?.id ?? null, item: st.item, card: st.card, amount });
    if (winner) this.cover(winner);
    this.settle(seller, st.due);
  }

  // --- Règles maison -------------------------------------------------------------------

  luck(p: JPlayer, deck: "malus" | "bonus"): void {
    const i = this.draw(deck)!;
    const c = (deck === "malus" ? MALUS : BONUS)[i]!;
    this.emit({ e: "card", p: p.id, deck, title: c.titre, text: c.texte, rule: luckRule(c.effet) });
    this.applyLuck(p, c.effet, c.titre);
  }

  /** Pause café, après le bonus. */
  joke(p: JPlayer): void {
    const d = this.die(p);
    const flat = d <= 2;
    this.emit({ e: "dice", p: p.id, d: [d], why: "blague de la pause café", result: `${d}, ${flat ? "elle tombe à plat : 2 cases en arrière" : "tout le monde rit"}` });
    if (flat) this.moveBy(p, -2);
  }

  applyLuck(p: JPlayer, f: LuckEffect, why: string): void {
    if (f.montant && f.montant > 0) this.pay(null, p, f.montant, why);
    if (f.montant && f.montant < 0) this.pay(p, null, -f.montant, why);
    if (f.passer_tour) p.skip += f.passer_tour;
    if (f.donner_aux_autres) this.payMany(this.others(p).map((o) => ({ from: p, to: o, amount: f.donner_aux_autres! })), why);
    if (f.prendre_aux_autres) this.collect(p, f.prendre_aux_autres, why);
    if (f.annuler_facture) {
      const worst = this.worstBill(p);
      if (worst !== undefined) {
        this.discard(p, [worst]);
        this.emit({ e: "info", text: `${p.name} n'aura pas à payer « ${MAIL[worst]!.titre} ».` });
      } else p.billCancels++;
    }
    if (f.pret_banque) {
      p.freeLoan += f.pret_banque;
      p.cash += f.pret_banque;
      this.emit({ e: "loan", p: p.id, amount: f.pret_banque, free: true });
    }
    // Hors de son tour (changement d'heure), rejouer n'a pas de sens.
    if (f.rejouer) p === this.cur ? (this.s.extraTurn = true) : this.emit({ e: "info", text: `${p.name} rejouera… à son tour.` });
    if (f.reculer) this.moveBy(p, -f.reculer);
    if (f.avancer) this.advance(p, f.avancer);
  }

  startVote(title: string, text: string, ctx: VoteCtx, candidates?: string[], voters?: string[]): void {
    const alive = this.s.players.filter((x) => !x.left).map((x) => x.id);
    this.s.stage = { k: "vote", title, text, voters: voters ?? alive, candidates: candidates ?? alive, votes: {}, ctx };
  }

  /** Le premier arrivé ferme la marche : personne ne joue seul pendant dix tours. */
  lastCall(p: JPlayer): void {
    const late = this.others(p).filter((o) => !o.finished && o.lastTurns === null);
    if (!this.house || !late.length) return;
    for (const o of late) o.lastTurns = LAST_TURNS;
    this.emit({ e: "lastcall", p: p.id, turns: LAST_TURNS });
  }

  /** Plus de tours : ses paies restantes tombent d'un coup, factures et intérêts compris. */
  rushHome(p: JPlayer): void {
    this.emit({ e: "info", text: `${p.name} n'a plus de tours : la fin du mois tombe.` });
    this.moveBy(p, 31);
    this.s.queue.unshift({ t: "payday", p: p.id });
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
          const d = this.die(o);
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
      const [a, b] = [player(this.s, st.a)!, player(this.s, st.b)!];
      const [da, db] = this.duel(a, b);
      winner = da > db ? st.a : st.b;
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

  resolveChoice(who: JPlayer, st: Extract<Stage, { k: "choice" }>, option: string): string | null {
    if (!st.options.some((o) => o.id === option)) return "Option inconnue.";
    const cx = st.ctx;
    if (cx.c === "buy" && option === "acheter" && who.cash < cx.price) return `Il te manque ${cx.price - who.cash} : retire de ton livret ou emprunte, puis achète.`;
    this.s.stage = { k: "done" };
    switch (cx.c) {
      case "buy":
        if (option === "acheter") {
          who.cash -= cx.price;
          who.deals.push(cx.card);
          this.emit({ e: "deal", p: who.id, card: cx.card, price: cx.price, sold: false });
          break;
        }
        this.s.decks.affaires.push(cx.card);
        this.pay(who, null, cx.refusePenalty, "regrets des soldes");
        break;
      case "sell": {
        if (option === "rien") break;
        const [card] = who.deals.splice(Number(option), 1) as [number];
        who.cash += DEALS[card]!.prix_revente;
        this.s.decks.affaires.push(card);
        this.emit({ e: "deal", p: who.id, card, price: DEALS[card]!.prix_revente, sold: true });
        this.tableDice(who, "commission", commission(card));
        break;
      }
      case "cover":
        if (option === "prendre") {
          who.premiums.push(cx.card);
          this.emit({ e: "cover", p: who.id, card: cx.card });
          this.cover(who);
        } else this.under(who, [cx.card]);
        break;
      case "empoisonne": {
        const target = player(this.s, cx.target)!;
        if (option === "recevoir") this.pay(target, who, GIFT, "cadeau empoisonné");
        else this.luck(target, "malus");
        break;
      }
      case "banque":
        if (option === "rembourser") {
          this.repay(who, 1);
        }
        break;
      case "duel": {
        const p = who;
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
        const [a, b] = this.duel(p, o);
        const [w, l] = a > b ? [p, o] : [o, p];
        this.emit({ e: "dice", p: p.id, d: [a, b], why: `duel contre ${o.name}`, result: versus(p, a, o, b, `${w.name} l'emporte`) });
        // Le gagnant peut avoir déjà fini : une transaction ne lui servirait plus.
        if (cx.game === 0 && !w.finished) this.offerDeal(w, 0.5, 0, MINI_GAMES[0]!.nom);
        else if (cx.game === 4) this.pay(l, w, 40, "verdict du tribunal");
        break;
      }
    }
    return null;
  }

  /** Un dé chacun, jusqu'à les départager. */
  duel(p: JPlayer, o: JPlayer): [number, number] {
    let a = 0;
    let b = 0;
    for (let k = 0; a === b && k < 30; k++) {
      a = this.die(p);
      b = this.die(o);
    }
    return a === b ? [a + 1, b] : [a, b];
  }

  // --- Tours -----------------------------------------------------------------------------

  roll(): void {
    const p = this.cur;
    const d = this.die(p);
    this.s.dice = [d];
    this.emit({ e: "dice", p: p.id, d: [d], why: "déplacement" });
    this.s.stage = { k: "done" };
    this.advance(p, d);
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
    } else if (st.k === "auction") {
      if (st.seller === pid) this.s.stage = { k: "done" };
      else {
        st.active = st.active.filter((x) => x !== pid);
        if (st.bidder === pid) Object.assign(st, { bidder: null, bid: 0 });
        this.checkAuction();
      }
    } else if (st.k === "need" || st.k === "payday") {
      if (st.who === pid) this.s.stage = { k: "done" };
    } else if (st.k === "choice") {
      if (st.ctx.c === "empoisonne" && st.ctx.target === pid) st.options = [];
      st.options = st.options.filter((o) => o.id !== pid);
      if (st.who === pid || !st.options.length) this.s.stage = { k: "done" };
    }
  }

  /** Passe au joueur suivant (tours passés, joueurs finis), ou termine la partie. */
  nextTurn(): void {
    const s = this.s;
    s.dice = null;
    const p = this.cur;
    if (s.extraTurn && !p.finished && !p.left) {
      s.extraTurn = false;
      return this.startTurn();
    }
    s.extraTurn = false;
    if (p.lastTurns !== null && !p.finished && !p.left && --p.lastTurns <= 0) {
      this.rushHome(p);
      return this.drain();
    }
    this.closeMonth();
    const n = s.players.length;
    for (let guard = 0; guard < n * 12; guard++) {
      if (s.players.every((q) => q.finished || q.left)) return this.endGame();
      s.turn = (s.turn + 1) % n;
      const q = this.cur;
      if (q.finished || q.left) continue;
      if (q.skip > 0) {
        q.skip--;
        this.emit({ e: "skip", p: q.id });
        continue;
      }
      break;
    }
    this.startTurn();
  }

  /**
   * Chacun avance à son rythme ; quand le dernier a touché sa paie, le mois est clos pour tout le monde. Règles maison : le plus
   * endetté joue alors en premier (personne n'attend, il gagne juste la main).
   */
  closeMonth(): void {
    const s = this.s;
    const active = s.players.filter((p) => !p.left && !p.finished);
    if (!active.length) return;
    const month = Math.min(...active.map((p) => p.month));
    if (month <= s.month) return;
    s.month = month;
    const first = this.house ? active.filter((p) => debt(p) > 0 && p.skip === 0).sort((a, b) => debt(b) - debt(a) || a.cash - b.cash)[0] : undefined;
    if (first) s.turn = (s.players.indexOf(first) - 1 + s.players.length) % s.players.length;
    this.emit({ e: "month", month, first: first?.id ?? null });
  }

  startTurn(): void {
    this.s.stage = { k: "roll" };
    this.s.turnCount++;
    this.emit({ e: "turn", p: this.cur.id });
  }

  /** Les plus riches d'abord ; ceux qui se sont retirés, du dernier parti au premier. */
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
    if (st.k === "choice" && st.ctx.c === "banque") st.options = g.bankOptions(p);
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
      if (st.k !== "payday" || st.who !== pid) return err(st.k === "need" && st.who === pid ? "Règle d'abord ce que tu dois." : "Rien à terminer.");
      g.turnMonth(p);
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
      retry();
      break;
    }
    case "withdraw":
      if (!handsOn(s, pid)) return err("Ton livret s'ouvre pendant ton tour.");
      if (move.amount > p.savings) return err("Ton livret ne contient pas cette somme.");
      if (p.cash + move.amount < WITHDRAW_FEE) return err(`Chaque retrait coûte ${WITHDRAW_FEE} : retire davantage.`);
      g.withdraw(p, move.amount);
      retry();
      break;
    case "borrow": {
      if (!handsOn(s, pid)) return err("Emprunte pendant ton tour.");
      const no = loanRefusal(s, p);
      if (no) return err(no);
      g.borrow(p);
      retry();
      break;
    }
    case "repay":
      if (st.k !== "payday" || st.who !== pid) return err("Les prêts se rendent le jour de paye.");
      if (move.loans > p.loans.length) return err("Tu n'as pas autant de prêts.");
      if (p.cash < move.loans * LOAN) return err("Pas assez d'argent.");
      g.repay(p, move.loans);
      break;
    case "gamble": {
      if (!handsOn(s, pid)) return err("Joue cette carte pendant ton tour.");
      const no = gambleRefusal(s, p);
      if (no) return err(no);
      if (move.amount >= MAX_STAKE) return err(`Mise moins de ${MAX_STAKE}.`);
      if (move.amount > p.cash) return err("Tu n'as pas cette somme.");
      g.gamble(p, move.amount);
      retry();
      break;
    }
    case "auction": {
      if (st.k !== "need" || st.who !== pid) return err("Les enchères sont pour qui ne peut pas payer, le 31.");
      if (!rescues(s, p, st.amount).sell) return err("Tu peux encore payer avec ton livret ou un prêt.");
      const card = (move.item === "deal" ? p.deals : covers(p))[move.index];
      if (card === undefined) return err("Tu n'as pas cette carte.");
      g.startAuction(p, move.item, card, st.due);
      g.drain();
      break;
    }
    case "bid":
      if (st.k !== "auction") return err("Pas d'enchère en cours.");
      if (!st.active.includes(pid)) return err("Tu ne participes pas, ou plus, à cette enchère.");
      if (move.amount < nextBid(st)) return err(`Mise minimale : ${nextBid(st)}.`);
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
    case "giveup": {
      if (st.k !== "need" || st.who !== pid) return err("Rien ne t'oblige à te retirer.");
      const left = rescues(s, p, st.amount);
      if (left.withdraw || left.borrow || left.sell) return err("Il te reste de quoi trouver de l'argent.");
      g.broke(p);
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
  }
  return { ok: true, ...finish(g) };
}

function finish(g: Engine): { state: JState; events: JEvent[] } {
  g.s.log = [...g.s.log, ...g.ev].slice(-LOG_SIZE);
  return { state: g.s, events: g.ev };
}

/** Fin d'une enchère à l'échéance. */
export function tick(state: JState, ctx: Ctx): { state: JState; events: JEvent[] } | null {
  if (state.ended || state.stage.k !== "auction" || ctx.now < state.stage.deadline) return null;
  const g = new Engine(structuredClone(state), ctx);
  g.checkAuction();
  g.drain();
  return finish(g);
}

/** Décale l'échéance d'une enchère après une pause. */
export function shiftTime(state: JState, ms: number): JState {
  return state.stage.k === "auction" ? { ...state, stage: { ...state.stage, deadline: state.stage.deadline + ms } } : state;
}

/** Joueurs dont la partie attend une décision. */
export function waitingFor(s: Pick<JState, "ended" | "stage" | "players" | "turn">): string[] {
  const st = s.stage;
  if (s.ended) return [];
  if (st.k === "choice" || st.k === "need" || st.k === "payday") return [st.who];
  if (st.k === "auction") return st.active.filter((id) => id !== st.bidder);
  if (st.k === "vote") return st.voters.filter((v) => !st.votes[v]);
  if (st.k === "rps") return [st.a, st.b].filter((v) => !st.picks[v]);
  return [current(s).id];
}

/** De quoi sortir d'un 31 difficile, du moins coûteux au plus coûteux. */
export function needMove(s: Table, p: JPlayer, st: Extract<Stage, { k: "need" }>): JourDePaieMove {
  const can = rescues(s, p, st.amount);
  const missing = st.amount - p.cash;
  if (can.withdraw && savedEnough(p, st.amount)) return { k: "withdraw", amount: missing + WITHDRAW_FEE };
  if (can.borrow) return { k: "borrow" };
  // Livret trop maigre pour payer, mais assez garni pour que la banque refuse : il se vide, puis on emprunte.
  if (can.withdraw && !can.sell) return { k: "withdraw", amount: p.savings };
  if (can.sell) {
    const worth = [...p.deals.map((c, index) => ({ item: "deal" as const, index, v: fairValue("deal", c) })), ...covers(p).map((c, index) => ({ item: "cover" as const, index, v: fairValue("cover", c) }))].sort((a, b) => a.v - b.v);
    const { item, index } = worth.find((x) => x.v >= missing) ?? worth.at(-1)!;
    return { k: "auction", item, index };
  }
  if (can.withdraw) return { k: "withdraw", amount: p.savings };
  if (can.gamble) return { k: "gamble", amount: Math.min(p.cash, MAX_STAKE - 10) };
  return { k: "giveup" };
}

/** Coup prudent pour un absent : ni achat, ni assurance, ni enchère ; il vend, règle ses dettes et rend ses prêts s'il le peut. */
export function autoMove(s: Table & Pick<JState, "turn" | "ended">, pid: string, ctx: Ctx): JourDePaieMove | null {
  const st = s.stage;
  const p = player(s, pid);
  if (!p || !waitingFor(s).includes(pid)) return null;
  switch (st.k) {
    case "choice": {
      if (st.ctx.c === "sell") {
        const best = p.deals.reduce((a, d, k) => (DEALS[d]!.prix_revente > DEALS[p.deals[a]!]!.prix_revente ? k : a), 0);
        return { k: "choose", option: String(best) };
      }
      const safe = ["refuser", "rien", "recevoir"].find((id) => st.options.some((o) => o.id === id));
      return { k: "choose", option: safe ?? st.options[0]!.id };
    }
    case "need":
      return needMove(s, p, st);
    case "payday": {
      const loans = Math.min(p.loans.length, Math.floor((p.cash - 500) / LOAN));
      return loans > 0 ? { k: "repay", loans } : { k: "end" };
    }
    case "auction":
      return { k: "pass" };
    case "vote": {
      const c = st.candidates.filter((x) => x !== pid);
      return { k: "vote", for: c[ctx.rng(c.length)] ?? st.candidates[0]! };
    }
    case "rps":
      return { k: "rps", pick: (["pierre", "feuille", "ciseaux"] as const)[ctx.rng(3)]! };
    default:
      return { k: "roll" };
  }
}

export function autoPlay(s: JState, pid: string, ctx: Ctx): { state: JState; events: JEvent[] } | null {
  const m = autoMove(s, pid, ctx);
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
  // La transaction qu'on lui proposait retourne sous le paquet.
  const st = s.stage;
  if (st.k === "choice" && st.who === pid && st.ctx.c === "buy") s.decks.affaires.push(st.ctx.card);
  g.retire(player(s, pid)!);
  if (!s.ended) {
    g.dropFromStage(pid);
    if (s.players[s.turn]!.id === pid && s.stage.k === "roll") s.stage = { k: "done" };
    g.drain();
  }
  return finish(g);
}
