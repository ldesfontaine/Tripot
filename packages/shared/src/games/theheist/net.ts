import { ByteReader, ByteWriter } from "../../binary.js";
import { KEYS_MAX, St, TICK_RATE, Team, aimOf, aimedThing, disguiseFrom, eyeOf, fromTurn, jobTicks, nearJob, newBody, stepBody, Job, type Body, type BodyEvent, type Env, type Input } from "./body.js";
import { CLASSES, FLARE } from "./classes.js";
import { LIT, type Flash, type Torch } from "./light.js";
import { MAP_IDS, loadMap, type MapDef } from "./maps.js";
import { PROPS } from "./props.js";
import { Rng } from "./rng.js";
import type { Space, Thing } from "./space.js";
import { FEEL, MAX_ACTORS, MAX_THINGS, Phase, Prize, SPARK, To, canSee, createWorld, eyed, leave, gateTasks, litOf, movingOf, playInput, pointsOfView, stepWorld, techie, type Actor, type GameEvent, type HeistSettings, type World } from "./sim.js";

/*
 * Netcode de TheHeist, pour 300 ms d'aller-retour, de la gigue et des pertes (TCP : une perte retarde tout
 * ce qui suit, puis tout arrive d'un coup).
 *  - Gestes : un par tick, rejoués en entier après un retard, à crédit.
 *  - Instantanés : 20 par seconde, une table d'entiers propre à chaque joueur, en delta.
 *  - Secret : la table d'un joueur ne contient que les adversaires qu'il voit (lumière, vue directe). Un voleur
 *    dans le noir n'y est pas ; déguisé et éclairé, il y est une ligne d'objet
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
  "jump", "land", "slide", "swap", "reveal", "nope", "fire", "empty", "reload", "work", "flare", "charge", "pulse", "torch", "drop",
  "vault", "climb", "push", "toss", "gate", "alert", "wide", "shot", "swing", "hit", "down", "back", "stolen", "taken", "dropped", "home", "out", "noise", "switch", "cut", "smash", "event", "train", "slip", "pick", "fade",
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
const MAX_GLOWS = 8;
const MAX_TORCHES = 6;
const AT_SELF = 1;
/** Ce que je suis seul à savoir de moi : protection, retour, tâche, classes choisies, lumière reçue. */
const AT_MORE = 2;
const AT_LAMPS = 3;
/** Portes, grilles et volets, tels que je les ai vus la dernière fois : deux bits chacun. */
const AT_GATES = 4;
export const AT_ACTORS = 5;
export const AT_THINGS = AT_ACTORS + MAX_ACTORS;
const AT_GLOWS = AT_THINGS + SLOTS;
export const AT_TORCHES = AT_GLOWS + MAX_GLOWS;
export const ROWS = AT_TORCHES + MAX_TORCHES;
const GLOBAL_W = 20;
const SELF_W = 31;
const MORE_W = 9;
const GATES_W = 3;
const PER = 12;
const LAMPS_W = 4;
const ACTOR_W = 13;
const THING_W = 5;
const TORCH_W = 7;
const widthOf = (row: number): number =>
  row === 0 ? GLOBAL_W : row === AT_SELF ? SELF_W : row === AT_MORE ? MORE_W : row === AT_LAMPS ? LAMPS_W : row === AT_GATES ? GATES_W : row < AT_THINGS ? ACTOR_W : row < AT_GLOWS ? THING_W : row < AT_TORCHES ? 5 : TORCH_W;
const POS = 256;
const LOW = 64;
const ANG = 128 / Math.PI;
const q = (v: number, k: number): number => Math.round(v * k);
const norm = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const zeros = (n: number): number[] => new Array<number>(n).fill(0);

const selfRow = (a: Actor): number[] => {
  const b = a.body;
  return [
    q(b.x, POS), q(b.y, POS), q(b.z, POS), q(b.vx, POS), q(b.vy, POS), q(b.vz, POS), q(norm(b.face), 1000), b.st, b.t, b.k + 1, q(norm(b.pdir), 1000), b.duck, b.ground, b.late, b.early,
    b.slow, b.cdSlide, b.cdMain, b.cdAlt, b.ammo, b.reload, Math.min(255, b.rest), b.dis, b.lamp, b.cls, b.tapUse, b.tapMain, b.prev, b.loot + 1, a.bag ? 1 : 0, Math.ceil(a.hp),
  ];
};
function readSelf(r: Row, m: Row): Body {
  return {
    x: r[0]! / POS, y: r[1]! / POS, z: r[2]! / POS, vx: r[3]! / POS, vy: r[4]! / POS, vz: r[5]! / POS, face: r[6]! / 1000, st: r[7]!, t: r[8]!, k: r[9]! - 1, pdir: r[10]! / 1000, duck: r[11]!, ground: r[12]!, late: r[13]!, early: r[14]!,
    slow: r[15]!, cdSlide: r[16]!, cdMain: r[17]!, cdAlt: r[18]!, ammo: r[19]!, reload: r[20]!, rest: r[21]!, dis: r[22]!, lamp: r[23]!, cls: r[24]!, tapUse: r[25]!, tapMain: r[26]!, prev: r[27]!, loot: r[28]! - 1, lift: m[6]! / POS, from: m[7]! / POS, cdToss: m[8]!,
  };
}
const moreRow = (a: Actor, w: World): number[] => {
  const b = a.body;
  const busy = b.st === St.Search && b.loot >= 0;
  const done = !busy ? 0 : b.loot === Job.Target ? w.prize.work : a.hold / jobTicks(b.loot, b.cls, techie(w.jobs[a.team as 0 | 1][b.loot]?.ticks, b.cls));
  return [a.safe, a.back, Math.round(Math.min(1, done) * 100), a.pick[0], a.pick[1], Math.min(100, Math.round(a.lit * 100)), q(b.lift, POS), q(b.from, POS), b.cdToss];
};

