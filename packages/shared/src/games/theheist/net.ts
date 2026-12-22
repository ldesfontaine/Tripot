import { ByteReader, ByteWriter } from "../../binary.js";
import { GRAB_RANGE, KEYS_MAX, St, TICK_RATE, Team, aimOf, aimedThing, eyeOf, nearLoot, fromTurn, newBody, stepBody, type Body, type BodyEvent, type Env, type Input, SHOT_TICKS } from "./body.js";
import { MAP_IDS, loadMap, train, type MapDef } from "./maps.js";
import { PROPS } from "./props.js";
import { Rng } from "./rng.js";
import type { Space, Thing } from "./space.js";
import { MAX_ACTORS, MAX_THINGS, Phase, To, Train, createWorld, playInput, stepWorld, type Actor, type Cloud, type GameEvent, type HeistSettings, type World } from "./sim.js";

/*
 * Netcode de TheHeist, pour 300 ms d'aller-retour, de la gigue et des pertes (TCP : une perte retarde tout
 * ce qui suit, puis tout arrive d'un coup).
 *  - Gestes : un par tick, rejoués en entier après un retard, à crédit.
 *  - Instantanés : 20 par seconde, une table d'entiers propre à chaque joueur, en delta.
 *  - Secret : la table d'un vigile ne contient que ce qu'il a vu. Un voleur déguisé y est une ligne d'objet
 *    comme les autres, à une place tirée au sort ; s'il bouge sans être vu, rien ne part. Un tricheur qui lirait
 *    ces messages n'en saurait pas plus que quelqu'un qui regarde l'écran.
 */

export const TICK_MS = 1000 / TICK_RATE;
export const SNAP_EVERY = 3;
const NO_BASE = 0xffff;
const SNAP_HISTORY = 80;
const OP_INPUT = 1;
const OP_SNAPSHOT = 2;

export const EVENT_NAMES: readonly GameEvent["e"][] = [
  "jump", "land", "slide", "swap", "reveal", "nope", "shot", "grab", "scan", "smoke", "decoy", "empty", "search",
  "beam", "unmask", "hit", "wrong", "caught", "back", "loot", "refill", "deliver", "drop", "scanned", "ping", "noise", "event", "goal", "missed", "train", "slip",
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
  return new ByteWriter(20).u8(OP_INPUT).u8(p.page).u16(p.ack).varuint(Math.max(0, p.view)).u16(p.seq).u16(p.input.b).u8(p.input.dir).u16(p.input.yaw).u16(p.input.pitch).finish();
}

export function decodeInput(data: Uint8Array): InputPacket | null {
  try {
    const r = new ByteReader(data);
    if (r.u8() !== OP_INPUT) return null;
    const p = { page: r.u8(), ack: r.u16(), view: r.varuint(), seq: r.u16(), input: { b: r.u16(), dir: r.u8(), yaw: r.u16(), pitch: r.u16() } };
    return r.remaining === 0 && p.input.b <= KEYS_MAX && p.input.yaw < 4096 && p.input.pitch < 4096 ? p : null;
  } catch {
    return null;
  }
}

// --- Table d'entiers ---------------------------------------------------------------------------------

type Row = readonly number[];
/** Plus de places que d'objets : la place d'un nouveau venu ne dit rien. */
export const SLOTS = MAX_THINGS + MAX_ACTORS + 22;
const MAX_CLOUDS = 8;
const AT_SELF = 1;
const AT_ACTORS = 2;
export const AT_THINGS = AT_ACTORS + MAX_ACTORS;
const AT_CLOUDS = AT_THINGS + SLOTS;
export const ROWS = AT_CLOUDS + MAX_CLOUDS;
const GLOBAL_W = 13;
const SELF_W = 30;
const ACTOR_W = 12;
const THING_W = 6;
const widthOf = (row: number): number => (row === 0 ? GLOBAL_W : row === AT_SELF ? SELF_W : row < AT_THINGS ? ACTOR_W : row < AT_CLOUDS ? THING_W : 4);
const POS = 256;
const LOW = 64;
const ANG = 128 / Math.PI;
const q = (v: number, k: number): number => Math.round(v * k);
const norm = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const zeros = (n: number): number[] => new Array<number>(n).fill(0);

const selfRow = (a: Actor, w: World): number[] => {
  const b = a.body;
  return [q(b.x, POS), q(b.y, POS), q(b.z, POS), q(b.vx, POS), q(b.vy, POS), q(b.vz, POS), q(norm(b.face), 1000), b.st, b.t, b.k + 1, q(norm(b.pdir), 1000), b.duck, b.ground, b.late, b.early, b.boost, b.slow, b.cd, b.cdSlide, b.cdMain, b.cdAlt, b.charge, b.prev, b.loot + 1, a.bag + 1, a.safe, b.loot >= 0 ? w.loots[b.loot]!.work : 0, b.heat, b.tapUse, b.tapMain];
};
function readSelf(r: Row): Body {
  return { x: r[0]! / POS, y: r[1]! / POS, z: r[2]! / POS, vx: r[3]! / POS, vy: r[4]! / POS, vz: r[5]! / POS, face: r[6]! / 1000, st: r[7]!, t: r[8]!, k: r[9]! - 1, pdir: r[10]! / 1000, duck: r[11]!, ground: r[12]!, late: r[13]!, early: r[14]!, boost: r[15]!, slow: r[16]!, cd: r[17]!, cdSlide: r[18]!, cdMain: r[19]!, cdAlt: r[20]!, charge: r[21]!, prev: r[22]!, loot: r[23]! - 1, heat: r[27]!, tapUse: r[28]!, tapMain: r[29]! };
}

