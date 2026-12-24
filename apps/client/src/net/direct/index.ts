import type { CarryView, GameId, IceServer, RoomView, ServerMessage } from "@tripot/shared";
import { Frame, MAX_BOARD, MAX_FRAME, MAX_VIEW, TokenBucket, splitCopy, unpack, wary, type BoardAck, type BoardNews, type Carriable } from "@tripot/shared/carry";
import type { ClientState, GameClient } from "../client.js";
import { LOST_MS, SIGN_MS, type Health } from "../link.js";
import { Mesh } from "./mesh.js";
import type { FromWorker, ToWorker } from "./talk.js";

/*
 * Partie portée par un joueur, vue de cette page. Chargé seulement quand l'hôte de la salle le demande. Il tient les liens avec les autres, détourne les
 * trames du jeu vers celui qui porte, garde sa dernière copie si je suis le suivant, et fait tourner l'ouvrier quand c'est mon tour. C'est le
 * serveur qui dit qui porte ; rien d'autre n'est écouté.
 */

const GAMES: Partial<Record<GameId, () => Promise<Carriable>>> = {
  thestick: () => import("@tripot/shared/carry/thestick").then((m) => m.stickCarry),
  theheist: () => import("@tripot/shared/carry/theheist").then((m) => m.heistCarry),
  monoflop: () => import("@tripot/shared/carry/monoflop").then((m) => m.monoflopCarry),
  "jour-de-paie": () => import("@tripot/shared/carry/jour-de-paie").then((m) => m.jourDePaieCarry),
};

/** Silence du porteur, compté par la page (ms) : un doute, puis perdu. Le serveur tranche. */
const DOUBT_MS = 500;
const GONE_MS = 1500;
const TICK_MS = 100;
/** Une page figée rattrape son retard d'un coup : ce temps-là n'est pas un silence. */
const LONGEST_TICK = 300;
/** Trames d'affilée, puis par seconde : le double de ce qu'un jeu envoie. */
const BURST = 300;
const PER_SECOND = 150;
/** Vues, plus lourdes : une par manche ou par coup. */
const VIEWS = 30;
const VIEWS_PER_SECOND = 10;
/** Trames gardées d'un canal arrivé trop tôt : deux secondes d'images. */
const EARLY = 64;
/** Trames refusées avant de le dire au serveur. */
const PATIENCE = 12;
/** Attente de la dernière copie de qui rend la main (ms). */
const FINAL_MS = 700;
/** Un ouvrier inutile attend avant de partir. */
const REST_MS = 3000;
/** Un départ voulu attend que la dernière copie soit partie. */
const LEAVE_MS = 150;
/** Un silence se redit tant qu'il dure : un message a pu se perdre. */
const AGAIN_MS = 1000;
/** Les pings ne se redisent que s'ils ont vraiment changé, et pas plus souvent. */
const REPORT_MS = 3000;

/** Celui qui porte, écouté de loin. */
interface Pipe {
  from: string;
  /** Une vue de ce passage est arrivée et se tient. */
  seen: boolean;
  /** L'écran a pris son contrôle des images pour ce passage. Sans lui, aucune image ne passe : cela ne dépend pas de ce que l'écran fait d'une vue. */
  guarded: boolean;
  term: number;
  channel: RTCDataChannel | null;
  silence: number;
  closed: boolean;
  refused: number;
  bucket: TokenBucket;
  views: TokenBucket;
  /** Plateau : ce qui est en train d'être déplié. */
  line: Promise<void>;
}

export interface Load {
  busy: number;
  up: number;
  ticks: number;
}

/** Ce navigateur saurait-il porter ? Il faut pouvoir confier un canal à un ouvrier. */
export function canCarry(): boolean {
  try {
    const pc = new RTCPeerConnection();
    const c = pc.createDataChannel("essai");
    structuredClone(c, { transfer: [c as unknown as Transferable] });
    pc.close();
    return typeof Worker === "function" && typeof DecompressionStream === "function";
  } catch {
    return false;
  }
}

