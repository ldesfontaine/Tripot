import { BinOp, ByteReader, ByteWriter } from "../../binary.js";
import { arenaOf, clocked, moving, type ArenaDef } from "./arenas.js";
import { HAZARDS, envAt, wheelAt, type Env, type Hazard } from "./hazards.js";
import {
  Act,
  notePast,
  DT,
  TICK_RATE,
  createWorld,
  stepFighter,
  stepWorld,
  type BrEvent,
  type BrSettings,
  type Fighter,
  type Played,
  type World,
} from "./sim.js";

/*
 * Netcode de TheStick.
 *  - Client → serveur : paquets d'inputs binaires (~12 o), chacun répète les 4 derniers inputs
 *    (une perte ne coûte rien) et acquitte le dernier snapshot reçu.
 *  - Serveur → client : snapshots binaires à 30 Hz, en delta par rapport au dernier snapshot
 *    acquitté PAR CE CLIENT (champ par champ, groupes masqués), positions quantifiées au 1/8 px.
 *  - Client : prédiction de son bonhomme (même stepFighter que le serveur), réconciliation à
 *    chaque snapshot (rejeu des inputs non acquittés), correction lissée ; les autres sont
 *    interpolés dans le passé avec un tampon adaptatif à la gigue.
 *  - Serveur : rewind des boîtes de coups jusqu'au tick que le tireur voyait (max 400 ms).
 */

export const SNAPSHOT_EVERY = 2;
export const TICK_MS = 1000 / TICK_RATE;
const NO_BASE = 0xffff;
const SNAP_HISTORY = 64;

// --- Quantification ----------------------------------------------------------

/** Groupes de champs (bit du masque → indices dans le tableau quantifié). */
const GROUPS: number[][] = [
  [0, 1], // position (1/8 px)
  [2, 3], // vitesse (px/s)
  [4, 5, 6, 7, 8, 15, 16, 17], // drapeaux, action, temps, sauts, boutons, direction, charge, récupération
  [9, 10, 14], // dégâts (×10), vies, KO
  [11, 12, 13], // objet tenu, utilisations, invulnérabilité
  [18], // mémoires de contrôle, sans lesquelles la prédiction divergerait
];
const FULL_MASK = (1 << GROUPS.length) - 1;
const QF_LEN = 19;
export type QF = number[];

export function quantize(f: Fighter): QF {
  return [
    Math.round(f.x * 8),
    Math.round(f.y * 8),
    Math.round(f.vx),
    Math.round(f.vy),
    (f.face === 1 ? 1 : 0) | (f.ground ? 2 : 0),
    f.act,
    Math.min(255, Math.max(0, f.actT)),
    f.jumps,
    f.prevButtons,
    Math.round(f.dmg * 10),
    f.lives,
    f.item,
    f.uses,
    f.inv,
    f.kos,
    f.actDir,
    f.charge,
    f.cd,
    f.coyote | (f.jumpBuf << 3) | (f.hitBuf << 6) | (f.drop << 9) | ((f.rising ? 1 : 0) << 13) | (f.stop << 14),
  ];
}

/** Applique un état quantifié sur un bonhomme (identité, nom et couleur conservés). */
export function applyQF(f: Fighter, q: QF): Fighter {
  f.x = q[0]! / 8;
  f.y = q[1]! / 8;
  f.vx = q[2]!;
  f.vy = q[3]!;
  f.face = q[4]! & 1 ? 1 : -1;
  f.ground = (q[4]! & 2) !== 0;
  f.act = q[5]! as Fighter["act"];
  f.actT = q[6]!;
  f.jumps = q[7]!;
  f.prevButtons = q[8]!;
  f.dmg = q[9]! / 10;
  f.lives = q[10]!;
  f.item = q[11]!;
  f.uses = q[12]!;
  f.inv = q[13]!;
  f.kos = q[14]!;
  f.actDir = q[15]!;
  f.charge = q[16]!;
  f.cd = q[17]!;
  const m = q[18]!;
  f.coyote = m & 7;
  f.jumpBuf = (m >> 3) & 7;
  f.hitBuf = (m >> 6) & 7;
  f.drop = (m >> 9) & 15;
  f.rising = (m & (1 << 13)) !== 0;
  f.stop = m >> 14;
  return f;
}

