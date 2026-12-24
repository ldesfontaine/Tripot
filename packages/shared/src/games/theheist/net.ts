import { NetClient, NetHost, type NetEvent, type NetRules } from "../../net/index.js";
import { TICK_MS } from "../../net/limits.js";
import type { Row, Rows } from "../../net/rows.js";
import { readPacket, readSnapshot, writePacket } from "../../net/wire.js";
import { KEYS_MAX, Key, St, Team, aimedThing, disguiseFrom, nearJob, newBody, stepBody, type Body, type BodyEvent, type Env, type Input } from "./body.js";
import { CLASSES } from "./classes.js";
import { readExits } from "./exits.js";
import { MAP_IDS, loadMap, type MapDef } from "./maps.js";
import { Rng } from "./rng.js";
import { ladderAt, type Space, type Thing } from "./space.js";
import { EARLY, Painter, type Scene } from "./scene.js";
import { MAX_ACTORS, MAX_PRIZES, Phase, facedClose, createWorld, leave, movingOf, playInput, stepWorld, tasksOf, type GameEvent, type HeistSettings, type World } from "./sim.js";
import { loadWorld, saveWorld, type WorldSaved } from "./save.js";
import { ANG, AT_ACTORS, AT_GATES, AT_MORE, AT_PRIZES, AT_SELF, AT_THINGS, EVENT_NAMES, Flag, LOW, Look, PER, PRIZE_W, SLOTS, Viewer, lookOf, norm, readSelf, rowsFor, told, type ViewerSaved } from "./table.js";

/*
 * TheHeist sur le module réseau commun (packages/shared/src/net). Ici, seulement ce qui est propre au jeu : ses
 * gestes, ce que chacun voit (table.ts), son image (scene.ts).
 */

export { TICK_MS, newBody };
export { AT_ACTORS, AT_PRIZES, AT_THINGS, AT_TORCHES, EVENT_NAMES, ROWS, SLOTS, Viewer, heardAt } from "./table.js";
export type { ActorPose, GlowPose, Mine, PrizePose, Scene, ThingPose } from "./scene.js";
import type { Mine } from "./scene.js";

export const SNAP_EVERY = 3;

/** Événements montrés dès leur arrivée. */
const NOW = new Set<GameEvent["e"]>(["hit", "down", "shot", "smash", "noise", "stolen", "taken", "dropped", "home", "out", "switch", "cut", "event", "train", "pick", "back", "fade", "own"]);
/** Mes propres gestes : déjà montrés par la prédiction. */
const MINE = new Set<GameEvent["e"]>(["jump", "land", "slide", "swap", "reveal", "nope", "fire", "empty", "reload", "work", "charge", "torch", "swing"]);

/** Plus de nouvelles de lui : les règles du jeu l'arrêtent elles-mêmes, voir `advance`. */
const REST: Input = { b: 0, dir: 0, yaw: 0, pitch: 0 };

const codec: NetRules<World, Body, Input>["input"] = {
  write: (w, i) => void w.u16(i.b).u8(i.dir).u16(i.yaw).u16(i.pitch),
  read(r) {
    const i = { b: r.u16(), dir: r.u8(), yaw: r.u16(), pitch: r.u16() };
    if (i.b > KEYS_MAX || i.yaw > 4095 || i.pitch > 4095) throw new RangeError("geste impossible");
    return i;
  },
  rest: () => REST,
  // Une arme ou un pouvoir déclenché trop tard ne part pas ; le reste ne surprend personne.
  harmless: (i) => ({ ...i, b: i.b & ~(Key.Main | Key.Alt) }),
  still: (i) => !(i.b & (Key.Move | Key.Jump)),
  carry: (lost, next) => ({ ...next, b: next.b | (lost.b & (Key.One | Key.Two)) }),
};