const Flag = { Guard: 1, Away: 2, Seen: 4, Bot: 8, Duck: 16, Air: 32, Safe: 64 } as const;
const actorRow = (a: Actor, seen: boolean): number[] => {
  const b = a.body;
  const flags = (a.team === Team.Guard ? Flag.Guard : 0) | (a.away ? Flag.Away : 0) | (a.bot ? Flag.Bot : 0);
  if (!seen) return [flags, ...zeros(ACTOR_W - 1)];
  return [flags | Flag.Seen | (b.duck ? Flag.Duck : 0) | (b.ground ? 0 : Flag.Air) | (a.safe ? Flag.Safe : 0), q(b.x, LOW), q(b.y, LOW), q(b.z, LOW), q(norm(b.face), ANG), b.st, b.k + 1, q(norm(b.pdir), ANG), a.bag >= 0 ? 1 : 0, q(Math.hypot(b.vx, b.vy), 16), b.st === St.Search && b.loot >= 0 ? b.loot + 1 : 0, b.charge > 0 && a.team === Team.Guard ? Math.floor(b.charge / 420) : 0];
};
const thingRow = (t: Thing, fake = 0): number[] => [t.k + 1, q(t.x, LOW), q(t.y, LOW), q(t.z, LOW), q(norm(t.dir), ANG), fake];

export interface Snapshot {
  id: number;
  tick: number;
  ackSeq: number;
  rows: Row[];
  events: GameEvent[];
}

const same = (a: Row, b: Row): boolean => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

export function encodeSnapshot(s: Snapshot, baseId: number, base: readonly Row[] | null): Uint8Array {
  const w = new ByteWriter(256).u8(OP_SNAPSHOT).u16(s.id).u16(base ? baseId : NO_BASE).varuint(s.tick).u16(s.ackSeq);
  const changed: number[] = [];
  for (let i = 0; i < ROWS; i++) {
    const row = s.rows[i]!;
    if (base ? row !== base[i] && !same(row, base[i]!) : row.some((v) => v !== 0)) changed.push(i);
  }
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
  const events = s.events.slice(0, 120);
  w.u8(events.length);
  for (const e of events) w.u8(EVENT_NAMES.indexOf(e.e)).svar(e.h).svar(e.n).svar(e.x * 16).svar(e.y * 16).svar(e.z * 16);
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
    const rows: Row[] = base ? [...base] : Array.from({ length: ROWS }, (_, i) => zeros(widthOf(i)));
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
      const [h, m, x, y, z] = [r.svar(), r.svar(), r.svar(), r.svar(), r.svar()];
      if (!e) return null;
      events.push({ e, h, n: m, x: x / 16, y: y / 16, z: z / 16, to: 0 });
    }
    return r.remaining === 0 ? { id, tick, ackSeq, rows, events } : null;
  } catch {
    return null;
  }
}

// --- Côté serveur --------------------------------------------------------------------------------------

/** Ce qu'un joueur a sous les yeux, ou garde en mémoire. */
export class Viewer {
  /** Lignes d'objets, par place. */
  readonly rows: Row[] = Array.from({ length: SLOTS }, () => NOTHING);
  /** Place de chaque source : objets du monde, puis acteurs déguisés. */
  private slots = new Int16Array(MAX_THINGS + MAX_ACTORS).fill(-1);
  private free: number[] = [];
  private round = -1;
  /** Souvenirs : objets vus là, et partis depuis sans qu'on le sache. */
  private ghosts: number[] = [];
  /** Derniers ticks où chaque voleur démasqué était visible. */
  private readonly lastSeen = new Float64Array(MAX_ACTORS).fill(-1e9);
  /** Les mêmes objets, pour les collisions d'un vigile : il bute sur ce qu'il voit. */
  readonly known: Thing[] = Array.from({ length: SLOTS }, () => ({ k: -1, x: 0, y: 0, z: 0, dir: 0 }));

  constructor(private readonly rng: Rng) {}

  private take(): number {
    const i = this.rng.int(this.free.length);
    const slot = this.free[i]!;
    this.free[i] = this.free[this.free.length - 1]!;
    this.free.pop();
    return slot;
  }

  private write(slot: number, row: Row): void {
    this.rows[slot] = row;
    const t = this.known[slot]!;
    t.k = row[0]! - 1;
    t.x = row[1]! / LOW;
    t.y = row[2]! / LOW;
    t.z = row[3]! / LOW;
    t.dir = row[4]! / ANG;
  }