export function blankFighter(slot: number): Fighter {
  return {
    id: "",
    slot,
    name: "",
    color: 0,
    team: slot,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    face: 1,
    ground: false,
    jumps: 1,
    act: Act.Free,
    actT: 0,
    actDir: 0,
    dmg: 0,
    lives: 0,
    item: 0,
    uses: 0,
    charge: 0,
    cd: 0,
    inv: 0,
    prevButtons: 0,
    coyote: 0,
    jumpBuf: 0,
    hitBuf: 0,
    drop: 0,
    rising: false,
    stop: 0,
    combo: 0,
    hitMask: 0,
    lastHitter: -1,
    lastSrc: 0,
    lastSeq: 0,
    viewTick: -1,
    kos: 0,
  };
}

/** Comparaison circulaire de numéros u16 : a est-il plus récent que b ? */
export function seqNewer(a: number, b: number): boolean {
  const d = (a - b) & 0xffff;
  return d !== 0 && d < 0x8000;
}

// --- Paquets d'inputs --------------------------------------------------------

export interface InputFrame {
  seq: number;
  buttons: number;
}

export interface InputPacket {
  ackSnap: number;
  viewTick: number;
  inputs: InputFrame[];
}

export function encodeInputPacket(p: InputPacket): Uint8Array {
  const w = new ByteWriter(8 + p.inputs.length * 3).u8(BinOp.Input).u16(p.ackSnap & 0xffff).varuint(Math.max(0, p.viewTick)).u8(p.inputs.length);
  for (const i of p.inputs) w.u16(i.seq & 0xffff).u8(i.buttons & 0xff);
  return w.finish();
}

export function decodeInputPacket(data: Uint8Array): InputPacket | null {
  try {
    const r = new ByteReader(data);
    if (r.u8() !== BinOp.Input) return null;
    const ackSnap = r.u16();
    const viewTick = r.varuint();
    const n = r.u8();
    if (n < 1 || n > 8) return null;
    const inputs: InputFrame[] = [];
    for (let k = 0; k < n; k++) inputs.push({ seq: r.u16(), buttons: r.u8() });
    if (r.remaining !== 0) return null;
    return { ackSnap, viewTick, inputs };
  } catch {
    return null;
  }
}

// --- Snapshots -----------------------------------------------------------------

/** Objet visible : objet au sol (kind = Item) ou projectile (kind = 100 + Proj, sub = objet lancé). */
export interface SnapItem {
  id: number;
  kind: number;
  sub: number;
  x: number;
  y: number;
  /** Angle (pour les flèches), en 1/40 rad. */
  a: number;
}

export interface Snapshot {
  id: number;
  baseId: number;
  tick: number;
  /** Dernier input du destinataire traité par le serveur, et pas qu'il a de retard à ce tick. */
  ackSeq: number;
  late: number;
  ticksLeft: number;
  winner: number;
  /** Événement de l'arène annoncé ou en cours, et compteur de la roue à ce tick. */
  hazard: Hazard | null;
  wheel: number;
  fighters: QF[];
  items: SnapItem[];
  events: BrEvent[];
}

const EV = { hit: 1, ko: 2, pick: 3, jump: 4, respawn: 5, end: 6, fire: 7, boom: 8, slip: 9, clang: 10, swap: 11, disarm: 12, bounce: 13 } as const;

