import type { GameCtx, GameEngine, GamePlayer } from "../games/types.js";
import { TokenBucket } from "./bucket.js";
import { Frame, MAX_BOARD } from "./frames.js";
import type { Carriable, Copy } from "./types.js";

/*
 * Un jeu de plateau chez celui qui le porte : les coups, le temps qui passe et le tour des absents, comme le serveur le fait (lobby.ts).
 * Un coup n'est annoncé, ni à son auteur ni aux autres, qu'une fois la copie qui le contient chez le remplaçant : ce qu'un joueur a vu ne se perd pas.
 * Chaque coup porte le numéro que lui a donné son auteur ; la copie dit jusqu'où chacun en est : rien ne se joue deux fois.
 */

/** Mêmes durées que dans lobby.ts. */
const ASLEEP_MS = 10_000;
const AUTO_GAP_MS = 800;
const TICK_MS = 250;
/** Au-delà, on n'attend plus le remplaçant : il est trop loin, ou il est parti. */
const HELD_MS = 150;
const BEAT_MS = 200;
/** Une copie au serveur au moins si souvent : c'est aussi un signe de vie. */
const COPY_SERVER = 1000;
const RECENT = 64;
/** Coups d'un joueur : d'affilée, puis par seconde. Plus qu'un humain, moins que ce qui noierait ses voisins. Au-delà, un refus ; bien au-delà, rien. */
const BURST = 20;
const PER_SECOND = 5;
const REFUSALS = 60;
const REFUSALS_PER_SECOND = 20;
/** Une copie ne peut pas prétendre qu'un joueur en est à un numéro bien plus loin que ce qu'on sait : il ne pourrait plus jouer. */
export const AHEAD = 5000;

/** La partie et tout ce que le serveur tient autour d'elle. */
export interface Table {
  game: unknown;
  /** Numéro du dernier état annoncé. */
  seq: number;
  /** Dernier coup traité de chacun. */
  done: Record<string, number>;
  /** Depuis quand la partie attend chaque joueur, et qui s'est endormi. */
  since: Record<string, number>;
  asleep: string[];
  /** Début de la pause en cours ; 0 : pas de pause. */
  pausedAt: number;
}

const DAY = 24 * 3600_000;
const whole = (v: unknown, min: number, max: number): v is number => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max;

/**
 * Relit ce qui entoure la partie dans une copie venue d'un joueur ; la partie elle-même passe par le jeu. null : à jeter. `known` : les numéros qu'on
 * connaît déjà, pour borner les siens.
 */
export function readTable(v: unknown, seats: readonly GamePlayer[], now: number, known: Record<string, number> = {}): Table | null {
  const t = v as Partial<Table> | null;
  if (typeof t !== "object" || t === null || !whole(t.seq, 0, 1e9) || !Array.isArray(t.asleep) || typeof t.done !== "object" || typeof t.since !== "object" || !t.done || !t.since || !("game" in t)) return null;
  const ids = seats.map((p) => p.id);
  const pick = (from: object, ok: (n: unknown) => n is number): Record<string, number> => Object.fromEntries(ids.flatMap((id) => (Object.hasOwn(from, id) && ok((from as Record<string, unknown>)[id]) ? [[id, (from as Record<string, number>)[id]!]] : [])));
  // Une heure à venir ferait attendre pour toujours ; une heure trop vieille ferait jouer les absents tout de suite.
  const past = (n: unknown): n is number => typeof n === "number" && whole(Math.round(n), now - 7 * DAY, now + 5000);
  const done = pick(t.done, (n): n is number => whole(n, 0, 1e9));
  for (const id of ids) if ((done[id] ?? 0) > (known[id] ?? 0) + AHEAD) done[id] = known[id] ?? 0;
  return { game: t.game, seq: t.seq, done, since: pick(t.since, past), asleep: ids.filter((id) => t.asleep!.includes(id)), pausedAt: past(t.pausedAt) ? t.pausedAt! : 0 };
}

