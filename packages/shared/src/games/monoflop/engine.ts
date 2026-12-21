import type { GameCtx, GamePlayer } from "../types.js";
import {
  AUCTION_EXTEND_MS,
  AUCTION_MS,
  HOTEL_SUPPLY,
  HOUSE_SUPPLY,
  JAIL_FINE,
  JAIL_INDEX,
} from "./board.js";
import { buildingsValue, levelCost, maxLevel, type Tile } from "./board.js";
import type { Deck } from "./cards.js";
import { groupTilesOf, isBuyable, mortgageOf, theme, unmortgageOf } from "./themes.js";
import type { MonoFlopMove, Offer } from "./moves.js";

/*
 * Moteur de règles de MonoFlop. Fonctions pures : (état, coup, contexte) → nouvel état + événements.
 * Aucune E/S, aucun hasard caché : le hasard vient de ctx.rng (crypto côté serveur, graine en test).
 */

import type { MonoFlopSettings } from "./settings.js";
export type { MonoFlopSettings };

export interface CPlayer {
  id: string;
  name: string;
  color: number;
  cash: number;
  pos: number;
  inJail: boolean;
  jailTurns: number;
  /** Bons de sortie détenus, avec leur paquet d'origine (pour les y remettre). */
  jailCards: Deck[];
  bankrupt: boolean;
}

export interface Owned {
  owner: string | null;
  /** 0-4 cabanes, 5 = tour. */
  houses: number;
  mortgaged: boolean;
}

export interface Debt {
  to: string | null;
  amount: number;
}

export type Stage =
  | { k: "roll" }
  | { k: "buy"; tile: number }
  | { k: "auction"; tile: number; bid: number; bidder: string | null; active: string[]; deadline: number }
  | { k: "debt"; debts: Debt[]; reason: string; thenMove: number }
  | { k: "done" }
  | { k: "ended" };

export interface Trade {
  id: number;
  from: string;
  to: string;
  give: Offer;
  get: Offer;
}

export type CEvent =
  | { e: "turn"; p: string; round: number }
  | { e: "dice"; p: string; d: [number, number] }
  | { e: "move"; p: string; from: number; to: number; steps: number }
  | { e: "pay"; from: string | null; to: string | null; amount: number; why: string; pot?: boolean }
  | { e: "buy"; p: string; tile: number; price: number }
  | { e: "card"; p: string; deck: Deck; text: string }
  | { e: "jail"; p: string }
  | { e: "free"; p: string; how: "double" | "fine" | "card" }
  | { e: "build"; p: string; tile: number; houses: number }
  | { e: "sell"; p: string; tile: number; houses: number }
  | { e: "mortgage"; p: string; tile: number; on: boolean }
  | { e: "auction"; tile: number }
  | { e: "bid"; p: string; amount: number }
  | { e: "pass"; p: string }
  | { e: "sold"; tile: number; p: string | null; amount: number }
  | { e: "offer"; id: number; from: string; to: string }
  | { e: "trade"; id: number; from: string; to: string; done: boolean }
  | { e: "debt"; p: string; amount: number }
  | { e: "bankrupt"; p: string; to: string | null }
  | { e: "end"; winner: string | null; reason: "last" | "rounds" | "time" };

export interface CState {
  v: 1;
  settings: MonoFlopSettings;
  players: CPlayer[];
  tiles: Owned[];
  turn: number;
  round: number;
  doubles: number;
  canRollAgain: boolean;
  dice: [number, number] | null;
  stage: Stage;
  decks: Record<Deck, number[]>;
  pot: number;
  houses: number;
  hotels: number;
  trades: Trade[];
  nextTradeId: number;
  startedAt: number;
  bankruptOrder: string[];
  ended: { winner: string | null; ranking: string[]; reason: "last" | "rounds" | "time" } | null;
  /** Rue possédée sur laquelle le joueur courant s'est arrêté ce tour (règle « construire en s'arrêtant »). */
  landedOwn?: number | null;
  /** Derniers événements (journal visible après reconnexion). */
  log: CEvent[];
}

/** Vue envoyée aux clients : l'ordre des paquets reste secret. */
export type CView = Omit<CState, "decks"> & { deckSizes: Record<Deck, number> };

export type Ctx = GameCtx;

export type MoveResult = { ok: true; state: CState; events: CEvent[] } | { ok: false; error: string };

const LOG_SIZE = 200;

