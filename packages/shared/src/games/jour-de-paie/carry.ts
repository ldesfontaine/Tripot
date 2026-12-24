import { z } from "zod";
import { byPlayer, cash, delta, everyone, int, named, perTable, unique, words } from "../../carry/shapes.js";
import type { Carriable } from "../../carry/types.js";
import type { GamePlayer } from "../types.js";
import { DAYS } from "./board.js";
import { DEALS, MAIL, NEWS } from "./cards.js";
import { jourDePaieGame } from "./definition.js";
import { LOAN_CARDS, covers, type JEvent, type JState, type JView, type Stage } from "./engine.js";
import type { JourDePaieSettings } from "./settings.js";

/*
 * Jour de paie, porté par un ami : la relecture de l'état qui voyage, et de la vue et des événements qu'il envoie. L'ordre des pioches voyage aussi : celui
 * qui porte, et celui qui prendrait la suite, peuvent le lire. L'écran le dit avant de confier la partie.
 */

const day = int(0, DAYS.length - 1);
const die = int(1, 6);
const deal = int(0, DEALS.length - 1);
const letter = int(0, MAIL.length - 1);
const news = int(0, NEWS.length - 1);
const item = z.enum(["deal", "cover"]);
const deckName = z.enum(["courrier", "affaires", "nouvelles"]);
const due = z.enum(["interest", "bills"]);
const when = z.number().min(0).max(1e14);
const hand = <T extends z.ZodType<number>>(card: T, max: number) => z.array(card).max(max).refine(unique);
const cardOf = (kind: "deal" | "cover", card: number): boolean => card < (kind === "deal" ? DEALS : MAIL).length;

const shapes = perTable((who, seats) => {
  const few = z.array(who).max(seats).refine(unique);
  const p = { p: who };
  const roll = z.strictObject({ p: who, d: die });
  const pay = { from: who.nullable(), to: who.nullable(), amount: cash };
  const stage: z.ZodType<Stage> = z.discriminatedUnion("k", [
    z.strictObject({ k: z.literal("roll") }),
    z.strictObject({ k: z.literal("done") }),
    z.strictObject({
      k: z.literal("choice"), who, title: words(80), text: words(400), options: z.array(z.strictObject({ id: z.string().regex(/^[a-z0-9]{1,20}$/), label: words(120) })).min(1).max(40),
      ctx: z.discriminatedUnion("c", [z.strictObject({ c: z.literal("buy"), card: deal, price: cash }), z.strictObject({ c: z.literal("sell") }), z.strictObject({ c: z.literal("cover"), card: letter })]),
    }),
    z.strictObject({ k: z.literal("need"), who, due, amount: cash }),
    z.strictObject({ k: z.literal("payday"), who }),
    z.strictObject({ k: z.literal("auction"), seller: who, item, card: int(0, 999), bid: cash, bidder: who.nullable(), active: few, deadline: when, back: z.enum(["payday", "interest", "bills"]) }).refine((a) => cardOf(a.item, a.card)),
    z.strictObject({ k: z.literal("lottery"), ...p, picks: byPlayer(who, die), waiting: few, deadline: when }),
    z.strictObject({ k: z.literal("ended") }),
  ]);
  const event: z.ZodType<JEvent> = z.discriminatedUnion("e", [
    z.strictObject({ e: z.literal("turn"), ...p }),
    z.strictObject({ e: z.literal("dice"), ...p, d: die }),
    z.strictObject({ e: z.literal("commission"), rounds: z.array(z.array(roll).min(1).max(seats)).min(1).max(12), winner: who, prize: cash }),
    z.strictObject({ e: z.literal("pick"), ...p, n: int(0, 6) }),
    z.strictObject({ e: z.literal("lottery"), bets: byPlayer(who, die), rolls: z.array(roll).min(1).max(60), winner: who, prize: cash }).refine((l) => l.winner in l.bets),
    z.strictObject({ e: z.literal("jackpot"), ...p, amount: cash }),
    z.strictObject({ e: z.literal("move"), ...p, from: day, to: day }),
    z.strictObject({ e: z.literal("clock"), ...p, moves: z.array(z.strictObject({ p: who, from: day, to: day })).max(seats), again: few }),
    z.strictObject({ e: z.literal("pay"), ...pay, why: words(), pot: z.boolean().optional() }),
    z.strictObject({ e: z.literal("pays"), list: z.array(z.strictObject(pay)).min(1).max(12), why: words().min(1), pot: z.boolean().optional() }),
    z.strictObject({ e: z.literal("month"), month: int(1, 99) }),
    z.strictObject({ e: z.literal("card"), ...p, deck: deckName, title: words(80), text: words(400), rule: words(400).optional() }),
    z.strictObject({ e: z.literal("deal"), ...p, card: deal, price: cash, sold: z.boolean() }),
    z.strictObject({ e: z.literal("loan"), ...p, amount: cash, auto: z.boolean().optional() }),
    z.strictObject({ e: z.literal("repay"), ...p, amount: cash }),
    z.strictObject({ e: z.literal("save"), ...p, amount: cash }),
    z.strictObject({ e: z.literal("withdraw"), ...p, amount: cash, fee: cash, auto: z.boolean().optional() }),
    z.strictObject({ e: z.literal("gamble"), ...p, d: die, stake: cash, won: z.boolean() }),
    z.strictObject({ e: z.literal("bill"), ...p, card: letter }),
    z.strictObject({ e: z.literal("covered"), ...p, card: letter }),
    z.strictObject({ e: z.literal("cover"), ...p, card: letter }),
    z.strictObject({ e: z.literal("payday"), ...p, salary: cash, earned: cash, bills: cash, interest: cash, month: int(0, 99) }),
    z.strictObject({ e: z.literal("need"), ...p, due, missing: cash }),
    z.strictObject({ e: z.literal("auction"), ...p, item, card: int(0, 999) }).refine((a) => cardOf(a.item, a.card)),
    z.strictObject({ e: z.literal("bid"), ...p, amount: cash }),
    z.strictObject({ e: z.literal("sold"), seller: who, p: who.nullable(), item, card: int(0, 999), amount: cash }).refine((a) => cardOf(a.item, a.card)),
    z.strictObject({ e: z.literal("done"), ...p }),
    z.strictObject({ e: z.literal("auto"), ...p }),
    z.strictObject({ e: z.literal("info"), text: words() }),
    z.strictObject({ e: z.literal("end"), winner: who }),
  ]);
  const player = z.strictObject({
    id: who, name: z.string().max(64), color: z.number(), cash, savings: cash, lateSavings: cash, loans: z.array(int(1, 99)).max(LOAN_CARDS), pos: day, month: int(1, 99), finished: z.boolean(),
    deals: hand(deal, DEALS.length), mail: hand(letter, MAIL.length), premiums: z.array(letter).max(MAIL.length), arrears: cash, left: z.boolean(), leftAt: int(0, 1e6).nullable(),
  });
  const common = {
    v: z.literal(3),
    settings: z.unknown(),
    players: z.array(player).length(seats),
    turn: int(0, seats - 1),
    turnCount: int(0, 1e6),
    month: int(1, 99),
    stage,
    pot: cash,
    ended: z.strictObject({ winner: who, ranking: few, scores: byPlayer(who, delta) }).nullable(),
    log: z.array(event).max(220),
  };
  const piles = z.strictObject({ courrier: hand(letter, MAIL.length), affaires: hand(deal, DEALS.length), nouvelles: hand(news, NEWS.length) });
  return {
    state: z.strictObject({ ...common, queue: z.array(z.strictObject({ p: who, t: z.enum(["land", "mail", "news", "deal", "sell", "payday", "again"]) })).max(60), decks: piles, used: piles }),
    view: z.strictObject({ ...common, deckSizes: z.strictObject({ courrier: int(0, MAIL.length), affaires: int(0, DEALS.length), nouvelles: int(0, NEWS.length) }) }),
    events: z.array(event).max(300),
  };
});

