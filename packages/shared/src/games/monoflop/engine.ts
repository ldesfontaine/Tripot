import { announceAuto, type AutoEvent } from "../auto.js";
import type { GameCtx, GamePlayer } from "../types.js";
import {
  AUCTION_EXTEND_MS,
  AUCTION_MS,
  BAIL,
  CAFAT_MIN,
  CAFAT_PER_TILE,
  CAMP,
  CURRENCY,
  DOUBLE_BONUS,
  FINE,
  LEVEL_NAMES,
  MAX_LEVEL,
  PAROLE,
  REGION_BONUS,
  RUAMM,
  SIZE,
  SUGAR_TAX,
  TILES,
  TRIBE_MIN,
  TRIBE_SHARE,
  bidStep,
  builtValue,
  isBuyable,
  levelCost,
  minBid,
  pledgeOf,
  redeemOf,
  regionTiles,
  resaleOf,
  type Tile,
} from "./board.js";
import { CARDS, type CardEffect, type Deck, type Voucher } from "./cards.js";
import type { MonoFlopMove, Offer } from "./moves.js";
import type { MonoFlopSettings } from "./settings.js";

/*
 * Moteur de règles de MonoFlop. Fonctions pures : (état, coup, contexte) → nouvel état + événements.
 * Aucune E/S, aucun hasard caché : le hasard vient de ctx.rng (crypto côté serveur, graine en test).
 */

export interface MPlayer {
  id: string;
  name: string;
  color: number;
  cash: number;
  pos: number;
  /** Retenu au Camp Est, et nuits déjà passées. */
  held: boolean;
  nights: number;
  vouchers: Record<Voucher, number>;
  bankrupt: boolean;
}

export interface Owned {
  owner: string | null;
  /** 0 terrain nu, 1 case, 2 maison, 3 villa, 4 hôtel. */
  level: number;
  /** Mis en gage : ne rapporte rien. */
  pledged: boolean;
}

export interface Debt {
  to: string | null;
  amount: number;
}

export type Stage =
  | { k: "roll" }
  | { k: "buy"; tile: number }
  | { k: "auction"; tile: number; bid: number; bidder: string | null; active: string[]; deadline: number }
  /** fine : taxe ou amende (elle ira dans la cagnotte). */
  | { k: "debt"; debts: Debt[]; reason: string; fine: boolean }
  | { k: "bus"; options: number[] }
  | { k: "done" }
  | { k: "ended" };

export interface Trade {
  id: number;
  from: string;
  to: string;
  /** Ce que donne `from`, puis ce qu'il reçoit. */
  give: Offer;
  get: Offer;
}

export type EndReason = "last" | "rounds" | "time";

export type MEvent =
  | { e: "turn"; p: string; round: number }
  | { e: "dice"; p: string; d: number[]; why: "move" | "parole" | "card" | "police" }
  /** steps = 0 : trajet direct (bus, fourgon), sans passer par les cases. */
  | { e: "move"; p: string; from: number; to: number; steps: number }
  /** pot : le montant entre dans la cagnotte, ou en sort. */
  | { e: "pay"; from: string | null; to: string | null; amount: number; why: string; pot?: boolean }
  | { e: "buy"; p: string; tile: number; price: number }
  | { e: "card"; p: string; deck: Deck; card: number }
  | { e: "voucher"; p: string; v: Voucher; used: boolean }
  | { e: "camp"; p: string }
  | { e: "free"; p: string; how: "parole" | "bail" | "exit" | "served" }
  | { e: "build"; p: string; tile: number; level: number }
  | { e: "sell"; p: string; tile: number; level: number }
  | { e: "pledge"; p: string; tile: number; on: boolean }
  | { e: "auction"; tile: number }
  | { e: "bid"; p: string; amount: number }
  | { e: "pass"; p: string }
  | { e: "sold"; tile: number; p: string | null; amount: number }
  | { e: "offer"; trade: Trade }
  | { e: "trade"; trade: Trade; how: "accepted" | "refused" | "cancelled" }
  | { e: "debt"; p: string; amount: number }
  | { e: "bankrupt"; p: string; to: string | null }
  | AutoEvent
  | { e: "end"; winner: string | null; reason: EndReason };

export interface MState {
  v: 2;
  settings: MonoFlopSettings;
  players: MPlayer[];
  tiles: Owned[];
  turn: number;
  round: number;
  dice: number[] | null;
  stage: Stage;
  /** Cagnotte de la Place des Cocotiers. */
  pot: number;
  decks: Record<Deck, number[]>;
  trades: Trade[];
  nextTradeId: number;
  startedAt: number;
  bankruptOrder: string[];
  ended: { winner: string | null; ranking: string[]; reason: EndReason } | null;
  /** Terrain à soi sur lequel on s'est arrêté ce tour (on peut y construire). */
  landedOwn: number | null;
  /** Derniers événements (journal visible après reconnexion). */
  log: MEvent[];
}

/** Vue envoyée aux clients : l'ordre des paquets reste secret. */
export type MView = Omit<MState, "decks">;