export function encodeSnapshot(s: Snapshot, base: QF[] | null): Uint8Array {
  const w = new ByteWriter(64)
    .u8(BinOp.Snapshot)
    .u16(s.id & 0xffff)
    .u16(base ? s.baseId & 0xffff : NO_BASE)
    .varuint(s.tick)
    .u16(s.ackSeq & 0xffff)
    .u8(s.late)
    .varuint(Math.max(0, s.ticksLeft))
    .u8(s.winner + 1)
    .u8(s.hazard?.kind ?? 0);
  if (s.hazard) w.varuint(s.hazard.from).u16(s.hazard.roll);
  w.svar(s.wheel).u8(s.fighters.length);
  const changed: { slot: number; mask: number }[] = [];
  s.fighters.forEach((q, slot) => {
    const b = base?.[slot];
    let mask = 0;
    GROUPS.forEach((g, bit) => {
      if (!b || g.some((i) => q[i] !== b[i])) mask |= 1 << bit;
    });
    if (mask) changed.push({ slot, mask });
  });
  w.u8(changed.length);
  for (const { slot, mask } of changed) {
    w.u8(slot).u8(mask);
    const q = s.fighters[slot]!;
    GROUPS.forEach((g, bit) => {
      if (mask & (1 << bit)) for (const i of g) w.svar(q[i]!);
    });
  }
  w.u8(Math.min(255, s.items.length));
  for (const it of s.items.slice(0, 255)) w.varuint(it.id).u8(it.kind).u8(it.sub).svar(it.x * 4).svar(it.y * 4).svar(it.a);
  const evs = s.events.slice(0, 255);
  w.u8(evs.length);
  for (const e of evs) {
    w.u8(EV[e.e]);
    switch (e.e) {
      case "hit":
        w.u8(e.a).u8(e.v).svar(e.x).svar(e.y).varuint(e.kb);
        break;
      case "ko":
        w.u8(e.v).u8(e.by + 1).u8(e.src).svar(e.x).svar(e.y);
        break;
      case "pick":
        w.u8(e.p).u8(e.kind);
        break;
      case "swap":
        w.u8(e.a).u8(e.v);
        break;
      case "disarm":
        w.u8(e.v).u8(e.kind);
        break;
      case "jump":
      case "respawn":
      case "slip":
      case "bounce":
        w.u8(e.p);
        break;
      case "fire":
        w.u8(e.p).u8(e.power);
        break;
      case "boom":
      case "clang":
        w.svar(e.x).svar(e.y);
        break;
      case "end":
        w.u8(e.winner);
        break;
    }
  }
  return w.finish();
}

/**
 * Décode un snapshot. `baseOf` fournit l'état complet d'un snapshot déjà reçu ; si la base
 * demandée est inconnue, retourne "nobase" (le client redemande alors un snapshot complet).
 */
export function decodeSnapshot(data: Uint8Array, baseOf: (id: number) => QF[] | undefined): Snapshot | "nobase" | null {
  try {
    const r = new ByteReader(data);
    if (r.u8() !== BinOp.Snapshot) return null;
    const id = r.u16();
    const baseId = r.u16();
    const tick = r.varuint();
    const ackSeq = r.u16();
    const late = r.u8();
    const ticksLeft = r.varuint();
    const winner = r.u8() - 1;
    const kind = r.u8();
    if (kind && !HAZARDS[kind]) return null;
    const hazard = kind ? { kind, from: r.varuint(), roll: r.u16() } : null;
    const wheel = r.svar();
    const n = r.u8();
    if (n > 8) return null;
    let base: QF[] | undefined;
    if (baseId !== NO_BASE) {
      base = baseOf(baseId);
      if (!base) return "nobase";
    }
    const fighters: QF[] = Array.from({ length: n }, (_, slot) => (base?.[slot] ? [...base[slot]!] : new Array<number>(QF_LEN).fill(0)));
    const nChanged = r.u8();
    for (let k = 0; k < nChanged; k++) {
      const slot = r.u8();
      const mask = r.u8();
      if (slot >= n || mask > FULL_MASK) return null;
      GROUPS.forEach((g, bit) => {
        if (mask & (1 << bit)) for (const i of g) fighters[slot]![i] = r.svar();
      });
    }
    const items: SnapItem[] = [];
    const ni = r.u8();
    for (let k = 0; k < ni; k++) items.push({ id: r.varuint(), kind: r.u8(), sub: r.u8(), x: r.svar() / 4, y: r.svar() / 4, a: r.svar() });
    const events: BrEvent[] = [];
    const ne = r.u8();
    for (let k = 0; k < ne; k++) {
      const t = r.u8();
      if (t === EV.hit) events.push({ e: "hit", a: r.u8(), v: r.u8(), x: r.svar(), y: r.svar(), kb: r.varuint() });
      else if (t === EV.ko) events.push({ e: "ko", v: r.u8(), by: r.u8() - 1, src: r.u8(), x: r.svar(), y: r.svar() });
      else if (t === EV.pick) events.push({ e: "pick", p: r.u8(), kind: r.u8() });
      else if (t === EV.jump) events.push({ e: "jump", p: r.u8() });
      else if (t === EV.respawn) events.push({ e: "respawn", p: r.u8() });
      else if (t === EV.end) events.push({ e: "end", winner: r.u8() });
      else if (t === EV.fire) events.push({ e: "fire", p: r.u8(), power: r.u8() });
      else if (t === EV.boom) events.push({ e: "boom", x: r.svar(), y: r.svar() });
      else if (t === EV.slip) events.push({ e: "slip", p: r.u8() });
      else if (t === EV.clang) events.push({ e: "clang", x: r.svar(), y: r.svar() });
      else if (t === EV.swap) events.push({ e: "swap", a: r.u8(), v: r.u8() });
      else if (t === EV.disarm) events.push({ e: "disarm", v: r.u8(), kind: r.u8() });
      else if (t === EV.bounce) events.push({ e: "bounce", p: r.u8() });
      else return null;
    }
    if (r.remaining !== 0) return null;
    return { id, baseId, tick, ackSeq, late, ticksLeft, winner, hazard, wheel, fighters, items, events };
  } catch {
    return null;
  }
}

