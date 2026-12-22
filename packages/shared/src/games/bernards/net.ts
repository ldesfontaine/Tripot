import { ByteReader, ByteWriter } from "../../binary.js";
import { HALF_W, LIMITS, MAX_PROPS, blockDisc, findPath, straight, lightAt, makeCity, walkable, type City } from "./city.js";
import { CrabSt, PropSt, TICK_RATE, newCrab, shellInReach, stepCrab, type Crab, type CrabEnv, type CrabEvent, type Input, type Prop } from "./crab.js";
import { EVENTS, HELP_RANGE, MAX_HUMANS, Phase, createWorld, playInput, stepWorld, type BernardsSettings, type GameEvent, type NightEvent, type Patch, type World } from "./sim.js";
import { PROPS } from "./props.js";

/*
 * Netcode des Bernards, pensé pour 300 ms d'aller-retour, de la gigue et des pertes (TCP : une perte
 * retarde tout ce qui suit, puis tout arrive d'un coup).
 *  - Gestes : un par tick. Une rafale en retard est rejouée en entier, à crédit : le serveur ne jette
 *    rien de ce que le joueur a vu se passer, et personne n'y gagne de temps.
 *  - Instantanés : 20 par seconde, une table d'entiers, en delta depuis le dernier acquitté.
 *  - Client : son crabe est prédit avec la fonction du serveur ; le reste est montré un peu dans le
 *    passé, à un retard qui suit la gigue. Ce retard est annoncé au serveur, qui juge avec.
 */

export const TICK_MS = 1000 / TICK_RATE;
export const SNAP_EVERY = 3;
const NO_BASE = 0xffff;
const SNAP_HISTORY = 80;
const OP_INPUT = 1;
const OP_SNAPSHOT = 2;

export const EVENT_NAMES: readonly GameEvent["e"][] = [
  "enter", "leave", "toobig", "home", "power", "pinch", "bump", "signal", "crush", "dive",
  "scream", "bark", "love", "spotted", "reach", "trip", "slip", "dumped", "shrug", "putback", "taken", "sat", "locked", "saved",
  "caught", "splash", "miss", "slippery", "pinched", "kick", "grow", "thunder", "music", "dawn", "patrol", "knock", "missing", "startled",
];

export const seqNewer = (a: number, b: number): boolean => {
  const d = (a - b) & 0xffff;
  return d !== 0 && d < 0x8000;
};

// --- Gestes ---------------------------------------------------------------------------------------

export interface InputPacket {
  /** Change à chaque ouverture de page : la numérotation repart de zéro. */
  page: number;
  ack: number;
  /** Tick que le joueur avait à l'écran. */
  view: number;
  seq: number;
  input: Input;
}

export function encodeInput(p: InputPacket): Uint8Array {
  return new ByteWriter(16).u8(OP_INPUT).u8(p.page).u16(p.ack).varuint(Math.max(0, p.view)).u16(p.seq).u8(p.input.b).u8(p.input.dir).u8(p.input.aim).u8(p.input.choice).finish();
}

export function decodeInput(data: Uint8Array): InputPacket | null {
  try {
    const r = new ByteReader(data);
    if (r.u8() !== OP_INPUT) return null;
    const p = { page: r.u8(), ack: r.u16(), view: r.varuint(), seq: r.u16(), input: { b: r.u8(), dir: r.u8(), aim: r.u8(), choice: r.u8() } };
    return r.remaining === 0 && p.input.b < 64 && p.input.choice <= 3 ? p : null;
  } catch {
    return null;
  }
}

// --- Table d'entiers ---------------------------------------------------------------------------------

type Row = readonly number[];
const MAX_CRABS = 6;
const MAX_PATCHES = 10;
const BROKEN_WORDS = 6;
/** Lignes : général, crabes, humains, objets, flaques et fumées, décor écrasé. */
const AT_CRABS = 1;
const AT_HUMANS = AT_CRABS + MAX_CRABS;
const AT_PROPS = AT_HUMANS + MAX_HUMANS;
const AT_PATCHES = AT_PROPS + MAX_PROPS;
const AT_BROKEN = AT_PATCHES + MAX_PATCHES;
export const ROWS = AT_BROKEN + 1;
const widthOf = (row: number): number => (row === 0 ? 13 : row < AT_HUMANS ? 27 : row < AT_PROPS ? 8 : row < AT_PATCHES ? 8 : row < AT_BROKEN ? 4 : BROKEN_WORDS);
const POS = 256;
const ANG = 128 / Math.PI;
const q = (v: number, k: number): number => Math.round(v * k);