  private open(w: World, guard: boolean): void {
    this.round = w.round;
    this.slots.fill(-1);
    this.ghosts = [];
    this.lastSeen.fill(-1e9);
    this.free = Array.from({ length: SLOTS }, (_, i) => i);
    for (let i = 0; i < SLOTS; i++) this.write(i, NOTHING);
    // Au briefing, un vigile voit le décor tel qu'il était avant qu'on n'y touche.
    if (guard) w.memo.forEach((t, i) => this.write((this.slots[i] = this.take()), thingRow(t)));
  }

  update(w: World, a: Actor): void {
    const guard = a.team === Team.Guard;
    if (this.round !== w.round) this.open(w, guard);
    if (!guard) {
      w.things.forEach((t, i) => {
        const slot = this.slots[i]!;
        if (t.k < 0) {
          if (slot >= 0) this.drop(i);
          return;
        }
        const row = thingRow(t, t.fake ? 1 : 0);
        if (slot < 0) this.write((this.slots[i] = this.take()), row);
        else if (!same(row, this.rows[slot]!)) this.write(slot, row);
      });
      return;
    }
    if (w.phase === Phase.Brief) return;
    const eyes = pointsOfView(w, a);
    const fresh: { i: number; row: Row }[] = [];
    const visit = (i: number, t: Thing | null): void => {
      const slot = this.slots[i]!;
      const row = t && t.k >= 0 ? thingRow(t) : null;
      if (slot >= 0) {
        if (row && same(row, this.rows[slot]!)) return;
        const was = this.known[slot]!;
        if (row && Math.hypot(t!.x - was.x, t!.y - was.y, t!.z - was.z) < 1.4) {
          // Vu en train de changer : on suit.
          if (inView(w, eyes, t!)) this.write(slot, row);
          return;
        }
        // Parti ailleurs : le vigile garde en tête l'ancien, sans savoir que c'est le même.
        this.ghosts.push(slot);
        this.slots[i] = -1;
      }
      if (row && inView(w, eyes, t!)) fresh.push({ i, row });
    };
    w.things.forEach((t, i) => visit(i, t));
    for (let s = 0; s < MAX_ACTORS; s++) {
      const o = w.actors[s];
      visit(MAX_THINGS + s, o && o.team === Team.Thief && o.body.k >= 0 && o.body.st !== St.Caught ? { k: o.body.k, x: o.body.x, y: o.body.y, z: o.body.z, dir: o.body.pdir } : null);
    }
    // Un souvenir s'efface quand on revoit la place vide.
    const gone = this.ghosts.filter((s) => inView(w, eyes, this.known[s]!));
    if (gone.length) {
      this.ghosts = this.ghosts.filter((s) => !gone.includes(s));
      gone.sort((p, r) => this.known[p]!.x - this.known[r]!.x || this.known[p]!.y - this.known[r]!.y);
      for (const s of gone) this.write(s, NOTHING), this.free.push(s);
    }
    // L'ordre d'arrivée ne doit rien dire non plus : on range par position avant de tirer les places.
    fresh.sort((p, r) => p.row[1]! - r.row[1]! || p.row[2]! - r.row[2]! || p.row[0]! - r.row[0]!);
    for (const f of fresh) this.write((this.slots[f.i] = this.take()), f.row);
  }

  private drop(i: number): void {
    const slot = this.slots[i]!;
    this.write(slot, NOTHING);
    this.free.push(slot);
    this.slots[i] = -1;
  }

  /** Ce vigile voit-il ce voleur, là, à visage découvert ? */
  sees(w: World, a: Actor, o: Actor): boolean {
    if (a.team === Team.Thief || o.team === Team.Guard || o.body.st === St.Caught) return true;
    if (o.body.k >= 0 || w.phase === Phase.Brief) return false;
    const h = 1.6;
    if (pointsOfView(w, a).some((p) => w.space.sees(p.x, p.y, p.z, o.body.x, o.body.y, o.body.z + h) || w.space.sees(p.x, p.y, p.z, o.body.x, o.body.y, o.body.z + 0.5))) this.lastSeen[o.slot] = w.tick;
    return w.tick - this.lastSeen[o.slot]! < 14;
  }
}
const NOTHING: Row = zeros(THING_W);

interface Eye {
  x: number;
  y: number;
  z: number;
}
/** D'où ce joueur peut voir : ses yeux, sa caméra, et là où il sera quand l'image lui arrivera. */
function pointsOfView(w: World, a: Actor): Eye[] {
  const b = a.body;
  const z = eyeOf(b);
  const u = aimOf(a.aim);
  const back = { x: b.x - u.x * 3.4, y: b.y - u.y * 3.4, z: z + 0.6 };
  const out: Eye[] = [{ x: b.x, y: b.y, z }];
  const add = (p: Eye): void => {
    const d = Math.hypot(p.x - b.x, p.y - b.y, p.z - z);
    if (d < 0.2) return;
    const f = Math.max(0, w.space.ray(b.x, b.y, z, p.x, p.y, p.z, false) - 0.2) / d;
    const k = Math.min(1, f);
    out.push({ x: b.x + (p.x - b.x) * k, y: b.y + (p.y - b.y) * k, z: z + (p.z - z) * k });
  };
  add(back);
  add({ x: b.x + b.vx * 0.45, y: b.y + b.vy * 0.45, z });
  add({ x: b.x - u.y * 1.1, y: b.y + u.x * 1.1, z });
  add({ x: b.x + u.y * 1.1, y: b.y - u.x * 1.1, z });
  return out;
}
function inView(w: World, eyes: readonly Eye[], t: Thing): boolean {
  const def = PROPS[t.k];
  if (!def) return false;
  return eyes.some((p) => w.space.sees(p.x, p.y, p.z, t.x, t.y, t.z + def.h * 0.9) || w.space.sees(p.x, p.y, p.z, t.x, t.y, t.z + def.h * 0.35));
}