/** La salle a pu se mettre en pause, ou en sortir, pendant que la partie voyageait : les échéances suivent. */
export function settleTable(engine: GameEngine, t: Table, paused: boolean, now: number): Table {
  if (paused) return { ...t, pausedAt: t.pausedAt || now };
  if (!t.pausedAt) return t;
  return { ...t, pausedAt: 0, game: engine.shiftTime?.(t.game, Math.max(0, now - t.pausedAt)) ?? t.game, since: Object.fromEntries(Object.keys(t.since).map((id) => [id, now])) };
}

/** Ce que reçoit un joueur. */
export interface BoardNews {
  seq: number;
  state: unknown;
  events: unknown[];
  afk: Record<string, number>;
  /** Dernier coup traité de chacun. */
  done: Record<string, number>;
}
export interface BoardAck {
  id: number;
  ok: boolean;
  msg?: string;
}

export interface BoardOut {
  /** Dans l'ordre. Une vue part comprimée : la même pour tous le plus souvent, elle ne l'est qu'une fois. */
  send(to: string, kind: number, text: string): void;
  /** `at` : le numéro à confirmer quand il l'a ; rend faux s'il n'y a personne à attendre. */
  copy(to: "next" | "server", make: () => Copy, at: number): boolean;
}

export class BoardCarrier {
  private readonly here = new Map<string, number>();
  private readonly buckets = new Map<string, { moves: TokenBucket; refusals: TokenBucket }>();
  /** Le remplaçant : lui seul confirme les copies. */
  private next = "";
  /** Dernier état annoncé : ce que voit qui se relie pendant qu'un coup attend. */
  private told: { game: unknown; seq: number; done: Record<string, number>; afk: Record<string, number> };
  private readonly online = new Set<string>();
  private readonly departed = new Set<string>();
  /** Réponses récentes, pour qui les redemande. */
  private readonly answers = new Map<string, BoardAck>();
  private readonly engine: GameEngine;
  private steps = 0;
  private stopped = false;
  private lastAuto = 0;
  private tickAt = 0;
  private serverAt = 0;
  /** Ce qui attend que le remplaçant ait la copie, dans l'ordre. */
  private readonly held: { at: number; until: number; say: () => void }[] = [];
  /** Quelqu'un est arrivé, parti ou revenu pendant qu'un coup attendait : l'heure des tours automatiques a changé. */
  private stale = false;

  constructor(
    game: Carriable,
    private readonly seats: readonly GamePlayer[],
    private readonly settings: { afkSec?: number; idleSec?: number },
    private t: Table,
    private readonly out: BoardOut,
    private readonly term: number,
    /** L'heure du serveur, telle que cette machine l'estime. */
    private readonly now: () => number,
    private readonly rng: GameCtx["rng"],
  ) {
    this.engine = game.def.engine!;
    this.t = { ...t, game: t.game };
    this.await();
    this.told = this.around();
  }

  /** Qui prendrait la suite. */
  heir(id: string): void {
    if (id === this.next) return;
    this.next = id;
    this.brief();
  }
  /** Il ne garde peut-être que la copie d'il y a longtemps : la dernière, sans attendre le coup suivant. */
  private brief(): void {
    if (this.next) this.out.copy("next", () => this.saved(), this.steps);
  }

  private ctx(): GameCtx {
    return { rng: this.rng, now: this.now() };
  }

  join(id: string): void {
    if (!this.seats.some((p) => p.id === id)) return;
    this.here.set(id, -Infinity);
    this.show(id);
    if (id === this.next) this.brief();
  }
  leave(id: string): void {
    // Les autres voient dans combien de temps la partie jouera pour lui.
    if (this.here.delete(id)) this.showAll();
  }
  /** Qui est connecté, d'après la salle. */
  presence(ids: readonly string[]): void {
    const now = this.now();
    for (const { id } of this.seats) {
      const is = ids.includes(id);
      if (is === this.online.has(id)) continue;
      if (is) this.online.add(id);
      else this.online.delete(id), this.gone.set(id, now);
      // De retour : il a tout son temps, son absence ne compte pas comme de l'inactivité.
      if (is && this.t.since[id] !== undefined) this.t.since[id] = now;
    }
    this.showAll();
  }
  private readonly gone = new Map<string, number>();