// --- Côté serveur ----------------------------------------------------------------

/** Trou de réseau couvert sans deviner (ticks, 430 ms : un paquet perdu puis renvoyé à 300 ms) ; au-delà, le bonhomme s'arrête et joue la suite. */
const PATIENCE = 26;

interface Remote {
  slot: number;
  queue: InputFrame[];
  /** Pas en retard, à rattraper dès que les inputs arrivent. */
  late: number;
  /** Pas joués sans lui après un long trou : autant d'inputs à ignorer. */
  skip: number;
  /** Ticks d'affilée sans rien recevoir. */
  silent: number;
  lastQueued: number;
  ackSnap: number;
  started: boolean;
}

/** État serveur d'un match : monde autoritaire + files d'inputs + historique des snapshots. */
export class BrHost {
  readonly world: World;
  private readonly remotes = new Map<string, Remote>();
  /** Snapshots passés : ce que chacun montre aux autres, et sa vérité à lui. */
  private readonly history = new Map<number, { shown: QF[]; real: QF[] }>();
  private snapId = 0;
  private current: Snapshot | null = null;
  private events: BrEvent[] = [];

  constructor(players: { id: string; name: string; color: number }[], settings: BrSettings, seed: number) {
    this.world = createWorld(players, settings, seed);
    players.forEach((p, slot) => this.remotes.set(p.id, { slot, queue: [], late: 0, skip: 0, silent: 0, lastQueued: 0, ackSnap: NO_BASE, started: false }));
  }

  slotOf(playerId: string): number | undefined {
    return this.remotes.get(playerId)?.slot;
  }

  /** Reçoit un paquet d'inputs. false = paquet invalide (le serveur sanctionne). */
  input(playerId: string, data: Uint8Array): boolean {
    const r = this.remotes.get(playerId);
    const p = decodeInputPacket(data);
    if (!r || !p) return false;
    const f = this.world.fighters[r.slot]!;
    // Tick vu à l'écran : borné (on ne croit pas le client au-delà de la fenêtre de rewind).
    f.viewTick = Math.min(this.world.tick, Math.max(this.world.tick - 60, p.viewTick));
    if (p.ackSnap !== NO_BASE && this.history.has(p.ackSnap)) r.ackSnap = p.ackSnap;
    else if (p.ackSnap === NO_BASE) r.ackSnap = NO_BASE;
    for (const i of p.inputs) {
      if (!r.started || seqNewer(i.seq, r.lastQueued)) {
        r.queue.push(i);
        r.lastQueued = i.seq;
        r.started = true;
      }
    }
    if (r.queue.length > 60) r.queue.splice(0, r.queue.length - 60);
    return true;
  }