const Flag = { Guard: 1, Away: 2, Seen: 4, Bot: 8, Duck: 16, Air: 32, Safe: 64, Gone: 128, Lamp: 256 } as const;
const actorRow = (a: Actor, seen: boolean): number[] => {
  const b = a.body;
  const flags = (a.team === Team.Guard ? Flag.Guard : 0) | (a.away ? Flag.Away : 0) | (a.bot ? Flag.Bot : 0) | (a.gone ? Flag.Gone : 0);
  if (!seen || a.gone) return [flags, ...zeros(ACTOR_W - 1)];
  const u = aimOf(a.aim);
  return [
    flags | Flag.Seen | (b.duck ? Flag.Duck : 0) | (b.ground ? 0 : Flag.Air) | (a.safe ? Flag.Safe : 0) | (b.lamp ? Flag.Lamp : 0), q(b.x, LOW), q(b.y, LOW), q(b.z, LOW), q(norm(b.face), ANG), b.st, b.k + 1, q(norm(b.pdir), ANG),
    a.bag ? 1 : 0, q(Math.hypot(b.vx, b.vy), 16), b.st === St.Search && b.loot >= 0 ? b.loot + 1 : 0, b.cls, q(Math.asin(Math.max(-1, Math.min(1, u.z))), ANG),
  ];
};
const thingRow = (t: Thing): number[] => [t.k + 1, q(t.x, LOW), q(t.y, LOW), q(t.z, LOW), q(norm(t.dir), ANG)];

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
  /** Les mêmes objets, pour les collisions d'un vigile : il bute sur ce qu'il voit. */
  /** Dernier état vu de chaque passage : une grille ouverte dans mon dos, je ne le sais pas. */
  gates = new Uint8Array(0);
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
    this.gates = new Uint8Array(w.def.gates.length);
    this.free = Array.from({ length: SLOTS }, (_, i) => i);
    for (let i = 0; i < SLOTS; i++) this.write(i, NOTHING);
    // Le décor ne bouge pas : tout le monde le connaît d'entrée.
    if (guard) w.things.forEach((t, i) => t.k >= 0 && this.write((this.slots[i] = this.take()), thingRow(t)));
  }

  update(w: World, a: Actor): void {
    const guard = a.team === Team.Guard;
    if (this.round !== w.round) this.open(w, guard);
    if (w.def.gates.length) this.passages(w, a);
    if (!guard) {
      w.things.forEach((t, i) => {
        const slot = this.slots[i]!;
        if (t.k < 0) {
          if (slot >= 0) this.drop(i);
          return;
        }
        const row = thingRow(t);
        if (slot < 0) this.write((this.slots[i] = this.take()), row);
        else if (!same(row, this.rows[slot]!)) this.write(slot, row);
      });
      return;
    }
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
          if (inView(w, a, eyes, t!)) this.write(slot, row);
          return;
        }
        // Parti ailleurs : le vigile garde en tête l'ancien, sans savoir que c'est le même.
        this.ghosts.push(slot);
        this.slots[i] = -1;
      }
      if (row && inView(w, a, eyes, t!)) fresh.push({ i, row });
    };
    w.things.forEach((t, i) => visit(i, t));
    for (let s = 0; s < MAX_ACTORS; s++) {
      const o = w.actors[s];
      visit(MAX_THINGS + s, o && o.team === Team.Thief && o.body.k >= 0 && o.body.st !== St.Down && !o.gone ? { k: o.body.k, x: o.body.x, y: o.body.y, z: o.body.z, dir: o.body.pdir } : null);
    }
    // Un souvenir s'efface quand on revoit la place vide.
    const gone = this.ghosts.filter((s) => inView(w, a, eyes, this.known[s]!));
    if (gone.length) {
      this.ghosts = this.ghosts.filter((s) => !gone.includes(s));
      gone.sort((p, r) => this.known[p]!.x - this.known[r]!.x || this.known[p]!.y - this.known[r]!.y);
      for (const s of gone) this.write(s, NOTHING), this.free.push(s);
    }
    // L'ordre d'arrivée ne doit rien dire non plus : on range par position avant de tirer les places.
    fresh.sort((p, r) => p.row[1]! - r.row[1]! || p.row[2]! - r.row[2]! || p.row[0]! - r.row[0]!);
    for (const f of fresh) this.write((this.slots[f.i] = this.take()), f.row);
  }

  private passages(w: World, a: Actor): void {
    const eyes = pointsOfView(w, a);
    w.def.gates.forEach((g, i) => {
      if (this.gates[i] === w.gates[i]) return;
      const d = Math.hypot(g.x - a.body.x, g.y - a.body.y);
      if (d > 18 || a.body.st === St.Down) return;
      // Juste devant le passage, de chaque côté : le battant lui-même arrête le regard.
      const z = Math.min(g.z1 - 0.15, g.z0 + 1);
      const seen = [-0.4, 0.4].some((k) => {
        const [x, y] = g.along === "x" ? [g.x, g.y + k] : [g.x + k, g.y];
        return (d < 4 || CLASSES[a.body.cls]!.night > d || litOf(w, x, y, g.z0, 1) >= LIT * 0.6) && eyes.some((p) => eyed(w, p, x, y, z));
      });
      if (seen) this.gates[i] = w.gates[i]!;
    });
  }

  private drop(i: number): void {
    const slot = this.slots[i]!;
    this.write(slot, NOTHING);
    this.free.push(slot);
    this.slots[i] = -1;
  }

  private eyes: ReturnType<typeof pointsOfView> = [];
  private eyesAt = -1;
  /**
   * Ce joueur voit-il cet adversaire, là, à visage découvert ? Rien n'est gardé d'un instant à l'autre : tourner sur soi
   * n'additionne pas les points de vue. Le fondu contre les clignotements se fait à l'écran.
   */
  sees(w: World, a: Actor, o: Actor): boolean {
    if (a.team === o.team) return true;
    if (a.team === Team.Guard && (o.body.k >= 0 || w.phase === Phase.Brief)) return false;
    if (this.eyesAt !== w.tick) (this.eyes = pointsOfView(w, a)), (this.eyesAt = w.tick);
    return canSee(w, a, o, this.eyes);
  }
}
const NOTHING: Row = zeros(THING_W);