  /** Parti pour de bon : la partie joue pour lui, ou il abandonne, selon le réglage de la salle. */
  forfeit(id: string): void {
    this.leave(id);
    if (this.departed.has(id) || !this.seats.some((p) => p.id === id)) return;
    if ((this.settings as { leaveMode?: string }).leaveMode !== "bankrupt" && this.engine.autoPlay && this.engine.waitingFor) {
      this.departed.add(id);
      return;
    }
    const f = this.engine.isOver(this.t.game) ? null : this.engine.forfeit?.(this.t.game, id, this.ctx());
    if (f) this.commit(f.state, f.events);
  }

  pause(on: boolean): void {
    if (on === this.t.pausedAt > 0) return;
    const was = this.t.game;
    this.t = settleTable(this.engine, this.t, on, this.now());
    if (this.t.game !== was) this.commit(this.t.game, []);
    else this.showAll();
  }

  /** Un message d'un joueur : un coup, ou « j'ai ta copie ». */
  receive(id: string, text: string): void {
    if (this.stopped || !this.here.has(id) || text.length > 4096) return;
    let m: { kept?: unknown; id?: unknown; move?: unknown };
    try {
      m = JSON.parse(text) as typeof m;
    } catch {
      return;
    }
    if (typeof m !== "object" || m === null) return;
    if (Number.isSafeInteger(m.kept)) return id === this.next ? this.kept(m.kept as number) : undefined;
    if (!whole(m.id, 1, 1e9)) return;
    const bucket = this.buckets.get(id) ?? { moves: new TokenBucket(BURST, PER_SECOND, this.now), refusals: new TokenBucket(REFUSALS, REFUSALS_PER_SECOND, this.now) };
    this.buckets.set(id, bucket);
    if (bucket.moves.take()) this.move(id, m.id, m.move);
    // Sans réponse, sa page garderait ce coup en route, et tous ses boutons éteints.
    else if (bucket.refusals.take()) this.send(id, Frame.Answer, JSON.stringify({ id: m.id, ok: false, msg: "Trop de coups d'affilée : attends un instant." } satisfies BoardAck));
  }

  private move(id: string, n: number, move: unknown): void {
    if (n <= (this.t.done[id] ?? 0)) return this.answer(id, this.answers.get(`${id}:${n}`) ?? { id: n, ok: true });
    const refuse = (msg: string) => {
      this.t.done[id] = n;
      this.answer(id, { id: n, ok: false, msg });
    };
    if (this.t.pausedAt) return refuse("La partie est en pause.");
    const parsed = this.engine.moveSchema.safeParse(move);
    if (!parsed.success) return refuse("Coup impossible.");
    const r = this.engine.apply(this.t.game, id, parsed.data, this.ctx());
    if (!r.ok) return refuse(r.error);
    this.t.done[id] = n;
    delete this.t.since[id];
    this.t.asleep = this.t.asleep.filter((x) => x !== id);
    this.commit(r.state, r.events, () => this.answer(id, { id: n, ok: true }));
  }

  private answer(id: string, a: BoardAck): void {
    this.answers.set(`${id}:${a.id}`, a);
    if (this.answers.size > RECENT) this.answers.delete(this.answers.keys().next().value!);
    this.send(id, Frame.Answer, JSON.stringify(a));
  }

  /** Un nouvel état : d'abord chez le remplaçant, ensuite à l'écran de tous. */
  private commit(state: unknown, events: unknown[], then: () => void = () => {}): void {
    this.t.game = state;
    this.t.seq++;
    this.await();
    const at = ++this.steps;
    const now = this.around();
    const say = () => {
      this.told = now;
      for (const id of this.here.keys()) this.tell(id, events);
      // Après la vue : tant que la réponse n'est pas là, son auteur voit son coup en route.
      then();
    };
    const wait = this.out.copy("next", () => this.saved(), at);
    this.serverAt = this.now() + COPY_SERVER;
    this.out.copy("server", () => this.saved(), at);
    if (!wait && !this.held.length) return say();
    this.held.push({ at, until: this.now() + (wait ? HELD_MS : 0), say });
  }

  /** Le remplaçant a cette copie, donc aussi les précédentes. */
  private kept(at: number): void {
    this.announce((h) => h.at <= at);
  }