export class Direct {
  private mesh: Mesh | null = null;
  private servers: IceServer[] | null = null;
  private game: { id: GameId; rules: Carriable } | null = null;
  private loading: GameId | null = null;
  private pipe: Pipe | null = null;
  /** Canaux du porteur suivant, arrivés avant que le serveur ne l'ait nommé, et ce qu'ils ont déjà apporté : la vue vient en premier. */
  private readonly early = new Map<string, { term: number; channel: RTCDataChannel; frames: unknown[] }>();
  private worker: Worker | null = null;
  /** Le passage que mon ouvrier porte, ou commence à porter. */
  private mine = 0;
  private order: Extract<ServerMessage, { t: "carry" }> | null = null;
  /** Dernière copie reçue en direct, au cas où ce serait mon tour. */
  private kept: { term: number; final: boolean; bytes: Uint8Array } | null = null;
  private was: { term: number; by: string } = { term: 0, by: "" };
  private match = -1;
  private readonly gone = new Set<string>();
  private paused = false;
  private next = "";
  private unsent: Uint8Array<ArrayBuffer>[] = [];
  private reported = { at: 0, text: "", trips: "", quiet: 0, online: false };
  private last = performance.now();
  private readonly timer: number;
  private readonly unsub: () => void;
  /** Relevé de ma charge quand je porte. */
  load: Load | null = null;

  constructor(
    private readonly client: GameClient,
    /** Quelque chose a changé pour l'écran. */
    private readonly changed: () => void = () => {},
  ) {
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
    this.unsub = client.onCarry((m) => this.hear(m));
  }

  destroy(): void {
    clearInterval(this.timer);
    this.unsub();
    this.leave();
  }

  private leave(): void {
    this.mesh?.close();
    this.mesh = null;
    this.detach();
    this.dismiss();
    this.mine = 0;
    this.order = this.kept = null;
    this.load = null;
  }

  private get state(): ClientState {
    return this.client.state;
  }
  private get me(): string {
    return this.state.playerId ?? "";
  }

  // --- Suivre la salle ----------------------------------------------------------------------------------------

  /** À chaque changement de la salle. */
  update(): void {
    const { room, playerId } = this.state;
    const c = room?.carry ?? null;
    if (!room || !playerId || !room.players.some((p) => p.id === playerId)) {
      // Sorti de la salle, ou plus à table : plus aucun lien.
      if (this.mesh || this.worker || this.pipe) this.leave();
      this.was = { term: 0, by: "" };
      return;
    }
    // Partie finie, ou une autre : la copie que je gardais ne vaut plus rien.
    if (room.phase !== "playing" || room.match !== this.match) (this.match = room.match), (this.kept = null);
    if (c && !this.ready(room.game)) return;
    this.wire(room, c);
    this.turn(room, c);
    if (this.mine) this.follow(room, c);
  }

  /** Les règles de relecture de ce jeu, chargées une fois. */
  private ready(id: GameId): boolean {
    if (this.game?.id === id) return true;
    if (this.loading !== id) {
      this.loading = id;
      const again = () => (this.loading = null);
      GAMES[id]?.().then((rules) => ((this.game = { id, rules }), this.update()), () => window.setTimeout(again, 1500));
    }
    return false;
  }

  private wire(room: RoomView, c: CarryView | null): void {
    if (!c?.asked || !c.agreed[this.me]) {
      this.mesh?.close();
      this.mesh = null;
      return;
    }
    if (!this.servers) return;
    this.mesh ??= new Mesh(this.me, this.servers, {
      signal: (s) => this.client.tell({ t: "signal", ...s }),
      up: (id) => (this.report(true), this.offer(id), this.changed()),
      down: () => (this.report(true), this.changed()),
      channel: (from, term, channel) => this.welcome(from, term, channel),
    });
    this.mesh.set(room.players.map((p) => p.id).filter((id) => c.agreed[id]));
  }