interface Remote {
  slot: number;
  queue: InputPacket[];
  page: number;
  last: number;
  ack: number;
  /** Ticks de jeu auxquels ce joueur a encore droit : rattraper un retard, jamais aller plus vite. */
  credit: number;
  viewer: Viewer;
  history: Map<number, Row[]>;
  rows: Row[];
  events: GameEvent[];
}

const MAX_CREDIT = 75;

export class HeistHost {
  readonly world: World;
  private readonly remotes = new Map<string, Remote>();
  private snapId = 0;
  private at = -1;

  constructor(players: { id: string; name: string; color: number }[], settings: HeistSettings, seed: number) {
    this.world = createWorld(players, settings, seed);
    players.forEach((p, slot) => this.remotes.set(p.id, this.remote(slot, seed * 7 + slot)));
  }

  private remote(slot: number, seed: number): Remote {
    return { slot, queue: [], page: -1, last: 0, ack: NO_BASE, credit: 20, viewer: new Viewer(new Rng(seed)), history: new Map(), rows: [], events: [] };
  }

  input(playerId: string, data: Uint8Array): boolean {
    const r = this.remotes.get(playerId);
    const p = decodeInput(data);
    if (!r || !p) return false;
    r.ack = p.ack !== NO_BASE && r.history.has(p.ack) ? p.ack : NO_BASE;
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
      const a = w.actors[r.slot]!;
      if (r.slot < 0) continue;
      a.known = a.team === Team.Guard && w.phase !== Phase.Brief ? r.viewer.known : null;
      r.credit = Math.min(MAX_CREDIT, r.credit + 1);
      const late = r.queue.length > 2 ? 4 : 1;
      for (let k = 0; k < late && r.queue.length && r.credit > 0; k++) {
        const p = r.queue.shift()!;
        r.credit--;
        a.seq = p.seq;
        playInput(w, r.slot, p.input, Math.min(w.tick, p.view));
      }
    }
    stepWorld(w);
    if (w.events.length) {
      for (const e of w.events) for (const r of this.remotes.values()) this.tell(r, e);
      w.events.length = 0;
    }
    if (w.tick % SNAP_EVERY === 0 || w.phase === Phase.Over) this.capture();
    const dirty = w.dirty;
    w.dirty = false;
    return dirty;
  }

  /** Chacun n'apprend que ce qu'il a pu voir ou entendre. */
  private tell(r: Remote, e: GameEvent): void {
    const w = this.world;
    const a = r.slot >= 0 ? w.actors[r.slot]! : null;
    if (e.to >= To.One && e.to !== To.One + r.slot) return;
    if (!a) return void r.events.push(e);
    if (e.to === To.Thieves && a.team !== Team.Thief) return;
    if (e.to === To.Guards && a.team !== Team.Guard) return;
    if (a.team === Team.Guard && e.h >= 0 && w.actors[e.h]?.team === Team.Thief) {
      if (["swap", "reveal", "decoy", "search", "nope", "back"].includes(e.e)) return;
      if (["loot", "refill", "deliver", "goal", "smoke"].includes(e.e)) return void r.events.push({ ...e, h: -1, n: e.e === "loot" || e.e === "refill" ? e.n : 0 });
      if (["jump", "land", "slide"].includes(e.e) && !r.viewer.sees(w, a, w.actors[e.h]!)) return;
    }
    r.events.push(e);
  }

  private capture(): void {
    const w = this.world;
    this.snapId = (this.snapId + 1) & 0xffff;
    if (this.snapId === NO_BASE) this.snapId = 0;
    this.at = w.tick;
    for (const r of this.remotes.values()) {
      const old = r.rows;
      const rows = rowsFor(w, r.slot, r.viewer);
      // Ligne inchangée : on garde la même, la comparaison suivante est immédiate.
      for (let i = 0; i < AT_THINGS; i++) if (old[i] && same(rows[i]!, old[i]!)) rows[i] = old[i]!;
      r.rows = rows;
      r.history.set(this.snapId, rows);
      r.history.delete((this.snapId - SNAP_HISTORY) & 0xffff);
    }
  }

  get fresh(): boolean {
    return this.at === this.world.tick;
  }

  snapshotFor(playerId: string): Uint8Array | null {
    if (this.at < 0) return null;
    let r = this.remotes.get(playerId);
    // Un observateur (administrateur) voit tout, sans rien commander.
    if (!r) {
      this.remotes.set(playerId, (r = this.remote(-1, 1)));
      r.rows = rowsFor(this.world, -1, r.viewer);
    }
    const base = r.ack !== NO_BASE ? (r.history.get(r.ack) ?? null) : null;
    const out = encodeSnapshot({ id: this.snapId, tick: this.world.tick, ackSeq: r.slot >= 0 ? this.world.actors[r.slot]!.seq : 0, rows: r.rows, events: r.events }, r.ack, base);
    r.events = [];
    return out;
  }

  /** Il quitte pour de bon : un robot prend sa place. */
  forfeit(playerId: string): void {
    const r = this.remotes.get(playerId);
    if (!r || r.slot < 0) return;
    const a = this.world.actors[r.slot]!;
    a.away = true;
    a.gone = true;
    this.remotes.delete(playerId);
    this.world.dirty = true;
  }
}