type Eyes = ReturnType<typeof pointsOfView>;
/** Voit-on cet objet, vrai ou faux ? La même règle de lumière que pour un corps. */
function inView(w: World, a: Actor, eyes: Eyes, t: Thing): boolean {
  const def = PROPS[t.k];
  if (!def) return false;
  if (!eyes.some((p) => eyed(w, p, t.x, t.y, t.z + def.h * 0.9) || eyed(w, p, t.x, t.y, t.z + def.h * 0.35))) return false;
  return Math.hypot(t.x - a.body.x, t.y - a.body.y) < FEEL || litOf(w, t.x, t.y, t.z, def.h) >= LIT;
}
/**
 * Le faisceau d'une torche se voit de loin, même quand son porteur est caché : distance de son premier point visible,
 * -1 si rien n'en dépasse. C'est de là que part ce qu'on envoie.
 */
function beamFrom(w: World, eyes: Eyes, t: Torch): number {
  const cp = Math.cos(t.pitch);
  const [ux, uy, uz] = [Math.cos(t.yaw) * cp, Math.sin(t.yaw) * cp, Math.sin(t.pitch)];
  const far = Math.min(t.range * 0.8, w.space.ray(t.x, t.y, t.z, t.x + ux * t.range, t.y + uy * t.range, t.z + uz * t.range, true) - 0.1);
  for (let d = BEAM_STEP; d <= far; d += BEAM_STEP) if (eyes.some((p) => eyed(w, p, t.x + ux * d, t.y + uy * d, t.z + uz * d))) return d;
  return -1;
}
const BEAM_STEP = 1.5;