  /** Avance d'un tick : un input par joueur, plus ceux qu'il avait en retard. */
  step(): BrEvent[] {
    const played: Played[] = [];
    for (const r of this.remotes.values()) played[r.slot] = this.feed(r);
    const ev = stepWorld(this.world, played, [...this.remotes.values()].map((r) => r.late));
    this.events.push(...ev);
    if (this.world.tick % SNAPSHOT_EVERY === 0 || this.world.ended) this.capture();
    return ev;
  }

  private feed(r: Remote): Played {
    if (!r.started) return 0;
    const drop = Math.min(r.skip, r.queue.length);
    r.queue.splice(0, drop);
    r.skip -= drop;
    r.silent = r.queue.length ? 0 : r.silent + 1;
    if (!r.queue.length) {
      // Rien reçu : on attend un peu sans deviner ; trop longtemps, il lâche ses touches.
      if (r.late < PATIENCE) {
        r.late++;
        return [];
      }
      r.skip++;
      return 0;
    }
    // Un léger surplus se résorbe tout seul : sinon il deviendrait un retard permanent.
    const surplus = r.queue.length - r.late - 1 > 3 ? 1 : 0;
    const run = r.queue.splice(0, 1 + Math.min(r.late, r.queue.length - 1) + surplus);
    r.late = Math.max(0, r.late - (run.length - 1));
    this.world.fighters[r.slot]!.lastSeq = run.at(-1)!.seq;
    return run.map((i) => i.buttons);
  }

  /**
   * Ce que les autres voient d'un joueur dont les paquets tardent : la suite probable de son geste. Lui
   * garde sa vraie position ; elle reprend la main dès que ses inputs arrivent.
   */
  private shown(f: Fighter): Fighter {
    const silent = [...this.remotes.values()].find((r) => r.slot === f.slot)?.silent ?? 0;
    if (!silent || silent > PATIENCE || f.act === Act.Dead) return f;
    const ghost = { ...f };
    const w = this.world;
    const arena = arenaOf(w);
    for (let k = silent; k > 0; k--) stepFighter(ghost, f.prevButtons, envAt(arena, w.hazard, w.tick - k, clocked(arena) ? wheelAt(w.hazard, w.tick, w.wheel, w.tick - k) : 0));
    return ghost;
  }

  private capture(): void {
    this.snapId = (this.snapId + 1) & 0xffff;
    if (this.snapId === NO_BASE) this.snapId = 1;
    const real = this.world.fighters.map(quantize);
    const fighters = this.world.fighters.map((f) => {
      const g = this.shown(f);
      // On touche les gens là où on les voit.
      if (g !== f) notePast(this.world, g);
      return g === f ? real[f.slot]! : quantize(g);
    });
    this.history.set(this.snapId, { shown: fighters, real });
    this.history.delete((this.snapId - SNAP_HISTORY) & 0xffff);
    const w = this.world;
    this.current = {
      id: this.snapId,
      baseId: NO_BASE,
      tick: w.tick,
      ackSeq: 0,
      late: 0,
      ticksLeft: w.endTick - w.tick,
      winner: w.ended?.winner ?? -1,
      hazard: w.hazard,
      wheel: w.wheel,
      fighters,
      items: [
        ...w.items.map((i) => ({ id: i.id, kind: i.kind, sub: 0, x: i.x, y: i.y, a: 0 })),
        ...w.projectiles.map((p) => ({ id: p.id, kind: 100 + p.kind, sub: p.item, x: p.x, y: p.y, a: Math.round(Math.atan2(p.vy, p.vx) * 40) })),
      ],
      events: this.events,
    };
    this.events = [];
  }

  /** Un snapshot a-t-il été produit à ce tick ? */
  get hasFreshSnapshot(): boolean {
    return this.current !== null && this.current.tick === this.world.tick;
  }