function rowsFor(w: World, slot: number, viewer: Viewer): Row[] {
  const me = slot >= 0 ? w.actors[slot]! : w.actors.find((a) => a.team === Team.Thief)!;
  viewer.update(w, me);
  const out: Row[] = new Array<Row>(ROWS);
  let mask = 0;
  w.loots.forEach((l, i) => l.full && (mask |= 1 << i));
  out[0] = [w.phase, w.phaseEnd, w.round, MAP_IDS.indexOf(w.def.id), w.taken, w.goal, w.eventOn, w.eventEnd, mask, w.actors.length, w.settings.mode === "casse" ? 1 : 0, w.settings.rounds, w.humans];
  out[AT_SELF] = slot >= 0 ? selfRow(me, w) : zeros(SELF_W);
  for (let i = 0; i < MAX_ACTORS; i++) {
    const o = w.actors[i];
    out[AT_ACTORS + i] = o ? actorRow(o, slot < 0 || o === me || viewer.sees(w, me, o)) : zeros(ACTOR_W);
  }
  for (let i = 0; i < SLOTS; i++) out[AT_THINGS + i] = viewer.rows[i]!;
  for (let i = 0; i < MAX_CLOUDS; i++) {
    const c = w.clouds[i];
    out[AT_CLOUDS + i] = c ? [q(c.x, LOW), q(c.y, LOW), q(c.z, LOW), Math.ceil(c.t / 6)] : [0, 0, 0, 0];
  }
  return out;
}

// --- Côté client -----------------------------------------------------------------------------------------

export interface ActorPose {
  slot: number;
  team: number;
  seen: boolean;
  away: boolean;
  bot: boolean;
  local: boolean;
  x: number;
  y: number;
  z: number;
  face: number;
  st: number;
  k: number;
  pdir: number;
  duck: boolean;
  air: boolean;
  safe: boolean;
  bag: boolean;
  speed: number;
  loot: number;
  shots: number;
}

export interface ThingPose extends Thing {
  slot: number;
  fake: boolean;
}

export interface Scene {
  tick: number;
  phase: number;
  phaseEnd: number;
  round: number;
  rounds: number;
  map: MapDef;
  casse: boolean;
  taken: number;
  goal: number;
  eventOn: number;
  eventEnd: number;
  loots: boolean[];
  humans: number;
  actors: ActorPose[];
  things: ThingPose[];
  clouds: Cloud[];
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const wrapped = (a: number, b: number, t: number): number => a + norm(b - a) * t;
/** Mes propres gestes : déjà montrés par la prédiction. */
const MINE = new Set<GameEvent["e"]>(["jump", "land", "slide", "swap", "reveal", "nope", "shot", "grab", "scan", "smoke", "decoy", "empty", "search"]);
/** Montrés dès leur arrivée. */
const NOW = new Set<GameEvent["e"]>(["caught", "unmask", "wrong", "beam", "scanned", "ping", "noise", "deliver", "loot", "goal", "missed", "hit", "event", "train"]);

/** Client réseau d'une partie : pur, sans DOM, testable sous Node. */
export class HeistClient {
  private readonly page: number;
  private readonly snaps = new Map<number, Row[]>();
  private readonly buffer: Snapshot[] = [];
  private pending: { seq: number; input: Input }[] = [];
  private seq = 0;
  private lastId = NO_BASE;
  private needFull = true;
  /** Mon corps, en avance sur le serveur ; `before` : au tick précédent, pour lisser l'affichage. */
  local: Body | null = null;
  private before = { x: 0, y: 0, z: 0 };
  private smooth = { x: 0, y: 0, z: 0 };
  private floor = 0;
  private excess = 0;
  private delay = 0;
  private readonly lates = new Array<number>(20).fill(0);
  private lateAt = 0;
  private ready = false;
  private lastRender = 0;
  private queue: { at: number; ev: GameEvent }[] = [];
  /** Mes gestes prédits, à montrer tout de suite. */
  readonly mine: { e: BodyEvent; n: number }[] = [];
  corrections: number[] = [];
  readonly things: Thing[] = Array.from({ length: SLOTS }, () => ({ k: -1, x: 0, y: 0, z: 0, dir: 0 }));
  /** Objet que je viens d'emporter (Casse), tant que le serveur ne l'a pas confirmé. */
  private taken: { slot: number; seq: number } | null = null;
  private map: { def: MapDef; space: Space } | null = null;
  private extraFor = -1;
  private bestView = 0;

