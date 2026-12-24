import { Btn } from "../../binary.js";
import { NetClient, NetHost, type NetEvent, type NetRules } from "../../net/index.js";
import type { Row, Rows } from "../../net/rows.js";
import { readPacket, readSnapshot, writePacket, writeSnapshot } from "../../net/wire.js";
import { arenaOf, clocked, moving, type ArenaDef, type Solid } from "./arenas.js";
import { Drawing, type DrawingState } from "./drawing.js";
import { envAt, wheelAt, type Env, type Hazard } from "./hazards.js";
import { THROWN } from "./items.js";
import { Objects, subOf, type ShownItem, type SnapItem } from "./objects.js";
import {
  Act, TICK_RATE, aimAt, attackDef, attackRect, ball, createWorld, force, grab, hurl, hurtRect, loose, overlap, reaches, reel, stepFighter, stepWorld, stopFor, toss, wantsItem,
  type BrEvent, type BrSettings, type Fighter, type World,
} from "./sim.js";

/*
 * TheStick sur le module réseau commun (packages/shared/src/net). Ici, seulement ce qui est propre au jeu : ses touches, sa
 * table, les manches, et ce que l'écran montre de mes coups avant que le serveur ait parlé.
 *  - `touches` : le contact, vu tout de suite. Petit effet.
 *  - `granted` : le même coup, accordé par le serveur. Grand effet. Refusé, il n'arrive jamais : l'écran n'a pas menti.
 */

export const SNAPSHOT_EVERY = 2;
export const TICK_MS = 1000 / TICK_RATE;
/** Au début d'une manche, personne ne bouge pendant ce temps : on lit le terrain, et une touche encore tenue ne jette personne dans le vide (ticks). */
export const SETTLE = 36;
/** Temps du mot de la fin avant la manche suivante (ticks). */
export const INTERVAL = 100;

// --- Table d'entiers ----------------------------------------------------------------------------------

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


const [AT_GAME, AT_CRACKS, AT_FIGHTERS] = [0, 1, 2];

interface Table {
  ticksLeft: number;
  winner: number;
  /** Événement de l'arène annoncé ou en cours, et compteur de la roue à ce tick. */
  hazard: Hazard | null;
  wheel: number;
  /** Dalles fragiles (voir World.cracks). */
  cracks?: readonly number[];
  /** Retard du destinataire à ce tick : sa prochaine commande est celle d'il y a tant. */
  late: number;
  fighters: QF[];
  items: readonly SnapItem[];
}
const toRows = (t: Table): Rows => [
  [t.fighters.length, Math.max(0, t.ticksLeft), t.winner + 1, t.hazard?.kind ?? 0, t.hazard?.from ?? 0, t.hazard?.roll ?? 0, Math.round(t.wheel), t.late],
  t.cracks ?? [],
  ...t.fighters,
  ...t.items.map((i) => [i.id, i.kind, i.sub, i.by, i.x * 4, i.y * 4, i.vx, i.vy, i.a * 200, i.va * 100].map(Math.round)),
];
const itemOf = (r: Row): SnapItem => ({ id: r[0]!, kind: r[1]!, sub: r[2]!, by: r[3]!, x: r[4]! / 4, y: r[5]! / 4, vx: r[6]!, vy: r[7]!, a: r[8]! / 200, va: r[9]! / 100 });
const fightersOf = (rows: Rows): QF[] => rows.slice(AT_FIGHTERS, AT_FIGHTERS + rows[AT_GAME]![0]!) as QF[];
function fromRows(rows: Rows): Table {
  const g = rows[AT_GAME]!;
  return { ticksLeft: g[1]!, winner: g[2]! - 1, hazard: g[3] ? { kind: g[3], from: g[4]!, roll: g[5]! } : null, wheel: g[6]!, late: g[7]!, cracks: rows[AT_CRACKS]!, fighters: fightersOf(rows), items: rows.slice(AT_FIGHTERS + g[0]!).map(itemOf) };
}

// --- Événements ----------------------------------------------------------------------------------------