function rowsOf(w: World, last: readonly Row[]): Row[] {
  const out: Row[] = new Array<Row>(ROWS);
  const put = (i: number, row: number[]): void => {
    const old = last[i];
    // Ligne inchangée : on garde la même, la comparaison suivante est immédiate.
    out[i] = old && old.every((v, k) => v === row[k]) ? old : row;
  };
  put(0, [w.phase, w.phaseEnd, w.night, w.level, w.total, w.gained, w.goal, EVENTS.indexOf(w.event), w.whim, w.whimDone ? 1 : 0, Math.round(w.alarm), q(w.sight, 100), w.crabs.length]);
  for (let i = 0; i < MAX_CRABS; i++) {
    const c = w.crabs[i];
    put(AT_CRABS + i, c
      ? [q(c.x, POS), q(c.y, POS), q(c.vx, POS), q(c.vy, POS), q(c.face, 1000), c.st, c.shell, c.duck, c.cd, c.boost, c.boostK, q(c.boostDir, 1000), c.prev, c.mues, c.signal, c.fly, q(c.flyFrom.x, 16), q(c.flyFrom.y, 16), q(c.flyTo.x, 16), q(c.flyTo.y, 16), c.away ? 1 : 0, q(c.wish.x, 100), q(c.wish.y, 100), c.tally.families, c.tally.flung, c.soaped ? 1 : 0, Math.min(20, Math.ceil(c.nap / 10))]
      : new Array<number>(27).fill(0));
  }
  for (let i = 0; i < MAX_HUMANS; i++) {
    const h = w.humans[i]!;
    let who = h.target;
    let g = 0;
    for (let k = 0; k < h.gauge.length; k++) if (h.gauge[k]! > g) (g = h.gauge[k]!), h.st < 5 && (who = k);
    put(AT_HUMANS + i, [q(h.x, 64), q(h.y, 64), q(Math.atan2(Math.sin(h.dir), Math.cos(h.dir)), ANG), h.st, q(g, 20), who, h.prop, h.k]);
  }
  for (let i = 0; i < MAX_PROPS; i++) {
    const p = w.props[i];
    put(AT_PROPS + i, p ? [q(p.x, 64), q(p.y, 64), q(Math.atan2(Math.sin(p.dir), Math.cos(p.dir)), ANG), p.st, Math.ceil(p.on / 15), p.guest, p.k, Math.ceil(p.cool / 15)] : [0, 0, 0, PropSt.Home, 0, -1, -1, 0]);
  }
  for (let i = 0; i < MAX_PATCHES; i++) {
    const p = w.patches[i];
    put(AT_PATCHES + i, p ? [p.k + 1, q(p.x, 64), q(p.y, 64), Math.ceil(p.t / 15)] : [0, 0, 0, 0]);
  }
  const words = new Array<number>(BROKEN_WORDS).fill(0);
  w.broken.forEach((b, i) => b && (words[Math.floor(i / 24)]! |= 1 << i % 24));
  put(AT_BROKEN, words);
  return out;
}

export interface Snapshot {
  id: number;
  tick: number;
  ackSeq: number;
  rows: Row[];
  events: GameEvent[];
}

export function encodeSnapshot(s: Snapshot, baseId: number, base: readonly Row[] | null): Uint8Array {
  const w = new ByteWriter(256).u8(OP_SNAPSHOT).u16(s.id).u16(base ? baseId : NO_BASE).varuint(s.tick).u16(s.ackSeq);
  const changed: number[] = [];
  for (let i = 0; i < ROWS; i++) if (!base || (s.rows[i] !== base[i] && s.rows[i]!.some((v, k) => v !== base[i]![k]))) changed.push(i);
  w.varuint(changed.length);
  let prev = -1;
  for (const i of changed) {
    const row = s.rows[i]!;
    const old = base?.[i];
    let mask = 0;
    row.forEach((v, k) => v !== (old ? old[k] : 0) && (mask |= 1 << k));
    w.varuint(i - prev - 1).varuint(mask);
    row.forEach((v, k) => mask & (1 << k) && w.svar(v - (old ? old[k]! : 0)));
    prev = i;
  }
  const events = s.events.slice(0, 200);
  w.u8(events.length);
  for (const e of events) w.u8(EVENT_NAMES.indexOf(e.e)).varuint(e.h).svar(e.n);
  return w.finish();
}

