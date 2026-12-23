import { BinOp, Btn, ByteReader, ByteWriter } from "../../binary.js";
import { Drawing } from "./drawing.js";
import { arenaOf, clocked, moving, type ArenaDef, type Solid } from "./arenas.js";
import { HAZARDS, envAt, wheelAt, type Env, type Hazard } from "./hazards.js";
import { THROWN } from "./items.js";
import { Objects, subOf, type ShownItem, type SnapItem } from "./objects.js";
import {
  Act,
  aimAt,
  attackDef,
  attackRect,
  ball,
  force,
  notePast,
  overlap,
  stopFor,
  DT,
  TICK_RATE,
  createWorld,
  grab,
  hurl,
  hurtRect,
  loose,
  reaches,
  reel,
  stepFighter,
  stepWorld,
  toss,
  wantsItem,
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
  /** Chez le client : arrêt à l'impact que ce tick a déclenché à l'écran (jamais envoyé). */
  stop?: number;
  /** Et le sens pris pour viser l'adversaire au contact (0 : inchangé). */
  side?: -1 | 0 | 1;
  /** Et qui il a touché, pour ne pas le retoucher en rejouant. */
  mask?: number;
}

export interface InputPacket {
  /** Manche jouée : un paquet de la précédente, encore en route, ne compte plus. */
  round?: number;
  ackSnap: number;
  viewTick: number;
  inputs: InputFrame[];
}

export function encodeInputPacket(p: InputPacket): Uint8Array {
  const w = new ByteWriter(9 + p.inputs.length * 3).u8(BinOp.Input).u8((p.round ?? 0) & 0xff).u16(p.ackSnap & 0xffff).varuint(Math.max(0, p.viewTick)).u8(p.inputs.length);
  for (const i of p.inputs) w.u16(i.seq & 0xffff).u8(i.buttons & 0xff);
  return w.finish();
}

export function decodeInputPacket(data: Uint8Array): InputPacket | null {
  try {
    const r = new ByteReader(data);
    if (r.u8() !== BinOp.Input) return null;
    const round = r.u8();
    const ackSnap = r.u16();
    const viewTick = r.varuint();
    const n = r.u8();
    if (n < 1 || n > 8) return null;
    const inputs: InputFrame[] = [];
    for (let k = 0; k < n; k++) inputs.push({ seq: r.u16(), buttons: r.u8() });
    if (r.remaining !== 0) return null;
    return { round, ackSnap, viewTick, inputs };
  } catch {
    return null;
  }
}

// --- Snapshots -----------------------------------------------------------------

export interface Snapshot {
  round?: number;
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
  /** Dalles fragiles (voir World.cracks). */
  cracks?: readonly number[];
  fighters: QF[];
  items: SnapItem[];
  events: BrEvent[];
}

const EV = { hit: 1, ko: 2, pick: 3, jump: 4, respawn: 5, end: 6, fire: 7, boom: 8, slip: 9, clang: 10, swap: 11, disarm: 12, bounce: 13 } as const;