/** Ce que porte chaque événement. */
export const EVENT_FIELDS: Record<BrEvent["e"], readonly string[]> = {
  hit: ["a", "v", "x", "y", "kb", "fatal"], ko: ["v", "by", "src", "x", "y"], pick: ["p", "kind"], jump: ["p"], respawn: ["p"], end: ["winner"], fire: ["p", "power"],
  boom: ["x", "y"], slip: ["p"], clang: ["x", "y"], swap: ["a", "v"], disarm: ["v", "kind"], bounce: ["p"],
};
const NAMES = Object.keys(EVENT_FIELDS) as BrEvent["e"][];
/** Mon coup accordé : dit à part, dès l'arrivée ; l'événement `hit`, lui, attend l'image. */
const GRANTED = NAMES.length;
const packed = (e: BrEvent, soon: boolean): NetEvent => ({ kind: NAMES.indexOf(e.e), who: 0, data: EVENT_FIELDS[e.e].map((k) => Math.round((e as unknown as Record<string, number>)[k]!)), ...(soon ? { soon } : {}) });
const unpacked = ({ kind, data }: NetEvent): BrEvent => ({ e: NAMES[kind]!, ...Object.fromEntries(EVENT_FIELDS[NAMES[kind]!].map((k, i) => [k, data[i]!])) }) as unknown as BrEvent;
/** Ce qui m'arrive se montre tout de suite ; ce qui arrive aux autres attend que l'image, un peu en retard sur eux, en soit là. */
const mineOf = (e: BrEvent, slot: number): boolean =>
  e.e === "hit" || e.e === "ko" || e.e === "disarm" ? e.v === slot : e.e === "respawn" || e.e === "slip" || e.e === "bounce" ? e.p === slot : e.e !== "end";

// --- Ce que le serveur et le client lisent de la même façon ---------------------------------------------

/** Les touches d'un tick. Le même objet sert à chaque relecture : il garde ce que l'écran a décidé la première fois. */
interface Keys {
  buttons: number;
  /** Serveur : le geste arrive trop tard pour toucher quelqu'un. */
  stale?: boolean;
  /** Arrêt à l'impact que ce tick a déclenché à l'écran, et qui il a touché, pour ne pas le retoucher en rejouant. */
  stop?: number;
  mask?: number;
  /** Le sens pris pour viser l'adversaire au contact (0 : inchangé). */
  side?: -1 | 0 | 1;
}
type Me = Fighter & { z: number };
const codec: NetRules<BrHost, Me, Keys>["input"] = {
  write: (w, i) => void w.u8(i.buttons & 0xff),
  read: (r) => ({ buttons: r.u8() }),
  rest: () => ({ buttons: 0 }),
  harmless: (i) => ({ ...i, stale: true }),
};
const STRIKES = Btn.Attack | Btn.Use;
const shared = {
  every: SNAPSHOT_EVERY,
  /** La course : 430 px/s. */
  pace: 430 / TICK_RATE,
  // Une porte, un échange de places au chapeau.
  leap: 300,
  brawl: true,
  input: codec,
  movers: (rows: Rows) => fightersOf(rows).map((q, id) => ({ id, x: q[0]! / 8, y: q[1]! / 8, z: 0, vx: q[2]! / TICK_RATE, vy: q[3]! / TICK_RATE, vz: 0, warp: q[10]! * 2 + (q[5] === Act.Dead ? 1 : 0) })),
};
const cannot = (): never => {
  throw new Error("réservé à l'autre côté");
};

// --- Côté serveur ----------------------------------------------------------------------------------------

/** Ce que joue un bonhomme à ce tick. */
interface Turn {
  buttons: number[];
  views: number[];
  late: number;
}

/** Un match sans son réseau : de quoi le continuer ailleurs (voir carry.ts). Les instants passés ne voyagent pas, le nouveau réseau n'en jugerait aucun. */
export interface StickSaved {
  world: Omit<World, "settings" | "history">;
  round: number;
  wins: number[];
  over: boolean;
  how: { by: number; src: number };
  since: number;
  dice: number;
  drawing: DrawingState | null;
}