/** Ce que le client et le serveur lisent de la même façon. */
const shared = {
  every: SNAP_EVERY,
  // 5,4 m/s : entre le tireur et le voleur le plus rapide.
  pace: 0.09,
  shelters: true,
  // On y vise : mieux vaut le perdre un instant que tirer sur un fantôme qui glisse.
  glide: 0.8,
  input: codec,
  movers: (rows: Rows) => {
    const out = [];
    for (let id = 0; id < rows[0]![8]!; id++) {
      const r = rows[AT_ACTORS + id]!;
      if (!(r[0]! & Flag.Seen)) continue;
      // Tomber, revenir en jeu, changer de manche : il a le droit de sauter.
      const warp = rows[0]![2]! * 2 + (r[5] === St.Down ? 1 : 0);
      out.push({ id, x: r[1]! / LOW, y: r[2]! / LOW, z: r[3]! / LOW, vx: r[13]! / 960, vy: r[14]! / 960, vz: 0, warp });
    }
    return out;
  },
  me: (rows: Rows) => readSelf(rows[AT_SELF]!, rows[AT_MORE]!),
};
const cannot = (): never => {
  throw new Error("réservé à l'autre côté");
};

// --- Côté serveur --------------------------------------------------------------------------------------

/** Une partie sans son réseau : de quoi la continuer ailleurs (voir carry.ts et save.ts). */
export interface HeistSaved {
  world: WorldSaved;
  /** Ce que chaque vigile a en tête, par place. */
  minds: [slot: number, ViewerSaved][];
}

export class HeistHost {
  readonly world: World;
  private readonly net: NetHost<World, Body, Input>;
  private readonly slots = new Map<string, number>();
  private readonly viewers = new Map<number, Viewer>();
  /** Ticks sans un seul geste, et ceux que le module fait passer sans lui. */
  private readonly mute: number[];
  private readonly resting = new Set<number>();

  constructor(players: { id: string; name: string; color: number }[], settings: HeistSettings, seed: number, saved?: HeistSaved) {
    this.world = saved ? loadWorld(saved.world, players, settings) : createWorld(players, settings, seed);
    this.mute = players.map(() => 0);
    players.forEach((p, slot) => {
      this.slots.set(p.id, slot);
      this.viewers.set(slot, new Viewer(new Rng(seed * 7 + slot)));
    });
    this.viewers.set(-1, new Viewer(new Rng(1)));
    for (const [slot, mind] of saved?.minds ?? []) this.viewers.get(slot)?.load(mind);
    this.net = new NetHost(
      {
        ...shared,
        play: (w, slot, i, { view }) => {
          if (i === REST) return void this.resting.add(slot);
          this.mute[slot] = 0;
          playInput(w, slot, i, view);
        },
        advance: (w) => {
          // Les règles arrêtent un joueur muet : le module leur dit quand, il rattrapera le reste.
          for (const slot of this.slots.values()) w.actors[slot]!.silent = this.resting.has(slot) ? Math.max(30, this.mute[slot]!) : 0;
          for (const slot of this.slots.values()) this.mute[slot]!++;
          this.resting.clear();
          stepWorld(w);
        },
        rows: (w, slot) => rowsFor(w, slot, this.viewers.get(slot)!),
        events: (w, slot) => w.events.flatMap((e) => packed(told(w, slot, this.viewers.get(slot)!, e), slot)),
        predict: cannot,
      },
      this.world,
      players.map((p) => p.id),
      this.world.tick,
    );
    // Parti avant que la partie n'arrive ici.
    if (saved) for (const p of players) if (this.world.actors[this.slots.get(p.id)!]!.left) this.slots.delete(p.id), this.net.leave(p.id);
  }

  save(): HeistSaved {
    // Un voleur voit tout le décor : sa mémoire se refait toute seule.
    const guards = this.world.actors.filter((a) => a.slot < this.world.humans && a.team === Team.Guard && !a.left);
    return { world: saveWorld(this.world), minds: guards.map((a) => [a.slot, this.viewers.get(a.slot)!.save()]) };
  }

  input(playerId: string, data: Uint8Array): boolean {
    return this.net.input(playerId, data);
  }

  /** Avance d'un tick. Retourne vrai si la vue JSON a changé. */
  step(): boolean {
    const w = this.world;
    for (const slot of this.slots.values()) {
      const a = w.actors[slot]!;
      // Un vigile bute sur ce qu'il voit, pas sur ce qui a bougé dans son dos.
      a.known = a.team === Team.Guard && w.phase !== Phase.Brief ? this.viewers.get(slot)!.known : null;
    }
    this.net.step();
    w.events.length = 0;
    const dirty = w.dirty;
    w.dirty = false;
    this.over = w.phase === Phase.Over && this.fresh;
    return dirty;
  }