export function decodeSnapshot(data: Uint8Array, baseOf: (id: number) => readonly Row[] | undefined): Snapshot | "nobase" | null {
  try {
    const r = new ByteReader(data);
    if (r.u8() !== OP_SNAPSHOT) return null;
    const id = r.u16();
    const baseId = r.u16();
    const tick = r.varuint();
    const ackSeq = r.u16();
    const base = baseId === NO_BASE ? undefined : baseOf(baseId);
    if (baseId !== NO_BASE && !base) return "nobase";
    const rows: Row[] = base ? [...base] : Array.from({ length: ROWS }, (_, i) => new Array<number>(widthOf(i)).fill(0));
    const n = r.varuint();
    let at = -1;
    for (let k = 0; k < n; k++) {
      at += r.varuint() + 1;
      const mask = r.varuint();
      const old = rows[at];
      if (!old) return null;
      const row = [...old];
      for (let j = 0; j < row.length; j++) if (mask & (1 << j)) row[j]! += r.svar();
      rows[at] = row;
    }
    const events: GameEvent[] = [];
    for (let k = r.u8(); k > 0; k--) {
      const e = EVENT_NAMES[r.u8()];
      const h = r.varuint();
      const m = r.svar();
      if (!e) return null;
      events.push({ e, h, n: m });
    }
    return r.remaining === 0 ? { id, tick, ackSeq, rows, events } : null;
  } catch {
    return null;
  }
}

// --- Côté serveur --------------------------------------------------------------------------------------

interface Remote {
  slot: number;
  queue: InputPacket[];
  page: number;
  last: number;
  ack: number;
  /** Ticks de jeu auxquels ce joueur a encore droit : rattraper un retard, jamais aller plus vite. */
  credit: number;
}

const MAX_CREDIT = 75;

export class BernardsHost {
  readonly world: World;
  private readonly remotes = new Map<string, Remote>();
  private readonly history = new Map<number, Row[]>();
  private snapId = 0;
  private current: Snapshot | null = null;
  private last: Row[] = [];
  private events: GameEvent[] = [];

  constructor(players: { id: string; name: string; color: number }[], settings: BernardsSettings, seed: number) {
    this.world = createWorld(players, settings, seed);
    players.forEach((p, slot) => this.remotes.set(p.id, { slot, queue: [], page: -1, last: 0, ack: NO_BASE, credit: 20 }));
  }

  input(playerId: string, data: Uint8Array): boolean {
    const r = this.remotes.get(playerId);
    const p = decodeInput(data);
    if (!r || !p) return false;
    r.ack = p.ack !== NO_BASE && this.history.has(p.ack) ? p.ack : NO_BASE;
    if (p.page !== r.page) {
      r.page = p.page;
      r.queue = [];
    } else if (!seqNewer(p.seq, r.last)) return true;
    r.last = p.seq;
    r.queue.push(p);
    if (r.queue.length > MAX_CREDIT) r.queue.shift();
    return true;
  }

  /** Avance d'un tick. Retourne vrai si la vue JSON a changé. */
  step(): boolean {
    const w = this.world;
    for (const r of this.remotes.values()) {
      r.credit = Math.min(MAX_CREDIT, r.credit + 1);
      const late = r.queue.length > 2 ? 4 : 1;
      for (let k = 0; k < late && r.queue.length && r.credit > 0; k++) {
        const p = r.queue.shift()!;
        r.credit--;
        w.crabs[r.slot]!.seq = p.seq;
        playInput(w, r.slot, p.input, Math.min(w.tick, p.view));
      }
    }
    stepWorld(w);
    if (w.events.length) this.events.push(...w.events.splice(0));
    if (w.tick % SNAP_EVERY === 0 || w.phase === Phase.Over) this.capture();
    const dirty = w.dirty;
    w.dirty = false;
    return dirty;
  }

  private capture(): void {
    this.snapId = (this.snapId + 1) & 0xffff;
    if (this.snapId === NO_BASE) this.snapId = 0;
    const rows = rowsOf(this.world, this.last);
    this.last = rows;
    this.history.set(this.snapId, rows);
    this.history.delete((this.snapId - SNAP_HISTORY) & 0xffff);
    this.current = { id: this.snapId, tick: this.world.tick, ackSeq: 0, rows, events: this.events };
    this.events = [];
  }

  get fresh(): boolean {
    return this.current?.tick === this.world.tick;
  }

  snapshotFor(playerId: string): Uint8Array | null {
    const s = this.current;
    if (!s) return null;
    const r = this.remotes.get(playerId);
    const base = r && r.ack !== NO_BASE ? (this.history.get(r.ack) ?? null) : null;
    return encodeSnapshot({ ...s, ackSeq: r ? this.world.crabs[r.slot]!.seq : 0 }, r?.ack ?? NO_BASE, base);
  }