/** État serveur d'un match : monde autoritaire, manches, et le réseau de la manche en cours. */
export class BrHost {
  world: World;
  /** Manche en cours (à partir de 0), manches gagnées par chacun, et fin du match. */
  round = 0;
  wins: number[];
  over = false;
  /** Le dernier KO : par qui (-1 : personne), avec quoi. Le mot de la fin en dépend. */
  how = { by: -1, src: 0 };
  /** Ticks écoulés depuis la fin de la manche. */
  private since = 0;
  private readonly drawing: Drawing | null;
  private dice: number;
  /** Un réseau par manche : rien de la précédente, encore en route, ne peut y entrer. */
  private net: NetHost<BrHost, Me, Keys>;
  private readonly gone = new Set<string>();
  private turns: Turn[] = [];
  private happened: BrEvent[] = [];

  constructor(
    private readonly players: { id: string; name: string; color: number }[],
    private readonly settings: BrSettings,
    seed: number,
    /** Match commencé ailleurs, déjà vérifié. */
    saved?: StickSaved,
  ) {
    this.dice = seed >>> 0 || 1;
    this.wins = players.map(() => 0);
    this.drawing = settings.terrains === undefined ? null : new Drawing((n) => this.random(n), Math.max(2, players.length), settings.terrains);
    if (saved) {
      const { world, drawing, ...rest } = saved;
      Object.assign(this, rest);
      if (drawing) this.drawing?.load(drawing);
      this.world = { ...world, settings: { ...settings, arena: world.arena, lastHazard: world.lastHazard }, history: [] };
    } else this.world = createWorld(players, this.drawing ? { ...settings, arena: this.drawing.take() } : settings, seed);
    this.net = this.open();
  }

  save(): StickSaved {
    const { settings: _, history: __, ...world } = this.world;
    return { world, round: this.round, wins: this.wins, over: this.over, how: this.how, since: this.since, dice: this.dice, drawing: this.drawing?.save() ?? null };
  }

  private random(n: number): number {
    this.dice = (Math.imul(this.dice, 48271) >>> 0) % 2147483647 || 1;
    return this.dice % n;
  }

  private open(): NetHost<BrHost, Me, Keys> {
    const ids = this.players.map((p) => p.id);
    this.turns = ids.map(() => ({ buttons: [], views: [], late: 0 }));
    const net: NetHost<BrHost, Me, Keys> = new NetHost(
      {
        ...shared,
        play: (h, slot, i, { seq, late, view }) => {
          const f = h.world.fighters[slot]!;
          const turn = h.turns[slot]!;
          // Trop vieux, il ne touche plus personne ; mais lâcher un arc bandé tirerait : il le garde.
          const kept = !i.stale ? i.buttons : f.act === Act.Charge ? i.buttons | Btn.Attack : i.buttons & ~STRIKES;
          turn.buttons.push(h.world.tick < SETTLE ? 0 : kept);
          turn.views.push(view);
          turn.late = Math.min(60, late);
          f.lastSeq = seq;
        },
        // Tous d'un coup : deux poings qui partent ensemble portent tous les deux. Rien reçu : il attend.
        advance: (h) => {
          h.happened = stepWorld(h.world, h.turns.map((t) => t.buttons), h.turns.map((t) => t.late), h.turns.map((t) => t.views));
          for (const t of h.turns) (t.buttons = []), (t.views = []);
        },
        rows: (h, slot) => {
          const w = h.world;
          return toRows({
            ticksLeft: w.endTick - w.tick, winner: w.ended?.winner ?? -1, hazard: w.hazard, wheel: w.wheel, cracks: w.cracks, late: slot < 0 ? 0 : Math.round(net.late(ids[slot]!)),
            fighters: w.fighters.map(quantize),
            items: [
              ...w.items.map((i) => ({ id: i.id, kind: i.kind, sub: 0, by: i.owner + 1, x: i.x, y: i.y, vx: i.vx, vy: i.vy, a: i.a % (Math.PI * 2), va: i.va })),
              ...w.projectiles.map((p) => ({ id: p.id, kind: 100 + p.kind, sub: subOf(p), by: p.owner + 1, x: p.x, y: p.y, vx: p.vx, vy: p.vy, a: 0, va: 0 })),
            ],
          });
        },
        events: (h, slot) =>
          h.happened.flatMap((e) => [
            ...(e.e === "hit" && e.a === slot && e.v !== slot ? [{ kind: GRANTED, who: 0, data: [e.v, Math.round(e.kb)], soon: true }] : []),
            packed(e, mineOf(e, slot)),
          ]),
        me: cannot,
        predict: cannot,
      },
      this,
      ids,
      this.world.tick,
    );
    for (const id of this.gone) net.leave(id);
    return net;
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
    const kos = this.world.fighters.map((f) => f.kos);
    this.world = createWorld(this.players, { ...this.settings, arena, lastHazard }, this.random(2 ** 31 - 2) + 1);
    this.world.fighters.forEach((f, k) => (f.kos = kos[k]!));
    this.players.forEach((p, slot) => this.gone.has(p.id) && this.retire(slot));
    this.net = this.open();
    return true;
  }