  /** Snapshot pour un joueur, en delta par rapport à ce qu'il a acquitté. */
  snapshotFor(playerId: string): Uint8Array | null {
    const r = this.remotes.get(playerId);
    const s = this.current;
    if (!s) return null;
    const ack = r?.ackSnap ?? NO_BASE;
    const past = ack !== NO_BASE ? this.history.get(ack) : undefined;
    // Aux autres ce qu'on montre, à chacun sa vérité ; la base du delta suit la même règle.
    const mine = (h: { shown: QF[]; real: QF[] }): QF[] => h.shown.map((q, slot) => (slot === r?.slot ? h.real[slot]! : q));
    const base = past ? mine(past) : null;
    const now = this.history.get(s.id);
    const f = r ? this.world.fighters[r.slot] : undefined;
    return encodeSnapshot({ ...s, fighters: now ? mine(now) : s.fighters, baseId: ack, ackSeq: f?.lastSeq ?? 0, late: r?.late ?? 0 }, base);
  }

  forfeit(playerId: string): void {
    const r = this.remotes.get(playerId);
    if (!r) return;
    const f = this.world.fighters[r.slot]!;
    f.lives = 0;
    f.act = Act.Dead;
    f.actT = 0;
  }
}

// --- Côté client -------------------------------------------------------------------

export interface RenderFighter extends Fighter {
  /** true pour son propre bonhomme (prédit). */
  local: boolean;
}

export interface RenderState {
  tick: number;
  fighters: RenderFighter[];
  items: SnapItem[];
  ticksLeft: number;
  winner: number;
  hazard: Hazard | null;
}

/**
 * Client réseau d'un match : prédiction + réconciliation du bonhomme local, interpolation des
 * autres, horloge serveur estimée. Pur (aucun DOM) : testable sous Node.
 */
/** Événements et corrections gardés en mémoire côté client. */
const MAX_EVENTS = 64;

export class BrClient {
  private readonly arena: ArenaDef;
  private readonly snaps = new Map<number, Snapshot>();
  private readonly buffer: Snapshot[] = [];
  private pending: InputFrame[] = [];
  private seq = 0;
  private lastSnapId = NO_BASE;
  private needFull = true;
  /** Dernier état connu du décor (événement, roue) ; tout tick voisin s'en déduit. */
  private decor: { tick: number; hazard: Hazard | null; wheel: number } = { tick: 0, hazard: null, wheel: 0 };
  /** Tick où le serveur jouera mon prochain input, et avance moyenne sur lui (ticks). */
  private nextTick = 0;
  private lead = 0;
  local: Fighter | null = null;
  /** Écart visuel restant après une correction (lissé vers 0). */
  private smooth = { x: 0, y: 0 };
  /** Les autres : dernière position reçue, et écart qui se résorbe quand elle a sauté (paquet perdu). */
  private readonly glide = new Map<number, { x: number; y: number; ox: number; oy: number; at: number }>();
  private clockBase = 0;
  private clockTime = 0;
  private clockReady = false;
  private lastArrival = 0;
  private arrivalJitter = 0;
  /** Événements reçus non encore consommés par le rendu. */
  events: BrEvent[] = [];
  /** Corrections de prédiction observées (px), pour les tests et le débogage. */
  corrections: number[] = [];

  constructor(
    readonly slot: number,
    arenaId: string,
  ) {
    this.arena = arenaOf({ arena: arenaId });
  }

  /** Tick serveur estimé « maintenant » (celui du dernier snapshot reçu, extrapolé). */
  serverTick(now: number): number {
    return this.clockBase + (now - this.clockTime) / TICK_MS;
  }

  /** Retard d'interpolation (ticks) : 2 intervalles de snapshot + marge de gigue. */
  interpTicks(): number {
    return Math.max(4, Math.min(16, SNAPSHOT_EVERY * 2 + Math.ceil((this.arrivalJitter * 2.5) / TICK_MS)));
  }

  renderTick(now: number): number {
    return this.serverTick(now) - this.interpTicks();
  }

  /** Le décor à un tick donné, calculé comme sur le serveur. */
  env(tick: number): Env {
    const d = this.decor;
    return envAt(this.arena, d.hazard, tick, clocked(this.arena) ? wheelAt(d.hazard, d.tick, d.wheel, tick) : 0);
  }

  /** Tick auquel on montre le décor : celui de mon bonhomme prédit, ou celui des autres si je regarde. */
  stageTick(now: number): number {
    return this.local ? this.serverTick(now) + this.lead : this.renderTick(now);
  }

