import { defaultSettings } from "../../../games.js";
import { seeded } from "../../test-utils.js";
import { TILES } from "../board.js";
import { CARDS, type Deck } from "../cards.js";
import { applyMove, createGame, tick, type MState } from "../engine.js";

/*
 * La table de jeu des tests « règles officielles » : poser un pion, distribuer des titres, imposer les dés, jouer.
 * Elle seule connaît le moteur ; les tests ne parlent que de règles, de cases et de montants.
 */

const NAMES = ["Ana", "Bob", "Cy", "Dan", "Eve", "Fay"];
type Place = { owner?: string; houses?: number; hotel?: boolean; mortgaged?: boolean };

export class Table {
  s: MState;
  now = 1000;
  last: { e: string }[] = [];

  constructor(n = 3, settings: Record<string, unknown> = {}) {
    const players = NAMES.slice(0, n).map((name, k) => ({ id: name[0]!.toLowerCase(), name, color: k }));
    this.s = createGame(players, { ...defaultSettings("monoflop"), ...settings } as never, { rng: seeded(1), now: 0 });
    this.s.players.sort((x, y) => x.id.localeCompare(y.id));
  }

  static i(name: string): number {
    const i = TILES.findIndex((t) => t.name === name);
    if (i < 0) throw new Error(`case inconnue : ${name}`);
    return i;
  }

  // --- Mise en place ---------------------------------------------------------------

  p(id: string) {
    return this.s.players.find((p) => p.id === id)!;
  }
  cash(id: string, amount?: number): number {
    if (amount !== undefined) this.p(id).cash = amount;
    return this.p(id).cash;
  }
  put(name: string, o: Place): this {
    const t = this.s.tiles[Table.i(name)]!;
    if (o.owner) t.owner = o.owner;
    t.level = o.hotel ? 5 : (o.houses ?? t.level);
    t.pledged = !!o.mortgaged;
    return this;
  }
  give(id: string, ...names: string[]): this {
    for (const n of names) this.put(n, { owner: id });
    return this;
  }
  /** La prochaine carte de ce paquet. */
  stack(deck: Deck, title: string): number {
    const c = CARDS[deck].findIndex((x) => x.title === title);
    this.s.decks[deck] = [c, ...this.s.decks[deck].filter((x) => x !== c)];
    return c;
  }
  jail(id: string): this {
    this.p(id).pos = TILES.findIndex((t) => t.kind === "camp");
    this.p(id).held = true;
    return this;
  }

  // --- Jouer -------------------------------------------------------------------------

  play(id: string, move: Record<string, unknown>, ...dice: number[]): this {
    const why = this.try(id, move, ...dice);
    if (why) throw new Error(`${id} ${JSON.stringify(move)} : ${why}`);
    return this;
  }
  /** Tente un coup : le refus en clair, ou null s'il est passé. */
  try(id: string, move: Record<string, unknown>, ...dice: number[]): string | null {
    const q = [...dice];
    const r = applyMove(this.s, id, move as never, { rng: () => (q.shift() ?? 1) - 1, now: this.now });
    if (!r.ok) return r.error;
    this.s = r.state;
    this.last = r.events;
    return null;
  }
  /** Lance les deux dés, le pion posé pour arriver exactement sur cette case. */
  land(id: string, name: string, a = 1, b = 2, ...more: number[]): this {
    this.p(id).pos = (Table.i(name) - a - b + TILES.length) % TILES.length;
    return this.play(id, { k: "roll" }, a, b, ...more);
  }
  /** Finit le tour en cours, puis ceux des joueurs suivants, jusqu'à celui-ci. */
  until(id: string): this {
    for (let guard = 0; guard < 40; guard++) {
      const cur = this.turn;
      if (cur === id && this.stage === "roll") return this;
      if (this.stage === "roll") this.land(cur, "Camp Est");
      else this.play(cur, { k: "end" });
    }
    throw new Error(`jamais au tour de ${id}`);
  }
  /** Le temps de l'enchère s'écoule. */
  expire(): this {
    const st = this.s.stage as { deadline: number };
    this.now = st.deadline;
    this.s = tick(this.s, { rng: () => 0, now: this.now })!.state;
    return this;
  }
  /** Tous se retirent de l'enchère en cours, sauf ces joueurs. */
  passAll(...except: string[]): this {
    for (const p of this.s.players) if (this.stage === "auction" && !p.bankrupt && !except.includes(p.id)) this.try(p.id, { k: "pass" });
    return this;
  }

  // --- Lire ------------------------------------------------------------------------------

  get stage(): string {
    return this.s.stage.k;
  }
  get turn(): string {
    return this.s.players[this.s.turn]!.id;
  }
  at(id: string): string {
    return TILES[this.p(id).pos]!.name;
  }
  owner(name: string): string | null {
    return this.s.tiles[Table.i(name)]!.owner;
  }
  mortgaged(name: string): boolean {
    return this.s.tiles[Table.i(name)]!.pledged;
  }
  houses(name: string): number {
    const { level } = this.s.tiles[Table.i(name)]!;
    return level === 5 ? 0 : level;
  }
  hotel(name: string): boolean {
    return this.s.tiles[Table.i(name)]!.level === 5;
  }
  /** Ce qui est posé sur le plateau : la banque garde le reste. */
  get built(): { houses: number; hotels: number } {
    const l = this.s.tiles.map((t) => t.level);
    return { houses: l.reduce((a, x) => a + (x === 5 ? 0 : x), 0), hotels: l.filter((x) => x === 5).length };
  }
  exitCards(id: string): number {
    return this.p(id).vouchers.exit;
  }
}

export const offer = (o: { cash?: number; tiles?: string[]; exits?: number } = {}) => ({ cash: o.cash ?? 0, tiles: (o.tiles ?? []).map(Table.i), exits: o.exits ?? 0 });