function shuffle(n: number, rng: Ctx["rng"]): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = rng(i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export function createGame(
  players: GamePlayer[],
  settings: MonoFlopSettings,
  ctx: Ctx,
): CState {
  // L'ordre de jeu est tiré au sort.
  const order = shuffle(players.length, ctx.rng).map((i) => players[i]!);
  return {
    v: 1,
    settings,
    players: order.map((p) => ({
      ...p,
      cash: settings.startingCash,
      pos: 0,
      inJail: false,
      jailTurns: 0,
      jailCards: [],
      bankrupt: false,
    })),
    tiles: theme(settings.board).tiles.map(() => ({ owner: null, houses: 0, mortgaged: false })),
    turn: 0,
    round: 1,
    doubles: 0,
    canRollAgain: false,
    dice: null,
    stage: { k: "roll" },
    decks: { rumeur: shuffle(theme(settings.board).cards.rumeur.length, ctx.rng), arrete: shuffle(theme(settings.board).cards.arrete.length, ctx.rng) },
    pot: 0,
    houses: HOUSE_SUPPLY,
    hotels: HOTEL_SUPPLY,
    trades: [],
    nextTradeId: 1,
    startedAt: ctx.now,
    bankruptOrder: [],
    ended: null,
    log: [{ e: "turn", p: order[0]!.id, round: 1 }],
  };
}

/** Cases du plateau de la partie. */
export function tilesOf(s: { settings: { board?: string } }): Tile[] {
  return theme(s.settings.board).tiles;
}

export function toView(s: CState): CView {
  const { decks, ...rest } = s;
  return { ...rest, deckSizes: { rumeur: decks.rumeur.length, arrete: decks.arrete.length } };
}

// ---------------------------------------------------------------------------
// Lecture

export function player(s: { players: CPlayer[] }, id: string | null): CPlayer | undefined {
  return id === null ? undefined : s.players.find((p) => p.id === id);
}

export function current(s: { players: CPlayer[]; turn: number }): CPlayer {
  return s.players[s.turn]!;
}

export function ownsGroup(s: { tiles: Owned[]; settings: { board?: string } }, pid: string, group: number): boolean {
  return groupTilesOf(s.settings.board, group).every((i) => s.tiles[i]!.owner === pid);
}

function countOwned(s: CState, pid: string, kind: "cable" | "utility"): number {
  return tilesOf(s).filter((t) => t.kind === kind && s.tiles[t.i]!.owner === pid).length;
}

/** Loyer dû sur une case (0 si hypothéquée ou sans propriétaire). */
export function rentFor(s: CState, i: number, diceSum: number, opts: { cableDouble?: boolean; utilityMult?: number } = {}): number {
  const t = tilesOf(s)[i]!;
  const o = s.tiles[i]!;
  if (!o.owner || o.mortgaged) return 0;
  if (t.kind === "street") {
    if (o.houses > 0) return t.rents![o.houses]!;
    return t.rents![0]! * (s.settings.groupDoubleRent && ownsGroup(s, o.owner, t.group!) ? 2 : 1);
  }
  const th = theme(s.settings.board);
  if (t.kind === "cable") return th.cableRents[countOwned(s, o.owner, "cable") - 1]! * (opts.cableDouble ? 2 : 1);
  if (t.kind === "utility") return diceSum * (opts.utilityMult ?? th.utilityMult[countOwned(s, o.owner, "utility") - 1]!);
  return 0;
}

export function netWorth(s: { tiles: Owned[]; settings: { board?: string } }, pid: string, cash: number): number {
  let total = cash;
  s.tiles.forEach((o, i) => {
    if (o.owner !== pid) return;
    const t = tilesOf(s)[i]!;
    total += o.mortgaged ? (t.price ?? 0) - mortgageOf(s.settings.board, i) : (t.price ?? 0);
    total += buildingsValue(t, o.houses);
  });
  return total;
}

// ---------------------------------------------------------------------------
// Moteur

class Engine {
  readonly ev: CEvent[] = [];
  constructor(
    readonly s: CState,
    readonly ctx: Ctx,
  ) {}

  emit(e: CEvent): void {
    this.ev.push(e);
  }

  get cur(): CPlayer {
    return current(this.s);
  }

  /** Transfert d'argent sans contrôle (le solvable a été vérifié avant). */
  transfer(from: CPlayer | null, to: CPlayer | null, amount: number, why: string): void {
    if (amount <= 0) return;
    if (from) from.cash -= amount;
    let pot = false;
    if (to) to.cash += amount;
    else if (from && this.s.settings.squareJackpot) {
      this.s.pot += amount;
      pot = true;
    }
    this.emit({ e: "pay", from: from?.id ?? null, to: to?.id ?? null, amount, why, ...(pot ? { pot } : {}) });
  }

  /** Fait payer le joueur courant. S'il ne peut pas, il entre en phase de dette. */
  owe(p: CPlayer, debts: Debt[], reason: string, thenMove = 0): boolean {
    const real = debts.filter((d) => d.amount > 0);
    const total = real.reduce((a, d) => a + d.amount, 0);
    if (p.cash >= total) {
      for (const d of real) this.transfer(p, player(this.s, d.to) ?? null, d.amount, reason);
      return true;
    }
    this.s.stage = { k: "debt", debts: real, reason, thenMove };
    this.emit({ e: "debt", p: p.id, amount: total });
    return false;
  }

  rollDice(): [number, number] {
    return [this.ctx.rng(6) + 1, this.ctx.rng(6) + 1];
  }

  sendToJail(p: CPlayer): void {
    const from = p.pos;
    p.pos = JAIL_INDEX;
    p.inJail = true;
    p.jailTurns = 0;
    this.s.canRollAgain = false;
    this.s.doubles = 0;
    this.emit({ e: "move", p: p.id, from, to: JAIL_INDEX, steps: 0 });
    this.emit({ e: "jail", p: p.id });
  }

  moveBy(p: CPlayer, n: number): void {
    const from = p.pos;
    const to = (((from + n) % 40) + 40) % 40;
    this.emit({ e: "move", p: p.id, from, to, steps: n });
    p.pos = to;
    if (n > 0 && to < from) this.salary(p, to === 0);
    this.land(p);
  }

  moveTo(p: CPlayer, to: number, opts: { cableDouble?: boolean; utilityCard?: boolean } = {}): void {
    const steps = (to - p.pos + 40) % 40;
    const from = p.pos;
    this.emit({ e: "move", p: p.id, from, to, steps });
    p.pos = to;
    if (steps > 0 && to < from) this.salary(p, to === 0);
    this.land(p, opts);
  }

  /** Prime de passage ; règle maison : doublée si l'on s'arrête pile sur l'Hôtel de Ville. */
  salary(p: CPlayer, exact: boolean): void {
    const double = exact && this.s.settings.exactStartBonus;
    this.transfer(null, p, this.s.settings.laneSalary * (double ? 2 : 1), double ? "prime doublée (arrêt pile)" : "prime de passage");
  }

  land(p: CPlayer, opts: { cableDouble?: boolean; utilityCard?: boolean } = {}): void {
    const t = tilesOf(this.s)[p.pos]!;
    switch (t.kind) {
      case "street":
      case "cable":
      case "utility": {
        const o = this.s.tiles[t.i]!;
        if (!o.owner) {
          this.s.stage = { k: "buy", tile: t.i };
          return;
        }
        if (o.owner === p.id) {
          if (t.kind === "street") this.s.landedOwn = t.i;
          return;
        }
        if (o.mortgaged) return;
        // Règle maison : pas de loyer pour un propriétaire en Fourrière.
        if (!this.s.settings.jailRent && player(this.s, o.owner)?.inJail) return;
        let sum = this.s.dice ? this.s.dice[0] + this.s.dice[1] : 7;
        if (t.kind === "utility" && opts.utilityCard) {
          const d = this.rollDice();
          this.emit({ e: "dice", p: p.id, d });
          sum = d[0] + d[1];
        }
        const rent = rentFor(this.s, t.i, sum, {
          cableDouble: opts.cableDouble,
          utilityMult: opts.utilityCard ? 12 : undefined,
        });
        this.owe(p, [{ to: o.owner, amount: rent }], `loyer · ${t.name}`);
        return;
      }
      case "tax":
        this.owe(p, [{ to: null, amount: t.tax! }], t.name);
        return;
      case "rumeur":
      case "arrete":
        this.draw(p, t.kind);
        return;
      case "gotojail":
        this.sendToJail(p);
        return;
      case "square":
        if (this.s.pot > 0) {
          const pot = this.s.pot;
          this.s.pot = 0;
          p.cash += pot;
          this.emit({ e: "pay", from: null, to: p.id, amount: pot, why: `cagnotte · ${t.name}`, pot: true });
        }
        return;
      default:
        return;
    }
  }

  draw(p: CPlayer, deck: Deck): void {
    const pile = this.s.decks[deck];
    const idx = pile.shift();
    if (idx === undefined) return; // tous les bons sont sortis et rien d'autre : impossible en pratique
    const card = theme(this.s.settings.board).cards[deck][idx]!;
    this.emit({ e: "card", p: p.id, deck, text: card.text });
    if (card.effect.k === "jailCard") p.jailCards.push(deck);
    else pile.push(idx);
    const fx = card.effect;
    switch (fx.k) {
      case "move":
        this.moveTo(p, fx.to);
        break;
      case "moveBy":
        this.moveBy(p, fx.n);
        break;
      case "nearest": {
        let i = p.pos;
        do i = (i + 1) % 40;
        while (tilesOf(this.s)[i]!.kind !== fx.kind);
        this.moveTo(p, i, fx.kind === "cable" ? { cableDouble: true } : { utilityCard: true });
        break;
      }
      case "jail":
        this.sendToJail(p);
        break;
      case "jailCard":
        break;
      case "cash":
        if (fx.amount > 0) this.transfer(null, p, fx.amount, "carte");
        else this.owe(p, [{ to: null, amount: -fx.amount }], "carte");
        break;
      case "each": {
        const others = this.s.players.filter((q) => q.id !== p.id && !q.bankrupt);
        if (fx.amount < 0) {
          this.owe(p, others.map((q) => ({ to: q.id, amount: -fx.amount })), "carte");
        } else {
          // Un joueur qui n'a pas assez donne ce qu'il a (pas de faillite hors de son tour).
          for (const q of others) this.transfer(q, p, Math.min(q.cash, fx.amount), "carte");
        }
        break;
      }
      case "repairs": {
        let total = 0;
        this.s.tiles.forEach((o, i) => {
          if (o.owner !== p.id || o.houses === 0) return;
          total += o.houses === maxLevel(tilesOf(this.s)[i]!) ? fx.hotel : o.houses * fx.house;
        });
        this.owe(p, [{ to: null, amount: total }], "travaux");
        break;
      }
    }
  }

  /** Fin d'une étape : selon les doubles, le joueur relance ou doit finir son tour. */
  settle(): void {
    if (this.s.stage.k !== "done" && this.s.stage.k !== "roll") return;
    const p = this.cur;
    this.s.stage = this.s.canRollAgain && !p.inJail && !p.bankrupt ? { k: "roll" } : { k: "done" };
  }

  roll(): string | null {
    const p = this.cur;
    const d = this.rollDice();
    const sum = d[0] + d[1];
    const dbl = d[0] === d[1];
    this.s.dice = d;
    this.s.stage = { k: "done" };
    this.emit({ e: "dice", p: p.id, d });
    if (p.inJail) {
      this.s.canRollAgain = false;
      if (dbl) {
        p.inJail = false;
        p.jailTurns = 0;
        this.emit({ e: "free", p: p.id, how: "double" });
        this.moveBy(p, sum);
      } else {
        p.jailTurns++;
        if (p.jailTurns >= 3) {
          if (!this.owe(p, [{ to: null, amount: JAIL_FINE }], `sortie · ${this.jailName}`, sum)) return null;
          this.release(p, "fine");
          this.moveBy(p, sum);
        }
      }
    } else if (dbl && this.s.doubles + 1 >= 3) {
      this.sendToJail(p);
    } else {
      if (dbl) this.s.doubles++;
      this.s.canRollAgain = dbl;
      this.moveBy(p, sum);
    }
    this.settle();
    return null;
  }

  get jailName(): string {
    return tilesOf(this.s)[JAIL_INDEX]!.name;
  }

  release(p: CPlayer, how: "fine" | "card"): void {
    p.inJail = false;
    p.jailTurns = 0;
    this.emit({ e: "free", p: p.id, how });
  }

  startAuction(tile: number): void {
    const active = this.s.players.filter((p) => !p.bankrupt).map((p) => p.id);
    this.s.stage = { k: "auction", tile, bid: 0, bidder: null, active, deadline: this.ctx.now + AUCTION_MS };
    this.emit({ e: "auction", tile });
  }

  checkAuction(): void {
    const st = this.s.stage;
    if (st.k !== "auction") return;
    const over =
      st.active.length === 0 || (st.active.length === 1 && st.bidder === st.active[0]) || this.ctx.now >= st.deadline;
    if (!over) return;
    const winner = player(this.s, st.bidder);
    if (winner && !winner.bankrupt && winner.cash >= st.bid) {
      this.transfer(winner, null, st.bid, "enchère");
      this.s.tiles[st.tile]!.owner = winner.id;
      this.emit({ e: "sold", tile: st.tile, p: winner.id, amount: st.bid });
    } else {
      this.emit({ e: "sold", tile: st.tile, p: null, amount: 0 });
    }
    this.s.stage = { k: "done" };
    this.settle();
  }

  nextTurn(): void {
    const n = this.s.players.length;
    let i = this.s.turn;
    do {
      i = (i + 1) % n;
      if (i === 0) this.s.round++;
    } while (this.s.players[i]!.bankrupt);
    this.s.turn = i;
    this.s.doubles = 0;
    this.s.canRollAgain = false;
    this.s.dice = null;
    this.s.landedOwn = null;
    this.s.stage = { k: "roll" };
    const max = this.s.settings.maxRounds;
    if (max > 0 && this.s.round > max) {
      this.endGame("rounds");
      return;
    }
    this.emit({ e: "turn", p: this.s.players[i]!.id, round: this.s.round });
  }

  endGame(reason: "last" | "rounds" | "time"): void {
    const alive = this.s.players
      .filter((p) => !p.bankrupt)
      .sort((a, b) => netWorth(this.s, b.id, b.cash) - netWorth(this.s, a.id, a.cash));
    const ranking = [...alive.map((p) => p.id), ...[...this.s.bankruptOrder].reverse()];
    const winner = alive[0]?.id ?? null;
    this.s.ended = { winner, ranking, reason };
    this.s.stage = { k: "ended" };
    this.s.trades = [];
    this.emit({ e: "end", winner, reason });
  }

  bankrupt(p: CPlayer, creditorId: string | null): void {
    const creditor = player(this.s, creditorId) ?? null;
    // Les bâtiments retournent à la banque contre la moitié de leur prix.
    this.s.tiles.forEach((o, i) => {
      if (o.owner !== p.id || o.houses === 0) return;
      const t = tilesOf(this.s)[i]!;
      p.cash += Math.floor(buildingsValue(t, o.houses) / 2);
      if (o.houses === maxLevel(t)) this.s.hotels++;
      else this.s.houses += o.houses;
      o.houses = 0;
    });
    if (creditor && p.cash > 0) this.transfer(p, creditor, p.cash, "faillite");
    p.cash = 0;
    this.s.tiles.forEach((o) => {
      if (o.owner !== p.id) return;
      if (creditor) o.owner = creditor.id;
      else {
        o.owner = null;
        o.mortgaged = false;
      }
    });
    for (const deck of p.jailCards) {
      if (creditor) creditor.jailCards.push(deck);
      else this.s.decks[deck].push(theme(this.s.settings.board).cards[deck].findIndex((c) => c.effect.k === "jailCard"));
    }
    p.jailCards = [];
    p.bankrupt = true;
    p.inJail = false;
    this.s.bankruptOrder.push(p.id);
    this.s.trades = this.s.trades.filter((t) => t.from !== p.id && t.to !== p.id);
    // Une dette envers quelqu'un qui n'est plus là revient à la banque.
    if (this.s.stage.k === "debt") for (const d of this.s.stage.debts) if (d.to === p.id) d.to = null;
    this.emit({ e: "bankrupt", p: p.id, to: creditor?.id ?? null });

    const alive = this.s.players.filter((q) => !q.bankrupt);
    if (alive.length <= 1) {
      this.endGame("last");
      return;
    }
    if (this.cur.id === p.id) this.nextTurn();
  }

  afterDebt(thenMove: number): void {
    const p = this.cur;
    this.s.stage = { k: "done" };
    if (thenMove > 0) {
      this.release(p, "fine");
      this.moveBy(p, thenMove);
    }
    this.settle();
  }

  // --- Gestion des biens -----------------------------------------------------

  build(p: CPlayer, i: number): string | null {
    const t = tilesOf(this.s)[i]!;
    const o = this.s.tiles[i]!;
    if (t.kind !== "street") return "On ne construit que sur les rues.";
    if (o.owner !== p.id) return "Cette rue n'est pas à toi.";
    const th = theme(this.s.settings.board);
    const group = groupTilesOf(this.s.settings.board, t.group!);
    const full = ownsGroup(this.s, p.id, t.group!);
    // Règle maison : on peut construire sur la rue où l'on vient de s'arrêter, quartier complet ou non.
    const landed = this.s.settings.buildOnLanding && this.s.landedOwn === i && current(this.s).id === p.id;
    if (!landed && !(full && this.s.settings.groupBuilding))
      return this.s.settings.buildOnLanding ? "On construit sur la case où l'on vient de s'arrêter." : "Il faut posséder tout le quartier.";
    if (o.mortgaged || (full && group.some((g) => this.s.tiles[g]!.mortgaged))) return "Une rue du quartier est hypothéquée.";
    const top = maxLevel(t);
    const cost = levelCost(t, o.houses + 1);
    if (o.houses >= top) return `Déjà un ${th.hotel} ici.`;
    if (full && this.s.settings.evenBuilding && o.houses > Math.min(...group.map((g) => this.s.tiles[g]!.houses)))
      return "Construction équilibrée : construis d'abord sur les autres rues du quartier.";
    if (p.cash < cost) return "Pas assez d'argent.";
    if (o.houses === top - 1) {
      if (this.s.hotels === 0) return `Plus de ${th.hotel}s en réserve.`;
      this.s.hotels--;
      this.s.houses += top - 1;
    } else {
      if (this.s.houses === 0) return `Plus de ${th.houses} en réserve.`;
      this.s.houses--;
    }
    o.houses++;
    this.transfer(p, null, cost, "construction");
    this.emit({ e: "build", p: p.id, tile: i, houses: o.houses });
    return null;
  }

  sell(p: CPlayer, i: number): string | null {
    const t = tilesOf(this.s)[i]!;
    const o = this.s.tiles[i]!;
    if (o.owner !== p.id) return "Cette rue n'est pas à toi.";
    if (o.houses === 0) return "Rien à vendre ici.";
    const group = groupTilesOf(this.s.settings.board, t.group!);
    if (this.s.settings.evenBuilding && o.houses < Math.max(...group.map((g) => this.s.tiles[g]!.houses)))
      return "Construction équilibrée : vends d'abord sur les rues les plus construites.";
    const top = maxLevel(t);
    const refund = Math.floor(levelCost(t, o.houses) / 2);
    if (o.houses === top) {
      if (this.s.houses < top - 1) return "Pas assez de maisons en réserve pour démonter l'hôtel.";
      this.s.houses -= top - 1;
      this.s.hotels++;
    } else {
      this.s.houses++;
    }
    o.houses--;
    this.transfer(null, p, refund, "vente de bâtiment");
    this.emit({ e: "sell", p: p.id, tile: i, houses: o.houses });
    return null;
  }

  mortgage(p: CPlayer, i: number): string | null {
    const t = tilesOf(this.s)[i]!;
    const o = this.s.tiles[i]!;
    if (!isBuyable(this.s.settings.board, i) || o.owner !== p.id) return "Ce bien n'est pas à toi.";
    if (o.mortgaged) return "Déjà hypothéqué.";
    if (t.group !== undefined && groupTilesOf(this.s.settings.board, t.group).some((g) => this.s.tiles[g]!.houses > 0))
      return "Vends d'abord les bâtiments du quartier.";
    o.mortgaged = true;
    this.transfer(null, p, mortgageOf(this.s.settings.board, i), "hypothèque");
    this.emit({ e: "mortgage", p: p.id, tile: i, on: true });
    return null;
  }

  unmortgage(p: CPlayer, i: number): string | null {
    const o = this.s.tiles[i]!;
    if (!isBuyable(this.s.settings.board, i) || o.owner !== p.id) return "Ce bien n'est pas à toi.";
    if (!o.mortgaged) return "Ce bien n'est pas hypothéqué.";
    const cost = unmortgageOf(this.s.settings.board, i);
    if (p.cash < cost) return "Pas assez d'argent.";
    o.mortgaged = false;
    this.transfer(p, null, cost, "levée d'hypothèque");
    this.emit({ e: "mortgage", p: p.id, tile: i, on: false });
    return null;
  }

  // --- Échanges --------------------------------------------------------------

  validateOffer(owner: CPlayer, offer: Offer): string | null {
    if (owner.cash < offer.cash) return `${owner.name} n'a pas assez d'argent.`;
    if (owner.jailCards.length < offer.jailCards) return `${owner.name} n'a pas ces bons de sortie.`;
    for (const i of offer.tiles) {
      const o = this.s.tiles[i]!;
      if (!isBuyable(this.s.settings.board, i) || o.owner !== owner.id) return `${tilesOf(this.s)[i]!.name} n'appartient pas à ${owner.name}.`;
      const g = tilesOf(this.s)[i]!.group;
      if (g !== undefined && groupTilesOf(this.s.settings.board, g).some((x) => this.s.tiles[x]!.houses > 0))
        return `Il faut d'abord vendre les bâtiments du quartier de ${tilesOf(this.s)[i]!.name}.`;
    }
    return null;
  }

  propose(p: CPlayer, to: string, give: Offer, get: Offer): string | null {
    const target = player(this.s, to);
    if (!target || target.bankrupt || target.id === p.id) return "Joueur invalide.";
    if (give.cash + get.cash + give.tiles.length + get.tiles.length + give.jailCards + get.jailCards === 0)
      return "Offre vide.";
    if (this.s.trades.filter((t) => t.from === p.id).length >= 3) return "Trop d'offres en cours.";
    const err = this.validateOffer(p, give) ?? this.validateOffer(target, get);
    if (err) return err;
    const id = this.s.nextTradeId++;
    this.s.trades.push({ id, from: p.id, to, give, get });
    this.emit({ e: "offer", id, from: p.id, to });
    return null;
  }

  accept(p: CPlayer, id: number): string | null {
    const t = this.s.trades.find((x) => x.id === id);
    if (!t || t.to !== p.id) return "Offre introuvable.";
    const from = player(this.s, t.from)!;
    const err = this.validateOffer(from, t.give) ?? this.validateOffer(p, t.get);
    if (err) return err;
    // Biens hypothéqués reçus : 10 % d'intérêts à payer tout de suite.
    const fee = (tiles: number[]) =>
      tiles.reduce((a, i) => a + (this.s.tiles[i]!.mortgaged ? Math.ceil(mortgageOf(this.s.settings.board, i) * 0.1) : 0), 0);
    const feeTo = fee(t.give.tiles);
    const feeFrom = fee(t.get.tiles);
    if (p.cash - t.get.cash + t.give.cash < feeTo) return `${p.name} ne pourrait pas payer les intérêts d'hypothèque.`;
    if (from.cash - t.give.cash + t.get.cash < feeFrom) return `${from.name} ne pourrait pas payer les intérêts d'hypothèque.`;

    this.transfer(from, p, t.give.cash, "échange");
    this.transfer(p, from, t.get.cash, "échange");
    for (const i of t.give.tiles) this.s.tiles[i]!.owner = p.id;
    for (const i of t.get.tiles) this.s.tiles[i]!.owner = from.id;
    p.jailCards.push(...from.jailCards.splice(0, t.give.jailCards));
    from.jailCards.push(...p.jailCards.splice(0, t.get.jailCards));
    this.transfer(p, null, feeTo, "intérêts d'hypothèque");
    this.transfer(from, null, feeFrom, "intérêts d'hypothèque");
    this.s.trades = this.s.trades.filter((x) => x.id !== id);
    this.emit({ e: "trade", id, from: from.id, to: p.id, done: true });
    return null;
  }
}

/** Applique un coup. Retourne un nouvel état (l'ancien n'est jamais modifié) ou une erreur lisible. */
export function applyMove(state: CState, pid: string, move: MonoFlopMove, ctx: Ctx): MoveResult {
  if (state.ended) return { ok: false, error: "La partie est terminée." };
  const s = structuredClone(state);
  const g = new Engine(s, ctx);
  const p = player(s, pid);
  if (!p || p.bankrupt) return { ok: false, error: "Tu ne joues pas (ou plus) dans cette partie." };
  // Une enchère expirée se clôt avant tout autre coup.
  g.checkAuction();
  const st = s.stage;
  const mine = current(s).id === pid;
  const err = (e: string): MoveResult => ({ ok: false, error: e });
  const NOT_YOUR_TURN = "Ce n'est pas ton tour.";

  let e: string | null = null;
  switch (move.k) {
    case "roll":
      if (!mine) return err(NOT_YOUR_TURN);
      if (st.k !== "roll") return err("Tu ne peux pas lancer les dés maintenant.");
      e = g.roll();
      break;
    case "jailPay":
      if (!mine) return err(NOT_YOUR_TURN);
      if (st.k !== "roll" || !p.inJail) return err("Tu n'es pas en prison.");
      if (p.cash < JAIL_FINE) return err("Pas assez d'argent.");
      g.transfer(p, null, JAIL_FINE, `sortie · ${g.jailName}`);
      g.release(p, "fine");
      break;
    case "jailCard": {
      if (!mine) return err(NOT_YOUR_TURN);
      if (st.k !== "roll" || !p.inJail) return err("Tu n'es pas en prison.");
      const deck = p.jailCards.shift();
      if (!deck) return err("Tu n'as pas de bon de sortie.");
      s.decks[deck].push(theme(s.settings.board).cards[deck].findIndex((c) => c.effect.k === "jailCard"));
      g.release(p, "card");
      break;
    }
    case "buy": {
      if (!mine) return err(NOT_YOUR_TURN);
      if (st.k !== "buy") return err("Rien à acheter.");
      const tile = tilesOf(s)[st.tile]!;
      const houses = move.houses ?? 0;
      if (houses > 0 && (!s.settings.buyWithHouses || tile.kind !== "street")) return err("Achat avec maisons non autorisé ici.");
      if (houses > s.houses) return err("Plus assez de maisons en réserve.");
      const price = tile.price! + buildingsValue(tile, houses);
      if (p.cash < price) return err("Pas assez d'argent : hypothèque, vends, ou laisse passer.");
      g.transfer(p, null, price, houses ? `achat avec ${houses} maison${houses > 1 ? "s" : ""}` : "achat");
      s.tiles[st.tile]!.owner = p.id;
      g.emit({ e: "buy", p: p.id, tile: st.tile, price });
      if (houses > 0) {
        s.tiles[st.tile]!.houses = houses;
        s.houses -= houses;
        g.emit({ e: "build", p: p.id, tile: st.tile, houses });
      }
      s.stage = { k: "done" };
      g.settle();
      break;
    }
    case "decline":
      if (!mine) return err(NOT_YOUR_TURN);
      if (st.k !== "buy") return err("Rien à refuser.");
      if (s.settings.auctions) g.startAuction(st.tile);
      else {
        s.stage = { k: "done" };
        g.settle();
      }
      break;
    case "bid": {
      if (s.stage.k !== "auction") return err("Pas d'enchère en cours.");
      const a = s.stage;
      if (!a.active.includes(pid)) return err("Tu t'es retiré de cette enchère.");
      if (move.amount <= a.bid) return err(`Il faut dépasser ${a.bid} ${theme(s.settings.board).currency}.`);
      if (move.amount > p.cash) return err("Tu n'as pas cette somme.");
      a.bid = move.amount;
      a.bidder = pid;
      a.deadline = Math.max(a.deadline, ctx.now + AUCTION_EXTEND_MS);
      g.emit({ e: "bid", p: pid, amount: move.amount });
      g.checkAuction();
      break;
    }
    case "pass": {
      if (s.stage.k !== "auction") return err("Pas d'enchère en cours.");
      const a = s.stage;
      if (!a.active.includes(pid)) return err("Déjà retiré.");
      if (a.bidder === pid) return err("Tu as la meilleure offre : impossible de te retirer.");
      a.active = a.active.filter((x) => x !== pid);
      g.emit({ e: "pass", p: pid });
      g.checkAuction();
      break;
    }
    case "end":
      if (!mine) return err(NOT_YOUR_TURN);
      if (st.k !== "done") return err(st.k === "roll" ? "Lance d'abord les dés." : "Termine d'abord l'action en cours.");
      g.nextTurn();
      break;
    case "pay": {
      if (!mine || st.k !== "debt") return err("Aucune dette à régler.");
      const total = st.debts.reduce((a, d) => a + d.amount, 0);
      if (p.cash < total) return err(`Il te manque ${total - p.cash} ${theme(s.settings.board).currency} : vends ou hypothèque.`);
      for (const d of st.debts) g.transfer(p, player(s, d.to) ?? null, d.amount, st.reason);
      g.afterDebt(st.thenMove);
      break;
    }
    case "bankrupt": {
      if (!mine || st.k !== "debt") return err("Tu ne peux déclarer faillite que face à une dette.");
      const creditor = st.debts.length === 1 ? st.debts[0]!.to : null;
      g.bankrupt(p, creditor);
      break;
    }
    case "build":
      if (st.k === "auction" || st.k === "buy" || st.k === "debt") return err("Attends la fin de l'action en cours.");
      e = g.build(p, move.tile);
      break;
    case "unmortgage":
      if (st.k === "auction" || st.k === "buy" || st.k === "debt") return err("Attends la fin de l'action en cours.");
      e = g.unmortgage(p, move.tile);
      break;
    case "sell":
      if (st.k === "auction") return err("Attends la fin de l'enchère.");
      e = g.sell(p, move.tile);
      break;
    case "mortgage":
      if (st.k === "auction") return err("Attends la fin de l'enchère.");
      e = g.mortgage(p, move.tile);
      break;
    case "propose":
      e = g.propose(p, move.to, move.give, move.get);
      break;
    case "accept":
      if (st.k === "auction") return err("Attends la fin de l'enchère.");
      e = g.accept(p, move.trade);
      break;
    case "reject":
    case "cancel": {
      const t = s.trades.find((x) => x.id === move.trade);
      if (!t || (move.k === "reject" ? t.to : t.from) !== pid) return err("Offre introuvable.");
      s.trades = s.trades.filter((x) => x.id !== t.id);
      g.emit({ e: "trade", id: t.id, from: t.from, to: t.to, done: false });
      break;
    }
  }
  if (e) return err(e);
  s.log = [...s.log, ...g.ev].slice(-LOG_SIZE);
  return { ok: true, state: s, events: g.ev };
}

/** Échéances (fin d'enchère, limite de temps). Retourne null si rien n'a changé. */
export function tick(state: CState, ctx: Ctx): { state: CState; events: CEvent[] } | null {
  if (state.ended) return null;
  const due = nextDeadline(state);
  if (due === null || ctx.now < due) return null;
  const s = structuredClone(state);
  const g = new Engine(s, ctx);
  const limit = s.settings.timeLimitMin;
  if (limit > 0 && ctx.now >= s.startedAt + limit * 60_000) g.endGame("time");
  else g.checkAuction();
  if (g.ev.length === 0) return null;
  s.log = [...s.log, ...g.ev].slice(-LOG_SIZE);
  return { state: s, events: g.ev };
}

export function nextDeadline(s: CState): number | null {
  if (s.ended) return null;
  const list: number[] = [];
  if (s.stage.k === "auction") list.push(s.stage.deadline);
  if (s.settings.timeLimitMin > 0) list.push(s.startedAt + s.settings.timeLimitMin * 60_000);
  return list.length ? Math.min(...list) : null;
}

/** Abandon (joueur qui quitte la partie) : faillite envers la banque, quel que soit le moment. */
export function forfeit(state: CState, pid: string, ctx: Ctx): { state: CState; events: CEvent[] } | null {
  const p = player(state, pid);
  if (state.ended || !p || p.bankrupt) return null;
  const s = structuredClone(state);
  const g = new Engine(s, ctx);
  const st = s.stage;
  if (st.k === "auction") {
    st.active = st.active.filter((x) => x !== pid);
    if (st.bidder === pid) {
      st.bidder = null;
      st.bid = 0;
    }
  }
  const wasCurrent = current(s).id === pid;
  if (wasCurrent && (st.k === "buy" || st.k === "debt")) s.stage = { k: "done" };
  g.bankrupt(player(s, pid)!, null);
  g.checkAuction();
  s.log = [...s.log, ...g.ev].slice(-LOG_SIZE);
  return { state: s, events: g.ev };
}

/** Joueurs dont on attend une décision (l'enchère, elle, se termine seule à l'échéance). */
export function waitingFor(s: CState): string[] {
  if (s.ended || s.stage.k === "auction") return [];
  return [current(s).id];
}

/**
 * Tour automatique prudent d'un joueur absent : lancer, ne rien acheter, ne pas enchérir,
 * payer ce qui est dû (en vendant puis hypothéquant si besoin), sinon faillite, puis finir le tour.
 */
export function autoPlay(s: CState, pid: string, ctx: Ctx): { state: CState; events: CEvent[] } | null {
  if (s.ended) return null;
  const p = player(s, pid);
  if (!p || p.bankrupt) return null;
  const candidates: MonoFlopMove[] = [];
  const st = s.stage;
  if (st.k === "auction") {
    if (st.active.includes(pid) && st.bidder !== pid) candidates.push({ k: "pass" });
  } else if (current(s).id === pid) {
    if (st.k === "roll") candidates.push({ k: "roll" });
    if (st.k === "buy") candidates.push({ k: "decline" });
    if (st.k === "done") candidates.push({ k: "end" });
    if (st.k === "debt") {
      candidates.push({ k: "pay" });
      const mine = s.tiles.map((o, i) => ({ o, i })).filter(({ o }) => o.owner === pid);
      for (const { i } of [...mine].sort((a, b) => b.o.houses - a.o.houses)) if (s.tiles[i]!.houses > 0) candidates.push({ k: "sell", tile: i });
      for (const { o, i } of mine) if (!o.mortgaged) candidates.push({ k: "mortgage", tile: i });
      candidates.push({ k: "bankrupt" });
    }
  }
  for (const m of candidates) {
    const r = applyMove(s, pid, m, ctx);
    if (r.ok) return { state: r.state, events: r.events };
  }
  return null;
}