  constructor(
    readonly slot: number,
    page = Math.floor(Math.random() * 256),
  ) {
    this.page = page;
  }

  private get latest(): Snapshot | undefined {
    return this.buffer[this.buffer.length - 1];
  }
  get space(): Space | null {
    return this.map?.space ?? null;
  }
  get team(): number {
    const r = this.latest?.rows[AT_ACTORS + this.slot];
    return r && r[0]! & Flag.Guard ? Team.Guard : Team.Thief;
  }
  /** Mon sac est-il plein, et où en est la fouille (ticks). */
  get bag(): boolean {
    return (this.latest?.rows[AT_SELF]![24] ?? 0) > 0;
  }
  get work(): number {
    return this.latest?.rows[AT_SELF]![26] ?? 0;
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
    // Nouvelle manche : rien à interpoler avec l'ancienne.
    const g = s.rows[0]!;
    if (!before || before.rows[0]![2] !== g[2]) {
      this.buffer.length = 0;
      this.pending = [];
      this.local = null;
      const { def, space } = loadMap(MAP_IDS[g[3]!]!);
      this.map = { def, space };
      this.extraFor = -1;
    }
    if (this.extraFor !== g[6]) {
      this.extraFor = g[6]!;
      this.map!.space.extra = this.map!.def.event === "rame" && (g[6] === Train.Docked || g[6] === Train.Closing) ? train() : [];
    }
    this.buffer.push(s);
    if (this.buffer.length > 40) this.buffer.shift();
    this.clock(s.tick, now);
    for (const ev of s.events) {
      if (ev.h === this.slot && MINE.has(ev.e)) continue;
      this.queue.push({ at: NOW.has(ev.e) ? 0 : s.tick, ev });
    }
    if (this.queue.length > 80) this.queue.splice(0, this.queue.length - 80);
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
    // Une perte retarde quelques paquets ; une pause les retarde tous : au bout d'une seconde sans un seul
    // paquet à l'heure, on se recale d'un coup.
    if (this.lateAt > this.lates.length && best > this.floor + 40) this.floor = best;
    else if (late < this.floor) this.floor = mix(this.floor, late, 0.25);
    else this.floor += Math.min(0.4, (late - this.floor) * 0.01);
    this.excess = Math.min(180, Math.max(this.excess * 0.985, late - this.floor));
  }

  /** Tick du serveur montré à l'écran. */
  viewTick(now: number): number {
    return (now - this.delay) / TICK_MS;
  }
  /** Heure du serveur, sans le retard d'affichage : pour les comptes à rebours. */
  serverTick(now: number): number {
    return (now - this.floor) / TICK_MS;
  }
  get lastTick(): number {
    return this.latest?.tick ?? 0;
  }

  private env(emit: (e: BodyEvent, n: number) => void): Env {
    const g = this.latest!.rows[0]!;
    const { def, space } = this.map!;
    const bag = this.bag;
    const team = this.team;
    return {
      space,
      things: this.things,
      team,
      carry: g[10] === 1,
      bag,
      loots: bag ? [] : def.loots.map((l, i) => ({ x: l.x, y: l.y, z: l.z, dir: l.dir, full: (g[8]! & (1 << i)) !== 0 })),
      frozen: g[0]! >= Phase.Score || (g[0] === Phase.Brief && team === Team.Guard),
      prey: () => this.preyNear(),
      emit,
    };
  }

  /** Un voleur démasqué est-il à portée de bras, sur mon écran ? */
  private aim: Input = { b: 0, dir: 0, yaw: 0, pitch: 0 };
  private preyNear(): boolean {
    const b = this.local;
    if (!b || !this.shown) return false;
    const yaw = fromTurn(this.aim.yaw);
    return this.shown.actors.some((o) => {
      if (o.team !== Team.Thief || !o.seen || o.k >= 0 || o.st === St.Caught || o.safe || Math.abs(o.z - b.z) > 1.3) return false;
      const d = Math.hypot(o.x - b.x, o.y - b.y);
      return d < GRAB_RANGE && (d < 0.7 || Math.cos(norm(Math.atan2(o.y - b.y, o.x - b.x) - yaw)) > 0.45);
    });
  }
  private shown: Scene | null = null;

  private readThings(rows: readonly Row[]): void {
    for (let i = 0; i < SLOTS; i++) {
      const r = rows[AT_THINGS + i]!;
      const t = this.things[i]!;
      t.k = r[0]! - 1;
      t.x = r[1]! / LOW;
      t.y = r[2]! / LOW;
      t.z = r[3]! / LOW;
      t.dir = r[4]! / ANG;
    }
  }