  onSnapshot(data: Uint8Array, now: number): boolean {
    const s = decodeSnapshot(data, (id) => this.snaps.get(id)?.fighters);
    if (s === "nobase") {
      this.needFull = true;
      return false;
    }
    if (!s) return false;
    if (this.lastSnapId !== NO_BASE && !seqNewer(s.id, this.lastSnapId)) return false;
    this.needFull = false;
    this.lastSnapId = s.id;
    this.decor = { tick: s.tick, hazard: s.hazard, wheel: s.wheel };
    this.snaps.set(s.id, s);
    this.snaps.delete((s.id - SNAP_HISTORY) & 0xffff);
    this.buffer.push(s);
    while (this.buffer.length > 40) this.buffer.shift();
    this.events.push(...s.events);
    // Onglet caché : personne ne consomme les événements, on ne garde que les derniers.
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);

    // Horloge : on se cale sur le tick reçu, en douceur (gigue lissée).
    if (this.lastArrival) {
      const gap = now - this.lastArrival - SNAPSHOT_EVERY * TICK_MS;
      this.arrivalJitter = this.arrivalJitter * 0.9 + Math.abs(gap) * 0.1;
    }
    this.lastArrival = now;
    const drift = s.tick - this.serverTick(now);
    if (!this.clockReady || Math.abs(drift) > 12) {
      this.clockBase = s.tick;
      this.clockTime = now;
      this.clockReady = true;
    } else {
      this.clockBase += drift * 0.08;
    }