  /** Il quitte pour de bon : sa coquille reste là, en simple objet. */
  forfeit(playerId: string): void {
    const r = this.remotes.get(playerId);
    if (!r) return;
    const c = this.world.crabs[r.slot]!;
    if (c.shell >= 0) {
      const p = this.world.props[c.shell]!;
      if (p.st === PropSt.Worn && !this.world.crabs.some((o) => o !== c && o.shell === c.shell)) p.st = PropSt.Rest;
    }
    Object.assign(c, { shell: -1, st: CrabSt.Free, x: 0, y: -2, away: true, silent: 1e6 });
    this.remotes.delete(playerId);
    this.world.dirty = true;
  }
}

// --- Côté client -----------------------------------------------------------------------------------------

export interface HumanPose {
  x: number;
  y: number;
  dir: number;
  st: number;
  gauge: number;
  who: number;
  prop: number;
  k: number;
}

export interface CrabPose extends Crab {
  local: boolean;
  away: boolean;
  /** Vol plané : avancement 0 à 1, ou -1. */
  fly: number;
  flyFrom: { x: number; y: number };
  flyTo: { x: number; y: number };
  families: number;
  flung: number;
  /** Sommeil de fin de nuit, 0 à 1. */
  nap: number;
}

export interface PropPose extends Prop {
  /** Crabe qui le porte, -1 sinon. */
  worn: number;
}

export interface Scene {
  tick: number;
  phase: number;
  phaseEnd: number;
  night: number;
  level: number;
  total: number;
  gained: number;
  goal: number;
  event: NightEvent;
  whim: number;
  whimDone: boolean;
  alarm: number;
  sight: number;
  limit: number;
  crabs: CrabPose[];
  humans: HumanPose[];
  props: PropPose[];
  patches: Patch[];
  broken: Uint8Array;
}

const wrapped = (a: number, b: number, t: number): number => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const MAX_EVENTS = 80;
/** Événements qui me concernent : montrés dès leur arrivée. */
const NOW = new Set<GameEvent["e"]>(["caught", "slippery", "splash", "grow", "dawn", "miss"]);
/** Mes propres gestes : déjà montrés par la prédiction. */
const MINE = new Set<GameEvent["e"]>(["enter", "leave", "toobig", "home", "power", "pinch", "bump", "signal", "dive"]);
const FLIGHT = 170;

/** Client réseau d'une partie : pur, sans DOM, testable sous Node. */
export class BernardsClient {
  readonly city: City;
  private readonly page: number;
  private readonly snaps = new Map<number, Row[]>();
  private readonly buffer: Snapshot[] = [];
  private pending: { seq: number; input: Input }[] = [];
  private seq = 0;
  private lastId = NO_BASE;
  private needFull = true;
  /** Mon crabe, en avance sur le serveur ; `before` : au tick précédent, pour lisser l'affichage. */
  local: Crab | null = null;
  private before = { x: 0, y: 0 };
  private smooth = { x: 0, y: 0 };
  /** Objets que je viens de poser ou de rapporter, tant que le serveur ne l'a pas confirmé. */
  private readonly moved = new Map<number, { x: number; y: number; home: boolean; seq: number }>();
  /** Retard d'arrivée : plancher lissé, excès récent, et retard affiché (ms). */
  private floor = 0;
  private excess = 0;
  private delay = 0;
  private readonly lates = new Array<number>(20).fill(0);
  private lateAt = 0;
  private ready = false;
  private lastRender = 0;
  private queue: { at: number; ev: GameEvent }[] = [];
  /** Mes gestes prédits, à sonoriser tout de suite. */
  readonly mine: CrabEvent[] = [];
  corrections: number[] = [];
  private readonly props: Prop[] = [];
  private broken = new Uint8Array(0);

  constructor(
    readonly slot: number,
    seed: number,
    page = Math.floor(Math.random() * 256),
  ) {
    this.city = makeCity(seed);
    this.page = page;
    this.broken = new Uint8Array(this.city.obstacles.length);
  }

  private get latest(): Snapshot | undefined {
    return this.buffer[this.buffer.length - 1];
  }