  /** Match fini, et son dernier mot affiché : le serveur peut s'arrêter de calculer. */
  get done(): boolean {
    return this.over && this.since > INTERVAL;
  }

  /** Reçoit un paquet. false = illisible (le serveur sanctionne). */
  input(playerId: string, data: Uint8Array): boolean {
    // Vide : ce joueur n'avait rien à dire. Manche précédente : encore en route, il ne compte plus.
    if (!data.length || data[0] !== (this.round & 0xff)) return this.players.some((p) => p.id === playerId) && (!data.length || !!readPacket(codec, data.subarray(1)));
    return this.net.input(playerId, data.subarray(1));
  }

  /** Vrai une fois : la manche ou le match vient de changer d'état, la vue est à renvoyer. */
  turned = false;

  /** Avance d'un tick. */
  step(): BrEvent[] {
    this.turned = this.turn();
    this.net.step();
    if (!this.since) for (const e of this.happened) if (e.e === "ko") this.how = { by: e.by === e.v ? -1 : e.by, src: e.src };
    return this.happened;
  }

  /** Un instantané part-il à ce tick ? */
  get hasFreshSnapshot(): boolean {
    return this.net.tick > 0 && this.net.tick % SNAPSHOT_EVERY === 0;
  }

  snapshotFor(playerId: string): Uint8Array | null {
    const bytes = this.net.snapshotFor(playerId);
    return bytes && framed(this.round, bytes);
  }

  forfeit(playerId: string): void {
    const slot = this.players.findIndex((p) => p.id === playerId);
    if (slot < 0) return;
    this.gone.add(playerId);
    this.net.leave(playerId);
    this.retire(slot);
  }

  private retire(slot: number): void {
    Object.assign(this.world.fighters[slot]!, { lives: 0, act: Act.Dead, actT: 0 });
  }
}
/** Chaque message porte sa manche : tout repart de zéro à la suivante. */
const framed = (round: number, bytes: Uint8Array): Uint8Array => {
  const out = new Uint8Array(bytes.length + 1);
  out[0] = round & 0xff;
  out.set(bytes, 1);
  return out;
};

// --- Côté client -----------------------------------------------------------------------------------------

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

const NOTHING = { ice: undefined, hop: undefined, doors: undefined, ropes: undefined };
/** Événements gardés tant que personne ne les montre (onglet caché). */
const MAX_EVENTS = 64;
const EMPTY = new Uint8Array(0);