  /** Un instantané part à ce tick. */
  get fresh(): boolean {
    return this.net.tick > 0 && this.net.tick % SNAP_EVERY === 0;
  }
  /** Finie, et tout le monde a reçu la dernière image. Un départ entre deux ticks peut finir la partie : elle s'annonce d'abord. */
  over = false;

  snapshotFor(playerId: string): Uint8Array | null {
    return this.net.snapshotFor(playerId);
  }

  /** Il quitte pour de bon. */
  forfeit(playerId: string): void {
    const slot = this.slots.get(playerId);
    if (slot === undefined) return;
    leave(this.world, this.world.actors[slot]!);
    this.slots.delete(playerId);
    this.net.leave(playerId);
    this.world.dirty = true;
  }
}

const packed = (e: GameEvent | null, slot: number): NetEvent[] => {
  if (!e || (e.h === slot && MINE.has(e.e))) return [];
  // Le coup que je reçois se montre tout de suite : attendre l'heure du décor ferait croire qu'on tombe une fois caché.
  const soon = NOW.has(e.e);
  return [{ kind: EVENT_NAMES.indexOf(e.e), who: e.h, data: [e.n, Math.round(e.x * 16), Math.round(e.y * 16), Math.round(e.z * 16)], ...(soon ? { soon } : {}) }];
};
const unpacked = ({ kind, who, data }: NetEvent): GameEvent => ({ e: EVENT_NAMES[kind]!, h: who, n: data[0]!, x: data[1]! / 16, y: data[2]! / 16, z: data[3]! / 16, to: 0 });

// --- Côté client -----------------------------------------------------------------------------------------

const readPrizes = (row: Row): { at: number; st: number; bare: boolean }[] =>
  Array.from({ length: MAX_PRIZES }, (_, i) => ({ at: row[i * PRIZE_W]! - 1, st: row[i * PRIZE_W + 1]!, bare: lookOf(row[i * PRIZE_W + 6]!) === Look.Bare })).filter((p) => p.at >= 0);

/** Client réseau d'une partie : pur, sans DOM, testable sous Node. */
export class HeistClient {
  private readonly net: NetClient<World, Body, Input>;
  private readonly painter: Painter;
  /** Table dont `things`, `gates` et le lieu sont tirés. */
  private known: Rows | null = null;
  private map: { def: MapDef; space: Space } | null = null;
  private round = -1;
  private passages = -1;
  private lastDraw = 0;
  private drawnTick = 0;
  private aim: Input = REST;
  /** Mon orientation un tick plus tôt, pour la lisser entre deux images. */
  private before = 0;
  private arrived: GameEvent[] = [];
  /** Mes gestes prédits, à montrer tout de suite. */
  readonly mine: { e: BodyEvent; n: number }[] = [];
  readonly things: Thing[] = Array.from({ length: SLOTS }, () => ({ k: -1, x: 0, y: 0, z: 0, dir: 0 }));
  /** Passages, tels que je les connais. */
  gates = new Uint8Array(0);
  readonly self: Mine = { hp: 100, safe: 0, back: 0, done: 0, pick: [2, 0], lit: 0 };

  constructor(
    readonly slot: number,
    page?: number,
    /** Partie portée par un ami : le contrôle de ce qu'il envoie (voir carry.ts). */
    sane?: NetRules<World, Body, Input>["sane"],
  ) {
    this.painter = new Painter(slot);
    this.net = new NetClient<World, Body, Input>(
      {
        ...shared,
        ...(sane ? { sane } : {}),
        play: cannot,
        advance: cannot,
        rows: cannot,
        predict: (me, i, rows, { live }) => {
          this.before = me.face;
          if (rows[0]![0] !== Phase.Over) stepBody(me, i, this.env(rows, live ? (e, n) => void this.mine.push({ e, n }) : () => {}));
          if (this.mine.length > 40) this.mine.splice(0, this.mine.length - 40);
        },
      },
      slot,
      page,
    );
  }