  onSnapshot(data: Uint8Array, now: number): boolean {
    const s = decodeSnapshot(data, (id) => this.snaps.get(id));
    if (s === "nobase") {
      this.needFull = true;
      return false;
    }
    if (!s || (this.lastId !== NO_BASE && !seqNewer(s.id, this.lastId))) return false;
    this.needFull = false;
    this.lastId = s.id;
    this.snaps.set(s.id, s.rows);
    this.snaps.delete((s.id - SNAP_HISTORY) & 0xffff);
    const before = this.latest;
    // Nouvelle nuit : rien à interpoler avec l'ancienne.
    if (before && before.rows[0]![2] !== s.rows[0]![2]) this.buffer.length = 0;
    this.buffer.push(s);
    if (this.buffer.length > 40) this.buffer.shift();
    this.clock(s.tick, now);
    for (const ev of s.events) {
      const about = ev.e === "caught" || ev.e === "slippery" || ev.e === "miss" ? ev.n === this.slot : ev.h === this.slot;
      if (MINE.has(ev.e) && ev.h === this.slot) continue;
      this.queue.push({ at: NOW.has(ev.e) && (about || ev.e === "grow" || ev.e === "dawn") ? 0 : s.tick, ev });
    }
    if (this.queue.length > MAX_EVENTS) this.queue.splice(0, this.queue.length - MAX_EVENTS);
    this.reconcile(s);
    return true;
  }

  /** Suit l'horloge du serveur : retard minimal observé, plus ce que la gigue impose. */
  private clock(tick: number, now: number): void {
    const late = now - tick * TICK_MS;
    if (!this.ready || Math.abs(late - this.floor) > 1500) {
      this.floor = late;
      this.excess = 20;
      this.delay = late + SNAP_EVERY * TICK_MS + 20;
      this.lates.fill(late);
      this.ready = true;
      return;
    }
    this.lates[this.lateAt++ % this.lates.length] = late;
    const best = Math.min(...this.lates);
    // Une perte retarde quelques paquets ; une pause les retarde tous. Au bout d'une seconde sans un seul
    // paquet à l'heure, c'est l'horloge qui a changé : on se recale d'un coup.
    if (this.lateAt > this.lates.length && best > this.floor + 40) this.floor = best;
    else if (late < this.floor) this.floor = mix(this.floor, late, 0.25);
    else this.floor += Math.min(0.4, (late - this.floor) * 0.01);
    this.excess = Math.min(180, Math.max(this.excess * 0.985, late - this.floor));
  }

  /** Tick du serveur montré à l'écran. */
  viewTick(now: number): number {
    return (now - this.delay) / TICK_MS;
  }

  private readRows(s: Snapshot): void {
    for (let i = 0; i < MAX_PROPS; i++) {
      const r = s.rows[AT_PROPS + i]!;
      const p = (this.props[i] ??= { k: 0, x: 0, y: 0, dir: 0, st: 0, on: 0, guest: -1, cool: 0 });
      p.x = r[0]! / 64;
      p.y = r[1]! / 64;
      p.dir = r[2]! / ANG;
      p.st = r[6]! < 0 ? PropSt.Home : r[3]!;
      p.on = r[4]! * 15;
      p.guest = r[5]!;
      p.cool = r[7]! * 15;
      p.k = Math.max(0, r[6]!);
    }
    const words = s.rows[AT_BROKEN]!;
    for (let i = 0; i < this.broken.length; i++) this.broken[i] = words[Math.floor(i / 24)]! & (1 << i % 24) ? 1 : 0;
  }

  private env(emit: (e: CrabEvent) => void): CrabEnv {
    const s = this.latest!;
    const crab = (slot: number) => s.rows[AT_CRABS + slot]!;
    const count = s.rows[0]![12]!;
    return {
      city: this.city,
      broken: this.broken,
      limit: LIMITS[Math.min(2, s.rows[0]![2]!)]!,
      level: s.rows[0]![3]!,
      props: this.props,
      exit: s.rows[0]![2]! > 0 && !this.mateLoaded(crab, count) ? this.city.exits[Math.min(2, s.rows[0]![2]!) - 1]! : null,
      resting: s.rows[0]![0] !== Phase.Night,
      others: (slot, prop) => {
        let n = 0;
        for (let i = 0; i < count; i++) if (i !== slot && crab(i)[6] === prop && !crab(i)[20]) n++;
        return n;
      },
      helpers: (slot, x, y) => {
        let n = 0;
        for (let i = 0; i < count; i++) {
          const r = crab(i);
          if (i !== slot && !r[20] && r[5] === CrabSt.Free && r[6]! < 0 && Math.hypot(r[0]! / POS - x, r[1]! / POS - y) < HELP_RANGE) n++;
        }
        return n;
      },
      pull: (slot, prop) => {
        const sum = { x: 0, y: 0 };
        for (let i = 0; i < count; i++)
          if (i !== slot && crab(i)[6] === prop && !crab(i)[20]) {
            sum.x += crab(i)[21]! / 100;
            sum.y += crab(i)[22]! / 100;
          }
        return sum;
      },
      emit,
    };
  }