export type Ctx = GameCtx;
export type MoveResult = { ok: true; state: MState; events: MEvent[] } | { ok: false; error: string };

const LOG_SIZE = 200;

function shuffle(n: number, rng: Ctx["rng"]): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = rng(i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export function createGame(players: GamePlayer[], settings: MonoFlopSettings, ctx: Ctx): MState {
  // L'ordre de jeu est tiré au sort.
  const order = shuffle(players.length, ctx.rng).map((i) => players[i]!);
  return {
    v: 2,
    settings,
    players: order.map((p) => ({ ...p, cash: settings.startingCash, pos: 0, held: false, nights: 0, vouchers: { exit: 0, rent: 0, build: 0 }, bankrupt: false })),
    tiles: TILES.map(() => ({ owner: null, level: 0, pledged: false })),
    turn: 0,
    round: 1,
    dice: null,
    stage: { k: "roll" },
    pot: 0,
    decks: { event: shuffle(CARDS.event.length, ctx.rng), custom: shuffle(CARDS.custom.length, ctx.rng) },
    trades: [],
    nextTradeId: 1,
    startedAt: ctx.now,
    bankruptOrder: [],
    ended: null,
    landedOwn: null,
    log: [{ e: "turn", p: order[0]!.id, round: 1 }],
  };
}

export function toView(s: MState): MView {
  const { decks: _secret, ...view } = s;
  return view;
}

// ---------------------------------------------------------------------------
// Lecture (partagée avec l'écran et le client de playtest)

type Holdings = Pick<MState, "tiles">;

export const player = (s: Pick<MState, "players">, id: string | null): MPlayer | undefined => (id === null ? undefined : s.players.find((p) => p.id === id));
export const current = (s: Pick<MState, "players" | "turn">): MPlayer => s.players[s.turn]!;
export const ownedBy = (s: Holdings, pid: string): number[] => s.tiles.flatMap((o, i) => (o.owner === pid ? [i] : []));

/** Toute la région est-elle à ce joueur, sans bien en gage ? */
export const ownsRegion = (s: Holdings, pid: string, region: number): boolean => regionTiles(region).every((i) => s.tiles[i]!.owner === pid && !s.tiles[i]!.pledged);

const countTribes = (s: Holdings, pid: string): number => ownedBy(s, pid).filter((i) => TILES[i]!.kind === "tribe" && !s.tiles[i]!.pledged).length;

/** Ce que doit un visiteur sur cette case (0 si elle est libre ou en gage). */
export function rentFor(s: Pick<MState, "tiles" | "settings">, i: number, visitorCash: number): number {
  const t = TILES[i]!;
  const o = s.tiles[i]!;
  if (!o.owner || o.pledged) return 0;
  if (t.kind === "tribe") return Math.max(TRIBE_MIN, Math.round((visitorCash * TRIBE_SHARE * countTribes(s, o.owner)) / 10) * 10);
  const base = t.rents?.[o.level] ?? 0;
  return s.settings.regionBonus && ownsRegion(s, o.owner, t.region!) ? Math.round((base * REGION_BONUS) / 10) * 10 : base;
}

/** Pourquoi on ne peut pas construire ici maintenant (null = on peut). */
export function buildRefusal(s: Pick<MState, "tiles" | "settings" | "players" | "turn" | "landedOwn">, pid: string, i: number): string | null {
  const t = TILES[i]!;
  const o = s.tiles[i]!;
  const p = player(s, pid);
  if (t.kind !== "land") return "On ne construit que sur les terrains.";
  if (!p || o.owner !== pid) return "Ce terrain n'est pas à toi.";
  if (o.pledged) return "Ce terrain est en gage.";
  if (o.level >= MAX_LEVEL) return "Il y a déjà un hôtel ici.";
  const here = s.settings.buildOnLanding && s.landedOwn === i && current(s).id === pid;
  const region = s.settings.regionBonus && ownsRegion(s, pid, t.region!);
  if (!here && !region) return "Arrête-toi sur ce terrain, ou possède toute la région.";
  if (!p.vouchers.build && p.cash < levelCost(t, o.level + 1)) return `Il te manque ${levelCost(t, o.level + 1) - p.cash} ${CURRENCY}.`;
  return null;
}

/** Patrimoine : argent + prix des biens (moins le rachat des gages) + bâtiments. Critère de victoire. */
export const netWorth = (s: Holdings, p: Pick<MPlayer, "id" | "cash">): number =>
  ownedBy(s, p.id).reduce((sum, i) => {
    const o = s.tiles[i]!;
    return sum + (TILES[i]!.price ?? 0) - (o.pledged ? redeemOf(i) : 0) + builtValue(TILES[i]!, o.level);
  }, p.cash);

/** Prochaine mise acceptée pour une enchère en cours. */
export const nextBid = (st: Extract<Stage, { k: "auction" }>): number => (st.bidder ? st.bid + bidStep(st.tile) : minBid(st.tile));

// ---------------------------------------------------------------------------
// Moteur

class Engine {
  readonly ev: MEvent[] = [];
  constructor(
    readonly s: MState,
    readonly ctx: Ctx,
  ) {}

  emit(e: MEvent): void {
    this.ev.push(e);
  }

  get cur(): MPlayer {
    return current(this.s);
  }

  get alive(): MPlayer[] {
    return this.s.players.filter((p) => !p.bankrupt);
  }

  next(p: MPlayer): MPlayer {
    const n = this.s.players.length;
    let i = this.s.players.indexOf(p);
    do i = (i + 1) % n;
    while (this.s.players[i]!.bankrupt);
    return this.s.players[i]!;
  }

  /** Le plus riche ou le plus pauvre des autres joueurs, à l'argent liquide. */
  extreme(p: MPlayer, richest: boolean): MPlayer {
    return this.alive.filter((q) => q !== p).reduce((a, b) => ((richest ? b.cash > a.cash : b.cash < a.cash) ? b : a));
  }

  /** Mouvement d'argent (null = la banque). Un achat ou une construction ne touche jamais la cagnotte. */
  transfer(from: MPlayer | null, to: MPlayer | null, amount: number, why: string): void {
    if (amount <= 0) return;
    if (from) from.cash -= amount;
    if (to) to.cash += amount;
    this.emit({ e: "pay", from: from?.id ?? null, to: to?.id ?? null, amount, why });
  }

  /** Taxe ou amende : seule source de la cagnotte (si la règle est active). */
  payFine(p: MPlayer, amount: number, why: string): void {
    if (!this.s.settings.jackpot) return this.transfer(p, null, amount, why);
    if (amount <= 0) return;
    p.cash -= amount;
    this.s.pot += amount;
    this.emit({ e: "pay", from: p.id, to: null, amount, why, pot: true });
  }

  settle(p: MPlayer, debts: Debt[], reason: string, fine: boolean): void {
    for (const d of debts) {
      const to = player(this.s, d.to) ?? null;
      if (!to && fine) this.payFine(p, d.amount, reason);
      else this.transfer(p, to, d.amount, reason);
    }
  }

  /** Fait payer le joueur courant ; s'il ne peut pas, il doit d'abord trouver l'argent. */
  owe(p: MPlayer, debts: Debt[], reason: string, fine = false): void {
    const real = debts.filter((d) => d.amount > 0);
    const total = real.reduce((a, d) => a + d.amount, 0);
    if (p.cash >= total) return this.settle(p, real, reason, fine);
    this.s.stage = { k: "debt", debts: real, reason, fine };
    this.emit({ e: "debt", p: p.id, amount: total });
  }

  /** Reçoit de la banque (montant positif), ou paie une taxe ou une amende (négatif). */
  bank(p: MPlayer, amount: number, why: string): void {
    if (amount >= 0) this.transfer(null, p, amount, why);
    else this.owe(p, [{ to: null, amount: -amount }], why, true);
  }

  dice(p: MPlayer, n: number, why: Extract<MEvent, { e: "dice" }>["why"]): number[] {
    const d = Array.from({ length: n }, () => this.ctx.rng(6) + 1);
    this.emit({ e: "dice", p: p.id, d, why });
    return d;
  }

  // --- Déplacements ------------------------------------------------------------

  /** Avance ou recule case par case. */
  walk(p: MPlayer, n: number, land = true): void {
    const from = p.pos;
    const to = (((from + n) % SIZE) + SIZE) % SIZE;
    this.emit({ e: "move", p: p.id, from, to, steps: n });
    p.pos = to;
    if (n > 0 && to < from) this.transfer(null, p, this.s.settings.lapBonus, "retour à Tontouta");
    if (land) this.land(p);
  }

  jump(p: MPlayer, to: number): void {
    this.emit({ e: "move", p: p.id, from: p.pos, to, steps: 0 });
    p.pos = to;
  }

  toCamp(p: MPlayer): void {
    this.jump(p, CAMP);
    p.held = true;
    p.nights = 0;
    this.emit({ e: "camp", p: p.id });
  }

  release(p: MPlayer, how: Extract<MEvent, { e: "free" }>["how"]): void {
    p.held = false;
    p.nights = 0;
    this.emit({ e: "free", p: p.id, how });
  }

  land(p: MPlayer): void {
    const t = TILES[p.pos]!;
    switch (t.kind) {
      case "land":
      case "tribe": {
        const o = this.s.tiles[t.i]!;
        if (!o.owner) this.s.stage = { k: "buy", tile: t.i };
        else if (o.owner === p.id) this.s.landedOwn = t.kind === "land" ? t.i : null;
        else this.rent(p, t, o.owner);
        return;
      }
      case "tax":
        return this.tax(p, t);
      case "event":
      case "custom":
        return this.draw(p, t.kind);
      case "police": {
        const d = this.dice(p, 1, "police")[0]!;
        if (d <= 2) this.toCamp(p);
        else if (d <= 4) this.bank(p, -FINE, "contrôle de gendarmerie");
        return;
      }
      case "plaza":
        return this.plaza(p);
      case "airport":
      case "camp":
        return;
    }
  }

  /** Place des Cocotiers : on rafle la cagnotte, puis on peut prendre le bus vers un de ses biens. */
  plaza(p: MPlayer): void {
    if (this.s.pot > 0) {
      const amount = this.s.pot;
      this.s.pot = 0;
      p.cash += amount;
      this.emit({ e: "pay", from: null, to: p.id, amount, why: "cagnotte de la Place des Cocotiers", pot: true });
    }
    const options = ownedBy(this.s, p.id);
    if (options.length) this.s.stage = { k: "bus", options };
  }

  rent(p: MPlayer, t: Tile, owner: string): void {
    const amount = rentFor(this.s, t.i, p.cash);
    if (amount <= 0) return;
    if (p.vouchers.rent > 0) {
      p.vouchers.rent--;
      this.emit({ e: "voucher", p: p.id, v: "rent", used: true });
      return;
    }
    this.owe(p, [{ to: owner, amount }], t.kind === "tribe" ? `coutume, ${t.name}` : `loyer, ${t.name}`);
  }

  tax(p: MPlayer, t: Tile): void {
    const mine = ownedBy(this.s, p.id);
    switch (t.tax) {
      case "cafat":
        return this.bank(p, -Math.max(CAFAT_MIN, CAFAT_PER_TILE * mine.length), t.name);
      case "tgc":
        // 22 % du plus cher de ses biens.
        return this.bank(p, -Math.round((Math.max(0, ...mine.map((i) => TILES[i]!.price ?? 0)) * 0.22) / 10) * 10, t.name);
      case "sugar":
        return this.bank(p, -SUGAR_TAX, t.name);
      case "ruamm": {
        // Solidarité : chacun cotise (dans la limite de ce qu'il a) pour le plus pauvre.
        const poorest = this.alive.reduce((a, b) => (b.cash < a.cash ? b : a));
        for (const q of this.alive) if (q !== poorest) this.transfer(q, poorest, Math.min(q.cash, RUAMM), t.name);
      }
    }
  }

  // --- Cartes --------------------------------------------------------------------

  draw(p: MPlayer, deck: Deck): void {
    const pile = this.s.decks[deck];
    const idx = pile.shift()!;
    pile.push(idx);
    this.emit({ e: "card", p: p.id, deck, card: idx });
    const c = CARDS[deck][idx]!;
    this.apply(p, c.effect, c.title);
  }

  apply(p: MPlayer, fx: CardEffect, why: string): void {
    const mine = ownedBy(this.s, p.id);
    const others = this.alive.filter((q) => q !== p);
    /** Le montant s'éloigne de zéro, jamais en deçà du minimum. */
    const atLeast = (n: number, min: number) => (min < 0 ? Math.min(n, min) : Math.max(n, min));
    switch (fx.k) {
      case "camp":
        return this.toCamp(p);
      case "voucher":
        p.vouchers[fx.v]++;
        return this.emit({ e: "voucher", p: p.id, v: fx.v, used: false });
      case "cash":
        return this.bank(p, fx.amount, why);
      case "goto":
        return this.walk(p, (fx.to - p.pos + SIZE) % SIZE);
      case "back":
        return this.walk(p, -1);
      case "tribe": {
        let n = 0;
        do n += fx.dir;
        while (TILES[(p.pos + n + SIZE) % SIZE]!.kind !== "tribe");
        this.walk(p, n, false);
        // La coutume est faite ; une tribu libre peut tout de même être achetée.
        if (!this.s.tiles[p.pos]!.owner) this.s.stage = { k: "buy", tile: p.pos };
        return;
      }
      case "taxi":
        return this.bank(p, fx.perTile * ((SIZE - p.pos) % SIZE), why);
      case "dice":
        return this.bank(p, fx.mult * this.dice(p, 2, "card").reduce((a, b) => a + b, 0), why);
      case "perRegion":
        return this.bank(p, atLeast(fx.amount * mine.filter((i) => fx.regions.includes(TILES[i]!.region ?? -1)).length, fx.min), why);
      case "perTile":
        return this.bank(p, atLeast(fx.amount * mine.length, fx.min), why);
      case "perBuilding":
        return this.bank(p, atLeast(fx.amount * mine.filter((i) => this.s.tiles[i]!.level > 0).length, fx.min), why);
      case "unlessRegion":
        if (!mine.some((i) => TILES[i]!.region === fx.region)) this.bank(p, fx.amount, why);
        return;
      case "shareNext":
        this.transfer(null, p, fx.amount, why);
        return this.transfer(null, this.next(p), fx.amount, why);
      case "toNext":
        return this.owe(p, [{ to: this.next(p).id, amount: fx.amount }], why);
      case "toPoorest":
        return this.owe(p, [{ to: this.extreme(p, false).id, amount: fx.amount }], why);
      case "fromRichest": {
        const q = this.extreme(p, true);
        return this.transfer(q, p, Math.min(q.cash, fx.amount), why);
      }
      case "toTribes":
        return this.owe(p, others.map((q) => ({ to: q.id, amount: fx.amount * countTribes(this.s, q.id) })), why);
      case "all":
        for (const q of this.alive) this.transfer(null, q, fx.amount, why);
        return;
      case "pity":
        return this.bank(p, others.every((q) => q.cash >= p.cash) ? fx.poorest : fx.other, why);
      case "familyHouse": {
        const lands = mine.filter((i) => TILES[i]!.kind === "land" && !this.s.tiles[i]!.pledged && this.s.tiles[i]!.level < MAX_LEVEL);
        if (!lands.length) return this.bank(p, fx.amount, why);
        const i = lands.reduce((a, b) => (TILES[b]!.price! < TILES[a]!.price! ? b : a));
        this.s.tiles[i]!.level++;
        return this.emit({ e: "build", p: p.id, tile: i, level: this.s.tiles[i]!.level });
      }
    }
  }

  // --- Tour ------------------------------------------------------------------------

  roll(): void {
    const p = this.cur;
    this.s.stage = { k: "done" };
    const d = this.dice(p, 2, p.held ? "parole" : "move");
    this.s.dice = d;
    const sum = d[0]! + d[1]!;
    if (p.held) {
      if (sum < PAROLE[p.nights]!) {
        p.nights++;
        return;
      }
      this.release(p, p.nights === PAROLE.length - 1 ? "served" : "parole");
    } else if (d[0] === d[1]) this.transfer(null, p, sum * DOUBLE_BONUS, "bonne pêche (double)");
    this.walk(p, sum);
  }

  nextTurn(): void {
    const s = this.s;
    const n = s.players.length;
    let i = s.turn;
    do {
      i = (i + 1) % n;
      if (i === 0) s.round++;
    } while (s.players[i]!.bankrupt);
    s.turn = i;
    s.dice = null;
    s.landedOwn = null;
    s.stage = { k: "roll" };
    if (s.settings.maxRounds > 0 && s.round > s.settings.maxRounds) return this.endGame("rounds");
    this.emit({ e: "turn", p: s.players[i]!.id, round: s.round });
  }

  endGame(reason: EndReason): void {
    const s = this.s;
    const alive = [...this.alive].sort((a, b) => netWorth(s, b) - netWorth(s, a));
    const winner = alive[0]?.id ?? null;
    s.ended = { winner, ranking: [...alive.map((p) => p.id), ...[...s.bankruptOrder].reverse()], reason };
    s.stage = { k: "ended" };
    s.trades = [];
    this.emit({ e: "end", winner, reason });
  }

  bankrupt(p: MPlayer, creditorId: string | null): void {
    const s = this.s;
    const creditor = player(s, creditorId) ?? null;
    // Les bâtiments sont repris par la banque ; le reste va au créancier, ou retourne à la banque.
    for (const i of ownedBy(s, p.id)) {
      const o = s.tiles[i]!;
      for (; o.level > 0; o.level--) p.cash += resaleOf(TILES[i]!, o.level);
      o.owner = creditor?.id ?? null;
      if (!creditor) o.pledged = false;
    }
    if (creditor) {
      this.transfer(p, creditor, p.cash, "faillite");
      creditor.vouchers.exit += p.vouchers.exit;
    }
    Object.assign(p, { cash: 0, vouchers: { exit: 0, rent: 0, build: 0 }, bankrupt: true, held: false });
    s.bankruptOrder.push(p.id);
    s.trades = s.trades.filter((t) => t.from !== p.id && t.to !== p.id);
    // Une dette envers quelqu'un qui n'est plus là revient à la banque.
    if (s.stage.k === "debt") for (const d of s.stage.debts) if (d.to === p.id) d.to = null;
    this.emit({ e: "bankrupt", p: p.id, to: creditor?.id ?? null });
    if (this.alive.length <= 1) return this.endGame("last");
    if (this.cur === p) this.nextTurn();
  }

  // --- Enchères ----------------------------------------------------------------------

  startAuction(tile: number): void {
    this.s.stage = { k: "auction", tile, bid: 0, bidder: null, active: this.alive.map((p) => p.id), deadline: this.ctx.now + AUCTION_MS };
    this.emit({ e: "auction", tile });
  }

  checkAuction(): void {
    const st = this.s.stage;
    if (st.k !== "auction") return;
    const over = st.active.length === 0 || (st.active.length === 1 && st.bidder === st.active[0]) || this.ctx.now >= st.deadline;
    if (!over) return;
    const winner = player(this.s, st.bidder);
    this.s.stage = { k: "done" };
    if (winner && !winner.bankrupt && winner.cash >= st.bid) {
      this.transfer(winner, null, st.bid, "enchère");
      this.s.tiles[st.tile]!.owner = winner.id;
      this.emit({ e: "sold", tile: st.tile, p: winner.id, amount: st.bid });
    } else this.emit({ e: "sold", tile: st.tile, p: null, amount: 0 });
  }

  bid(p: MPlayer, amount: number): string | null {
    const st = this.s.stage;
    if (st.k !== "auction") return "Pas d'enchère en cours.";
    if (!st.active.includes(p.id)) return "Tu t'es retiré de cette enchère.";
    if (amount < nextBid(st)) return `Mise minimale : ${nextBid(st)} ${CURRENCY}.`;
    if (amount > p.cash) return "Tu n'as pas cette somme.";
    Object.assign(st, { bid: amount, bidder: p.id, deadline: Math.max(st.deadline, this.ctx.now + AUCTION_EXTEND_MS) });
    this.emit({ e: "bid", p: p.id, amount });
    this.checkAuction();
    return null;
  }

  pass(p: MPlayer): string | null {
    const st = this.s.stage;
    if (st.k !== "auction") return "Pas d'enchère en cours.";
    if (!st.active.includes(p.id)) return "Tu t'es déjà retiré.";
    if (st.bidder === p.id) return "Tu as la meilleure offre : impossible de te retirer.";
    st.active = st.active.filter((x) => x !== p.id);
    this.emit({ e: "pass", p: p.id });
    this.checkAuction();
    return null;
  }

  // --- Gestion des biens ---------------------------------------------------------------

  buy(p: MPlayer, i: number, level: number): string | null {
    const t = TILES[i]!;
    if (level > 0 && (!this.s.settings.buyBuilt || t.kind !== "land")) return "Ce bien s'achète nu.";
    const price = t.price! + builtValue(t, level);
    if (p.cash < price) return `Il te manque ${price - p.cash} ${CURRENCY} : mets un bien en gage, ou laisse passer.`;
    this.s.stage = { k: "done" };
    this.transfer(p, null, price, level ? `achat avec une ${LEVEL_NAMES[level]}` : "achat");
    Object.assign(this.s.tiles[i]!, { owner: p.id, level });
    this.emit({ e: "buy", p: p.id, tile: i, price });
    if (level) this.emit({ e: "build", p: p.id, tile: i, level });
    return null;
  }

  build(p: MPlayer, i: number): string | null {
    const refusal = buildRefusal(this.s, p.id, i);
    if (refusal) return refusal;
    const o = this.s.tiles[i]!;
    if (p.vouchers.build > 0) {
      p.vouchers.build--;
      this.emit({ e: "voucher", p: p.id, v: "build", used: true });
    } else this.transfer(p, null, levelCost(TILES[i]!, o.level + 1), "construction");
    o.level++;
    this.emit({ e: "build", p: p.id, tile: i, level: o.level });
    return null;
  }

  sell(p: MPlayer, i: number): string | null {
    const o = this.s.tiles[i]!;
    if (o.owner !== p.id) return "Ce terrain n'est pas à toi.";
    if (o.level === 0) return "Rien à vendre ici.";
    this.transfer(null, p, resaleOf(TILES[i]!, o.level), "vente de bâtiment");
    o.level--;
    this.emit({ e: "sell", p: p.id, tile: i, level: o.level });
    return null;
  }

  pledge(p: MPlayer, i: number): string | null {
    const o = this.s.tiles[i]!;
    if (!isBuyable(i) || o.owner !== p.id) return "Ce bien n'est pas à toi.";
    if (o.pledged) return "Ce bien est déjà en gage.";
    if (o.level > 0) return "Vends d'abord le bâtiment.";
    o.pledged = true;
    this.transfer(null, p, pledgeOf(i), "mise en gage");
    this.emit({ e: "pledge", p: p.id, tile: i, on: true });
    return null;
  }

  redeem(p: MPlayer, i: number): string | null {
    const o = this.s.tiles[i]!;
    if (!isBuyable(i) || o.owner !== p.id) return "Ce bien n'est pas à toi.";
    if (!o.pledged) return "Ce bien n'est pas en gage.";
    if (p.cash < redeemOf(i)) return `Il te manque ${redeemOf(i) - p.cash} ${CURRENCY}.`;
    o.pledged = false;
    this.transfer(p, null, redeemOf(i), "rachat du gage");
    this.emit({ e: "pledge", p: p.id, tile: i, on: false });
    return null;
  }

  // --- Échanges ----------------------------------------------------------------------------

  checkOffer(owner: MPlayer, offer: Offer): string | null {
    if (owner.cash < offer.cash) return `${owner.name} n'a pas assez d'argent.`;
    if (owner.vouchers.exit < offer.exits) return `${owner.name} n'a pas ces bons de sortie.`;
    for (const i of offer.tiles) {
      const o = this.s.tiles[i]!;
      if (!isBuyable(i) || o.owner !== owner.id) return `${TILES[i]!.name} n'appartient pas à ${owner.name}.`;
      if (o.level > 0) return `Il faut d'abord vendre le bâtiment de ${TILES[i]!.name}.`;
    }
    return null;
  }

  propose(p: MPlayer, to: string, give: Offer, get: Offer): string | null {
    const target = player(this.s, to);
    if (!target || target.bankrupt || target === p) return "Joueur invalide.";
    const size = (o: Offer) => o.cash + o.tiles.length + o.exits;
    if (size(give) + size(get) === 0) return "Offre vide.";
    if (this.s.trades.filter((t) => t.from === p.id).length >= 3) return "Trop d'offres en cours.";
    const err = this.checkOffer(p, give) ?? this.checkOffer(target, get);
    if (err) return err;
    const trade: Trade = { id: this.s.nextTradeId++, from: p.id, to, give, get };
    this.s.trades.push(trade);
    this.emit({ e: "offer", trade });
    return null;
  }

  accept(p: MPlayer, id: number): string | null {
    const t = this.s.trades.find((x) => x.id === id);
    if (!t || t.to !== p.id) return "Offre introuvable.";
    const from = player(this.s, t.from)!;
    const err = this.checkOffer(from, t.give) ?? this.checkOffer(p, t.get);
    if (err) return err;
    this.transfer(from, p, t.give.cash, "échange");
    this.transfer(p, from, t.get.cash, "échange");
    for (const i of t.give.tiles) this.s.tiles[i]!.owner = p.id;
    for (const i of t.get.tiles) this.s.tiles[i]!.owner = from.id;
    p.vouchers.exit += t.give.exits - t.get.exits;
    from.vouchers.exit += t.get.exits - t.give.exits;
    this.closeTrade(t, "accepted");
    return null;
  }

  drop(p: MPlayer, id: number, how: "refused" | "cancelled"): string | null {
    const t = this.s.trades.find((x) => x.id === id);
    if (!t || (how === "refused" ? t.to : t.from) !== p.id) return "Offre introuvable.";
    this.closeTrade(t, how);
    return null;
  }

  closeTrade(trade: Trade, how: Extract<MEvent, { e: "trade" }>["how"]): void {
    this.s.trades = this.s.trades.filter((x) => x !== trade);
    this.emit({ e: "trade", trade, how });
  }

  finish(): { state: MState; events: MEvent[] } {
    this.s.log = [...this.s.log, ...this.ev].slice(-LOG_SIZE);
    return { state: this.s, events: this.ev };
  }
}

/** Applique un coup. Retourne un nouvel état (l'ancien n'est jamais modifié) ou une erreur lisible. */
export function applyMove(state: MState, pid: string, move: MonoFlopMove, ctx: Ctx): MoveResult {
  if (state.ended) return { ok: false, error: "La partie est terminée." };
  const s = structuredClone(state);
  const g = new Engine(s, ctx);
  const p = player(s, pid);
  if (!p || p.bankrupt) return { ok: false, error: "Tu ne joues pas (ou plus) dans cette partie." };
  // Une enchère expirée se clôt avant tout autre coup.
  g.checkAuction();
  const error = play(g, p, move);
  return error ? { ok: false, error } : { ok: true, ...g.finish() };
}

/** Coups réservés au joueur dont c'est le tour. */
const TURN_MOVES = new Set<MonoFlopMove["k"]>(["roll", "bail", "exit", "buy", "decline", "bus", "stay", "end", "pay", "bankrupt"]);

function play(g: Engine, p: MPlayer, move: MonoFlopMove): string | null {
  const { s } = g;
  const st = s.stage;
  if (TURN_MOVES.has(move.k) && g.cur !== p) return `C'est au tour de ${g.cur.name}.`;
  switch (move.k) {
    case "roll":
      if (st.k !== "roll") return "Tu ne peux pas lancer les dés maintenant.";
      g.roll();
      return null;
    case "bail": {
      if (st.k !== "roll" || !p.held) return "Tu n'es pas retenu au Camp Est.";
      const price = BAIL[p.nights]!;
      if (p.cash < price) return `Il te manque ${price - p.cash} ${CURRENCY}.`;
      g.payFine(p, price, "caution du Camp Est");
      g.release(p, "bail");
      return null;
    }
    case "exit":
      if (st.k !== "roll" || !p.held) return "Tu n'es pas retenu au Camp Est.";
      if (p.vouchers.exit <= 0) return "Tu n'as pas de bon de sortie.";
      p.vouchers.exit--;
      g.emit({ e: "voucher", p: p.id, v: "exit", used: true });
      g.release(p, "exit");
      return null;
    case "buy":
      return st.k === "buy" ? g.buy(p, st.tile, move.level ?? 0) : "Rien à acheter.";
    case "decline":
      if (st.k !== "buy") return "Rien à refuser.";
      if (s.settings.auctions) g.startAuction(st.tile);
      else s.stage = { k: "done" };
      return null;
    case "bus":
      if (st.k !== "bus") return "Pas de bus à prendre ici.";
      if (!st.options.includes(move.tile)) return "Le bus ne va que vers tes biens.";
      s.stage = { k: "done" };
      g.jump(p, move.tile);
      g.land(p);
      return null;
    case "stay":
      if (st.k !== "bus") return "Pas de bus à prendre ici.";
      s.stage = { k: "done" };
      return null;
    case "end":
      if (st.k !== "done") return st.k === "roll" ? "Lance d'abord les dés." : "Termine d'abord l'action en cours.";
      g.nextTurn();
      return null;
    case "pay": {
      if (st.k !== "debt") return "Aucune dette à régler.";
      const total = st.debts.reduce((a, d) => a + d.amount, 0);
      if (p.cash < total) return `Il te manque ${total - p.cash} ${CURRENCY} : vends ou mets en gage.`;
      s.stage = { k: "done" };
      g.settle(p, st.debts, st.reason, st.fine);
      return null;
    }
    case "bankrupt":
      if (st.k !== "debt") return "Tu ne peux déclarer faillite que face à une dette.";
      g.bankrupt(p, st.debts.length === 1 ? st.debts[0]!.to : null);
      return null;
    case "bid":
      return g.bid(p, move.amount);
    case "pass":
      return g.pass(p);
    case "propose":
      return g.propose(p, move.to, move.give, move.get);
    case "reject":
      return g.drop(p, move.trade, "refused");
    case "cancel":
      return g.drop(p, move.trade, "cancelled");
  }
  // Gestion des biens : à tout moment, même pendant le tour d'un autre, sauf quand l'argent est en jeu.
  if (st.k === "auction") return "Attends la fin de l'enchère.";
  const deciding = g.cur === p && (st.k === "buy" || st.k === "debt" || st.k === "bus");
  switch (move.k) {
    case "build":
      return deciding ? "Décide d'abord de l'action en cours." : g.build(p, move.tile);
    case "redeem":
      return deciding ? "Décide d'abord de l'action en cours." : g.redeem(p, move.tile);
    case "sell":
      return g.sell(p, move.tile);
    case "pledge":
      return g.pledge(p, move.tile);
    case "accept":
      return g.accept(p, move.trade);
  }
}

/** Échéances (fin d'enchère, limite de temps). Retourne null si rien n'a changé. */
export function tick(state: MState, ctx: Ctx): { state: MState; events: MEvent[] } | null {
  const due = nextDeadline(state);
  if (due === null || ctx.now < due) return null;
  const g = new Engine(structuredClone(state), ctx);
  const limit = state.settings.timeLimitMin;
  if (limit > 0 && ctx.now >= state.startedAt + limit * 60_000) g.endGame("time");
  else g.checkAuction();
  return g.finish();
}

export function nextDeadline(s: MState): number | null {
  if (s.ended) return null;
  const list: number[] = [];
  if (s.stage.k === "auction") list.push(s.stage.deadline);
  if (s.settings.timeLimitMin > 0) list.push(s.startedAt + s.settings.timeLimitMin * 60_000);
  return list.length ? Math.min(...list) : null;
}

/** Décale les échéances après une pause. */
export function shiftTime(state: MState, ms: number): MState {
  const s = structuredClone(state);
  s.startedAt += ms;
  if (s.stage.k === "auction") s.stage.deadline += ms;
  return s;
}

/** Abandon (joueur qui quitte la partie) : faillite envers la banque, quel que soit le moment. */
export function forfeit(state: MState, pid: string, ctx: Ctx): { state: MState; events: MEvent[] } | null {
  const before = player(state, pid);
  if (state.ended || !before || before.bankrupt) return null;
  const g = new Engine(structuredClone(state), ctx);
  const st = g.s.stage;
  if (st.k === "auction") {
    st.active = st.active.filter((x) => x !== pid);
    if (st.bidder === pid) Object.assign(st, { bidder: null, bid: 0 });
  }
  g.bankrupt(player(g.s, pid)!, null);
  g.checkAuction();
  return g.finish();
}

/** Joueurs dont on attend une décision (l'enchère, elle, se termine seule à l'échéance). */
export function waitingFor(s: MState): string[] {
  return s.ended || s.stage.k === "auction" ? [] : [current(s).id];
}

/**
 * Tour automatique prudent d'un joueur absent : lancer, ne rien acheter, ne pas enchérir, payer ce
 * qui est dû (en vendant puis en mettant en gage si besoin), sinon faillite, puis finir le tour.
 */
export function autoPlay(s: MState, pid: string, ctx: Ctx): { state: MState; events: MEvent[] } | null {
  const p = player(s, pid);
  if (s.ended || !p || p.bankrupt || current(s) !== p) return null;
  const mine = ownedBy(s, pid);
  const level = (i: number) => s.tiles[i]!.level;
  const candidates: Record<Stage["k"], MonoFlopMove[]> = {
    roll: [{ k: "roll" }],
    buy: [{ k: "decline" }],
    bus: [{ k: "stay" }],
    done: [{ k: "end" }],
    debt: [
      { k: "pay" },
      ...mine.filter((i) => level(i) > 0).sort((a, b) => level(b) - level(a)).map((tile): MonoFlopMove => ({ k: "sell", tile })),
      ...mine.filter((i) => !s.tiles[i]!.pledged).map((tile): MonoFlopMove => ({ k: "pledge", tile })),
      { k: "bankrupt" },
    ],
    auction: [],
    ended: [],
  };
  for (const m of candidates[s.stage.k]) {
    const r = applyMove(s, pid, m, ctx);
    if (r.ok) return announceAuto(s, r, pid, LOG_SIZE) as { state: MState; events: MEvent[] };
  }
  return null;
}