/** Les réponses proposées sont celles du jeu : l'écran lit la carte que chacune désigne. */
function choices(s: Pick<JView, "players" | "stage">): boolean {
  if (s.stage.k !== "choice") return true;
  const { who, ctx, options } = s.stage;
  const ids = options.map((o) => o.id);
  if (ctx.c !== "sell") return unique(ids) && ids.every((id) => (ctx.c === "buy" ? ["acheter", "refuser"] : ["prendre", "refuser"]).includes(id));
  const hand = s.players.find((p) => p.id === who)!.deals.length;
  return unique(ids) && ids.every((id) => id === "refuser" || (/^\d{1,3}$/.test(id) && Number(id) < hand));
}

/** Ce que les règles tiennent toujours pour vrai, et dont le moteur dépend pour ne pas tourner en rond. */
function sound(s: Pick<JView, "players" | "turn" | "ended" | "stage">, seats: readonly GamePlayer[]): boolean {
  if (!everyone(s.players.map((p) => p.id), seats) || (s.stage.k === "ended") !== (s.ended !== null)) return false;
  if (!s.ended && (s.stage.k === "done" || s.players.every((p) => p.finished || p.left))) return false;
  if (s.players.reduce((n, p) => n + p.loans.length, 0) > LOAN_CARDS || !choices(s)) return false;
  return s.players.every((p) => p.lateSavings <= p.savings && p.premiums.every((c) => covers({ mail: [c] }).length));
}

/** Aucune carte perdue ni en double : chacune est dans une pile, une main, ou proposée. */
function dealt(s: JState): boolean {
  const offered = s.stage.k === "choice" && s.stage.ctx.c === "buy" ? [s.stage.ctx.card] : [];
  const whole = (cards: number[], all: number): boolean => cards.length === all && unique(cards);
  return whole([...s.decks.affaires, ...s.used.affaires, ...s.players.flatMap((p) => p.deals), ...offered], DEALS.length) && whole([...s.decks.courrier, ...s.used.courrier, ...s.players.flatMap((p) => p.mail)], MAIL.length) && whole([...s.decks.nouvelles, ...s.used.nouvelles], NEWS.length);
}

function restore(copy: unknown, seats: readonly GamePlayer[], settings: unknown): JState | null {
  const read = shapes(seats).state.safeParse(copy);
  if (!read.success) return null;
  const s = read.data as JState;
  // Partie finie : le dernier départ a pu emporter la carte proposée, et plus personne ne pioche.
  return sound(s, seats) && (s.ended || dealt(s)) ? { ...s, settings: settings as JourDePaieSettings, players: s.players.map((p) => named(p, seats)) } : null;
}

function view(received: unknown, seats: readonly GamePlayer[], settings: unknown): JView | null {
  const read = shapes(seats).view.safeParse(received);
  if (!read.success) return null;
  const v = read.data as JView;
  return sound(v, seats) ? { ...v, settings: settings as JourDePaieSettings, players: v.players.map((p) => named(p, seats)) } : null;
}

export const jourDePaieCarry: Carriable<JState> = {
  def: jourDePaieGame,
  save: (s) => s,
  restore,
  view,
  events: (received, seats) => {
    const read = shapes(seats).events.safeParse(received);
    return read.success ? read.data : null;
  },
};