/** Client réseau d'une manche. Pur (aucun DOM) : testable sous Node. */
export class BrClient {
  private readonly arena: ArenaDef;
  private readonly net: NetClient<BrHost, Me, Keys>;
  private readonly objects: Objects;
  /** Dernier état connu du décor (événement, roue) ; tout tick voisin s'en déduit. */
  private decor: { tick: number; hazard: Hazard | null; wheel: number; cracks: readonly number[] } = { tick: 0, hazard: null, wheel: 0, cracks: [] };
  /** Tick où le serveur jouera mon prochain pas. */
  private nextTick = 0;
  /** Mon bonhomme un pas avant et un pas après : l'image tombe entre deux ticks, rarement dessus. */
  private readonly prior = { x: 0, y: 0 };
  private readonly coming = blankFighter(0);
  /** Instant de mon dernier pas joué. */
  private steppedAt = 0;
  /** Instant du tick en cours. Arrêté faute de réponse, il n'est pas joué : l'image reste au bout du dernier pas, sans trembler ni reculer. */
  private due = 0;
  /** Les réponses arrivent-elles ? Sinon, l'écran ne montre plus le contact de mes coups. */
  private sure = true;
  /** Événements à montrer maintenant ; le rendu les consomme. */
  events: BrEvent[] = [];
  /** Coups que je viens de voir porter : l'écran les montre sans attendre le serveur, qui juge avec ce que je voyais. */
  readonly touches: { v: number; x: number; y: number; kb: number }[] = [];
  /** Mes coups que le serveur vient d'accorder, dès que la nouvelle arrive : l'image, elle, montre les autres plus tard. */
  readonly granted: { v: number; kb: number }[] = [];
  /** Coéquipiers, que mes coups traversent. */
  friends: (slot: number) => boolean = () => false;
  /** Adversaires que je viens de toucher : ils encaissent sur place jusqu'à ce que l'image montre leur envol. */
  private readonly struck = new Map<number, { x: number; y: number; dir: number; up: number; from: number; until: number; push: number }>();
  /** Écart restant après cet arrêt. */
  private readonly catchUp = new Map<number, { x: number; y: number }>();

  constructor(
    readonly slot: number,
    arenaId: string,
    readonly round = 0,
    /** Partie portée par un ami : le contrôle de ce qu'il envoie (voir carry.ts). */
    sane?: NetRules<BrHost, Me, Keys>["sane"],
  ) {
    this.arena = arenaOf({ arena: arenaId });
    this.objects = new Objects(slot, (tick) => this.env(tick));
    this.net = new NetClient<BrHost, Me, Keys>(
      {
        ...shared,
        ...(sane ? { sane } : {}),
        // Au client, un geste sans coup garde l'arc bandé : le lâcher tirerait.
        input: { ...codec, harmless: (i) => ({ buttons: this.local?.act === Act.Charge ? i.buttons : i.buttons & ~STRIKES }) },
        play: cannot,
        advance: cannot,
        rows: cannot,
        me: (rows) => {
          const f = applyQF({ ...(this.net.predicted ?? { ...blankFighter(slot), z: 0 }) }, fightersOf(rows)[slot]!) as Me;
          // Rien à rejouer, quand le trajet est très court : le pas d'avant reste le bon, recalé d'autant que moi.
          const old = this.net.predicted;
          const near = old && Math.hypot(f.x - old.x, f.y - old.y) < 60;
          this.prior.x = near ? this.prior.x + f.x - old.x : f.x;
          this.prior.y = near ? this.prior.y + f.y - old.y : f.y;
          return f;
        },
        replay: (rows, tick) => {
          this.nextTick = tick - rows[AT_GAME]![7]!;
          // On m'a touché avant : mon coup n'a sans doute jamais eu lieu, l'autre reprend sa route.
          if (fightersOf(rows)[slot]![5] === Act.Stun && this.local?.act !== Act.Stun) for (const h of this.struck.values()) h.until = Math.min(h.until, this.nextTick);
          this.objects.rewind();
        },
        replayed: () => this.objects.settle(),
        predict: (f, i, _rows, { seq, view, live }) => {
          if (live) this.steppedAt = this.due;
          this.play(f, i, seq, view);
        },
      },
      // Une place hors du match : quelqu'un qui regarde.
      slot < 90 ? slot : -1,
    );
  }

  get local(): Fighter | null {
    return this.net.predicted;
  }
  /** Corrections de prédiction observées (px), pour les tests et le débogage. */
  get corrections(): readonly number[] {
    return this.net.corrections;
  }
  get pendingCount(): number {
    return this.net.waitingCount;
  }
  /** Tick du dernier instantané reçu. */
  get heard(): number {
    return this.net.lastTick;
  }

  /** Numéro de ma dernière commande. */
  get lastSeq(): number {
    return this.net.lastSeq;
  }

  /** La partie reprend après une pause. */
  resume(now: number): void {
    this.net.resume(now);
  }