  private reconcile(s: Snapshot): void {
    this.readRows(s);
    for (const [n, m] of this.moved) if (!seqNewer(m.seq, s.ackSeq)) this.moved.delete(n);
    if (this.slot >= s.rows[0]![12]!) return;
    const old = this.local;
    const c = readCrab(newCrab(this.slot), s.rows[AT_CRABS + this.slot]!);
    this.pending = this.pending.filter((p) => seqNewer(p.seq, s.ackSeq));
    const env = this.env(() => {});
    for (const p of this.pending) stepCrab(c, p.input, env);
    if (old) {
      const dx = old.x - c.x;
      const dy = old.y - c.y;
      const err = Math.hypot(dx, dy);
      this.corrections.push(err);
      if (this.corrections.length > 400) this.corrections.shift();
      this.before.x -= dx;
      this.before.y -= dy;
      // Petit écart : fondu. Grand (capture, objet déjà pris) : on accepte tout de suite.
      if (err < 1.6) {
        this.smooth.x += dx;
        this.smooth.y += dy;
      } else {
        this.smooth = { x: 0, y: 0 };
        this.before = { x: c.x, y: c.y };
      }
    } else this.before = { x: c.x, y: c.y };
    this.local = c;
  }

  /** Un tick de mes touches : effet immédiat ici, et paquet à envoyer. */
  tickInput(input: Input, now: number): Uint8Array {
    this.seq = (this.seq + 1) & 0xffff;
    this.pending.push({ seq: this.seq, input });
    if (this.pending.length > 150) this.pending.shift();
    const c = this.local;
    if (c && this.latest) {
      this.before = { x: c.x, y: c.y };
      const phase = this.latest.rows[0]![0]!;
      if (phase !== Phase.Over)
        stepCrab(c, input, this.env((e) => {
          this.mine.push(e);
          if (e.e === "leave" || e.e === "home") this.moved.set(e.n, { x: this.before.x, y: this.before.y, home: e.e === "home", seq: this.seq });
          if (e.e === "enter") this.moved.delete(e.n);
        }));
    }
    return encodeInput({ page: this.page, ack: this.needFull ? NO_BASE : this.lastId, view: Math.max(0, Math.round(this.viewTick(now))), seq: this.seq, input });
  }

  /** Événements arrivés à l'heure de l'écran. */
  takeEvents(now: number): GameEvent[] {
    const t = this.viewTick(now);
    const out: GameEvent[] = [];
    this.queue = this.queue.filter((x) => (x.at <= t ? (out.push(x.ev), false) : true));
    return out;
  }