/** Un bruit dont on ne voit pas l'auteur : une direction au huitième de tour, une distance par palier, un étage. */
const FAR = [3, 7, 13, 21] as const;
export function heardAt(a: { x: number; y: number; z: number }, at: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  const d = Math.hypot(at.x - a.x, at.y - a.y);
  const r = d < 5 ? FAR[0] : d < 10 ? FAR[1] : d < 17 ? FAR[2] : FAR[3];
  const step = Math.PI / 4;
  const dir = Math.round(Math.atan2(at.y - a.y, at.x - a.x) / step) * step;
  // Le résultat ne garde rien de la place exacte, pas même par différence avec la mienne.
  return { x: a.x + Math.cos(dir) * r, y: a.y + Math.sin(dir) * r, z: a.z + Math.round((at.z - a.z) / 3.4) * 3.4 };
}
const HEARING = 26;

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
/** Événements dont la place ne trahit personne ; ceux qui s'entendent ; ceux qu'il faut voir. */
const PUBLIC = new Set<GameEvent["e"]>(["stolen", "taken", "dropped", "home", "out", "cut", "switch", "smash", "flare"]);
const LOUD = new Set<GameEvent["e"]>(["fire", "shot", "swing", "charge", "pulse", "hit", "down", "slip"]);
const SIGHT = new Set<GameEvent["e"]>(["jump", "land", "slide", "reload", "vault", "climb", "toss"]);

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
    // Un passage qui change : je le sais si je l'ai sous les yeux, ou si c'est un des miens.
    if (e.e === "gate") {
      const own = e.h >= 0 && w.actors[e.h]!.team === a.team;
      r.viewer.update(w, a);
      if (own || r.viewer.gates[e.n >> 3] === w.gates[e.n >> 3]) r.events.push(own || r.viewer.sees(w, a, w.actors[e.h]!) ? e : { ...e, h: -1 });
      return;
    }
    if (e.e === "alert") return void r.events.push(a.team === Team.Thief ? { ...e, ...heardAt(a.body, e) } : e);
    if (e.e === "noise") return void r.events.push({ ...e, ...heardAt(a.body, e) });
    const o = e.h >= 0 ? w.actors[e.h] : undefined;
    // Touché : je sais d'où vient le coup, à peu près, même d'un tireur que je ne vois pas.
    if (e.e === "hit" && o === a && e.n >= 0) return void r.events.push({ ...e, ...heardAt(a.body, w.actors[e.n]!.body) });
    if (o && o.team !== a.team) {
      // Un coup donné se sait toujours.
      if ((e.e === "hit" || e.e === "down") && e.n === a.slot) return void r.events.push(e);
      // Cible, sorties, lampes, interrupteurs : leur place est connue de tous, leur auteur non.
      const seen = r.viewer.sees(w, a, o);
      if (PUBLIC.has(e.e)) return void r.events.push(seen && e.e === "flare" ? e : { ...e, h: -1 });
      if (seen) return void (LOUD.has(e.e) || SIGHT.has(e.e) ? r.events.push(e) : undefined);
      if (Math.hypot(e.x - a.body.x, e.y - a.body.y) > HEARING) return;
      // L'impact, s'il est sous mes yeux. Le coup de feu, lui, s'entend par "fire".
      if (e.e === "shot") return void (this.spots(a, e) && r.events.push({ ...e, h: -1 }));
      if (LOUD.has(e.e) && !(e.e === "swing" && !e.n) && e.e !== "charge") r.events.push({ ...e, h: -1, n: e.e === "fire" ? e.n : 0, ...heardAt(a.body, e) });
      return;
    }
    // Le tir d'un équipier ne dit pas où était celui qu'il a touché, si je ne vois pas l'impact.
    if (e.e === "shot" && e.n && o !== a && !this.spots(a, e)) return;
    r.events.push(e);
  }
  private spots(a: Actor, at: GameEvent): boolean {
    return pointsOfView(this.world, a).some((p) => eyed(this.world, p, at.x, at.y, at.z) || Math.hypot(at.x - p.x, at.y - p.y) < 0.6);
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

  /** Il quitte pour de bon. */
  forfeit(playerId: string): void {
    const r = this.remotes.get(playerId);
    if (!r || r.slot < 0) return;
    leave(this.world, this.world.actors[r.slot]!);
    this.remotes.delete(playerId);
    this.world.dirty = true;
  }
}

