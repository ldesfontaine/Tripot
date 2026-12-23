import {
  LagQueue,
  NO_LAG,
  PING_INTERVAL_MS,
  PROTOCOL_VERSION,
  sameMatch,
  type ActionInput,
  type AdminView,
  type ErrorCode,
  type LagConfig,
  type RoomView,
  type ServerMessage,
} from "@tripot/shared";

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
  /** RTT lissé (ms), null tant qu'inconnu. */
  rtt: number | null;
  /** Gigue mesurée (écart moyen du RTT, ms). */
  jitter: number;
  /** Aucun pong depuis longtemps : lien dégradé. */
  stalled: boolean;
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

export type SentLink = Extract<ServerMessage, { t: "link" }>;

export class GameClient {
  state: ClientState = {
    status: "connecting",
    fatal: null,
    playerId: null,
    name: null,
    room: null,
    rtt: null,
    jitter: 0,
    stalled: false,
    pending: [],
    game: null,
    admin: false,
    guest: false,
  };

  private ws: WebSocket | null = null;
  private outbox: PendingAction[] = [];
  private readonly tab = loadTab();
  private attempt = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private pingN = 0;
  private pingSent = new Map<number, number>();
  private lastPong = 0;
  private readonly listeners = new Set<(s: ClientState) => void>();
  private readonly errorListeners = new Set<(code: ErrorCode, msg?: string) => void>();
  private readonly binaryListeners = new Set<(data: Uint8Array) => void>();
  private readonly adminListeners = new Set<(data: AdminView) => void>();
  private readonly linkListeners = new Set<(link: SentLink) => void>();
  private readonly gameListeners = new Set<(view: unknown, events: unknown[]) => void>();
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
    const ws = this.ws;
    if (!ws || this.state.status !== "online") return;
    this.sendLag.push(() => {
      if (ws === this.ws && ws.readyState === WebSocket.OPEN) ws.send(data);
    });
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
    this.emit({ status: "reconnecting" });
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
          this.outbox = this.outbox.filter((p) => p.id > msg.lastAck);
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
        this.emit({ status: "online", fatal: null, playerId: msg.playerId, name: msg.name, admin: msg.admin, guest: msg.guest });
        for (const p of this.outbox) this.rawSend({ ...p.action, id: p.id });
        this.startPing();
        break;
      }
      case "room":
        if (msg.room && this.state.room && msg.room.code === this.state.room.code && msg.room.rev < this.state.room.rev) return;
        this.emit({ room: msg.room, ...(sameMatch(this.state.room, msg.room) ? {} : { game: null }) });
        break;
      case "game": {
        const cur = this.state.game;
        if (cur && msg.seq <= cur.seq && msg.events.length > 0) return;
        this.emit({ game: { seq: msg.seq, view: msg.state } });
        for (const fn of this.gameListeners) fn(msg.state, msg.events);
        break;
      }
      case "ack": {
        this.outbox = this.outbox.filter((p) => p.id !== msg.id);
        this.emit({});
        if (!msg.ok) for (const fn of this.errorListeners) fn(msg.code, msg.msg);
        break;
      }
      case "pong": {
        const sent = this.pingSent.get(msg.n);
        this.pingSent.delete(msg.n);
        if (sent === undefined) return;
        const sample = performance.now() - sent;
        this.clockOffset = msg.serverTime + sample / 2 - Date.now();
        this.lastPong = performance.now();
        const prev = this.state.rtt;
        const rtt = prev === null ? sample : prev * 0.8 + sample * 0.2;
        const jitter = prev === null ? 0 : this.state.jitter * 0.8 + Math.abs(sample - prev) * 0.2;
        this.emit({ rtt, jitter, stalled: false });
        break;
      }
      case "error":
        for (const fn of this.errorListeners) fn(msg.code);
        break;
      case "admin":
        for (const fn of this.adminListeners) fn(msg.data);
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
    const id = this.tab.nextId++;
    this.persist();
    this.outbox.push({ id, action });
    this.emit({});
    if (this.state.status === "online") this.rawSend({ ...action, id });
    return id;
  }

  private startPing(): void {
    this.stopPing();
    this.lastPong = performance.now();
    const tick = () => {
      const n = ++this.pingN;
      this.pingSent.set(n, performance.now());
      if (this.pingSent.size > 16) this.pingSent.delete(this.pingSent.keys().next().value as number);
      this.rawSend({ t: "ping", n });
      const stalled = performance.now() - this.lastPong > PING_INTERVAL_MS * 2.5;
      if (stalled !== this.state.stalled) this.emit({ stalled });
    };
    tick();
    this.pingTimer = window.setInterval(tick, PING_INTERVAL_MS);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }
}

export function wsUrl(): string {
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
}