  /** Mon corps, en avance sur le serveur. */
  get local(): Body | null {
    return this.net.predicted;
  }
  get space(): Space | null {
    return this.map?.space ?? null;
  }
  get team(): number {
    const r = this.net.rows?.[AT_ACTORS + this.slot];
    return r && r[0]! & Flag.Guard ? Team.Guard : Team.Thief;
  }
  /** Ce que le serveur m'a envoyé de ce joueur, tel quel : pour vérifier qu'il n'en dit pas trop. */
  received(slot: number): readonly number[] {
    return this.net.rows?.[AT_ACTORS + slot] ?? [];
  }
  /** Est-ce moi qui porte la cible ? */
  get bag(): boolean {
    return this.net.rows?.[AT_SELF]![29] === 1;
  }
  get corrections(): readonly number[] {
    return this.net.corrections;
  }
  get lastTick(): number {
    return this.net.lastTick;
  }
  /** Dernier instantané reçu, 0xffff : aucun. */
  get lastId(): number {
    return this.net.lastTick || NONE;
  }
  /** La partie reprend après une pause. */
  resume(now: number): void {
    this.net.resume(now);
  }

  /** Heure du serveur, sans le retard d'affichage : pour les comptes à rebours. */
  serverTick(now: number): number {
    return this.net.serverTick(now);
  }

  onSnapshot(data: Uint8Array, now: number): boolean {
    if (!this.net.receive(data, now)) return false;
    this.learn(this.net.rows!);
    return true;
  }

  /** Tire de la dernière table ce que la prédiction et l'écran lisent sans cesse. */
  private learn(rows: Rows): void {
    this.known = rows;
    const g = rows[0]!;
    if (g[2] !== this.round) {
      this.round = g[2]!;
      this.map = loadMap(MAP_IDS[g[3]! >> 1]!, (g[3]! & 1) === 1);
      this.passages = -1;
      this.painter.clear();
      this.net.turn();
    }
    const row = rows[AT_GATES]!;
    const key = row.reduce((k, v) => k * 7919 + v, g[6]!);
    if (this.passages !== key) {
      this.passages = key;
      const { def, space } = this.map!;
      this.gates = Uint8Array.from(def.gates, (_, i) => (row[Math.floor(i / PER)]! >> ((i % PER) * 2)) & 3);
      space.extra = movingOf(def, g[6]!, this.gates);
    }
    this.things.forEach((t, i) => {
      const r = rows[AT_THINGS + i]!;
      Object.assign(t, { k: r[0]! - 1, x: r[1]! / LOW, y: r[2]! / LOW, z: r[3]! / LOW, dir: r[4]! / ANG });
    });
    const m = rows[AT_MORE]!;
    Object.assign(this.self, { hp: rows[AT_SELF]![30], safe: m[0], back: m[1], done: m[2]! / 100, lit: m[5]! / 100 });
    this.self.pick = [m[3]!, m[4]!];
  }

  private env(rows: Rows, emit: (e: BodyEvent, n: number) => void): Env {
    const g = rows[0]!;
    const { def, space } = this.map!;
    const team = this.team;
    const thief = team === Team.Thief;
    const { exit, fled, shut } = readExits(g[4]!);
    return {
      space,
      things: this.things,
      team,
      bag: this.bag,
      jobs: tasksOf(def, { prizes: readPrizes(rows[AT_PRIZES]!), gates: this.gates, cut: g[9] === 1, cuttable: g[13] === 1, exit, yields: fled && shut === 0 }, thief),
      gates: def.gates,
      ladders: def.ladders,
      gateSt: this.gates,
      frozen: g[0] !== Phase.Play,
      peace: g[0] !== Phase.Play,
      close: (b, aim) => this.close(b, aim, rows),
      emit,
    };
  }

  /** Ai-je un adversaire à portée de bras ? D'après ce que le serveur m'en a dit : le même calcul que chez lui. */
  close(b = this.local, aim = this.aim, rows = this.known): boolean {
    if (!b || !rows || !this.map || !CLASSES[b.cls]!.club) return false;
    for (let i = 0; i < MAX_ACTORS; i++) {
      const r = rows[AT_ACTORS + i]!;
      const guard = (r[0]! & Flag.Guard) !== 0;
      if (!(r[0]! & Flag.Seen) || guard === (this.team === Team.Guard) || r[5] === St.Down) continue;
      if (facedClose(this.map.space, b, aim, { x: r[1]! / LOW, y: r[2]! / LOW, z: r[3]! / LOW })) return true;
    }
    return false;
  }