  /** L'image à dessiner. `alpha` : avancement (0 à 1) entre mes deux derniers ticks. */
  scene(now: number, alpha: number): Scene | null {
    const latest = this.latest;
    if (!latest || !this.ready) return null;
    const dt = this.lastRender ? Math.min(100, now - this.lastRender) : 16;
    this.lastRender = now;
    // Le retard affiché glisse vers sa cible : le temps des autres ralentit ou accélère d'un rien, sans saut.
    const want = this.floor + this.excess + SNAP_EVERY * TICK_MS + 8;
    const gap = want - this.delay;
    this.delay += Math.abs(gap) > 700 ? gap : Math.max(-dt * 0.06, Math.min(dt * 0.12, gap));
    // Sous un objet partagé, l'autre change d'avis sans prévenir : l'écart se fond plus lentement.
    const shared = this.local && this.local.shell >= 0 && latest.rows.slice(AT_CRABS, AT_HUMANS).some((r, i) => i !== this.slot && i < latest.rows[0]![12]! && r[6] === this.local!.shell);
    const fade = Math.pow(shared ? 0.94 : 0.84, dt / TICK_MS);
    this.smooth.x *= fade;
    this.smooth.y *= fade;

    const rt = this.viewTick(now);
    let a = this.buffer[0]!;
    let b = a;
    for (let k = this.buffer.length - 1; k >= 0; k--)
      if (this.buffer[k]!.tick <= rt || k === 0) {
        a = this.buffer[k]!;
        b = this.buffer[k + 1] ?? a;
        break;
      }
    const t = b.tick > a.tick ? Math.max(0, Math.min(1, (rt - a.tick) / (b.tick - a.tick))) : 0;
    const g = latest.rows[0]!;
    const count = g[12]!;

    const crabs: CrabPose[] = [];
    for (let i = 0; i < count; i++) {
      const la = a.rows[AT_CRABS + i]!;
      const lb = b.rows[AT_CRABS + i]!;
      const lr = latest.rows[AT_CRABS + i]!;
      const mine = i === this.slot && this.local;
      const c = readCrab(newCrab(i), t < 0.5 ? la : lb);
      const far = Math.hypot(la[0]! - lb[0]!, la[1]! - lb[1]!) > 4 * POS;
      if (!far) {
        c.x = mix(la[0]!, lb[0]!, t) / POS;
        c.y = mix(la[1]!, lb[1]!, t) / POS;
        c.face = wrapped(la[4]! / 1000, lb[4]! / 1000, t);
      }
      let src = t < 0.5 ? la : lb;
      let flyT = src[15]! > 0 ? src[15]! - (rt - (t < 0.5 ? a : b).tick) : 0;
      if (mine) {
        const l = this.local!;
        Object.assign(c, l);
        c.x = mix(this.before.x, l.x, alpha) + this.smooth.x;
        c.y = mix(this.before.y, l.y, alpha) + this.smooth.y;
        src = lr;
        flyT = lr[15]! > 0 ? lr[15]! - (now - this.floor) / TICK_MS + latest.tick : 0;
      }
      const total = c.mues & (1 << 7) ? 75 : FLIGHT;
      crabs.push({
        ...c,
        local: !!mine,
        away: lr[20] === 1,
        fly: c.st === CrabSt.Flung ? Math.max(0, Math.min(1, 1 - flyT / total)) : -1,
        flyFrom: { x: src[16]! / 16, y: src[17]! / 16 },
        flyTo: { x: src[18]! / 16, y: src[19]! / 16 },
        families: lr[23]!,
        flung: lr[24]!,
        nap: Math.min(1, lr[26]! / 10),
      });
    }

    const humans: HumanPose[] = [];
    for (let i = 0; i < MAX_HUMANS; i++) {
      const ha = a.rows[AT_HUMANS + i]!;
      const hb = b.rows[AT_HUMANS + i]!;
      const far = Math.hypot(ha[0]! - hb[0]!, ha[1]! - hb[1]!) > 3 * 64;
      const h = t < 0.5 ? ha : hb;
      humans.push({
        x: (far ? h[0]! : mix(ha[0]!, hb[0]!, t)) / 64,
        y: (far ? h[1]! : mix(ha[1]!, hb[1]!, t)) / 64,
        dir: wrapped(ha[2]! / ANG, hb[2]! / ANG, t),
        st: h[3]!,
        gauge: mix(ha[4]!, hb[4]!, t) / 20,
        who: h[5]!,
        prop: h[6]!,
        k: h[7]!,
      });
    }

    const props: PropPose[] = [];
    for (let i = 0; i < MAX_PROPS; i++) {
      const pa = a.rows[AT_PROPS + i]!;
      const pb = b.rows[AT_PROPS + i]!;
      if (pb[6]! < 0) continue;
      const far = Math.hypot(pa[0]! - pb[0]!, pa[1]! - pb[1]!) > 4 * 64;
      const p = t < 0.5 ? pa : pb;
      const pose: PropPose = { k: p[6]!, x: (far ? p[0]! : mix(pa[0]!, pb[0]!, t)) / 64, y: (far ? p[1]! : mix(pa[1]!, pb[1]!, t)) / 64, dir: wrapped(pa[2]! / ANG, pb[2]! / ANG, t), st: p[3]!, on: p[4]! * 15, guest: p[5]!, cool: p[7]! * 15, worn: -1 };
      for (const c of crabs) if (c.shell === i && !(c.slot === this.slot && !this.local)) pose.worn = c.slot;
      const mine = crabs[this.slot];
      const m = this.moved.get(i);
      if (mine?.local && mine.shell === i) {
        if (mine.st === CrabSt.Carried) {
          mine.x = pose.x;
          mine.y = pose.y;
        } else {
          pose.x = mine.x;
          pose.y = mine.y;
          pose.dir = mine.face;
          pose.st = PropSt.Worn;
        }
        pose.worn = this.slot;
      } else if (m) {
        pose.x = m.x;
        pose.y = m.y;
        pose.st = m.home ? PropSt.Home : PropSt.Rest;
        if (pose.worn === this.slot) pose.worn = -1;
      } else if (mine?.local && pose.worn < 0 && latest.rows[AT_PROPS + i]![3] === PropSt.Home) pose.st = PropSt.Home;
      props[i] = pose;
    }

    const patches: Patch[] = [];
    for (let i = 0; i < MAX_PATCHES; i++) {
      const p = b.rows[AT_PATCHES + i]!;
      if (p[0]) patches.push({ k: p[0] - 1, x: p[1]! / 64, y: p[2]! / 64, t: p[3]! * 15, uses: 1, by: -1 });
    }
    return {
      tick: rt,
      phase: g[0]!,
      phaseEnd: g[1]!,
      night: g[2]!,
      level: g[3]!,
      total: g[4]!,
      gained: g[5]!,
      goal: g[6]!,
      event: EVENTS[g[7]!]!,
      whim: g[8]!,
      whimDone: g[9] === 1,
      alarm: g[10]!,
      sight: g[11]! / 100,
      limit: LIMITS[Math.min(2, g[2]!)]!,
      crabs,
      humans,
      props,
      patches,
      broken: this.broken,
    };
  }