  private reconcile(s: Snapshot): void {
    this.readThings(s.rows);
    if (this.taken && !seqNewer(this.taken.seq, s.ackSeq)) this.taken = null;
    if (this.taken) this.things[this.taken.slot]!.k = -1;
    if (this.slot < 0 || this.slot >= s.rows[0]![9]!) return;
    const old = this.local;
    const b = readSelf(s.rows[AT_SELF]!);
    this.pending = this.pending.filter((p) => seqNewer(p.seq, s.ackSeq));
    if (s.rows[0]![0] !== Phase.Over) {
      const env = this.env(() => {});
      for (const p of this.pending) stepBody(b, p.input, env);
    }
    if (old) {
      const d = { x: old.x - b.x, y: old.y - b.y, z: old.z - b.z };
      const err = Math.hypot(d.x, d.y, d.z);
      this.corrections.push(err);
      if (this.corrections.length > 400) this.corrections.shift();
      for (const k of ["x", "y", "z"] as const) this.before[k] -= d[k];
      // Petit écart : fondu. Grand (prise, retour en jeu) : on accepte tout de suite.
      if (err < 1.5) for (const k of ["x", "y", "z"] as const) this.smooth[k] += d[k];
      else {
        this.smooth = { x: 0, y: 0, z: 0 };
        this.before = { x: b.x, y: b.y, z: b.z };
      }
    } else {
      this.before = { x: b.x, y: b.y, z: b.z };
      this.smooth = { x: 0, y: 0, z: 0 };
    }
    this.local = b;
  }

  /** Un tick de mes touches : effet immédiat ici, et paquet à envoyer. */
  tickInput(input: Input, now: number): Uint8Array {
    this.seq = (this.seq + 1) & 0xffff;
    this.pending.push({ seq: this.seq, input });
    if (this.pending.length > 150) this.pending.shift();
    this.aim = input;
    const b = this.local;
    if (b && this.latest && this.latest.rows[0]![0] !== Phase.Over) {
      this.before = { x: b.x, y: b.y, z: b.z };
      const env = this.env((e, n) => {
        this.mine.push({ e, n });
        if (e === "swap" && env.carry) (this.taken = { slot: n, seq: this.seq }), (this.things[n]!.k = -1);
      });
      stepBody(b, input, env);
      if (this.mine.length > 40) this.mine.splice(0, this.mine.length - 40);
    }
    // Le temps montré ne recule jamais : on ne juge pas deux fois le même instant.
    this.bestView = Math.max(this.bestView, Math.round(this.viewTick(now)));
    return encodeInput({ page: this.page, ack: this.needFull ? NO_BASE : this.lastId, view: Math.max(0, this.bestView), seq: this.seq, input });
  }

  /** Ce que la touche d'action ferait maintenant : fouiller une vitrine, ou prendre l'apparence d'un objet. */
  target(input: Input): { loot: number; thing: Thing | null } {
    const b = this.local;
    if (!b || !this.latest || this.team !== Team.Thief || b.st !== St.Free) return { loot: -1, thing: null };
    const env = this.env(() => {});
    const loot = b.k < 0 && b.ground ? nearLoot(b, env) : -1;
    const n = loot < 0 && !(env.carry && b.k >= 0) ? aimedThing(b, input, env) : -1;
    return { loot, thing: n >= 0 ? this.things[n]! : null };
  }
  /** Un voleur démasqué est à portée de bras. */
  get prey(): boolean {
    return this.team === Team.Guard && this.preyNear();
  }

  /** Événements arrivés à l'heure de l'écran. */
  takeEvents(now: number): GameEvent[] {
    const t = this.viewTick(now);
    const out: GameEvent[] = [];
    this.queue = this.queue.filter((x) => (x.at <= t ? (out.push(x.ev), false) : true));
    return out;
  }

  /** Poses recyclées d'une image à l'autre : rien ne s'alloue pendant le jeu. */
  private readonly poses: ActorPose[] = [];
  private readonly thingPoses: ThingPose[] = [];
  private readonly cloudPoses: Cloud[] = [];
  private image: Scene | null = null;