function rowsFor(w: World, slot: number, viewer: Viewer): Row[] {
  const me = slot >= 0 ? w.actors[slot]! : w.actors.find((a) => a.team === Team.Thief)!;
  viewer.update(w, me);
  const out: Row[] = new Array<Row>(ROWS);
  const p = w.prize;
  const by = p.st === Prize.Carried ? w.actors[p.by]! : null;
  // Où est la cible portée ne se dit pas : on le voit, ou pas.
  const known = p.st === Prize.Ground;
  out[0] = [
    w.phase, w.phaseEnd, w.round, MAP_IDS.indexOf(w.def.id) * 2 + (w.small ? 1 : 0), w.exit + 1 + (w.wide ? 4 : 0), w.lives, w.eventOn, w.eventEnd, p.st, w.actors.length, w.cut ? 1 : 0, w.settings.rounds, w.humans,
    known ? q(p.x, LOW) : 0, known ? q(p.y, LOW) : 0, known ? q(p.z, LOW) : 0, by && (slot < 0 || me.team === Team.Thief) ? by.slot + 1 : 0, p.st === Prize.Ground && p.t ? 1 : 0, w.livesMax, w.tick >= w.cutAt ? 1 : 0,
  ];
  out[AT_SELF] = slot >= 0 ? selfRow(me) : zeros(SELF_W);
  out[AT_MORE] = slot >= 0 ? moreRow(me, w) : zeros(MORE_W);
  const lamps = zeros(LAMPS_W);
  // Deux nombres pour ce qui est allumé, deux pour ce qui est cassé.
  w.light.lamps.forEach((on, i) => on && (lamps[Math.floor(i / 24)]! |= 1 << i % 24));
  w.broken.forEach((yes, i) => yes && (lamps[2 + Math.floor(i / 24)]! |= 1 << i % 24));
  out[AT_LAMPS] = lamps;
  const gates = zeros(GATES_W);
  (slot < 0 ? w.gates : viewer.gates).forEach((st, i) => (gates[Math.floor(i / PER)]! |= st << ((i % PER) * 2)));
  out[AT_GATES] = gates;
  for (let i = 0; i < MAX_ACTORS; i++) {
    const o = w.actors[i];
    out[AT_ACTORS + i] = o ? actorRow(o, slot < 0 || o === me || viewer.sees(w, me, o)) : zeros(ACTOR_W);
  }
  for (let i = 0; i < SLOTS; i++) out[AT_THINGS + i] = viewer.rows[i]!;
  const look = slot >= 0 ? pointsOfView(w, me) : null;
  for (let i = 0; i < MAX_GLOWS; i++) {
    // Un éclair de tir ne se voit qu'en vue directe ; sinon il dirait où est le tireur.
    const g = w.glows[i] && (w.glows[i]!.kind || !look || look.some((e) => w.space.sees(e.x, e.y, e.z, w.glows[i]!.x, w.glows[i]!.y, w.glows[i]!.z))) ? w.glows[i]! : null;
    out[AT_GLOWS + i] = g ? [q(g.x, LOW), q(g.y, LOW), q(g.z, LOW), g.kind + 1, Math.ceil((g.until - w.tick) / 6)] : zeros(5);
  }
  const eyes = me.team === Team.Thief ? look : null;
  for (let i = 0; i < MAX_TORCHES; i++) {
    const s = w.light.torches[i];
    const from = !s ? -1 : !eyes || viewer.sees(w, me, w.actors[s.slot]!) ? 0 : beamFrom(w, eyes, s);
    if (!s || from < 0) {
      out[AT_TORCHES + i] = zeros(TORCH_W);
      continue;
    }
    // Porteur caché : le faisceau commence à son premier point visible, et rien ne dit combien il en manque.
    const cp = Math.cos(s.pitch) * from;
    out[AT_TORCHES + i] = [s.slot + 1, q(s.x + Math.cos(s.yaw) * cp, LOW), q(s.y + Math.sin(s.yaw) * cp, LOW), q(s.z + Math.sin(s.pitch) * from, LOW), q(norm(s.yaw), ANG), q(s.pitch, ANG), w.actors[s.slot]!.body.cls];
  }
  return out;
}

// --- Côté client -----------------------------------------------------------------------------------------

export interface ActorPose {
  slot: number;
  team: number;
  /** Présent à l'écran, `vis` de 0 à 1 : il apparaît et disparaît en fondu. */
  seen: boolean;
  vis: number;
  away: boolean;
  gone: boolean;
  bot: boolean;
  local: boolean;
  x: number;
  y: number;
  z: number;
  face: number;
  pitch: number;
  st: number;
  k: number;
  pdir: number;
  duck: boolean;
  air: boolean;
  safe: boolean;
  bag: boolean;
  speed: number;
  /** Tâche en cours, -1 sinon. */
  loot: number;
  cls: number;
  lamp: boolean;
}

export interface ThingPose extends Thing {
  slot: number;
}
/** Éclair ou fusée, prêt à dessiner. */
export interface GlowPose extends Flash {
  kind: number;
  /** Temps restant, en dixièmes de seconde. */
  left: number;
}

export interface Scene {
  tick: number;
  phase: number;
  phaseEnd: number;
  round: number;
  rounds: number;
  map: MapDef;
  /** Sortie ouverte, -1 sinon. */
  exit: number;
  /** L'autre sortie est ouverte aussi. */
  wide: boolean;
  lives: number;
  livesMax: number;
  cut: boolean;
  /** Peut-on couper le courant ? */
  cuttable: boolean;
  /** `by` : place du porteur, -1 si inconnu. `back` : un vigile l'a touchée, elle repart. */
  prize: { st: number; x: number; y: number; z: number; by: number; back: boolean };
  eventOn: number;
  eventEnd: number;
  humans: number;
  actors: ActorPose[];
  things: ThingPose[];
  glows: GlowPose[];
  /** L'éclairage du moment, celui des règles : lampes, torches, éclairs. */
  light: { lamps: Uint8Array; torches: Torch[]; flashes: Flash[] };
  /** Lampes cassées pour la manche. */
  broken: Uint8Array;
  /** État connu de chaque porte, grille et volet. */
  gates: Uint8Array;
}
/** Ce que je suis seul à savoir de moi. */
export interface Mine {
  hp: number;
  safe: number;
  /** Ticks avant le retour. */
  back: number;
  /** Tâche en cours, de 0 à 1. */
  done: number;
  pick: [thief: number, guard: number];
  /** Lumière reçue. */
  lit: number;
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const wrapped = (a: number, b: number, t: number): number => a + norm(b - a) * t;
/** Mes propres gestes : déjà montrés par la prédiction. */
const MINE = new Set<GameEvent["e"]>(["jump", "land", "slide", "swap", "reveal", "nope", "fire", "empty", "reload", "work", "charge", "torch", "swing"]);
/** Montrés dès leur arrivée. */
const NOW = new Set<GameEvent["e"]>(["hit", "down", "shot", "smash", "noise", "stolen", "taken", "dropped", "home", "out", "switch", "cut", "event", "train", "pick", "back", "fade"]);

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
  private map: { def: MapDef; space: Space } | null = null;
  private extraFor = -1;
  private bestView = 0;