  /** Objet dans lequel la touche « s'installer » me mettrait maintenant. */
  reachable(): { i: number; big: boolean } {
    const c = this.local;
    if (!c || !this.latest || c.shell >= 0 || c.st !== CrabSt.Free) return { i: -1, big: false };
    return shellInReach(c, this.env(() => {}));
  }

  /** Point à viser, `ahead` mètres plus loin sur le chemin qui mène là-bas, et longueur de ce chemin. */
  wayTo(x: number, y: number, ahead: number, withSize = 0): { x: number; y: number; total: number } {
    const c = this.local;
    if (!c || !this.latest) return { x, y, total: 0 };
    const size = withSize || (c.shell >= 0 ? PROPS[this.props[c.shell]!.k]!.size : 1);
    const limit = LIMITS[Math.min(2, this.latest.rows[0]![2]!)]!;
    const grid = walkable(this.city, this.broken, size >= 5 ? 1.25 : size >= 3 ? 0.75 : 0.42, size >= 5);
    // Un objet trop lourd pour être poussé barre la route autant qu'un mur.
    const r = c.shell >= 0 ? PROPS[this.props[c.shell]!.k]!.r : 0.35;
    for (const p of this.props) if (p.st === PropSt.Rest && PROPS[p.k]!.size > size) blockDisc(grid, p.x, p.y, PROPS[p.k]!.r + r * 0.9);
    const path = findPath(grid, c.x, c.y, x, y, limit);
    let total = 0;
    let from: { x: number; y: number } = c;
    let hidden = false;
    let aim: { x: number; y: number } | null = null;
    for (const p of path) {
      total += Math.hypot(p.x - from.x, p.y - from.y);
      // Le point le plus loin où l'on va tout droit : viser derrière un angle ferait marcher contre un mur.
      if (!aim || (!hidden && total <= ahead + 1 && straight(grid, c.x, c.y, p.x, p.y))) aim = p;
      else hidden = true;
      from = p;
    }
    return { ...(aim ?? path.at(-1) ?? { x, y }), total: total || Math.hypot(x - c.x, y - c.y) };
  }

  /** Un équipier qui porte quelque chose, tout près de moi. Même règle que le serveur. */
  private mateLoaded(crab: (i: number) => ArrayLike<number>, count: number): boolean {
    const c = this.local;
    for (let i = 0; c && i < count; i++) {
      const r = crab(i);
      if (i !== this.slot && !r[20] && r[6]! >= 0 && Math.hypot(r[0]! / POS - c.x, r[1]! / POS - c.y) < HELP_RANGE) return true;
    }
    return false;
  }

  /** Éclairage là où je suis : 0 dans l'ombre, 1 en pleine lumière. */
  light(): number {
    const c = this.local;
    if (!c || !this.latest) return 1;
    const event = EVENTS[this.latest.rows[0]![7]!];
    if (event === "orage" && this.latest.rows[0]![11]! > 100) return 1;
    return lightAt(this.city, c.x, c.y, this.broken) * (event === "panne" ? 0.2 : 1);
  }

  /** Heure du serveur, sans le retard d'affichage : pour les comptes à rebours. */
  serverTick(now: number): number {
    return (now - this.floor) / TICK_MS;
  }

  /** Tick du dernier instantané reçu. */
  get lastTick(): number {
    return this.latest?.tick ?? 0;
  }

  get pendingCount(): number {
    return this.pending.length;
  }
}

function readCrab(c: Crab, r: Row): Crab {
  c.x = r[0]! / POS;
  c.y = r[1]! / POS;
  c.vx = r[2]! / POS;
  c.vy = r[3]! / POS;
  c.face = r[4]! / 1000;
  c.st = r[5]! as Crab["st"];
  c.shell = r[6]!;
  c.duck = r[7]!;
  c.cd = r[8]!;
  c.boost = r[9]!;
  c.boostK = r[10]!;
  c.boostDir = r[11]! / 1000;
  c.prev = r[12]!;
  c.mues = r[13]!;
  c.signal = r[14]!;
  return c;
}

export { HALF_W };