  /** Tick serveur estimé « maintenant ». */
  serverTick(now: number): number {
    return this.net.serverTick(now);
  }
  /** Retard d'affichage des autres (ticks). */
  interpTicks(): number {
    return Math.ceil(this.net.behind);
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
    return this.local ? this.serverTick(now) + this.net.trip : this.serverTick(now) - this.net.behind;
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

  private readonly sights: Fighter[] = [];
  private readonly ahead = blankFighter(0);

  /**
   * Les adversaires au tick que montre mon écran, sans les retouches du dessin (glissade, arrêt sur
   * l'impact) : c'est exactement ce que le serveur ira relire pour juger mon coup.
   */
  private foes(view: number): Fighter[] {
    const { from, to, between: t } = this.net.around(view);
    const next = fightersOf(to);
    return fightersOf(from).map((q, slot) => {
      const f = applyQF((this.sights[slot] ??= blankFighter(slot)), q);
      const g = applyQF(this.ahead, next[slot] ?? q);
      if (Math.hypot(g.x - f.x, g.y - f.y) < 300) (f.x += (g.x - f.x) * t), (f.y += (g.y - f.y) * t);
      if (t >= 0.5) (f.act = g.act), (f.ground = g.ground), (f.inv = g.inv), (f.dmg = g.dmg);
      return f;
    }).filter((o) => o.slot !== this.slot && o.act !== Act.Dead && o.lives > 0 && !this.friends(o.slot));
  }

  /** Mon coup touche-t-il quelqu'un à l'écran ? Alors je m'arrête sur l'impact, comme le fera le serveur. */
  private touch(f: Fighter, keys: Keys, view: number): void {
    keys.stop = 0;
    const box = attackRect(f);
    if (!box) return;
    const def = attackDef(f);
    for (const o of this.foes(view)) {
      if (o.inv > 0 || f.hitMask & (1 << o.slot) || !overlap(box, hurtRect(o))) continue;
      f.hitMask |= 1 << o.slot;
      keys.mask = f.hitMask;
      const kb = force(o, def);
      keys.stop = Math.max(keys.stop, stopFor(kb));
      if (!this.sure) continue;
      const wait = this.net.trip + this.interpTicks() + 9;
      // À l'image, il se plie là où il est dessiné.
      const at = this.shown.fighters[o.slot] ?? o;
      this.struck.set(o.slot, { x: at.x, y: at.y, dir: f.actDir === 1 ? 0 : f.face, up: f.actDir, from: this.nextTick, until: this.nextTick + wait, push: Math.min(26, 6 + kb / 45) });
      if (this.touches.length < 8) this.touches.push({ v: o.slot, x: f.actDir === 1 ? o.x : (o.x + box.x + box.w / 2) / 2, y: box.y + box.h / 2, kb });
    }
  }

  /** Un pas de mon bonhomme, avec ce que ses mains font : ramasser et lancer n'attendent pas le serveur. */
  private play(f: Fighter, keys: Keys, seq: number, view: number): void {
    this.prior.x = f.x;
    this.prior.y = f.y;
    const tick = this.nextTick++;
    // La mise en place, comme sur le serveur (voir SETTLE) ; le geste, lui, reste noté.
    const buttons = tick < SETTLE ? 0 : keys.buttons;
    const hook = f.act !== Act.Stun && f.act !== Act.Dead ? this.objects.hooked(tick) : null;
    if (hook) reel(f, hook.x, hook.y);
    keys.side ??= aimAt(f, buttons, this.foes(view));
    if (keys.side) f.face = keys.side;
    const found = wantsItem(f, buttons) ? this.objects.take(f, tick, seq, reaches) : 0;
    const out = stepFighter(f, found ? buttons & ~Btn.Attack : buttons, this.env(tick));
    if (found) {
      f.prevButtons = buttons;
      grab(f, found);
    }
    // Au rejeu, mon coup peut ne plus avoir lieu : on m'a touché avant. Son arrêt ne compte alors plus.
    const swinging = f.act === Act.Attack;
    if (keys.stop === undefined) this.touch(f, keys, view);
    else if (swinging) f.hitMask |= keys.mask ?? 0;
    if (keys.stop && swinging) f.stop = keys.stop;
    if (out.shot) this.objects.launch(ball(f), tick, seq);
    if (out.fired >= 0) this.objects.launch(loose(f, out.fired), tick, seq);
    if (!out.used) return;
    if (f.item) this.objects.launch(THROWN[f.item] ? toss(f) : hurl(f), tick, seq);
    else {
      const kind = this.objects.take(f, tick, seq, reaches);
      if (kind) grab(f, kind);
    }
  }

  onSnapshot(data: Uint8Array | null, now: number): boolean {
    if (!data?.length || data[0] !== (this.round & 0xff) || !this.net.receive(data.subarray(1), now)) return false;
    const t = fromRows(this.net.rows!);
    const tick = this.net.lastTick;
    this.decor = { tick, hazard: t.hazard, wheel: t.wheel, cracks: t.cracks! };
    this.objects.receive(t.items, tick, (seq) => seq <= this.net.lastDone);
    return true;
  }

  /** Me replace tout de suite d'après le dernier instantané, sans attendre l'image : pour les mesures. */
  settle(now: number): void {
    this.net.settle(now);
  }

  /** Un tick de mes touches : effet immédiat ici, et paquet à envoyer ; vide : rien à dire. `due` : l'instant exact de ce tick. */
  tickInput(buttons: number, now: number, due = now): Uint8Array {
    this.due = due;
    const bytes = this.net.tick({ buttons }, now, due);
    return bytes ? framed(this.round, bytes) : EMPTY;
  }

  /** Fondu de l'arrêt sur l'impact (à appeler à chaque image). */
  decay(dtMs: number): void {
    const h = Math.pow(0.915, dtMs / TICK_MS);
    for (const [slot, c] of this.catchUp) {
      c.x *= h;
      c.y *= h;
      if (Math.abs(c.x) + Math.abs(c.y) < 0.2) this.catchUp.delete(slot);
    }
  }

  /** Bonshommes affichés, et l'autre instant d'interpolation : créés une fois, réécrits à chaque image. */
  private readonly stage: RenderFighter[] = [];
  private readonly shown: RenderState = { tick: 0, fighters: [], items: [], ticksLeft: 0, winner: -1, hazard: null };

  /**
   * État à afficher : soi prédit, les autres un peu dans le passé. L'objet rendu est le même à chaque
   * appel ; qui veut comparer deux images en copie ce dont il a besoin.
   */
  render(now: number): RenderState | null {
    const image = this.net.image(now, 0);
    if (!image) return null;
    this.sure = image.sure;
    for (const e of image.events) {
      if (e.kind !== GRANTED) this.events.push(unpacked(e));
      else if (this.granted.length < 8) this.granted.push({ v: e.data[0]!, kb: e.data[1]! });
    }
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    const latest = fromRows(image.rows);
    const near = fightersOf(image.between < 0.5 ? image.from : image.to);
    // Les autres sont vus dans le passé, mais les plateformes mobiles au présent : on les y repose.
    const shifts = moving(this.arena);
    const goal = this.stageTick(now);
    const dt = Math.max(0, Math.min(6, (now - this.drawnAt) / TICK_MS));
    this.drawnAt = Math.max(this.drawnAt, now);
    const list = this.shown.fighters;
    list.length = latest.fighters.length;
    for (let slot = 0; slot < list.length; slot++) {
      const f = (list[slot] = this.stage[slot] ??= { ...blankFighter(slot), local: false });
      if (slot === this.slot && image.me) {
        Object.assign(f, image.me, { local: true });
        this.glideOn(f, now);
        continue;
      }
      const last = latest.fighters[slot]!;
      applyQF(f, near[slot] ?? last);
      const at = image.movers.find((m) => m.id === slot);
      if (at) (f.x = at.x), (f.y = at.y);
      f.local = false;
      // Un objet ramassé ou lancé change de main tout de suite : sinon il serait un instant nulle part, ou deux fois à l'image.
      const [item, uses] = [last[11]!, last[12]!];
      if (item !== f.item && (f.item ? !item && this.objects.threw(slot) : true)) (f.item = item), (f.uses = uses);
      if (shifts) this.lift(f, f.ground ? this.board(f, image.tick, goal) : null, dt);
      this.hold(f, goal);
    }
    return Object.assign(this.shown, { tick: image.tick, items: this.objects.show(now / TICK_MS, goal, this.net.lastTick, list), ticksLeft: latest.ticksLeft, winner: latest.winner, hazard: latest.hazard });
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

  /** Déport de chacun vers la plateforme qui le porte. */
  private readonly lifts = new Map<number, { x: number; y: number; from: Pick<Fighter, "x" | "y"> }>();
  private drawnAt = 0;
  /** Il y monte ou en descend : le déport vient et s'en va en fondu, sinon il sauterait de tout ce qu'elle a bougé depuis. */
  private lift(f: Fighter, to: { x: number; y: number } | null, dt: number): void {
    const o = this.lifts.get(f.slot);
    const far = !o || f.act === Act.Dead || Math.hypot(f.x - o.from.x, f.y - o.from.y) > 300;
    const k = far ? 0 : Math.pow(0.85, dt);
    const [x, y] = [to?.x ?? 0, to?.y ?? 0];
    const now = { x: x + ((o?.x ?? 0) - x) * k, y: y + ((o?.y ?? 0) - y) * k, from: { x: f.x, y: f.y } };
    this.lifts.set(f.slot, now);
    f.x += now.x;
    f.y += now.y;
  }
  /** Il est debout sur une plateforme mobile : de combien l'emmener, là où elle est dessinée. */
  private board(f: Fighter, rt: number, goal: number): { x: number; y: number } | null {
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
      return { x: c[k]!.x + (d[k]!.x - c[k]!.x) * q - x, y: c[k]!.y + (d[k]!.y - c[k]!.y) * q - y };
    }
    return null;
  }
}

// --- Messages à la main, pour les essais -------------------------------------------------------------------

const NONE = 0xffff;
export interface InputPacket {
  /** Manche jouée : un paquet de la précédente, encore en route, ne compte plus. */
  round?: number;
  /** Dernier instantané reçu ; 0xffff : aucun. */
  ackSnap: number;
  /** Ce que montrait l'écran à la dernière commande ; les précédentes, un tick plus tôt chacune. */
  viewTick: number;
  inputs: { seq: number; buttons: number }[];
}
export function encodeInputPacket(p: InputPacket): Uint8Array {
  const last = p.inputs.at(-1)!.seq;
  return framed(p.round ?? 0, writePacket(codec, { page: 0, ack: p.ackSnap === NONE ? 0 : p.ackSnap, commands: p.inputs.map((i) => ({ seq: i.seq, view: Math.max(0, p.viewTick - (last - i.seq)), input: i })) }));
}
export function decodeInputPacket(data: Uint8Array): InputPacket | null {
  const p = data.length ? readPacket(codec, data.subarray(1)) : null;
  return p?.commands.length ? { round: data[0]!, ackSnap: p.ack || NONE, viewTick: p.commands.at(-1)!.view, inputs: p.commands.map((c) => ({ seq: c.seq, buttons: c.input.buttons })) } : null;
}
export interface Snapshot extends Table {
  round?: number;
  id: number;
  baseId: number;
  tick: number;
  ackSeq: number;
  events: BrEvent[];
}
/** Un état complet, ou seulement ce qui change depuis `base`. */
export function encodeSnapshot(s: Snapshot, base: readonly QF[] | null): Uint8Array {
  const events = s.events.map((e) => ({ tick: s.id, event: packed(e, false) }));
  return framed(s.round ?? 0, writeSnapshot({ tick: s.id, done: s.ackSeq, quiet: 0, rows: toRows(s), events }, base ? { tick: s.baseId, rows: toRows({ ...s, fighters: [...base], items: [] }) } : null));
}
/** « nobase » : établi sur un état que je n'ai pas. */
export function decodeSnapshot(data: Uint8Array, baseOf: (id: number) => readonly QF[] | undefined): Snapshot | "nobase" | null {
  let missing = false;
  const s = readSnapshot(data.subarray(1), (id) => {
    const fighters = baseOf(id);
    missing = !fighters;
    return fighters && toRows({ ticksLeft: 0, winner: -1, hazard: null, wheel: 0, late: 0, fighters: [...fighters], items: [] });
  });
  return s ? { ...fromRows(s.rows), round: data[0]!, id: s.tick, baseId: NONE, tick: s.tick, ackSeq: s.done, events: s.events.map((e) => unpacked(e.event)) } : missing ? "nobase" : null;
}