  constructor(
    readonly slot: number,
    page = Math.floor(Math.random() * 256),
  ) {
    this.page = page;
  }

  /** Passages, tels que je les connais. */
  gates = new Uint8Array(0);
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
  /** Ce que le serveur m'a envoyé de ce joueur, tel quel : pour vérifier qu'il n'en dit pas trop. */
  received(slot: number): readonly number[] {
    return this.latest?.rows[AT_ACTORS + slot] ?? [];
  }
  /** Est-ce moi qui porte la cible ? */
  get bag(): boolean {
    return this.latest?.rows[AT_SELF]![29] === 1;
  }
  readonly self: Mine = { hp: 100, safe: 0, back: 0, done: 0, pick: [2, 0], lit: 0 };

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
      const { def, space } = loadMap(MAP_IDS[g[3]! >> 1]!, (g[3]! & 1) === 1);
      this.map = { def, space };
      this.vis.fill(0);
      this.extraFor = -1;
    }
    const row = s.rows[AT_GATES]!;
    const key = row.reduce((k, v) => k * 7919 + v, g[6]!);
    if (this.extraFor !== key) {
      this.extraFor = key;
      const { def, space } = this.map!;
      this.gates = Uint8Array.from(def.gates, (_, i) => (row[Math.floor(i / PER)]! >> ((i % PER) * 2)) & 3);
      space.extra = movingOf(def, g[6]!, this.gates);
    }
    this.buffer.push(s);
    if (this.buffer.length > 40) this.buffer.shift();
    this.clock(s.tick, now);
    for (const ev of s.events) {
      if (ev.h === this.slot && MINE.has(ev.e)) continue;
      // Le coup que je reçois se montre tout de suite : attendre l'heure du décor ferait croire qu'on tombe une fois caché.
      const mine = ev.h === this.slot && (ev.e === "hit" || ev.e === "down");
      this.queue.push({ at: NOW.has(ev.e) || mine ? 0 : s.tick, ev });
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
    const team = this.team;
    const thief = team === Team.Thief;
    const cut = g[10] === 1;
    return {
      space,
      things: this.things,
      team,
      bag: this.bag,
      jobs: [{ ...def.target, full: thief && g[8] === Prize.Home }, { ...def.breaker, full: thief ? !cut && g[19] === 1 : cut }, ...def.switches.map((s) => ({ ...s, full: !cut })), ...gateTasks(def, this.gates, thief)],
      gates: def.gates,
      gateSt: this.gates,
      frozen: g[0]! >= Phase.Score || (g[0] === Phase.Brief && !thief),
      peace: g[0] !== Phase.Play,
      emit,
    };
  }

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
    const r = s.rows[AT_SELF]!;
    const m = s.rows[AT_MORE]!;
    Object.assign(this.self, { hp: r[30], safe: m[0], back: m[1], done: m[2]! / 100, lit: m[5]! / 100 });
    (this.self.pick[0] = m[3]!), (this.self.pick[1] = m[4]!);
    if (this.slot < 0 || this.slot >= s.rows[0]![9]!) return;
    const old = this.local;
    const b = readSelf(s.rows[AT_SELF]!, m);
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
      stepBody(b, input, this.env((e, n) => void this.mine.push({ e, n })));
      if (this.mine.length > 40) this.mine.splice(0, this.mine.length - 40);
    }
    // Le temps montré ne recule jamais : on ne juge pas deux fois le même instant.
    this.bestView = Math.max(this.bestView, Math.round(this.viewTick(now)));
    return encodeInput({ page: this.page, ack: this.needFull ? NO_BASE : this.lastId, view: Math.max(0, this.bestView), seq: this.seq, input });
  }

  private aim: Input = { b: 0, dir: 0, yaw: 0, pitch: 0 };
  /** Ce que feraient mes touches maintenant : la tâche à portée de main, l'objet dont je prendrais l'apparence. */
  target(input: Input): { job: number; thing: Thing | null; aimed: boolean } {
    const b = this.local;
    if (!b || !this.latest || b.st === St.Down || b.st === St.Stun) return { job: -1, thing: null, aimed: false };
    const env = this.env(() => {});
    const n = this.team === Team.Thief && b.k < 0 && b.cdAlt === 0 && CLASSES[b.cls]!.id === 2 && !env.bag ? disguiseFrom(b, input, env) : -1;
    return { job: b.st === St.Free && b.ground ? nearJob(b, env) : -1, thing: n >= 0 ? this.things[n]! : null, aimed: n >= 0 && aimedThing(b, input, env) === n };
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
  private readonly glowPoses: GlowPose[] = [];
  private readonly beams: Torch[] = [];
  private readonly spark: Flash = { x: 0, y: 0, z: 0, ...SPARK };
  private readonly vis = new Float32Array(MAX_ACTORS);
  /** Dernière vitesse vue de chacun (m/s) : il s'efface en continuant sur sa lancée, sans rien savoir de sa vraie place. */
  private readonly drift = new Float32Array(MAX_ACTORS * 2);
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
    const image = (this.image ??= {
      tick: 0, phase: 0, phaseEnd: 0, round: 0, rounds: 0, map: this.map.def, exit: -1, wide: false, lives: 0, livesMax: 0, cut: false, cuttable: true, prize: { st: 0, x: 0, y: 0, z: 0, by: -1, back: false }, eventOn: 0, eventEnd: 0, humans: 0,
      actors: [], things: [], glows: [], light: { lamps: new Uint8Array(0), torches: [], flashes: [] }, broken: new Uint8Array(0), gates: this.gates,
    });
    const { actors, things, glows, light, prize } = image;
    actors.length = things.length = glows.length = light.torches.length = light.flashes.length = 0;
    for (let i = 0; i < g[9]!; i++) {
      const ra = a.rows[AT_ACTORS + i]!;
      const rb = b.rows[AT_ACTORS + i]!;
      const r = t < 0.5 ? ra : rb;
      const near = ra[0]! & Flag.Seen && rb[0]! & Flag.Seen && Math.hypot(ra[1]! - rb[1]!, ra[2]! - rb[2]!) < 2.5 * LOW;
      const pose = (this.poses[i] ??= { slot: i, x: 0, y: 0, z: 0, k: -1 } as ActorPose);
      const flags = r[0]!;
      const shown = (flags & Flag.Seen) !== 0;
      pose.team = latest.rows[AT_ACTORS + i]![0]! & Flag.Guard ? Team.Guard : Team.Thief;
      pose.away = (flags & Flag.Away) !== 0;
      pose.gone = (flags & Flag.Gone) !== 0;
      pose.bot = (flags & Flag.Bot) !== 0;
      pose.local = false;
      const mate = i === this.slot || this.slot < 0 || pose.team === this.team;
      // Fondu court à l'entrée et à la sortie de la lumière. Caché, il garde sa dernière pose le temps de s'effacer.
      this.vis[i] = mate ? (shown ? 1 : 0) : Math.max(0, Math.min(1, this.vis[i]! + (shown ? dt / 110 : -dt / 170)));
      pose.vis = this.vis[i]!;
      pose.seen = pose.vis > 0.01;
      if (shown) {
        const far = Math.hypot(r[1]! / LOW - pose.x, r[2]! / LOW - pose.y) > 3;
        if (!mate && far) this.vis[i] = pose.vis = Math.min(pose.vis, 0.15);
        pose.x = (near ? mix(ra[1]!, rb[1]!, t) : r[1]!) / LOW;
        pose.y = (near ? mix(ra[2]!, rb[2]!, t) : r[2]!) / LOW;
        pose.z = (near ? mix(ra[3]!, rb[3]!, t) : r[3]!) / LOW;
        const span = ((b.tick - a.tick) * TICK_MS) / 1000;
        if (near && span > 0) (this.drift[i * 2] = (rb[1]! - ra[1]!) / LOW / span), (this.drift[i * 2 + 1] = (rb[2]! - ra[2]!) / LOW / span);
        pose.face = near ? wrapped(ra[4]! / ANG, rb[4]! / ANG, t) : r[4]! / ANG;
        pose.st = r[5]!;
        pose.k = r[6]! - 1;
        pose.pdir = near && ra[6] === rb[6] ? wrapped(ra[7]! / ANG, rb[7]! / ANG, t) : r[7]! / ANG;
        pose.duck = (flags & Flag.Duck) !== 0;
        pose.air = (flags & Flag.Air) !== 0;
        pose.safe = (flags & Flag.Safe) !== 0;
        pose.bag = r[8] === 1;
        pose.speed = (near ? mix(ra[9]!, rb[9]!, t) : r[9]!) / 16;
        pose.loot = r[10]! - 1;
        pose.cls = r[11]!;
        pose.lamp = (flags & Flag.Lamp) !== 0;
        pose.pitch = (near ? mix(ra[12]!, rb[12]!, t) : r[12]!) / ANG;
      } else if (pose.seen) {
        pose.x += (this.drift[i * 2]! * dt) / 1000;
        pose.y += (this.drift[i * 2 + 1]! * dt) / 1000;
      }
      const l = this.local;
      if (i === this.slot && l) {
        pose.local = pose.seen = true;
        pose.vis = 1;
        pose.face = l.face;
        pose.pitch = fromTurn(this.aim.pitch) > Math.PI ? fromTurn(this.aim.pitch) - 2 * Math.PI : fromTurn(this.aim.pitch);
        pose.st = l.st;
        pose.k = l.k;
        pose.pdir = l.pdir;
        pose.duck = l.duck === 1;
        pose.air = !l.ground;
        pose.speed = Math.hypot(l.vx, l.vy);
        pose.loot = l.loot;
        pose.bag = this.bag;
        pose.cls = l.cls;
        pose.lamp = l.lamp === 1;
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
      if (!r[0]) continue;
      const near = ra !== rb && ra[0] && rb[0] && Math.hypot(ra[1]! - rb[1]!, ra[2]! - rb[2]!) < 1.6 * LOW;
      const o = (this.thingPoses[i] ??= { slot: i, k: -1, x: 0, y: 0, z: 0, dir: 0 });
      o.k = r[0]! - 1;
      o.x = (near ? mix(ra[1]!, rb[1]!, t) : r[1]!) / LOW;
      o.y = (near ? mix(ra[2]!, rb[2]!, t) : r[2]!) / LOW;
      o.z = (near ? mix(ra[3]!, rb[3]!, t) : r[3]!) / LOW;
      o.dir = near ? wrapped(ra[4]! / ANG, rb[4]! / ANG, t) : r[4]! / ANG;
      things.push(o);
    }

    // L'éclairage : mêmes lampes, mêmes torches, mêmes éclairs que les règles.
    const count = this.map.def.lamps.length;
    if (light.lamps.length !== count) (light.lamps = new Uint8Array(count)), (image.broken = new Uint8Array(count));
    const bits = b.rows[AT_LAMPS]!;
    for (let i = 0; i < count; i++) (light.lamps[i] = (bits[Math.floor(i / 24)]! >> i % 24) & 1), (image.broken[i] = (bits[2 + Math.floor(i / 24)]! >> i % 24) & 1);
    for (let i = 0; i < MAX_TORCHES; i++) {
      const ra = a.rows[AT_TORCHES + i]!;
      const rb = b.rows[AT_TORCHES + i]!;
      const r = t < 0.5 ? ra : rb;
      if (!r[0]) continue;
      const slot = r[0]! - 1;
      const near = ra[0] === rb[0];
      const c = CLASSES[r[6]!]!.torch;
      if (!c) continue;
      const o = (this.beams[i] ??= { slot: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, range: 0, cos: 0, power: 0 });
      const me = slot === this.slot ? this.poses[slot] : null;
      o.slot = slot;
      o.x = me ? me.x : (near ? mix(ra[1]!, rb[1]!, t) : r[1]!) / LOW;
      o.y = me ? me.y : (near ? mix(ra[2]!, rb[2]!, t) : r[2]!) / LOW;
      o.z = me && this.local ? me.z + eyeOf(this.local) - this.local.z - 0.15 : (near ? mix(ra[3]!, rb[3]!, t) : r[3]!) / LOW;
      o.yaw = me ? fromTurn(this.aim.yaw) : near ? wrapped(ra[4]! / ANG, rb[4]! / ANG, t) : r[4]! / ANG;
      o.pitch = me ? me.pitch : (near ? mix(ra[5]!, rb[5]!, t) : r[5]!) / ANG;
      o.range = c.range;
      o.cos = Math.cos(c.half);
      o.power = c.power;
      light.torches.push(o);
    }
    for (let i = 0; i < MAX_GLOWS; i++) {
      const c = b.rows[AT_GLOWS + i]!;
      if (!c[3]) continue;
      const o = (this.glowPoses[i] ??= { x: 0, y: 0, z: 0, r: 0, power: 0, kind: 0, left: 0 });
      o.x = c[0]! / LOW;
      o.y = c[1]! / LOW;
      o.z = c[2]! / LOW;
      o.kind = c[3] - 1;
      o.left = c[4]!;
      o.r = o.kind ? FLARE.r : 5.5;
      o.power = (o.kind ? FLARE.power : 0.9) * Math.min(1, o.left / 5);
      glows.push(o);
      light.flashes.push(o);
    }
    image.gates = this.gates;
    prize.st = g[8]!;
    prize.by = g[16]! - 1;
    prize.back = g[17] === 1;
    const holder = prize.st === Prize.Carried ? actors.find((o) => o.bag && o.seen) : undefined;
    if (holder) prize.by = holder.slot;
    const home = this.map.def.target;
    prize.x = holder ? holder.x : prize.st === Prize.Ground ? g[13]! / LOW : home.x;
    prize.y = holder ? holder.y : prize.st === Prize.Ground ? g[14]! / LOW : home.y;
    prize.z = holder ? holder.z : prize.st === Prize.Ground ? g[15]! / LOW : home.z;
    if (prize.st === Prize.Ground || holder) {
      this.spark.x = prize.x;
      this.spark.y = prize.y;
      this.spark.z = prize.z + 0.9;
      light.flashes.push(this.spark);
    }

    image.tick = rt;
    image.map = this.map.def;
    image.phase = g[0]!;
    image.phaseEnd = g[1]!;
    image.round = g[2]!;
    image.rounds = g[11]!;
    image.exit = (g[4]! & 3) - 1;
    image.wide = g[4]! >= 4;
    image.lives = g[5]!;
    image.livesMax = g[18]!;
    image.cut = g[10] === 1;
    image.cuttable = g[19] === 1;
    image.eventOn = g[6]!;
    image.eventEnd = g[7]!;
    image.humans = g[12]!;
    return image;
  }
}
export { newBody };
