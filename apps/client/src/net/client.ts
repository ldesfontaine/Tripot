import {
  LagQueue,
  NO_LAG,
  PING_INTERVAL_MS,
  PROTOCOL_VERSION,
  getGame,
  sameMatch,
  type ActionInput,
  type AdminView,
  type ErrorCode,
  type LagConfig,
  type LinksReport,
  type RoomView,
  type ServerMessage,
  type Signal,
  type NetSnapshot,
} from "@tripot/shared";
import { Link, PROBE_FAST_MS, type Health } from "./link.js";

/*
 * Client réseau : une seule connexion WebSocket, reconnexion transparente, file d'actions
 * fiable (outbox) et mesure du ping. Le client n'a aucune autorité : il envoie des
 * intentions, affiche l'état reçu, et peut l'anticiper (optimiste) en attendant l'ack.
 */

export type Status = "connecting" | "online" | "reconnecting" | "closed";
export type FatalReason = "unauthorized" | "bad_version" | "replaced" | "left" | "kicked" | "room_closed" | "room_full";

export interface PendingAction {
  id: number;
  action: ActionInput;
}

export interface ClientState {
  status: Status;
  fatal: FatalReason | null;
  playerId: string | null;
  name: string | null;
  room: RoomView | null;
  /** Pauses finies : comptées à la réception, car une pause passée pendant un gel commence et finit d'un coup. */
  resumed: number;
  /** RTT lissé (ms), null tant qu'inconnu. */
  rtt: number | null;
  /** Gigue mesurée (écart moyen du RTT, ms). */
  jitter: number;
  /** Le serveur répond-il en ce moment ? Voir link.ts. */
  health: Health;
  /** Actions envoyées pas encore confirmées (affichage optimiste). */
  pending: PendingAction[];
  /** Accès au panneau d'administration. */
  admin: boolean;
  /** Entré par le lien d'une salle, sans compte. */
  guest: boolean;
  /** Partie en cours (vue serveur). */
  game: { seq: number; view: unknown } | null;
}

const FATAL_CODES: Record<number, FatalReason> = {
  4001: "unauthorized",
  4002: "bad_version",
  4004: "replaced",
  4007: "left",
  4008: "kicked",
  4009: "room_closed",
  4010: "room_full",
};

/** Avance crédible d'une partie sur la numérotation de cet onglet. */
const AHEAD = 5000;

/** Cet onglet : un numéro au hasard, et le prochain numéro d'action. Gardés pour survivre à un rechargement. */
const TAB_KEY = "tripot.onglet";

interface Tab {
  client: string;
  nextId: number;
}

