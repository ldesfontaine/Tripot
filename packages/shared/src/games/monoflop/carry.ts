import { z } from "zod";
import { byPlayer, cash, delta, everyone, int, named, perTable, unique, words } from "../../carry/shapes.js";
import type { Carriable } from "../../carry/types.js";
import type { GamePlayer } from "../types.js";
import { MAX_LEVEL, SIZE, TILES, isBuyable } from "./board.js";
import { CARDS, type Deck } from "./cards.js";
import { monoflopGame } from "./definition.js";
import type { MEvent, MState, MView, Stage } from "./engine.js";
import { OfferSchema } from "./moves.js";
import type { MonoFlopSettings } from "./settings.js";

/*
 * MonoFlop, porté par un ami : la relecture de l'état qui voyage, et de la vue et des événements qu'il envoie. L'ordre des paquets voyage aussi : celui qui
 * porte, et celui qui prendrait la suite, peuvent le lire. L'écran le dit avant de confier la partie.
 */

const tile = int(0, SIZE - 1);
const level = int(0, MAX_LEVEL);
const lot = z.enum(["land", "estate", "build"]);
const deck = z.enum(["event", "custom"]);
const when = z.number().min(0).max(1e14);

const shapes = perTable((who, seats) => {
  const few = z.array(who).max(seats).refine(unique);
  const tiles = z.array(tile).max(SIZE).refine(unique);
  const trade = z.strictObject({ id: int(1, 1e6), from: who, to: who, give: OfferSchema, get: OfferSchema, pledged: tiles.optional() }).refine((t) => t.from !== t.to);
  /** Une vente ou une dette rend la main à l'étape d'avant ; jamais plus de quelques étages. */
  const stage = (deep: number): z.ZodType<Stage> => {
    const flat = [
      z.strictObject({ k: z.literal("roll") }),
      z.strictObject({ k: z.literal("buy"), tile: tile.refine((i) => isBuyable(i)) }),
      z.strictObject({ k: z.literal("done") }),
      z.strictObject({ k: z.literal("ended") }),
    ] as const;
    if (!deep) return z.discriminatedUnion("k", flat);
    const back = stage(deep - 1);
    return z.discriminatedUnion("k", [
      ...flat,
      z.strictObject({ k: z.literal("auction"), tile, lot, bid: cash, bidder: who.nullable(), active: few, deadline: when, sites: byPlayer(who, tile).optional(), free: z.boolean().optional(), back }),
      z.strictObject({ k: z.literal("debt"), p: who, debts: z.array(z.strictObject({ to: who.nullable(), amount: cash })).max(12), reason: words(), fine: z.boolean(), walk: int(0, 12).optional(), back }),
    ]);
  };
  const p = { p: who };
  const event: z.ZodType<MEvent> = z.discriminatedUnion("e", [
    z.strictObject({ e: z.literal("turn"), ...p, round: int(0, 1e6) }),
    z.strictObject({ e: z.literal("dice"), ...p, d: z.array(int(1, 6)).min(1).max(4), why: z.enum(["move", "escape", "card"]) }),
    z.strictObject({ e: z.literal("move"), ...p, from: tile, to: tile, steps: int(-SIZE, SIZE) }),
    z.strictObject({ e: z.literal("pay"), from: who.nullable(), to: who.nullable(), amount: cash, why: words(), pot: z.boolean().optional() }),
    z.strictObject({ e: z.literal("dry"), ...p, why: words(), due: cash, paid: cash }),
    z.strictObject({ e: z.literal("exempt"), ...p, why: words() }),
    z.strictObject({ e: z.literal("buy"), ...p, tile, price: cash }),
    z.strictObject({ e: z.literal("card"), ...p, deck, card: int(0, 99) }).refine((c) => c.card < CARDS[c.deck].length),
    z.strictObject({ e: z.literal("voucher"), ...p, v: z.literal("exit"), used: z.boolean() }),
    z.strictObject({ e: z.literal("camp"), ...p, doubles: z.boolean().optional() }),
    z.strictObject({ e: z.literal("free"), ...p, how: z.enum(["double", "bail", "exit", "served"]) }),
    z.strictObject({ e: z.literal("build"), ...p, tile, level }),
    z.strictObject({ e: z.literal("sell"), ...p, tile, level }),
    z.strictObject({ e: z.literal("pledge"), ...p, tile, on: z.boolean() }),
    z.strictObject({ e: z.literal("auction"), tile, lot, p: who.optional() }),
    z.strictObject({ e: z.literal("bid"), ...p, amount: cash }),
    z.strictObject({ e: z.literal("pass"), ...p }),
    z.strictObject({ e: z.literal("sold"), tile, lot, p: who.nullable(), amount: cash }),
    z.strictObject({ e: z.literal("offer"), trade }),
    z.strictObject({ e: z.literal("trade"), trade, how: z.enum(["accepted", "refused", "cancelled"]) }),
    z.strictObject({ e: z.literal("lapse"), trade, why: words() }),
    z.strictObject({ e: z.literal("debt"), ...p, amount: cash }),
    z.strictObject({ e: z.literal("bankrupt"), ...p, to: who.nullable(), tiles: tiles.optional(), freed: tiles.optional() }),
    z.strictObject({ e: z.literal("auto"), ...p }),
    z.strictObject({ e: z.literal("end"), winner: who.nullable(), reason: z.enum(["last", "rounds", "time"]) }),
  ]);
  const player = z.strictObject({ id: who, name: z.string().max(64), color: z.number(), cash, pos: tile, held: z.boolean(), nights: int(0, 9), vouchers: z.strictObject({ exit: int(0, 9) }), bankrupt: z.boolean() });
  const common = {
    v: z.literal(4),
    settings: z.unknown(),
    players: z.array(player).length(seats),
    tiles: z.array(z.strictObject({ owner: who.nullable(), level, pledged: z.boolean(), paid: z.boolean().optional() })).length(SIZE),
    turn: int(0, seats - 1),
    round: int(1, 1e6),
    dice: z.array(int(1, 6)).max(4).nullable(),
    doubles: int(0, 3),
    again: z.boolean(),
    stage: stage(4),
    pot: cash,
    bank: delta.optional(),
    exits: z.strictObject({ event: who.optional(), custom: who.optional() }),
    estate: tiles,
    sitOut: few,
    trades: z.array(trade).max(60),
    nextTradeId: int(1, 1e6),
    startedAt: when,
    bankruptOrder: few,
    ended: z.strictObject({ winner: who.nullable(), ranking: few, reason: z.enum(["last", "rounds", "time"]) }).nullable(),
    log: z.array(event).max(220),
  };
  const cards = (d: Deck) => z.array(int(0, CARDS[d].length - 1)).max(CARDS[d].length).refine(unique);
  return { state: z.strictObject({ ...common, decks: z.strictObject({ event: cards("event"), custom: cards("custom") }) }), view: z.strictObject(common), events: z.array(event).max(300) };
});