  private announce(ripe: (h: { at: number; until: number }) => boolean): void {
    while (this.held.length && ripe(this.held[0]!)) this.held.shift()!.say();
    if (this.stale) this.showAll();
  }

  private await(): void {
    const waiting = new Set(this.engine.waitingFor?.(this.t.game) ?? []);
    const { since } = this.t;
    this.t.since = Object.fromEntries([...waiting].filter((id) => this.seats.some((p) => p.id === id)).map((id) => [id, since[id] ?? this.now()]));
  }

  private delay(key: "afkSec" | "idleSec"): number {
    const s = this.settings[key];
    return s ? s * 1000 : Infinity;
  }

  /** Heure du tour automatique de chacun : parti, absent, ou là mais inactif. */
  private deadlines(): Record<string, number> {
    const out: Record<string, number> = {};
    if (this.t.pausedAt) return out;
    for (const [id, since] of Object.entries(this.t.since)) {
      const at = this.departed.has(id)
        ? since
        : // Coupé du serveur mais relié à moi, il joue : il est là.
          this.online.has(id) || this.here.has(id)
          ? since + (this.t.asleep.includes(id) ? ASLEEP_MS : this.delay("idleSec"))
          : Math.max(since, (this.gone.get(id) ?? since) + this.delay("afkSec"));
      if (Number.isFinite(at)) out[id] = at;
    }
    return out;
  }

  /** Avance jusqu'à maintenant ; rend le temps avant le prochain regard (ms). */
  run(): number {
    if (this.stopped) return TICK_MS;
    const now = this.now();
    this.announce((h) => now >= h.until);
    if (now >= this.tickAt) (this.tickAt = now + TICK_MS), this.pass();
    for (const [id, at] of this.here) if (now - at >= BEAT_MS) this.send(id, Frame.Beat, "");
    if (now >= this.serverAt) (this.serverAt = now + COPY_SERVER), this.out.copy("server", () => this.saved(), this.steps);
    return this.held.length ? 10 : 50;
  }

  private pass(): void {
    if (this.t.pausedAt || this.over) return;
    const t = this.engine.tick?.(this.t.game, this.ctx());
    if (t) this.commit(t.state, t.events);
    if (!this.engine.autoPlay || this.now() - this.lastAuto < AUTO_GAP_MS) return;
    for (const [id, at] of Object.entries(this.deadlines())) {
      if (this.now() < at) continue;
      const a = this.engine.autoPlay(this.t.game, id, this.ctx());
      if (!a) continue;
      this.lastAuto = this.now();
      if ((this.online.has(id) || this.here.has(id)) && !this.departed.has(id)) this.t.asleep = [...new Set([...this.t.asleep, id])];
      return this.commit(a.state, a.events);
    }
  }

  /** L'état et ce qui l'entoure, tels qu'ils sont maintenant : l'annonce, elle, peut attendre. */
  private around(): BoardCarrier["told"] {
    return { game: this.t.game, seq: this.t.seq, done: { ...this.t.done }, afk: this.deadlines() };
  }
  /** Annonce le dernier état annoncé à un joueur, avec les événements qui y mènent. */
  private tell(id: string, events: unknown[]): void {
    const { game, ...rest } = this.told;
    const text = JSON.stringify({ ...rest, state: this.engine.view(game, id), events } satisfies BoardNews);
    if (text.length <= MAX_BOARD) this.send(id, Frame.View, text);
  }
  private show(id: string): void {
    if (!this.held.length) this.told = this.around();
    this.tell(id, []);
  }
  private showAll(): void {
    // Un coup attend d'être annoncé : le reste se dira après lui.
    this.stale = this.held.length > 0;
    if (!this.stale) for (const id of this.here.keys()) this.show(id);
  }

  private send(id: string, kind: number, text: string): void {
    if (!this.here.has(id)) return;
    this.here.set(id, this.now());
    this.out.send(id, kind, text);
  }

  get over(): boolean {
    return this.engine.isOver(this.t.game) && !this.held.length;
  }
  get played(): number {
    return this.steps;
  }
  stop(): Copy {
    this.stopped = true;
    for (const h of this.held.splice(0)) h.say();
    return this.saved();
  }
  private saved(): Copy {
    return { term: this.term, at: this.steps, state: this.t };
  }
}