function loadTab(): Tab {
  try {
    const t = JSON.parse(sessionStorage.getItem(TAB_KEY) ?? "null") as Tab | null;
    if (t && typeof t.client === "string" && t.client.length >= 16 && Number.isInteger(t.nextId)) return t;
  } catch {
    // Illisible : on repart d'un onglet neuf.
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return { client: [...bytes].map((x) => x.toString(16).padStart(2, "0")).join(""), nextId: 1 };
}

/** Partie portée par un joueur (voir direct/) : ses trames ne passent pas par le serveur. */
export interface Detour {
  send(bytes: Uint8Array): void;
  /** Plateau : un coup, avec son numéro. Il est rejoué sans dommage s'il part deux fois. */
  move?(id: number, move: unknown): void;
  health(): Health;
  /** Contrôle neuf de ce qu'envoie le porteur ; absent : c'est moi. */
  guard?(): (s: NetSnapshot, now: number) => boolean;
  /** Je quitte la salle de moi-même ; `then` : maintenant, je peux partir. */
  quit?(then: () => void): void;
}
type CarryMessage = Extract<ServerMessage, { t: "signal" | "ice" | "carry" | "spare" }>;

export type SentLink = Extract<ServerMessage, { t: "link" }>;

export class GameClient {
  state: ClientState = {
    status: "connecting",
    fatal: null,
    playerId: null,
    name: null,
    room: null,
    resumed: 0,
    rtt: null,
    jitter: 0,
    health: "bon",
    pending: [],
    game: null,
    admin: false,
    guest: false,
  };

  private ws: WebSocket | null = null;
  private outbox: PendingAction[] = [];
  /** Je porte la partie et je m'en vais : ma dernière copie part d'abord. */
  private parting = false;
  private readonly tab = loadTab();
  private attempt = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private pingN = 0;
  private pingAt = 0;
  /** Dernière mise à jour du ping affiché. */
  private shownAt = 0;
  private readonly link = new Link(performance.now(), () => this.live);
  private readonly listeners = new Set<(s: ClientState) => void>();
  private readonly errorListeners = new Set<(code: ErrorCode, msg?: string) => void>();
  private readonly binaryListeners = new Set<(data: Uint8Array) => void>();
  private readonly adminListeners = new Set<(data: AdminView) => void>();
  private readonly linkListeners = new Set<(link: SentLink) => void>();
  private readonly gameListeners = new Set<(view: unknown, events: unknown[]) => void>();
  private readonly carryListeners = new Set<(m: CarryMessage) => void>();
  private readonly carryKept = new Map<string, CarryMessage>();
  private detour: Detour | null = null;
  private sendLag: LagQueue;
  /** Écart estimé horloge serveur − horloge locale (ms). */
  private clockOffset = 0;

  /** Heure serveur estimée (pour les comptes à rebours d'enchères). */
  serverNow(): number {
    return Date.now() + this.clockOffset;
  }
  private recvLag: LagQueue;

  constructor(
    private readonly url: string,
    /** Lien de la salle où entrer, tant qu'on n'y est pas ; effacé dès que le serveur l'a lu. */
    private readonly salon: { get(): string | null; drop(): void },
    lag: LagConfig = NO_LAG,
  ) {
    this.sendLag = new LagQueue({ ...lag });
    this.recvLag = new LagQueue({ ...lag });
  }

  /** Change la simulation réseau à chaud (dev). */
  setLag(lag: LagConfig): void {
    this.sendLag.config = { ...lag };
    this.recvLag.config = { ...lag };
  }

  subscribe(fn: (s: ClientState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  onError(fn: (code: ErrorCode, msg?: string) => void): () => void {
    this.errorListeners.add(fn);
    return () => this.errorListeners.delete(fn);
  }

  /** Trames binaires du canal temps réel (snapshots). */
  onBinary(fn: (data: Uint8Array) => void): () => void {
    this.binaryListeners.add(fn);
    return () => this.binaryListeners.delete(fn);
  }

  /** Envoie une trame binaire (inputs temps réel) ; non fiable par nature : les inputs sont redondants. */
  sendBinary(data: Uint8Array): void {
    if (this.detour) return this.detour.send(data);
    const ws = this.ws;
    if (!ws || this.state.status !== "online") return;
    this.sendLag.push(() => {
      if (ws === this.ws && ws.readyState === WebSocket.OPEN) ws.send(data);
    });
  }

  // --- Partie portée par un joueur : ce que direct/ branche ici ---------------------------------------

  onCarry(fn: (m: CarryMessage) => void): () => void {
    this.carryListeners.add(fn);
    // Arrivés avant que ce module soit chargé : ils ne seront pas redits.
    for (const m of this.carryKept.values()) fn(m);
    return () => this.carryListeners.delete(fn);
  }
  /** Les trames du jeu passent par là ; null : par le serveur. */
  reroute(detour: Detour | null): void {
    this.detour = detour;
    this.link.heard(performance.now());
  }
  feed(bytes: Uint8Array): void {
    for (const fn of this.binaryListeners) fn(bytes);
  }
  feedGame(view: unknown, events: unknown[] = [], afk: Record<string, number> = {}): void {
    const { room } = this.state;
    this.emit({ game: { seq: this.state.game?.seq ?? 0, view }, ...(room ? { room: { ...room, afk } } : {}) });
    for (const fn of this.gameListeners) fn(view, events);
  }

  /** Coups partis chez un porteur : le serveur n'en sait rien, c'est la partie elle-même qui dit où elle en est. */
  private readonly strayed = new Set<number>();
  /** La partie que je vois contient mes coups jusqu'à `done` ; les suivants repartent, vers celui qui la porte maintenant. */
  caughtUp(done: number): void {
    const left = this.outbox.filter((p) => p.action.t === "game.move" && p.id > done);
    this.outbox = this.outbox.filter((p) => p.action.t !== "game.move" || p.id > done);
    // Un onglet neuf repart après ses coups d'avant ; un numéro démesuré, lui, ne sert qu'à l'empêcher de jouer.
    if (done < this.tab.nextId + AHEAD) this.tab.nextId = Math.max(this.tab.nextId, done + 1);
    if (!this.detour) {
      // De retour au serveur, qui compte aussi mes autres actions : numéros neufs, dans l'ordre.
      const again = left.filter((p) => this.strayed.has(p.id));
      this.outbox = [...this.outbox.filter((p) => !again.includes(p)), ...again.map((p) => ({ ...p, id: this.tab.nextId++ }))];
      this.strayed.clear();
      this.persist();
      if (this.state.status === "online") for (const p of this.outbox.slice(-again.length || this.outbox.length)) this.post(p);
    } else for (const p of left) this.post(p);
    this.emit({});
  }
  /** Le porteur a répondu à un coup. */
  settled(id: number, ok: boolean, msg?: string): void {
    this.link.answered(`a${id}`, performance.now());
    this.strayed.delete(id);
    this.outbox = this.outbox.filter((p) => p.id !== id);
    this.emit({});
    if (!ok) for (const fn of this.errorListeners) fn("move_invalid", msg);
  }
  /** Ping jusqu'à celui qui porte. */
  measured(rtt: number): void {
    if (performance.now() - this.shownAt < PING_INTERVAL_MS * 0.9) return;
    this.shownAt = performance.now();
    this.emit({ rtt, jitter: 0 });
  }
  /** Un mot sans numéro : perdu, il n'est pas renvoyé. */
  tell(msg: Signal | LinksReport): void {
    if (this.state.status === "online") this.rawSend(msg);
  }
  /** Une copie de la partie pour le serveur. Faux : il n'est pas joignable. */
  hand(parts: readonly Uint8Array<ArrayBuffer>[]): boolean {
    const ws = this.ws;
    if (!ws || this.state.status !== "online") return false;
    for (const p of parts) this.sendLag.push(() => ws === this.ws && ws.readyState === WebSocket.OPEN && ws.send(p));
    return true;
  }
  /** Numéro du passage de main : un écran de jeu repart d'un réseau neuf quand il change. */
  get term(): number {
    return this.state.room?.carry?.term ?? 0;
  }
  guard(): ((s: NetSnapshot, now: number) => boolean) | undefined {
    return this.detour?.guard?.();
  }

  onAdmin(fn: (data: AdminView) => void): () => void {
    this.adminListeners.add(fn);
    return () => this.adminListeners.delete(fn);
  }

  /** Lien à usage unique demandé depuis l'administration. */
  onLink(fn: (link: SentLink) => void): () => void {
    this.linkListeners.add(fn);
    return () => this.linkListeners.delete(fn);
  }

  /** Nouvel état de partie + événements à animer. */
  onGame(fn: (view: unknown, events: unknown[]) => void): () => void {
    this.gameListeners.add(fn);
    return () => this.gameListeners.delete(fn);
  }

  private emit(patch: Partial<ClientState>): void {
    this.state = { ...this.state, ...patch, pending: [...this.outbox] };
    for (const fn of this.listeners) fn(this.state);
  }

  private persist(): void {
    sessionStorage.setItem(TAB_KEY, JSON.stringify(this.tab));
  }

  connect(): void {
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const ws = new WebSocket(this.url);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onopen = () => {
      const salon = this.salon.get();
      this.rawSend({ t: "hello", v: PROTOCOL_VERSION, client: this.tab.client, ...(salon ? { salon } : {}) });
    };
    ws.onmessage = (ev) => {
      this.recvLag.push(() => this.ws === ws && this.link.heard(performance.now()));
      if (ev.data instanceof ArrayBuffer) {
        const bytes = new Uint8Array(ev.data);
        this.recvLag.push(() => {
          if (this.ws === ws) for (const fn of this.binaryListeners) fn(bytes);
        });
        return;
      }
      if (typeof ev.data !== "string") return;
      const data = ev.data;
      this.recvLag.push(() => {
        if (this.ws === ws) this.onMessage(JSON.parse(data) as ServerMessage);
      });
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.stopPing();
      const fatal = FATAL_CODES[ev.code];
      if (fatal) {
        this.emit({ status: "closed", fatal });
        return;
      }
      this.scheduleReconnect();
    };
  }

  /** Reconnexion avec backoff exponentiel + aléa (évite que tous les clients reviennent en même temps). */
  private scheduleReconnect(): void {
    const base = Math.min(5000, 250 * 2 ** this.attempt);
    const delay = base / 2 + Math.random() * (base / 2);
    this.attempt++;
    this.emit({ status: "reconnecting", health: "coupé" });
    this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
  }

  /** Reprend la main après un « replaced » (Tripot ouvert ailleurs). */
  restart(): void {
    this.stop();
    this.attempt = 0;
    this.emit({ status: "connecting", fatal: null });
    this.connect();
  }

  /** Ferme la connexion sans chercher à la rétablir. */
  stop(): void {
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.stopPing();
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }

  private onMessage(msg: ServerMessage): void {
    switch (msg.t) {
      case "welcome": {
        this.clockOffset = msg.serverTime - Date.now();
        this.attempt = 0;
        this.salon.drop();
        if (msg.resumed) {
          // Le serveur a déjà traité tout id ≤ lastAck : on renvoie le reste, dans l'ordre.
          this.outbox = this.outbox.filter((p) => p.id > msg.lastAck || this.strayed.has(p.id));
          this.tab.nextId = Math.max(this.tab.nextId, msg.lastAck + 1);
        } else if (this.state.playerId !== null) {
          // On a joué ailleurs entre-temps, ou la place s'est libérée : les actions en vol n'ont plus de sens.
          this.outbox = [];
          this.tab.nextId = msg.lastAck + 1;
        } else {
          // Première connexion : on numérote les actions déjà saisies à partir du serveur.
          this.tab.nextId = msg.lastAck + 1;
          this.outbox = this.outbox.map((p) => ({ ...p, id: this.tab.nextId++ }));
        }
        this.persist();
        this.emit({ status: "online", health: "bon", fatal: null, playerId: msg.playerId, name: msg.name, admin: msg.admin, guest: msg.guest });
        this.link.reset(performance.now());
        // Un coup parti chez un porteur attend que la partie dise si elle l'a.
        for (const p of this.outbox) if (this.detour?.move || !this.strayed.has(p.id)) this.post(p);
        this.startPing();
        break;
      }
      case "room":
        if (msg.room && this.state.room && msg.room.code === this.state.room.code && msg.room.rev < this.state.room.rev) return;
        // Les échéances d'un plateau porté par un joueur viennent avec ses vues.
        // Autre partie, ou plus de partie : les coups partis chez un porteur n'ont plus où aller.
        if (this.strayed.size && !sameMatch(this.state.room, msg.room)) {
          this.outbox = this.outbox.filter((p) => !this.strayed.has(p.id));
          this.strayed.clear();
        }
        if (msg.room && this.detour?.move && this.state.room) msg.room.afk = this.state.room.afk;
        this.emit({ room: msg.room, resumed: this.state.resumed + (this.state.room?.paused && !msg.room?.paused ? 1 : 0), ...(sameMatch(this.state.room, msg.room) ? {} : { game: null }) });
        break;
      case "game": {
        const cur = this.state.game;
        if (cur && msg.seq <= cur.seq && msg.events.length > 0) return;
        this.emit({ game: { seq: msg.seq, view: msg.state } });
        for (const fn of this.gameListeners) fn(msg.state, msg.events);
        if (msg.done !== undefined && this.strayed.size) this.caughtUp(msg.done);
        break;
      }
      case "ack": {
        this.link.answered(`a${msg.id}`, performance.now());
        // La partie venait de partir chez un joueur : le coup y va aussi, dès qu'elle se montre.
        if (!msg.ok && msg.code === "elsewhere") {
          if (this.outbox.some((p) => p.id === msg.id)) this.strayed.add(msg.id);
          break;
        }
        this.outbox = this.outbox.filter((p) => p.id !== msg.id);
        this.emit({});
        if (!msg.ok) for (const fn of this.errorListeners) fn(msg.code, msg.msg);
        break;
      }
      case "pong": {
        const sample = this.link.answered(`p${msg.n}`, performance.now());
        if (sample === null) return;
        this.clockOffset = msg.serverTime + sample / 2 - Date.now();
        // En partie, les sondes sont serrées ; le chiffre affiché, lui, garde son rythme.
        if (this.detour || performance.now() - this.shownAt < PING_INTERVAL_MS * 0.9) return;
        this.shownAt = performance.now();
        const prev = this.state.rtt;
        const rtt = prev === null ? sample : prev * 0.8 + sample * 0.2;
        const jitter = prev === null ? 0 : this.state.jitter * 0.8 + Math.abs(sample - prev) * 0.2;
        this.emit({ rtt, jitter });
        break;
      }
      case "error":
        for (const fn of this.errorListeners) fn(msg.code);
        break;
      case "admin":
        for (const fn of this.adminListeners) fn(msg.data);
        break;
      case "signal":
      case "ice":
      case "carry":
      case "spare":
        if (msg.t === "ice" || msg.t === "carry") this.carryKept.set(msg.t, msg);
        for (const fn of this.carryListeners) fn(msg);
        break;
      case "link":
        for (const fn of this.linkListeners) fn(msg);
        break;
      case "bye":
        break;
    }
  }

  private rawSend(msg: object): void {
    const data = JSON.stringify(msg);
    const ws = this.ws;
    this.sendLag.push(() => {
      if (ws && ws === this.ws && ws.readyState === WebSocket.OPEN) ws.send(data);
    });
  }

  /** Envoie une action de façon fiable : conservée jusqu'à l'ack, renvoyée après reconnexion. */
  act(action: ActionInput): number {
    if (action.t === "room.leave" && this.detour?.quit) {
      if (this.parting) return 0;
      this.parting = true;
      this.detour.quit(() => ((this.parting = false), this.send(action)));
      return 0;
    }
    return this.send(action);
  }

  private send(action: ActionInput): number {
    const id = this.tab.nextId++;
    this.persist();
    this.outbox.push({ id, action });
    this.emit({});
    if (this.state.status === "online" || (action.t === "game.move" && this.detour?.move)) this.post({ id, action });
    return id;
  }

  private post(p: PendingAction): void {
    this.link.sent(`a${p.id}`, performance.now());
    if (p.action.t === "game.move" && this.detour?.move) {
      this.strayed.add(p.id);
      return this.detour.move(p.id, p.action.move);
    }
    this.rawSend({ ...p.action, id: p.id });
  }

  /** Une partie temps réel tourne : le serveur m'envoie sans cesse quelque chose. */
  private get live(): boolean {
    const room = this.state.room;
    return this.state.status === "online" && !this.detour && room?.phase === "playing" && !room.paused && !!getGame(room.game).realtime;
  }

  private startPing(): void {
    this.stopPing();
    this.shownAt = this.pingAt = -Infinity;
    const tick = () => {
      const now = performance.now();
      if (now - this.pingAt >= (this.live ? PROBE_FAST_MS : PING_INTERVAL_MS) && !this.link.clogged) {
        this.pingAt = now;
        const n = ++this.pingN;
        this.link.sent(`p${n}`, now);
        this.rawSend({ t: "ping", n });
      }
      const health = this.detour?.health() ?? this.link.health(now);
      if (health !== this.state.health) this.emit({ health });
    };
    tick();
    this.pingTimer = window.setInterval(tick, 50);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }
}

export function wsUrl(): string {
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
}