/** Ce que les règles tiennent toujours pour vrai, et dont le moteur dépend pour ne pas tourner en rond. */
function sound(s: Pick<MView, "players" | "tiles" | "turn" | "ended" | "stage" | "exits">, seats: readonly GamePlayer[]): boolean {
  const alive = s.players.filter((p) => !p.bankrupt);
  if (!everyone(s.players.map((p) => p.id), seats) || alive.length < (s.ended ? 1 : 2) || (!s.ended && s.players[s.turn]!.bankrupt) || (s.stage.k === "ended") !== (s.ended !== null)) return false;
  if (s.players.some((p) => p.vouchers.exit !== Object.values(s.exits).filter((id) => id === p.id).length)) return false;
  return s.tiles.every((o, i) => (o.owner === null || isBuyable(i)) && (!o.level || (o.owner !== null && !o.pledged && TILES[i]!.kind === "land")));
}

function restore(copy: unknown, seats: readonly GamePlayer[], settings: unknown, ctx: { now: number }): MState | null {
  const read = shapes(seats).state.safeParse(copy);
  if (!read.success) return null;
  const s = read.data as MState;
  // Une partie commencée avant la caisse limitée n'en a pas, quoi que disent les réglages : elle continue sans.
  if (!sound(s, seats)) return null;
  // Aucune carte en double ni perdue.
  for (const d of ["event", "custom"] as const) if (s.decks[d].length + (s.exits[d] ? 1 : 0) !== CARDS[d].length) return null;
  return { ...s, settings: settings as MonoFlopSettings, startedAt: Math.min(s.startedAt, ctx.now), players: s.players.map((p) => named(p, seats)) };
}

function view(received: unknown, seats: readonly GamePlayer[], settings: unknown): MView | null {
  const read = shapes(seats).view.safeParse(received);
  if (!read.success) return null;
  const v = read.data as MView;
  return sound(v, seats) ? { ...v, settings: settings as MonoFlopSettings, players: v.players.map((p) => named(p, seats)) } : null;
}

export const monoflopCarry: Carriable<MState> = {
  def: monoflopGame,
  save: (s) => s,
  restore,
  view,
  events: (received, seats) => {
    const read = shapes(seats).events.safeParse(received);
    return read.success ? read.data : null;
  },
};