  /** La partie a-t-elle changé de main ? */
  private turn(room: RoomView, c: CarryView | null): void {
    const [term, by] = [c?.term ?? this.was.term + 1, c?.by ?? ""];
    if (!c && !this.was.by) return;
    if (this.was.term !== term || this.was.by !== by) {
      const before = this.was;
      this.was = { term, by };
      this.note(`passage ${term}`);
      // Je portais, je ne porte plus : ma dernière copie va à la suite, ou au serveur.
      // Le serveur a redémarré : ses numéros repartent de zéro, ce que je gardais ne vaut plus rien.
      if (term < before.term) this.kept = null;
      if (before.by === this.me && by !== this.me) {
        this.tell({ t: "stop", ...(room.phase === "playing" ? { to: by } : {}) });
        this.mine = 0;
        this.load = null;
      }
      this.detach(by === this.me ? before.by : "");
      if (by && by !== this.me) this.listen(by, term);
      this.changed();
    }
    if (by === this.me && this.order?.term === term && this.mine !== term) this.carry(room, c!);
    // Prêt d'avance : le jour où c'est mon tour, l'ouvrier est déjà chargé. Sans cela, loin du serveur, tous attendraient deux secondes.
    if (c && (by === this.me || c.next === this.me || c.chosen === this.me || (by && c.agreed[this.me] === 2))) this.hire();
    else if (!this.mine && this.worker) this.rest ||= window.setTimeout(() => this.dismiss(), REST_MS);
  }

  // --- Jouer chez un autre ----------------------------------------------------------------------------------------

  private listen(from: string, term: number): void {
    this.pipe = { from, term, channel: null, silence: 0, closed: false, refused: 0, seen: false, guarded: false, bucket: new TokenBucket(BURST, PER_SECOND), views: new TokenBucket(VIEWS, VIEWS_PER_SECOND), line: Promise.resolve() };
    this.reported.quiet = 0;
    const { pipe } = this;
    const seats = this.state.room!.carry!.seats.length;
    const rules = this.game!.rules;
    const say = (data: Uint8Array | string) => pipe.channel?.readyState === "open" && pipe.channel.send(data as string);
    this.client.reroute({
      send: say,
      health: () => this.health(pipe),
      ...(rules.def.engine ? { move: (id: number, move: unknown) => void say(JSON.stringify({ id, move })) } : { guard: () => ((pipe.guarded = true), wary(rules, seats, () => this.refuse(pipe))) }),
    });
    const early = this.early.get(from);
    if (early?.term === term && early.channel.readyState !== "closed") {
      this.attach(pipe, early.channel);
      for (const data of early.frames) early.channel.onmessage?.({ data } as MessageEvent);
    }
    for (const [id, e] of this.early) if (id !== from || e.term !== term) e.channel.close();
    this.early.clear();
  }

  /** `keep` : on attend encore sa dernière copie. */
  private detach(keep = ""): void {
    const old = this.pipe;
    this.pipe = null;
    this.client.reroute(null);
    if (!old?.channel) return;
    if (old.from !== keep) return old.channel.close();
    const { channel, term } = old;
    channel.onclose = null;
    channel.onmessage = ({ data }) => data instanceof ArrayBuffer && data.byteLength <= MAX_FRAME && this.keep(term, new Uint8Array(data));
    window.setTimeout(() => channel.close(), 2 * FINAL_MS);
  }

  private welcome(from: string, term: number, channel: RTCDataChannel): void {
    this.note(`canal ${term}`);
    channel.binaryType = "arraybuffer";
    if (this.pipe?.from === from && this.pipe.term === term) return this.attach(this.pipe, channel);
    // Le serveur ne me l'a pas encore dit : ce canal attend, un seul par joueur.
    if (term <= this.was.term) return channel.close();
    this.early.get(from)?.channel.close();
    const frames: unknown[] = [];
    channel.onmessage = ({ data }) => frames.length < EARLY && data instanceof ArrayBuffer && data.byteLength <= MAX_FRAME && frames.push(data);
    this.early.set(from, { term, channel, frames });
  }