export function encodeSnapshot(s: Snapshot, base: QF[] | null): Uint8Array {
  const w = new ByteWriter(64)
    .u8(BinOp.Snapshot)
    .u8((s.round ?? 0) & 0xff)
    .u16(s.id & 0xffff)
    .u16(base ? s.baseId & 0xffff : NO_BASE)
    .varuint(s.tick)
    .u16(s.ackSeq & 0xffff)
    .u8(s.late)
    .varuint(Math.max(0, s.ticksLeft))
    .u8(s.winner + 1)
    .u8(s.hazard?.kind ?? 0);
  if (s.hazard) w.varuint(s.hazard.from).u16(s.hazard.roll);
  w.svar(s.wheel).u8(s.cracks?.length ?? 0);
  for (const c of s.cracks ?? []) w.varuint(c);
  w.u8(s.fighters.length);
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
  for (const it of s.items.slice(0, 255)) {
    // Un drapeau suffit à dire un objet couché : ni élan, ni rotation, ni auteur.
    const free = it.kind < 100;
    const moving = it.vy || it.vx || it.va;
    w.varuint(it.id).u8(it.kind | (moving ? 0x80 : 0)).svar(it.x * 4).svar(it.y * 4);
    if (free) w.svar(it.a * 200);
    if (moving) w.svar(it.vx).svar(it.vy);
    if (free && moving) w.svar(it.va * 100).u8(it.by);
    if (!free) w.u8(it.sub).u8(it.by);
  }
  const evs = s.events.slice(0, 255);
  w.u8(evs.length);
  for (const e of evs) {
    w.u8(EV[e.e]);
    switch (e.e) {
      case "hit":
        w.u8(e.a).u8(e.v | (e.fatal << 4)).svar(e.x).svar(e.y).varuint(e.kb);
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
    const round = r.u8();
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
    const cracks = Array.from({ length: Math.min(24, r.u8()) }, () => r.varuint());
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
    for (let k = 0; k < ni; k++) {
      const id = r.varuint();
      const head = r.u8();
      const it: SnapItem = { id, kind: head & 0x7f, sub: 0, by: 0, x: r.svar() / 4, y: r.svar() / 4, vx: 0, vy: 0, a: 0, va: 0 };
      const free = it.kind < 100;
      if (free) it.a = r.svar() / 200;
      if (head & 0x80) (it.vx = r.svar()), (it.vy = r.svar());
      if (free && head & 0x80) (it.va = r.svar() / 100), (it.by = r.u8());
      if (!free) (it.sub = r.u8()), (it.by = r.u8());
      items.push(it);
    }
    const events: BrEvent[] = [];
    const ne = r.u8();
    for (let k = 0; k < ne; k++) {
      const t = r.u8();
      if (t === EV.hit) {
        const a = r.u8();
        const v = r.u8();
        events.push({ e: "hit", a, v: v & 15, x: r.svar(), y: r.svar(), kb: r.varuint(), fatal: Math.min(2, v >> 4) as 0 | 1 | 2 });
      }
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
    return { round, id, baseId, tick, ackSeq, late, ticksLeft, winner, hazard, wheel, cracks, fighters, items, events };
  } catch {
    return null;
  }
}

// --- Côté serveur ----------------------------------------------------------------

/** Trou de réseau couvert sans deviner (ticks, 430 ms : un paquet perdu puis renvoyé à 300 ms) ; au-delà, le bonhomme s'arrête et joue la suite. */
const PATIENCE = 26;

/** Au début d'une manche, personne ne bouge pendant ce temps : on lit le terrain, et une touche encore tenue ne jette personne dans le vide (ticks). */
export const SETTLE = 36;

/** Au retour d'un trou de réseau, une rafale de vieux gestes peut encore arriver pendant ce temps (ticks). */
const FRESH = 30;
/** Un retard que rien ne rattrape pendant ce temps ne le sera jamais (ticks). */
const OWED = 15;

/** Temps du mot de la fin avant la manche suivante (ticks). */
export const INTERVAL = 100;

interface Remote {
  slot: number;
  queue: { seq: number; buttons: number; view: number }[];
  /** Ce que montrait son écran à chaque commande jouée à ce tick. */
  views: number[];
  /** Pas en retard, à rattraper dès que les inputs arrivent. */
  late: number;
  /** Sans nouvelles depuis trop longtemps : on joue sans lui. */
  away: boolean;
  /** Ticks pendant lesquels, à son retour, seuls ses derniers gestes comptent. */
  fresh: number;
  /** Ticks d'affilée où son retard ne s'est pas résorbé. */
  owed: number;
  /** Ticks d'affilée sans rien recevoir. */
  silent: number;
  lastQueued: number;
  ackSnap: number;
  started: boolean;
  /** Il a quitté le match : absent de toutes les manches suivantes. */
  gone?: boolean;
}

/** État serveur d'un match : monde autoritaire + files d'inputs + historique des snapshots. */
export class BrHost {
  world: World;
  /** Manche en cours (à partir de 0), manches gagnées par chacun, et fin du match. */
  round = 0;
  readonly wins: number[];
  over = false;
  /** Le dernier KO : par qui (-1 : personne), avec quoi. Le mot de la fin en dépend. */
  how = { by: -1, src: 0 };
  /** Ticks écoulés depuis la fin de la manche. */
  private since = 0;
  private readonly drawing: Drawing | null;
  private dice: number;
  private readonly remotes = new Map<string, Remote>();
  /** Snapshots passés : ce que chacun montre aux autres, et sa vérité à lui. */
  private readonly history = new Map<number, { shown: QF[]; real: QF[] }>();
  private snapId = 0;
  private current: Snapshot | null = null;
  private events: BrEvent[] = [];

  constructor(
    private readonly players: { id: string; name: string; color: number }[],
    private readonly settings: BrSettings,
    seed: number,
  ) {
    this.dice = seed >>> 0 || 1;
    this.wins = players.map(() => 0);
    this.drawing = settings.terrains === undefined ? null : new Drawing((n) => this.random(n), Math.max(2, players.length), settings.terrains);
    this.world = createWorld(players, this.drawing ? { ...settings, arena: this.drawing.take() } : settings, seed);
    players.forEach((p, slot) => this.remotes.set(p.id, { slot, queue: [], views: [], late: 0, away: false, fresh: 0, owed: 0, silent: 0, lastQueued: 0, ackSnap: NO_BASE, started: false }));
  }

  private random(n: number): number {
    this.dice = (Math.imul(this.dice, 48271) >>> 0) % 2147483647 || 1;
    return this.dice % n;
  }

  /** Manche finie : on compte, on laisse le mot de la fin s'afficher, puis on repart ailleurs. */
  private turn(): boolean {
    const end = this.world.ended;
    if (!end) return false;
    if (this.since++ === 0) {
      for (const f of this.world.fighters) if (f.team === end.team) this.wins[f.slot]!++;
      if (this.wins.some((n) => n >= (this.settings.rounds ?? 1))) this.over = true;
      return true;
    }
    if (!this.over) this.drawing?.advance();
    if (this.over || this.since < INTERVAL) return false;
    this.since = 0;
    this.round++;
    const arena = this.drawing?.take() ?? this.settings.arena;
    const lastHazard = this.world.hazard?.kind ?? this.world.lastHazard;
    const gone = this.world.fighters.map((f) => f.kos);
    this.world = createWorld(this.players, { ...this.settings, arena, lastHazard }, this.random(2 ** 31 - 2) + 1);
    this.world.fighters.forEach((f, k) => (f.kos = gone[k]!));
    for (const r of this.remotes.values()) {
      if (r.gone) this.retire(r.slot);
      Object.assign(r, { queue: [], late: 0, away: false, fresh: 0, owed: 0, silent: 0, lastQueued: 0, ackSnap: NO_BASE, started: false });
    }
    this.history.clear();
    this.events = [];
    this.current = null;
    return true;
  }

  /** Match fini, et son dernier mot affiché : le serveur peut s'arrêter de calculer. */
  get done(): boolean {
    return this.over && this.since > INTERVAL;
  }

  slotOf(playerId: string): number | undefined {
    return this.remotes.get(playerId)?.slot;
  }

  /** Reçoit un paquet d'inputs. false = paquet invalide (le serveur sanctionne). */
  input(playerId: string, data: Uint8Array): boolean {
    const r = this.remotes.get(playerId);
    const p = decodeInputPacket(data);
    if (!r || !p) return false;
    if (p.round !== (this.round & 0xff)) return true;
    const newest = p.inputs.at(-1)!.seq;
    if (p.ackSnap !== NO_BASE && this.history.has(p.ackSnap)) r.ackSnap = p.ackSnap;
    else if (p.ackSnap === NO_BASE) {
      r.ackSnap = NO_BASE;
      // Page rouverte après une absence : rien de ce qu'on attendait n'arrivera, on repart du présent.
      if (r.away) Object.assign(r, { queue: [], late: 0 });
    }
    for (const i of p.inputs) {
      if (!r.started || seqNewer(i.seq, r.lastQueued)) {
        // Connexion rétablie : les gestes du trou sont perdus, on ne les attend plus.
        if (r.started) r.late = Math.max(0, r.late - ((i.seq - r.lastQueued - 1) & 0xffff));
        // Le paquet dit ce que l'écran montrait à sa dernière commande ; les précédentes, un tick plus tôt chacune.
        r.queue.push({ ...i, view: p.viewTick - ((newest - i.seq) & 0xffff) });
        r.lastQueued = i.seq;
        r.started = true;
      }
    }
    if (r.queue.length > 60) r.queue.splice(0, r.queue.length - 60);
    return true;
  }

  /** Vrai une fois : la manche ou le match vient de changer d'état, la vue est à renvoyer. */
  turned = false;

  /** Avance d'un tick : un input par joueur, plus ceux qu'il avait en retard. */
  step(): BrEvent[] {
    this.turned = this.turn();
    const played: Played[] = [];
    for (const r of this.remotes.values()) played[r.slot] = this.feed(r);
    const ev = stepWorld(this.world, played, [...this.remotes.values()].map((r) => r.late), [...this.remotes.values()].map((r) => r.views));
    this.events.push(...ev);
    if (!this.since) for (const e of ev) if (e.e === "ko") this.how = { by: e.by === e.v ? -1 : e.by, src: e.src };
    if (this.world.tick % SNAPSHOT_EVERY === 0 || ev.some((e) => e.e === "end")) this.capture();
    return ev;
  }

  private feed(r: Remote): Played {
    r.views = [];
    if (!r.started) return 0;
    if (!r.queue.length) {
      r.silent++;
      // Rien reçu : on attend un peu sans deviner.
      if (r.late < PATIENCE && !r.away) {
        r.late++;
        return [];
      }
      // Trop longtemps : on joue sans lui, touches lâchées, et on ne lui réclame plus rien.
      r.away = true;
      r.late = 0;
      return 0;
    }
    r.silent = 0;
    if (r.away) {
      r.away = false;
      r.fresh = FRESH;
    }
    // De retour : ses vieux gestes arrivent en paquet, ou jamais. On ne garde que les derniers, et il reprend
    // la main tout de suite, qu'ils aient été retardés, perdus, ou jamais joués.
    if (r.fresh > 0) {
      r.fresh--;
      r.queue.splice(0, Math.max(0, r.queue.length - 3));
    }
    // Un léger surplus se résorbe tout seul : sinon il deviendrait un retard permanent.
    const surplus = r.queue.length - r.late - 1 > 3 ? 1 : 0;
    const run = r.queue.splice(0, 1 + Math.min(r.late, r.queue.length - 1) + surplus);
    r.late = Math.max(0, r.late - (run.length - 1));
    // Les paquets arrivent dans l'ordre : un retard que rien ne rattrape, ce sont des gestes jamais faits (onglet
    // figé un instant). On l'oublie, sinon il resterait jusqu'à la fin de la manche.
    r.owed = r.late && !r.queue.length ? r.owed + 1 : 0;
    if (r.owed > OWED) r.late = r.owed = 0;
    this.world.fighters[r.slot]!.lastSeq = run.at(-1)!.seq;
    r.views = run.map((i) => i.view);
    return this.world.tick < SETTLE ? run.map(() => 0) : run.map((i) => i.buttons);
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
    for (let k = silent; k > 0; k--) stepFighter(ghost, f.prevButtons, envAt(arena, w.hazard, w.tick - k, clocked(arena) ? wheelAt(w.hazard, w.tick, w.wheel, w.tick - k) : 0, w.cracks));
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
      round: this.round,
      id: this.snapId,
      baseId: NO_BASE,
      tick: w.tick,
      ackSeq: 0,
      late: 0,
      ticksLeft: w.endTick - w.tick,
      winner: w.ended?.winner ?? -1,
      hazard: w.hazard,
      wheel: w.wheel,
      cracks: [...w.cracks],
      fighters,
      items: [
        ...w.items.map((i) => ({ id: i.id, kind: i.kind, sub: 0, by: i.owner + 1, x: i.x, y: i.y, vx: Math.round(i.vx), vy: Math.round(i.vy), a: i.a % (Math.PI * 2), va: i.va })),
        ...w.projectiles.map((p) => ({ id: p.id, kind: 100 + p.kind, sub: subOf(p), by: p.owner + 1, x: p.x, y: p.y, vx: Math.round(p.vx), vy: Math.round(p.vy), a: 0, va: 0 })),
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
    r.gone = true;
    this.retire(r.slot);
  }

  private retire(slot: number): void {
    Object.assign(this.world.fighters[slot]!, { lives: 0, act: Act.Dead, actT: 0 });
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
  items: readonly ShownItem[];
  ticksLeft: number;
  winner: number;
  hazard: Hazard | null;
}

/**
 * Client réseau d'un match : prédiction + réconciliation du bonhomme local, interpolation des
 * autres, horloge serveur estimée. Pur (aucun DOM) : testable sous Node.
 */
const NOTHING = { ice: undefined, hop: undefined, doors: undefined, ropes: undefined };
/** Événements et corrections gardés en mémoire côté client. */
const MAX_EVENTS = 64;

export class BrClient {
  private readonly arena: ArenaDef;
  private readonly snaps = new Map<number, Snapshot>();
  private readonly buffer: Snapshot[] = [];
  private pending: InputFrame[] = [];
  private seq = 0;
  /** Rien envoyé encore : le premier paquet le dit, même si un état est déjà arrivé (voir BrHost.input). */
  private unheard = true;
  private lastSnapId = NO_BASE;
  private needFull = true;
  /** Dernier état connu du décor (événement, roue) ; tout tick voisin s'en déduit. */
  private decor: { tick: number; hazard: Hazard | null; wheel: number; cracks: readonly number[] } = { tick: 0, hazard: null, wheel: 0, cracks: [] };
  /** Tick où le serveur jouera mon prochain input, et avance moyenne sur lui (ticks). */
  private nextTick = 0;
  private lead = 0;
  local: Fighter | null = null;
  /** Mon bonhomme un pas avant et un pas après : l'image tombe entre deux ticks, rarement dessus. */
  private readonly prior = { x: 0, y: 0 };
  private readonly coming = blankFighter(0);
  /** Instant de mon dernier pas joué. */
  private steppedAt = 0;
  private readonly objects: Objects;
  /** Écart visuel restant après une correction (lissé vers 0). */
  private smooth = { x: 0, y: 0 };
  /** Les autres : dernière position reçue, et écart qui se résorbe quand elle a sauté (paquet perdu). */
  private readonly glide = new Map<number, { x: number; y: number; ox: number; oy: number; at: number }>();
  private clockBase = 0;
  private clockTime = 0;
  private clockReady = false;
  private lastArrival = 0;
  private arrivalJitter = 0;
  /** Événements à montrer maintenant ; le rendu les consomme. */
  events: BrEvent[] = [];
  /** Ce qui arrive aux autres attend que l'image, un peu en retard sur eux, en soit là. */
  private readonly later: { tick: number; e: BrEvent }[] = [];
  /** Adversaires que je viens de toucher : ils encaissent sur place jusqu'à ce que l'image montre leur envol. */
  private readonly struck = new Map<number, { x: number; y: number; dir: number; up: number; from: number; until: number; push: number }>();
  /** Écart restant après cet arrêt. */
  private readonly catchUp = new Map<number, { x: number; y: number }>();
  /** Corrections de prédiction observées (px), pour les tests et le débogage. */
  corrections: number[] = [];

  constructor(
    readonly slot: number,
    arenaId: string,
    readonly round = 0,
  ) {
    this.arena = arenaOf({ arena: arenaId });
    this.objects = new Objects(slot, (tick) => this.env(tick));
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
    return envAt(this.arena, d.hazard, tick, clocked(this.arena) ? wheelAt(d.hazard, d.tick, d.wheel, tick) : 0, d.cracks);
  }

  /** Quand chaque dalle fragile s'est fissurée (0 : entière). */
  get cracks(): readonly number[] {
    return this.decor.cracks;
  }

  /** Tick auquel on montre le décor : celui de mon bonhomme prédit, ou celui des autres si je regarde. */
  stageTick(now: number): number {
    return this.local ? this.serverTick(now) + this.lead : this.renderTick(now);
  }

  /** Coups que je viens de voir porter : l'écran les montre sans attendre le serveur, qui juge avec ce que je voyais. */
  readonly touches: { v: number; x: number; y: number; kb: number }[] = [];
  /** Mes coups que le serveur vient d'accorder, dès que la nouvelle arrive : l'image, elle, montre les autres plus tard. */
  readonly granted: { v: number; kb: number }[] = [];
  /** Coéquipiers, que mes coups traversent. */
  friends: (slot: number) => boolean = () => false;

  private readonly sights: Fighter[] = [];
  private readonly ahead = blankFighter(0);
  private seenAt = 0;

  /**
   * Les adversaires au tick que montre mon écran, sans les retouches du dessin (glissade, arrêt sur
   * l'impact) : c'est exactement ce que le serveur ira relire pour juger mon coup.
   */
  private foes(): Fighter[] {
    const last = this.buffer.at(-1);
    if (!last) return [];
    let k = this.buffer.length - 1;
    while (k > 0 && this.buffer[k]!.tick > this.seenAt) k--;
    const a = this.buffer[k]!;
    const b = this.buffer[k + 1] ?? a;
    const t = b.tick > a.tick ? Math.max(0, Math.min(1, (this.seenAt - a.tick) / (b.tick - a.tick))) : 0;
    return a.fighters.map((q, slot) => {
      const f = applyQF((this.sights[slot] ??= blankFighter(slot)), q);
      const n = b.fighters[slot];
      if (n && t) {
        const g = applyQF(this.ahead, n);
        if (Math.hypot(g.x - f.x, g.y - f.y) < 300) {
          f.x += (g.x - f.x) * t;
          f.y += (g.y - f.y) * t;
        }
        if (t >= 0.5) (f.act = g.act), (f.ground = g.ground), (f.inv = g.inv), (f.dmg = g.dmg);
      }
      return f;
    }).filter((o) => o.slot !== this.slot && o.act !== Act.Dead && o.lives > 0 && !this.friends(o.slot));
  }

  /** Mon coup touche-t-il quelqu'un à l'écran ? Alors je m'arrête sur l'impact, comme le fera le serveur. */
  private touch(f: Fighter, frame: InputFrame): void {
    frame.stop = 0;
    const box = attackRect(f);
    if (!box) return;
    const def = attackDef(f);
    for (const o of this.foes()) {
      if (o.inv > 0 || f.hitMask & (1 << o.slot) || !overlap(box, hurtRect(o))) continue;
      f.hitMask |= 1 << o.slot;
      frame.mask = f.hitMask;
      const kb = force(o, def);
      const wait = this.lead + this.interpTicks() + 9;
      // À l'image, il se plie là où il est dessiné.
      const at = this.shown.fighters[o.slot] ?? o;
      this.struck.set(o.slot, { x: at.x, y: at.y, dir: f.actDir === 1 ? 0 : f.face, up: f.actDir, from: this.nextTick, until: this.nextTick + wait, push: Math.min(26, 6 + kb / 45) });
      frame.stop = Math.max(frame.stop, stopFor(kb));
      if (this.touches.length < 8) this.touches.push({ v: o.slot, x: f.actDir === 1 ? o.x : (o.x + box.x + box.w / 2) / 2, y: box.y + box.h / 2, kb });
    }
  }

  private readonly solids: Solid[] = [];
  private readonly drawn: Env = { solids: [], wind: 0, gravity: 1, pace: 1, beat: true };

  /** Le décor entre deux ticks, pour le dessin : une plateforme glisse aussi bien à 60 qu'à 144 Hz. */
  scene(tick: number): Env {
    const a = this.env(Math.floor(tick));
    const b = this.env(Math.floor(tick) + 1);
    if (a.solids === b.solids || a.solids.length !== b.solids.length) return a;
    const k = tick - Math.floor(tick);
    this.solids.length = a.solids.length;
    a.solids.forEach((s, i) => {
      const n = b.solids[i]!;
      if (n === s || Math.abs(n.x - s.x) + Math.abs(n.y - s.y) > 90) this.solids[i] = s;
      else {
        const o = (this.between[i] ??= { ...s });
        Object.assign(o, s);
        o.x += (n.x - s.x) * k;
        o.y += (n.y - s.y) * k;
        this.solids[i] = o;
      }
    });
    Object.assign(this.drawn, NOTHING, a);
    this.drawn.solids = this.solids;
    return this.drawn;
  }
  private readonly between: Solid[] = [];

  /** Un pas de mon bonhomme, avec ce que ses mains font : ramasser et lancer n'attendent pas le serveur. */
  private play(f: Fighter, frame: InputFrame): void {
    const tick = this.nextTick++;
    // La mise en place, comme sur le serveur (voir SETTLE) ; le geste, lui, reste noté.
    const buttons = tick < SETTLE ? 0 : frame.buttons;
    const hook = f.act !== Act.Stun && f.act !== Act.Dead ? this.objects.hooked(tick) : null;
    if (hook) reel(f, hook.x, hook.y);
    frame.side ??= aimAt(f, buttons, this.foes());
    if (frame.side) f.face = frame.side;
    const found = wantsItem(f, buttons) ? this.objects.take(f, tick, frame.seq, reaches) : 0;
    const out = stepFighter(f, found ? buttons & ~Btn.Attack : buttons, this.env(tick));
    if (found) {
      f.prevButtons = buttons;
      grab(f, found);
    }
    // Au rejeu, mon coup peut ne plus avoir lieu : on m'a touché avant. Son arrêt ne compte alors plus.
    const swinging = f.act === Act.Attack;
    if (frame.stop === undefined) this.touch(f, frame);
    else if (swinging) f.hitMask |= frame.mask ?? 0;
    if (frame.stop && swinging) f.stop = frame.stop;
    if (out.shot) this.objects.launch(ball(f), tick, frame.seq);
    if (out.fired >= 0) this.objects.launch(loose(f, out.fired), tick, frame.seq);
    if (!out.used) return;
    if (f.item) this.objects.launch(THROWN[f.item] ? toss(f) : hurl(f), tick, frame.seq);
    else {
      const kind = this.objects.take(f, tick, frame.seq, reaches);
      if (kind) grab(f, kind);
    }
  }

  onSnapshot(data: Uint8Array, now: number): boolean {
    const s = decodeSnapshot(data, (id) => this.snaps.get(id)?.fighters);
    if (s === "nobase") {
      this.needFull = true;
      return false;
    }
    if (!s || s.round !== (this.round & 0xff)) return false;
    if (this.lastSnapId !== NO_BASE && !seqNewer(s.id, this.lastSnapId)) return false;
    this.needFull = false;
    this.lastSnapId = s.id;
    this.decor = { tick: s.tick, hazard: s.hazard, wheel: s.wheel, cracks: s.cracks ?? [] };
    this.snaps.set(s.id, s);
    this.snaps.delete((s.id - SNAP_HISTORY) & 0xffff);
    this.buffer.push(s);
    while (this.buffer.length > 40) this.buffer.shift();
    for (const e of s.events) {
      if (e.e === "hit" && e.a === this.slot && e.v !== e.a && this.granted.length < 8) this.granted.push({ v: e.v, kb: e.kb });
      const who = e.e === "hit" || e.e === "ko" || e.e === "disarm" ? e.v : e.e === "respawn" || e.e === "slip" || e.e === "bounce" ? e.p : e.e === "end" ? -1 : this.slot;
      if (who === this.slot && this.local) this.events.push(e);
      else this.later.push({ tick: s.tick, e });
    }
    if (this.later.length > MAX_EVENTS) this.later.splice(0, this.later.length - MAX_EVENTS);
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
    this.objects.receive(s.items, s.tick, (seq) => !seqNewer(seq, s.ackSeq));
    const q = s.fighters[this.slot];
    if (!q) return true;
    const before = this.local ? { x: this.local.x, y: this.local.y, act: this.local.act } : null;
    // Page rouverte en pleine manche : le serveur a déjà joué des gestes de ce joueur, on numérote à leur suite.
    if (!this.local && seqNewer(s.ackSeq, this.seq)) this.seq = s.ackSeq;
    const f = applyQF(this.local ? { ...this.local } : blankFighter(this.slot), q);
    this.pending = this.pending.filter((p) => seqNewer(p.seq, s.ackSeq));
    // Chaque input en attente sera joué par le serveur au tick suivant celui d'avant.
    this.nextTick = s.tick - s.late;
    this.objects.rewind();
    for (const p of this.pending) {
      this.prior.x = f.x;
      this.prior.y = f.y;
      this.play(f, p);
    }
    this.objects.settle();
    this.lead += (this.pending.length - this.lead) * (this.local ? 0.08 : 1);
    if (before) {
      const dx = before.x - f.x;
      const dy = before.y - f.y;
      const err = Math.hypot(dx, dy);
      this.corrections.push(err);
      if (this.corrections.length > 200) this.corrections.shift();
      // Gros écart (coup reçu, réapparition) : on accepte tout de suite ; petit : on lisse.
      // Projeté : à l'image, je pars de là où j'étais, et je rattrape en quelques images ce que le réseau m'a caché.
      const swapped = s.events.some((e) => e.e === "swap" && (e.a === this.slot || e.v === this.slot));
      if (err < 80 || (err < 760 && !swapped && f.act !== Act.Dead && before.act !== Act.Dead)) {
        this.smooth.x += dx;
        this.smooth.y += dy;
      } else this.smooth = { x: 0, y: 0 };
    }
    // On m'a touché avant : mon coup n'a sans doute jamais eu lieu, l'autre reprend sa route.
    if (q[5] === Act.Stun && this.local?.act !== Act.Stun) for (const h of this.struck.values()) h.until = Math.min(h.until, this.nextTick);
    this.local = f;
    return true;
  }

  /** Un tick d'input local : prédiction immédiate + paquet à envoyer. `due` : l'instant exact de ce tick. */
  tickInput(buttons: number, now: number, due = now): Uint8Array {
    this.seq = (this.seq + 1) & 0xffff;
    const frame = { seq: this.seq, buttons };
    this.pending.push(frame);
    if (this.pending.length > 120) this.pending.shift();
    this.steppedAt = due;
    this.seenAt = Math.max(0, Math.round(this.renderTick(now)));
    if (this.local) {
      this.prior.x = this.local.x;
      this.prior.y = this.local.y;
      this.play(this.local, frame);
    }
    const pkt = encodeInputPacket({
      round: this.round,
      ackSnap: this.needFull || this.unheard ? NO_BASE : this.lastSnapId,
      viewTick: this.seenAt,
      inputs: this.pending.slice(-4),
    });
    this.unheard = false;
    return pkt;
  }

  /** Lissage de la correction (à appeler à chaque image). */
  decay(dtMs: number): void {
    const k = Math.pow(0.82, dtMs / TICK_MS);
    this.smooth.x *= k;
    this.smooth.y *= k;
    const g = Math.pow(0.905, dtMs / TICK_MS);
    const h = Math.pow(0.915, dtMs / TICK_MS);
    for (const [slot, c] of this.catchUp) {
      c.x *= h;
      c.y *= h;
      if (Math.abs(c.x) + Math.abs(c.y) < 0.2) this.catchUp.delete(slot);
    }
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
    const goal = this.stageTick(now);
    while (this.later.length && this.later[0]!.tick <= rt + 1) this.events.push(this.later.shift()!.e);
    const list = this.shown.fighters;
    list.length = latest.fighters.length;
    for (let slot = 0; slot < list.length; slot++) {
      const s = (this.stage[slot] ??= { out: { ...blankFighter(slot), local: false }, from: blankFighter(slot), to: blankFighter(slot) });
      const f = (list[slot] = s.out);
      if (slot === this.slot && this.local) {
        Object.assign(f, this.local);
        this.glideOn(f, now);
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
      // Un objet ramassé ou lancé change de main tout de suite : sinon il serait un instant nulle part, ou deux fois à l'image.
      const [item, uses] = [latest.fighters[slot]![11]!, latest.fighters[slot]![12]!];
      if (item !== f.item && (f.item ? !item && this.objects.threw(slot) : true)) (f.item = item), (f.uses = uses);
      if (!jump) {
        f.x = fa.x + (fb.x - fa.x) * t;
        f.y = fa.y + (fb.y - fa.y) * t;
      }
      if (f.ground && shifts) this.board(f, rt, goal);
      this.soften(f, now, jump);
      this.hold(f, goal);
    }
    const out = this.shown;
    out.tick = rt;
    out.items = this.objects.show(now / TICK_MS, goal, latest.tick, list);
    out.ticksLeft = latest.ticksLeft;
    out.winner = latest.winner;
    out.hazard = latest.hazard;
    return out;
  }

  /**
   * Mon coup a porté à l'écran, le serveur ne l'a pas encore dit : l'autre se plie sur place au lieu de
   * continuer sa route comme si de rien n'était.
   */
  private hold(f: Fighter, goal: number): void {
    const h = this.struck.get(f.slot);
    const c = this.catchUp.get(f.slot);
    if (!h) {
      if (c) {
        f.x += c.x;
        f.y += c.y;
      }
      return;
    }
    const t = goal - h.from;
    const k = 1 - Math.exp(-Math.max(0, t) / 5);
    const x = h.x + h.dir * h.push * k;
    const y = h.y - h.up * h.push * 0.7 * k;
    if (f.act !== Act.Stun && f.act !== Act.Dead && goal < h.until) {
      f.x = x;
      f.y = y;
      f.act = Act.Stun;
      f.actT = 60;
      f.stop = 3;
      f.vx = h.dir * 500;
      f.vy = h.up ? -500 : -120;
      return;
    }
    this.struck.delete(f.slot);
    if (f.act === Act.Dead || Math.abs(x - f.x) + Math.abs(y - f.y) > 420) return;
    this.catchUp.set(f.slot, { x: x - f.x, y: y - f.y });
    f.x = x;
    f.y = y;
  }

  /** L'image tombe entre deux ticks : on avance d'autant, collisions comprises, avec les touches tenues. */
  private glideOn(f: Fighter, now: number): void {
    const me = this.local!;
    const k = Math.max(-1, Math.min(1, (now - this.steppedAt) / TICK_MS));
    let [x, y] = [this.prior.x, this.prior.y];
    if (k > 0) {
      if (k < 0.02) return;
      Object.assign(this.coming, me);
      stepFighter(this.coming, me.prevButtons, this.env(this.nextTick));
      x = this.coming.x;
      y = this.coming.y;
    }
    // Un bond d'un tick à l'autre est une porte ou une réapparition, pas un déplacement.
    if (Math.abs(x - me.x) > 60 || Math.abs(y - me.y) > 60) return;
    f.x += (x - me.x) * Math.abs(k);
    f.y += (y - me.y) * Math.abs(k);
  }

  /** Il est debout sur une plateforme mobile : on l'emmène là où elle est dessinée. */
  private board(f: Fighter, rt: number, goal: number): void {
    const a = this.env(Math.floor(rt)).solids;
    const b = this.env(Math.floor(rt) + 1).solids;
    const c = this.env(Math.floor(goal)).solids;
    const d = this.env(Math.floor(goal) + 1).solids;
    const [p, q] = [rt - Math.floor(rt), goal - Math.floor(goal)];
    for (let k = 0; k < a.length; k++) {
      const s = a[k]!;
      if (!(s.dx || s.dy) || !b[k] || !c[k] || !d[k]) continue;
      const x = s.x + (b[k]!.x - s.x) * p;
      const y = s.y + (b[k]!.y - s.y) * p;
      if (Math.abs(f.y - y) > 6 || f.x < x - 20 || f.x > x + s.w + 20) continue;
      f.x += c[k]!.x + (d[k]!.x - c[k]!.x) * q - x;
      f.y += c[k]!.y + (d[k]!.y - c[k]!.y) * q - y;
      return;
    }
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