  /** Un tick de mes touches : effet immédiat ici, et paquet à envoyer ; null : rien à envoyer à ce tick. */
  tickInput(input: Input, now: number): Uint8Array | null {
    this.aim = input;
    // Arrêté faute de réponse, je ne tourne plus : rien à lisser.
    this.before = this.local?.face ?? 0;
    return this.net.tick(input, now);
  }

  /** Ce que feraient mes touches maintenant : la tâche à portée de main, l'objet dont je prendrais l'apparence. */
  target(input: Input): { job: number; loot: boolean; exit: number; thing: Thing | null; aimed: boolean } {
    const b = this.local;
    if (!b || !this.known || b.st === St.Down || b.st === St.Stun) return { job: -1, loot: false, exit: -1, thing: null, aimed: false };
    const env = this.env(this.known, () => {});
    const n = this.team === Team.Thief && b.k < 0 && b.cdAlt === 0 && CLASSES[b.cls]!.id === 2 && !env.bag ? disguiseFrom(b, input, env) : -1;
    const job = b.st === St.Free && (b.ground || ladderAt(env.ladders ?? [], b)) ? nearJob(b, env) : -1;
    return { job, loot: env.jobs[job]?.loot !== undefined, exit: env.jobs[job]?.exit ?? -1, thing: n >= 0 ? this.things[n]! : null, aimed: n >= 0 && aimedThing(b, input, env) === n };
  }

  /** Événements arrivés à l'heure de l'écran, à lire après `scene`. */
  takeEvents(_now?: number): GameEvent[] {
    return this.arrived.splice(0);
  }

  /** L'image à dessiner, valable jusqu'à l'appel suivant. `alpha` : avancement entre mes deux derniers ticks, à l'heure de l'image ; un rien négatif si elle est partie juste avant le dernier. */
  scene(now: number, alpha: number): Scene | null {
    const image = this.net.image(now, alpha - 1);
    if (!image || !this.map) return null;
    const dt = this.lastDraw ? Math.min(100, now - this.lastDraw) : 16;
    this.lastDraw = now;
    const leap = this.net.lastTick - this.drawnTick > 12;
    this.drawnTick = this.net.lastTick;
    for (const e of image.events) this.arrived.push(unpacked(e));
    if (this.arrived.length > 80) this.arrived.splice(0, this.arrived.length - 80);
    const me = image.me && { ...image.me, face: this.before + norm(image.me.face - this.before) * alpha };
    return this.painter.paint({
      tick: image.tick, from: image.from, to: image.to, t: image.between, latest: image.rows, me, coming: this.net.coming(image.tick, EARLY), space: this.map.space, moved: new Map(image.movers.map((m) => [m.id, m])),
      map: this.map.def, gates: this.gates, team: this.team, bag: this.bag, aim: this.aim, dt, leap,
    });
  }
}

// --- Messages à la main, pour les essais -------------------------------------------------------------------

const NONE = 0xffff;
export interface InputPacket {
  page: number;
  /** Dernier instantané reçu ; 0xffff : aucun. */
  ack: number;
  view: number;
  seq: number;
  input: Input;
}
export const encodeInput = (p: InputPacket): Uint8Array => writePacket(codec, { page: p.page, ack: p.ack === NONE ? 0 : p.ack, commands: [{ seq: p.seq, view: Math.max(0, p.view), input: p.input }] });
export function decodeInput(data: Uint8Array): InputPacket | null {
  const p = readPacket(codec, data);
  const c = p?.commands[0];
  return p && c && p.commands.length === 1 ? { page: p.page, ack: p.ack || NONE, ...c } : null;
}
export function decodeSnapshot(data: Uint8Array, baseOf: (id: number) => Rows | undefined): { tick: number; rows: Rows; events: GameEvent[] } | "nobase" | null {
  let missing = false;
  const s = readSnapshot(data, (tick) => baseOf(tick) ?? ((missing = true), undefined));
  return s ? { tick: s.tick, rows: s.rows, events: s.events.map((e) => unpacked(e.event)) } : missing ? "nobase" : null;
}