  private attach(pipe: Pipe, channel: RTCDataChannel): void {
    pipe.channel?.close();
    pipe.channel = channel;
    pipe.closed = false;
    // Un canal refait : la vue qui vient dira où en sont mes coups.
    pipe.seen = false;
    channel.onmessage = ({ data }) => {
      if (this.pipe !== pipe || pipe.channel !== channel) return;
      if (!(data instanceof ArrayBuffer) || !data.byteLength || data.byteLength > MAX_FRAME || !pipe.bucket.take()) return this.refuse(pipe);
      pipe.silence = 0;
      this.receive(new Uint8Array(data), pipe);
    };
    channel.onclose = () => {
      if (this.pipe !== pipe || pipe.channel !== channel) return;
      pipe.channel = null;
      pipe.closed = true;
      this.report();
    };
  }

  private refuse(pipe: Pipe): void {
    pipe.refused++;
    if (pipe.refused === PATIENCE) this.report();
  }

  /** Une trame du jeu. `pipe` : elle vient d'un ami, donc rien n'y est cru ; sinon, de mon propre ouvrier. */
  private receive(frame: Uint8Array, pipe: Pipe | null): void {
    const body = frame.subarray(1);
    switch (frame[0]) {
      case Frame.Image:
        // Avant la première vue, c'est une faute ; après, l'écran n'en veut plus (partie finie).
        if (pipe && !pipe.guarded) return pipe.seen ? undefined : this.refuse(pipe);
        return this.client.feed(body);
      case Frame.Hold:
        if (!pipe || body.length < 5) return pipe ? this.refuse(pipe) : undefined;
        this.kept = { term: pipe.term, final: false, bytes: body.slice(4) };
        return void (pipe.channel?.readyState === "open" && pipe.channel.send(JSON.stringify({ kept: new DataView(body.buffer, body.byteOffset).getUint32(0) })));
      case Frame.Answer:
        return pipe ? this.inTurn(pipe, async () => this.answered(new TextDecoder().decode(body), pipe)) : undefined;
      case Frame.View: {
        const { room } = this.state;
        if (pipe && this.game!.rules.def.engine) {
          if (!pipe.views.take()) return this.refuse(pipe);
          return this.inTurn(pipe, async () => this.news((await unpack(body, MAX_BOARD))?.value, pipe));
        }
        if (!room?.carry) return;
        if (pipe && (body.length > MAX_VIEW || !pipe.views.take())) return this.refuse(pipe);
        try {
          const { state } = JSON.parse(new TextDecoder().decode(body)) as { state: unknown };
          // La mienne aussi : elle arrive sans ce que chaque page sait refaire.
          const view = this.game!.rules.view(state, room.carry.seats, room.settings);
          if (view) {
            if (pipe && !pipe.seen) this.note("vue"), (pipe.seen = true);
            return this.client.feedGame(view);
          }
        } catch {
          // Illisible.
        }
        return pipe ? this.refuse(pipe) : undefined;
      }
      case Frame.Copy:
      case Frame.Final:
        return pipe ? this.keep(pipe.term, frame) : undefined;
      case Frame.Beat:
        return;
      default:
        if (pipe) this.refuse(pipe);
    }
  }

  // --- Plateaux ------------------------------------------------------------------------------------------------

  /** Déplier prend un instant : vues et réponses gardent leur ordre. */
  private inTurn(pipe: Pipe, job: () => Promise<void>): void {
    pipe.line = pipe.line.then(() => (this.pipe === pipe ? job() : undefined)).catch(() => this.refuse(pipe));
  }