  /** L'image à dessiner, valable jusqu'à l'appel suivant. `alpha` : avancement (0 à 1) entre mes deux derniers ticks. */
  scene(now: number, alpha: number): Scene | null {
    const latest = this.latest;
    if (!latest || !this.ready || !this.map) return null;
    const dt = this.lastRender ? Math.min(100, now - this.lastRender) : 16;
    this.lastRender = now;
    // Le retard affiché glisse vers sa cible : le temps des autres ralentit ou accélère d'un rien, sans saut.
    const want = this.floor + this.excess + SNAP_EVERY * TICK_MS + 8;
    const gap = want - this.delay;
    this.delay += Math.abs(gap) > 700 ? gap : Math.max(-dt * 0.06, Math.min(dt * 0.12, gap));
    const fade = Math.pow(0.84, dt / TICK_MS);
    this.smooth.x *= fade;
    this.smooth.y *= fade;
    this.smooth.z *= fade;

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
    const image = (this.image ??= { tick: 0, phase: 0, phaseEnd: 0, round: 0, rounds: 0, map: this.map.def, casse: false, taken: 0, goal: 0, eventOn: 0, eventEnd: 0, loots: [], humans: 0, actors: [], things: [], clouds: [] });
    const { actors, things, clouds, loots } = image;
    actors.length = things.length = clouds.length = 0;
    for (let i = 0; i < g[9]!; i++) {
      const ra = a.rows[AT_ACTORS + i]!;
      const rb = b.rows[AT_ACTORS + i]!;
      const r = t < 0.5 ? ra : rb;
      const near = ra[0]! & Flag.Seen && rb[0]! & Flag.Seen && Math.hypot(ra[1]! - rb[1]!, ra[2]! - rb[2]!) < 2.5 * LOW;
      const pose = (this.poses[i] ??= { slot: i } as ActorPose);
      pose.team = latest.rows[AT_ACTORS + i]![0]! & Flag.Guard ? Team.Guard : Team.Thief;
      pose.seen = (r[0]! & Flag.Seen) !== 0;
      pose.away = (r[0]! & Flag.Away) !== 0;
      pose.bot = (r[0]! & Flag.Bot) !== 0;
      pose.local = false;
      pose.x = (near ? mix(ra[1]!, rb[1]!, t) : r[1]!) / LOW;
      pose.y = (near ? mix(ra[2]!, rb[2]!, t) : r[2]!) / LOW;
      pose.z = (near ? mix(ra[3]!, rb[3]!, t) : r[3]!) / LOW;
      pose.face = near ? wrapped(ra[4]! / ANG, rb[4]! / ANG, t) : r[4]! / ANG;
      pose.st = r[5]!;
      pose.k = r[6]! - 1;
      pose.pdir = near && ra[6] === rb[6] ? wrapped(ra[7]! / ANG, rb[7]! / ANG, t) : r[7]! / ANG;
      pose.duck = (r[0]! & Flag.Duck) !== 0;
      pose.air = (r[0]! & Flag.Air) !== 0;
      pose.safe = (r[0]! & Flag.Safe) !== 0;
      pose.bag = r[8] === 1;
      pose.speed = (near ? mix(ra[9]!, rb[9]!, t) : r[9]!) / 16;
      pose.loot = r[10]! - 1;
      pose.shots = r[11]!;
      const l = this.local;
      if (i === this.slot && l) {
        pose.local = pose.seen = true;
        pose.face = l.face;
        pose.st = l.st;
        pose.k = l.k;
        pose.pdir = l.pdir;
        pose.duck = l.duck === 1;
        pose.air = !l.ground;
        pose.speed = Math.hypot(l.vx, l.vy);
        pose.loot = l.loot;
        pose.bag = this.bag;
        pose.shots = Math.floor(l.charge / SHOT_TICKS);
        pose.x = mix(this.before.x, l.x, alpha) + this.smooth.x;
        pose.y = mix(this.before.y, l.y, alpha) + this.smooth.y;
        pose.z = mix(this.before.z, l.z, alpha) + this.smooth.z;
      }
      actors.push(pose);
    }
    for (let i = 0; i < SLOTS; i++) {
      const ra = a.rows[AT_THINGS + i]!;
      const rb = b.rows[AT_THINGS + i]!;
      const r = t < 0.5 ? ra : rb;
      if (!r[0] || this.taken?.slot === i) continue;
      const near = ra !== rb && ra[0] && rb[0] && Math.hypot(ra[1]! - rb[1]!, ra[2]! - rb[2]!) < 1.6 * LOW;
      const o = (this.thingPoses[i] ??= { slot: i, k: -1, x: 0, y: 0, z: 0, dir: 0, fake: false });
      o.k = r[0]! - 1;
      o.x = (near ? mix(ra[1]!, rb[1]!, t) : r[1]!) / LOW;
      o.y = (near ? mix(ra[2]!, rb[2]!, t) : r[2]!) / LOW;
      o.z = (near ? mix(ra[3]!, rb[3]!, t) : r[3]!) / LOW;
      o.dir = near ? wrapped(ra[4]! / ANG, rb[4]! / ANG, t) : r[4]! / ANG;
      o.fake = r[5] === 1;
      things.push(o);
    }
    for (let i = 0; i < MAX_CLOUDS; i++) {
      const c = b.rows[AT_CLOUDS + i]!;
      if (!c[3]) continue;
      const o = (this.cloudPoses[i] ??= { x: 0, y: 0, z: 0, t: 0 });
      o.x = c[0]! / LOW;
      o.y = c[1]! / LOW;
      o.z = c[2]! / LOW;
      o.t = c[3] * 6;
      clouds.push(o);
    }
    image.tick = rt;
    image.map = this.map.def;
    image.casse = g[10] === 1;
    image.phase = g[0]!;
    image.phaseEnd = g[1]!;
    image.round = g[2]!;
    image.rounds = g[11]!;
    image.taken = g[4]!;
    image.goal = g[5]!;
    image.eventOn = g[6]!;
    image.eventEnd = g[7]!;
    image.humans = g[12]!;
    loots.length = image.map.loots.length;
    for (let i = 0; i < loots.length; i++) loots[i] = (g[8]! & (1 << i)) !== 0;
    return (this.shown = image);
  }
}
export { newBody };