    // Réconciliation : état serveur au dernier input traité + rejeu des inputs en attente.
    const q = s.fighters[this.slot];
    if (!q) return true;
    const before = this.local ? { x: this.local.x, y: this.local.y } : null;
    const f = applyQF(this.local ? { ...this.local } : blankFighter(this.slot), q);
    this.pending = this.pending.filter((p) => seqNewer(p.seq, s.ackSeq));
    // Chaque input en attente sera joué par le serveur au tick suivant celui d'avant.
    this.nextTick = s.tick - s.late;
    for (const p of this.pending) stepFighter(f, p.buttons, this.env(this.nextTick++));
    this.lead += (this.pending.length - this.lead) * (this.local ? 0.08 : 1);
    if (before) {
      const dx = before.x - f.x;
      const dy = before.y - f.y;
      const err = Math.hypot(dx, dy);
      this.corrections.push(err);
      if (this.corrections.length > 200) this.corrections.shift();
      // Gros écart (coup reçu, réapparition) : on accepte tout de suite ; petit : on lisse.
      if (err < 80) {
        this.smooth.x += dx;
        this.smooth.y += dy;
      } else this.smooth = { x: 0, y: 0 };
    }
    this.local = f;
    return true;
  }

  /** Un tick d'input local : prédiction immédiate + paquet à envoyer. */
  tickInput(buttons: number, now: number): Uint8Array {
    this.seq = (this.seq + 1) & 0xffff;
    const frame = { seq: this.seq, buttons };
    this.pending.push(frame);
    if (this.pending.length > 120) this.pending.shift();
    if (this.local) stepFighter(this.local, buttons, this.env(this.nextTick++));
    return encodeInputPacket({
      ackSnap: this.needFull ? NO_BASE : this.lastSnapId,
      viewTick: Math.max(0, Math.round(this.renderTick(now))),
      inputs: this.pending.slice(-4),
    });
  }

  /** Lissage de la correction (à appeler à chaque image). */
  decay(dtMs: number): void {
    const k = Math.pow(0.82, dtMs / TICK_MS);
    this.smooth.x *= k;
    this.smooth.y *= k;
    const g = Math.pow(0.86, dtMs / TICK_MS);
    for (const o of this.glide.values()) {
      o.ox *= g;
      o.oy *= g;
    }
  }

  /** Bonshommes affichés, et leurs deux instants d'interpolation : créés une fois, réécrits à chaque image. */
  private readonly stage: { out: RenderFighter; from: Fighter; to: Fighter }[] = [];
  private readonly shown: RenderState = { tick: 0, fighters: [], items: [], ticksLeft: 0, winner: -1, hazard: null };

  /**
   * État à afficher : soi prédit (+ lissage), les autres interpolés dans le passé. L'objet rendu est le
   * même à chaque appel ; qui veut comparer deux images en copie ce dont il a besoin.
   */
  render(now: number): RenderState | null {
    const latest = this.buffer[this.buffer.length - 1];
    if (!latest) return null;
    const rt = this.renderTick(now);
    let a = this.buffer[0]!;
    let b = latest;
    for (let k = this.buffer.length - 1; k >= 0; k--) {
      const s = this.buffer[k]!;
      if (s.tick <= rt) {
        a = s;
        b = this.buffer[k + 1] ?? s;
        break;
      }
    }
    const span = b.tick - a.tick;
    const t = span > 0 ? Math.max(0, Math.min(1, (rt - a.tick) / span)) : 0;
    // Les autres sont vus dans le passé, mais les plateformes mobiles au présent : on les y repose.
    const shifts = moving(this.arena);
    const then = shifts ? this.env(Math.round(rt)).solids : null;
    const today = shifts ? this.env(Math.round(this.stageTick(now))).solids : null;
    const list = this.shown.fighters;
    list.length = latest.fighters.length;
    for (let slot = 0; slot < list.length; slot++) {
      const s = (this.stage[slot] ??= { out: { ...blankFighter(slot), local: false }, from: blankFighter(slot), to: blankFighter(slot) });
      const f = (list[slot] = s.out);
      if (slot === this.slot && this.local) {
        Object.assign(f, this.local);
        f.x += this.smooth.x;
        f.y += this.smooth.y;
        f.local = true;
        continue;
      }
      const fa = applyQF(s.from, a.fighters[slot] ?? latest.fighters[slot]!);
      const fb = applyQF(s.to, b.fighters[slot] ?? latest.fighters[slot]!);
      // Pas d'interpolation à travers une réapparition, une porte ou une mort (téléportation légitime).
      const jump = Math.hypot(fb.x - fa.x, fb.y - fa.y) > 300 || fa.act === Act.Dead || fb.act === Act.Dead;
      Object.assign(f, t < 0.5 || jump ? fa : fb);
      f.local = false;
      if (!jump) {
        f.x = fa.x + (fb.x - fa.x) * t;
        f.y = fa.y + (fb.y - fa.y) * t;
      }
      if (f.ground && then && today) {
        const k = then.findIndex((o) => (o.dx || o.dy) && Math.abs(f.y - o.y) < 6 && f.x > o.x - 20 && f.x < o.x + o.w + 20);
        if (k >= 0) {
          f.x += today[k]!.x - then[k]!.x;
          f.y += today[k]!.y - then[k]!.y;
        }
      }
      this.soften(f, now, jump);
    }
    const out = this.shown;
    out.tick = rt;
    out.items = latest.items;
    out.ticksLeft = latest.ticksLeft;
    out.winner = latest.winner;
    out.hazard = latest.hazard;
    return out;
  }

  /** Un bond qui n'est ni un coup ni une réapparition vient du réseau : on le rattrape en glissant. */
  private soften(f: Fighter, now: number, jump: boolean): void {
    let o = this.glide.get(f.slot);
    if (!o) this.glide.set(f.slot, (o = { x: f.x, y: f.y, ox: 0, oy: 0, at: now }));
    const ticks = Math.max(0.2, Math.min(4, (now - o.at) / TICK_MS));
    const free = !jump && f.act !== Act.Stun && f.act !== Act.Dead;
    if (!free) o.ox = o.oy = 0;
    else {
      const dx = f.x - o.x - f.vx * DT * ticks;
      const dy = f.y - o.y - f.vy * DT * ticks;
      if (Math.abs(dx) > 9 * ticks && Math.abs(dx) < 260) o.ox -= dx;
      if (Math.abs(dy) > 24 * ticks && Math.abs(dy) < 260) o.oy -= dy;
    }
    o.x = f.x;
    o.y = f.y;
    o.at = now;
    f.x += o.ox;
    f.y += o.oy;
  }

  get pendingCount(): number {
    return this.pending.length;
  }
}