  /** Un nouvel état du plateau, avec ses événements. `pipe` : d'un ami, donc relu ; sinon, de mon ouvrier. */
  private news(value: unknown, pipe: Pipe | null): void {
    const { room } = this.state;
    if (!room?.carry || (pipe && this.pipe !== pipe)) return;
    const n = value as Partial<BoardNews> | null;
    const { rules } = this.game!;
    const { seats } = room.carry;
    const own = (from: unknown): Record<string, number> => Object.fromEntries(seats.flatMap(({ id }) => (typeof from === "object" && from !== null && Object.hasOwn(from, id) && Number.isFinite((from as Record<string, number>)[id]) ? [[id, (from as Record<string, number>)[id]!]] : [])));
    const view = !n || !Number.isSafeInteger(n.seq) ? null : pipe ? rules.view(n.state, seats, room.settings) : n.state;
    const events = view && (pipe ? rules.events!(n!.events, seats) : n!.events);
    if (!view || !events) return pipe ? this.refuse(pipe) : undefined;
    if (pipe && !pipe.seen) this.note("vue");
    const first = pipe ? !pipe.seen : !this.shown;
    if (pipe) pipe.seen = true;
    else this.shown = true;
    this.client.feedGame(view, events as unknown[], own(n!.afk));
    // Ce que cette partie n'a pas encore joué de mes coups repart, une fois par passage de main ou par canal neuf.
    if (first) this.client.caughtUp(Math.max(0, Math.min(1e9, own(n!.done)[this.me] ?? 0)));
  }

  private answered(text: string, pipe: Pipe | null): void {
    const a = JSON.parse(text) as Partial<BoardAck>;
    if (!Number.isSafeInteger(a.id) || (a.msg !== undefined && typeof a.msg !== "string")) return pipe ? this.refuse(pipe) : undefined;
    this.client.settled(a.id!, a.ok === true, a.msg?.replace(/\p{C}/gu, " ").slice(0, 200));
  }
  /** Mon ouvrier a déjà montré le plateau depuis que je porte. */
  private shown = false;

  private keep(term: number, frame: Uint8Array): void {
    if (frame[0] !== Frame.Copy && frame[0] !== Frame.Final) return;
    this.kept = { term, final: frame[0] === Frame.Final, bytes: frame.slice(1) };
    if (this.kept.final) this.note("dernière copie");
    if (this.kept.final) this.arrived?.();
  }
  /** Ma prise en main attend la dernière copie de celui d'avant. */
  private arrived: (() => void) | null = null;

  private health(pipe: Pipe): Health {
    const quiet = pipe.closed ? LOST_MS : pipe.silence;
    return quiet < SIGN_MS ? "bon" : quiet < LOST_MS ? "retard" : "coupé";
  }

  // --- Porter ------------------------------------------------------------------------------------------------------

  /** L'ouvrier dont on n'a plus besoin est congédié plus tard : sa dernière copie doit encore partir. */
  private rest = 0;
  private dismiss(): void {
    clearTimeout(this.rest);
    this.rest = 0;
    this.worker?.terminate();
    this.worker = null;
  }

  private hire(): Worker {
    clearTimeout(this.rest);
    this.rest = 0;
    if (this.worker) return this.worker;
    const w = (this.worker = new Worker(new URL("./carrier.worker.ts", import.meta.url), { type: "module" }));
    w.onmessage = ({ data }: MessageEvent<FromWorker>) => this.worker === w && this.answer(data);
    const room = this.state.room!;
    w.postMessage({ t: "me", id: this.me, game: room.game, seats: room.players.length, settings: room.settings } satisfies ToWorker);
    return w;
  }
  private tell(m: ToWorker, give: Transferable[] = []): void {
    this.worker?.postMessage(m, give);
  }

  private carry(room: RoomView, c: CarryView): void {
    const { term, copy, made, from, known } = this.order!;
    this.mine = term;
    this.hire();
    this.gone.clear();
    for (const p of c.seats) if (!room.players.some((x) => x.id === p.id)) this.gone.add(p.id);
    this.paused = room.paused;
    this.next = c.next;
    this.shown = false;
    const mine = (data: Uint8Array | string) => this.tell({ t: "mine", data });
    this.client.reroute({ send: mine, health: () => "bon", quit: (then) => this.quit(then), ...(this.game!.rules.def.engine ? { move: (id: number, move: unknown) => mine(JSON.stringify({ id, move })) } : {}) });
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      clearTimeout(wait);
      if (this.arrived === go) this.arrived = null;
      if (this.mine !== term) return;
      // Le numéro d'une copie est celui du canal ou du serveur, jamais celui qu'elle s'attribue.
      const copies = [{ term: made, bytes: Uint8Array.from(atob(copy), (x) => x.charCodeAt(0)) }, ...(this.kept && this.kept.term < term ? [this.kept] : [])].map(({ term, bytes }) => ({ term, bytes }));
      this.kept = null;
      this.tell({ t: "run", term, game: room.game, seats: c.seats, settings: room.settings, copies, paused: this.paused, gone: [...this.gone], next: this.next, known, ...this.here() });
      for (const p of room.players) this.offer(p.id);
      this.note("à moi");
    };
    this.arrived = go;
    // Celui d'avant est là et s'arrête : sa dernière copie arrive en direct, dans l'instant.
    const wait = window.setTimeout(go, from && !(this.kept?.final && this.kept.term === term - 1) ? FINAL_MS : 0);
  }

  /** Ouvre le canal de jeu de ce joueur, si c'est moi qui porte. */
  private offer(id: string): void {
    const { room } = this.state;
    if (!this.mine || id === this.me || !room?.players.some((p) => p.id === id)) return;
    const channel = this.mesh?.open(id, this.mine);
    if (channel) this.tell({ t: "open", id, term: this.mine, channel }, [channel as unknown as Transferable]);
  }

  /** Pendant que je porte : pause, départs, et qui prendrait ma suite. */
  private follow(room: RoomView, c: CarryView | null): void {
    if (room.paused !== this.paused) this.tell({ t: "pause", on: (this.paused = room.paused) });
    for (const p of c?.seats ?? []) if (!this.gone.has(p.id) && !room.players.some((x) => x.id === p.id)) this.gone.add(p.id), this.tell({ t: "gone", id: p.id });
    if (c && c.next !== this.next) this.tell({ t: "next", id: (this.next = c.next) });
    const { here, clock } = this.here();
    if (this.game?.rules.def.engine && here.join() !== this.present) this.tell({ t: "here", ids: here, clock }), (this.present = here.join());
  }
  /** Qui est là, et l'heure du serveur : un plateau joue pour les absents et a des échéances. */
  private here(): { here: string[]; clock: number } {
    return { here: this.state.room!.players.filter((p) => p.connected).map((p) => p.id), clock: this.client.serverNow() - Date.now() };
  }
  private present = "";

  private answer(m: FromWorker): void {
    if (m.t === "frame") return this.mine ? this.receive(m.bytes, null) : undefined;
    if (m.t === "news") return !this.mine ? undefined : m.kind === Frame.View ? this.news(JSON.parse(m.text), null) : m.kind === Frame.Answer ? this.answered(m.text, null) : undefined;
    if (m.t === "ready") return this.note("prêt");
    if (m.t === "load") return void ((this.load = { busy: m.busy, up: m.up, ticks: m.ticks }), this.client.measured(0));
    // Aucune copie lisible : le serveur la donne à un autre sans attendre.
    if (m.t === "unable") return m.term === this.mine ? this.client.tell({ t: "links", term: m.term, to: this.mesh?.trips ?? [], quiet: 3 }) : undefined;
    // Une copie d'avant n'intéresse plus personne, sauf la dernière, que le serveur attend.
    if (m.t !== "copy" || (m.term !== this.mine && !m.final)) return;
    const parts = splitCopy(m.bytes, m);
    if (this.client.hand(parts)) return m.final ? this.parted?.() : undefined;
    // Serveur injoignable : la dernière copie l'attend, les autres seront remplacées.
    if (m.final) this.unsent = parts;
  }

  /** Je m'en vais de moi-même : ma dernière copie part d'abord, chez qui prend la suite ou au serveur. */
  private quit(then: () => void): void {
    this.tell({ t: "stop", to: this.next });
    // Au serveur, elle passe par cette page : on ne part qu'après elle.
    const wait = window.setTimeout(() => done(), LEAVE_MS);
    const done = () => {
      clearTimeout(wait);
      this.parted = null;
      then();
    };
    if (!this.next) this.parted = done;
  }
  private parted: (() => void) | null = null;

  // --- Dire au serveur ------------------------------------------------------------------------------------------------

  private hear(m: Extract<ServerMessage, { t: "signal" | "ice" | "carry" | "spare" }>): void {
    if (m.t === "signal") return this.mesh?.hear(m);
    if (m.t === "ice") this.servers = m.servers;
    else if (m.t === "carry") this.order = m;
    // Le serveur doit reprendre la partie et sa copie est trop vieille : la mienne est venue en direct.
    else if (this.kept?.term === m.term) return void this.client.hand(splitCopy(this.kept.bytes, { term: m.term, final: true, over: false }));
    this.update();
  }

  private tick(): void {
    const now = performance.now();
    const dt = Math.min(LONGEST_TICK, now - this.last);
    this.last = now;
    const { pipe } = this;
    if (pipe) {
      pipe.silence += dt;
      const trip = this.mesh?.trips.find(([id]) => id === pipe.from)?.[1];
      if (trip !== undefined) this.client.measured(trip);
    }
    const online = this.state.status === "online";
    if (online && this.unsent.length && this.client.hand(this.unsent)) this.unsent = [];
    // De retour : le serveur a oublié ce que je lui avais dit.
    if (online && !this.reported.online) this.reported = { at: 0, text: "", trips: "", quiet: 0, online };
    this.reported.online = online;
    this.report();
  }

  private get quiet(): number {
    const { pipe } = this;
    if (!pipe) return 0;
    if (pipe.refused >= PATIENCE) return 3;
    return pipe.closed || pipe.silence >= GONE_MS ? 2 : pipe.silence >= DOUBT_MS ? 1 : 0;
  }

  /** Mes liaisons, et si j'entends celui qui porte. Un silence se dit tout de suite ; un ping qui bouge, de temps en temps. */
  private report(links = false): void {
    if (!this.mesh || this.state.status !== "online") return;
    const { quiet } = this;
    const now = performance.now();
    const trips = this.mesh.trips;
    const who = trips.map(([id]) => id).sort().join();
    const urgent = links || (quiet > 0 && now - this.reported.at > AGAIN_MS) || quiet !== this.reported.quiet || who !== this.reported.text;
    if (!urgent && now - this.reported.at < REPORT_MS) return;
    // Par paliers d'un quart : le reste n'est que du bruit.
    const rough = trips.map(([id, ms]) => `${id}${Math.round(Math.log(ms + 4) * 4)}`).sort().join();
    if (!urgent && rough === this.reported.trips) return void (this.reported.at = now);
    this.reported = { at: now, text: who, trips: rough, quiet, online: true };
    this.client.tell({ t: "links", term: this.was.term, to: trips, quiet: quiet as 0 });
  }

  /** Ce qui s'est passé aux derniers changements de main : pour les essais. */
  private readonly notes: { at: number; what: string }[] = [];
  private note(what: string): void {
    this.notes.push({ at: Date.now(), what });
    if (this.notes.length > 60) this.notes.shift();
  }

  /** Pour les essais et les relevés. */
  get debug() {
    return { notes: this.notes, term: this.was.term, by: this.was.by, mine: this.mine, links: this.mesh?.trips ?? [], load: this.load, quiet: this.quiet, refused: this.pipe?.refused ?? 0, view: this.state.game?.view ?? null, waiting: this.state.pending.length };
  }
}
