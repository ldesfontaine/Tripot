import {
  GAMES,
  GAME_IDS,
  GAME_TITLES,
  NAME_MAX,
  PLAYER_COLORS,
  currentColor,
  RECONNECT_GRACE_MS,
  defaultSettings,
  getGame,
  normalizeRoomCode,
  parseSettings,
  type Action,
  type AnySettings,
  type ErrorCode,
  type GameCtx,
  type GameId,
  type RoomView,
  type TableInfo,
} from "@tripot/shared";
import { nameLook } from "./accounts/accounts.js";
import type { Table } from "@tripot/shared/carry";
import type { Carriers, KeptCarry } from "./carry.js";
import { roomCode, shortId, token } from "./ids.js";
import { TokenBucket } from "./rateLimit.js";
import { GONE, scrubber } from "./scrub.js";

/** Espace entre deux coups automatiques, pour laisser les animations se jouer. */
/** Délai d'un joueur connecté mais endormi : assez pour se réveiller, pas assez pour bloquer la table. */
const ASLEEP_MS = 10_000;
const AUTO_GAP_MS = 800;
/** Partie en cours ou en pause : le salon est supprimé quand tout le monde est absent depuis une semaine. */
const ABANDONED_ROOM_MS = 7 * 24 * 3600_000;
/** Salle d'attente ou partie finie, rien à reprendre : une demi-journée, le temps que le lien resserve. */
const IDLE_ROOM_MS = 12 * 3600_000;
const RECENT_ACKS = 64;
/** Fiches d'invités gardées par salon, présents, partis et expulsés compris. */
const MAX_GUESTS = 40;
/** Demandes de reprise en attente, par salon et par adresse. */
const MAX_CLAIMS = 12;
const MAX_CLAIMS_PER_NET = 5;
/** Une demande dont la page ne donne plus signe de vie disparaît ; la réponse, elle, reste lisible un moment. */
const CLAIM_SILENT_MS = 30_000;
/** Une place prise sans que la page ouvre jamais sa connexion est rendue aussitôt. */
const NO_SHOW_MS = 20_000;

/** Tout ce que peut demander qui n'est pas administrateur. Le reste est refusé dans exec(), avant tout traitement. */
const ANYONE_MAY: ReadonlySet<Action["t"]> = new Set<Action["t"]>(["room.leave", "room.ready", "room.color", "room.chat", "room.link", "game.move"]);
/** Actions d'hôte qui touchent à l'accès : inscrites au journal d'administration. */
const DOOR_ACTIONS: ReadonlySet<Action["t"]> = new Set<Action["t"]>(["room.relink", "room.door", "room.kick", "room.admit", "room.close"]);

export type Rejection = { code: ErrorCode; msg?: string } | null;

/** Un joueur : une place par compte, la même depuis n'importe quel navigateur. */
export interface Session {
  id: string;
  /** Compte du joueur ; null pour une place d'avant les comptes, que son joueur n'a pas encore réclamée. */
  account: string | null;
  /** Invité sans compte : sa fiche dans le salon où il est. Cette place n'existe que dans ce salon. */
  guest: string | null;
  /** Invité dont la page ne s'est encore jamais connectée. */
  expected?: boolean;
  /** Onglet qui tient la place (numéro tiré par la page). */
  client: string | null;
  name: string;
  /** Couleur préférée, donnée si elle est libre. */
  color: number | null;
  roomCode: string | null;
  lastActionId: number;
  recentAcks: Map<number, Rejection>;
  connected: boolean;
  disconnectedAt: number;
  /** Débit du chat : 6 messages d'affilée, puis un toutes les 1,5 s. */
  chatBucket: TokenBucket;
  /** Débit des actions d'hôte journalisées. */
  doorBucket: TokenBucket;
}

/** Fiche d'un invité : elle dure autant que le salon, même quand sa place est libérée. */
export interface Guest {
  id: string;
  /** SHA-256 du jeton gardé dans le cookie de son navigateur. */
  hash: string;
  name: string;
  /** Sa place (Session) ; null s'il n'est plus dans le salon. */
  seat: string | null;
  /** Expulsé : ce navigateur ne revient pas. */
  banned: boolean;
  at: number;
  /** Adresse, pour les limites ; en mémoire seulement. */
  net?: string;
}

/** Quelqu'un, avec le lien mais un autre navigateur, demande la place d'un invité absent. En mémoire seulement. */
export interface Claim {
  id: string;
  hash: string;
  seat: string;
  net: string;
  refused: boolean;
  seenAt: number;
}

export interface Room {
  code: string;
  name: string;
  /** Joueurs partis en pleine partie, joués automatiquement (option « tour auto »). */
  departed: Set<string>;
  spectators: Set<string>;
  chat: { at: number; from: string; name: string; text: string }[];
  /** Jeton du lien d'invitation propre au salon. */
  salon: string;
  game: GameId;
  settings: AnySettings;
  phase: "lobby" | "playing";
  /** Numéro de la partie, augmenté à chaque lancement. */
  match: number;
  /** Hôte, toujours quelqu'un qui a le droit de mener (voir leads) ; vide quand il n'y en a plus : la salle attend. */
  hostId: string;
  /** Compte à qui revient le rôle d'hôte dès qu'il est là. */
  owner: string | null;
  /** Compte ordinaire qui menait ce salon avant que ce soit réservé aux administrateurs : il le garde jusqu'au bout. */
  elder: string | null;
  players: string[];
  /** Arrivés pendant une partie ou à une table pleine : assis dès que possible. */
  waiting: Set<string>;
  /** Plus de nouveaux invités. */
  closed: boolean;
  guests: Map<string, Guest>;
  claims: Map<string, Claim>;
  ready: Set<string>;
  colors: Map<string, number>;
  /** Comptes retirés par un administrateur : ils ne reviennent pas dans ce salon. */
  banned: Set<string>;
  rev: number;
  /** État de la partie en cours, opaque pour le cœur (seul le moteur du jeu le comprend). */
  state: unknown;
  seq: number;
  paused: boolean;
  pausedAt: number;
  /** Depuis quand la partie attend chaque joueur (tour automatique des absents). */
  awaitSince: Map<string, number>;
  /** Connectés mais endormis : leurs tours passent vite, jusqu'à leur prochaine action. */
  asleep: Set<string>;
  /** Dernier coup de chacun que la partie a traité, où qu'elle ait tourné : c'est ce qui dit à une page quels coups renvoyer. */
  done: Record<string, number>;
  lastAuto: number;
}

export interface LobbyHooks {
  roomChanged(room: Room): void;
  leftRoom(sessionId: string): void;
  gameChanged(room: Room, events: unknown[]): void;
  /** Cet invité n'a plus de place : sa connexion n'a plus lieu d'être. */
  guestOut?(sessionId: string, why: "left" | "kicked" | "room_closed"): void;
  /** À dire à quelqu'un qui a un compte et que l'hôte vient de sortir. */
  told?(sessionId: string, code: ErrorCode): void;
  /** Action d'hôte à inscrire au journal d'administration. */
  audit?(s: Session, action: Action["t"], target: string, ok: boolean): void;
  /** Quelque chose de persistant a changé. */
  dirty?(): void;
  /** Une exception dans un moteur de jeu : elle reste confinée à son salon. */
  failed?(where: string, error: unknown): void;
}

export interface LobbyOptions {
  maxRooms: number;
  /** Actions admin.* (le serveur détient comptes, invitations et journal). */
  adminHandler?: (s: Session, a: Extract<Action, { t: `admin.${string}` }>) => Rejection;
  isAdmin: (s: Session) => boolean;
  /** L'arbitre des parties portées par un joueur ; absent : elles sont toutes ici. */
  carry?: Carriers;
  /** Aller-retour d'un joueur avec le serveur (ms). */
  trip?: (session: string) => number | null;
  /** Pseudo réservé (celui d'un compte, ou un sosie) : aucun invité ne peut le prendre. */
  reserved?: (name: string) => boolean;
  now?: () => number;
  graceMs?: number;
  /** Entier uniforme dans [0, n) : CSPRNG en production, déterministe en test. */
  rng: (n: number) => number;
}

/** Message de chat : une ligne, sans caractères de contrôle. */
export function cleanChat(raw: string): string | null {
  const t = raw.normalize("NFC").replace(/[\p{C}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 300);
  return t || null;
}

/** Nom de salon : texte court, sans caractères de contrôle. */
export function cleanRoomName(raw: string): string | null {
  const n = raw.normalize("NFC").replace(/[\p{C}]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40);
  return n.length >= 1 ? n : null;
}

/** Les couleurs d'un salon repris : celles d'avant sont remplacées ; si deux tombent sur la même, la suivante prend une libre. */
function seatColors(saved: [string, number][]): Map<string, number> {
  const colors = new Map<string, number>();
  for (const [id, old] of saved) {
    const used = new Set(colors.values());
    const c = currentColor(old);
    colors.set(id, used.has(c) ? (PLAYER_COLORS.find((x) => !used.has(x)) ?? c) : c);
  }
  return colors;
}

/** Une partie commencée garde les couleurs de ses joueurs dans son état : celles d'avant sont remplacées, comme dans la salle. */
function recolored(state: unknown): unknown {
  const players = (state as { players?: { color: number }[] } | null)?.players;
  return players ? { ...(state as object), players: players.map((p) => ({ ...p, color: currentColor(p.color) })) } : state;
}

/** Logique pure des sessions, salons et parties (aucune E/S réseau) : testable unitairement. */
export class Lobby {
  readonly sessions = new Map<string, Session>();
  private readonly byAccount = new Map<string, Session>();
  readonly rooms = new Map<string, Room>();
  private readonly bySalon = new Map<string, Room>();

  constructor(
    private readonly hooks: LobbyHooks,
    private readonly opts: LobbyOptions,
  ) {}

  private now(): number {
    return this.opts.now?.() ?? Date.now();
  }

  private ctx(): GameCtx {
    return { rng: this.opts.rng, now: this.now() };
  }

  private dirty(): void {
    this.hooks.dirty?.();
  }

  private buckets(): Pick<Session, "chatBucket" | "doorBucket"> {
    return { chatBucket: new TokenBucket(6, 1 / 1.5, () => this.now()), doorBucket: new TokenBucket(20, 1 / 2, () => this.now()) };
  }

  private get grace(): number {
    return this.opts.graceMs ?? RECONNECT_GRACE_MS;
  }

  /**
   * La règle, à un seul endroit : seul un administrateur ouvre une salle, l'observe et la mène (jeu, réglages,
   * lancement, pause, lien, expulsion, fermeture). Ni un invité, ni un compte ordinaire. Seule exception : `room`,
   * si un compte ordinaire la menait déjà avant cette règle.
   */
  private leads(s: Session, room?: Room): boolean {
    return s.guest === null && s.account !== null && (this.opts.isAdmin(s) || (room !== undefined && room.elder === s.account));
  }

  /** Ce compte n'est plus administrateur : il ne mène et n'observe plus aucune salle. */
  demoted(account: string): void {
    const s = this.byAccount.get(account);
    for (const room of this.rooms.values()) {
      const watched = s !== undefined && room.spectators.delete(s.id);
      if (watched) s.roomCode = null;
      const concerned = watched || room.owner === account || room.elder === account || (s !== undefined && room.hostId === s.id);
      if (!concerned) continue;
      if (room.owner === account) room.owner = null;
      if (room.elder === account) room.elder = null;
      this.settleHost(room);
      this.bump(room);
    }
  }

  /** Le joueur de ce compte, créé s'il n'est nulle part. */
  sessionOf(account: string, name: string, color: number | null = null): Session {
    const known = this.byAccount.get(account);
    if (known) {
      known.color = color;
      this.rename(known, name);
      return known;
    }
    const s: Session = {
      id: shortId(),
      account,
      guest: null,
      client: null,
      name,
      color,
      roomCode: null,
      lastActionId: 0,
      recentAcks: new Map(),
      connected: true,
      disconnectedAt: 0,
      ...this.buckets(),
    };
    this.sessions.set(s.id, s);
    this.byAccount.set(account, s);
    this.dirty();
    return s;
  }

  find(account: string): Session | undefined {
    return this.byAccount.get(account);
  }

  /** Une place d'avant les comptes revient au compte que son joueur vient de créer. */
  claim(seat: string, account: string, name: string): boolean {
    const s = this.sessions.get(seat);
    if (!s || s.account !== null || s.guest !== null || this.byAccount.has(account)) return false;
    s.account = account;
    this.byAccount.set(account, s);
    // Il menait cette salle avant les comptes : il la mène encore.
    const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
    if (room?.hostId === s.id) room.owner = room.elder = account;
    this.rename(s, name);
    this.dirty();
    return true;
  }

  /** Nouvelle couleur préférée : prise tout de suite si la partie n'a pas commencé et qu'elle est libre. */
  recolor(account: string, color: number | null): void {
    const s = this.byAccount.get(account);
    if (!s) return;
    s.color = color;
    const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
    if (color === null || room?.phase !== "lobby" || !room.colors.has(s.id) || [...room.colors.values()].includes(color)) return;
    room.colors.set(s.id, color);
    this.bump(room);
  }

  roomBySalon(salon: string): Room | undefined {
    return this.bySalon.get(salon);
  }

  rename(s: Session, name: string): void {
    if (s.name === name) return;
    s.name = name;
    this.touch(s);
  }

  setConnected(s: Session, connected: boolean): void {
    s.connected = connected;
    if (connected) delete s.expected;
    const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
    if (!connected) s.disconnectedAt = this.now();
    // De retour : il a tout son temps, son absence ne compte pas comme de l'inactivité.
    else if (room?.awaitSince.has(s.id)) room.awaitSince.set(s.id, this.now());
    if (room && connected) {
      // Son joueur est revenu de lui-même : plus rien à reprendre.
      this.dropClaims(room, (c) => c.seat === s.id);
      this.settleHost(room);
    }
    this.touch(s);
  }

  private touch(s: Session): void {
    const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
    if (room) this.bump(room);
  }

  private bump(room: Room): void {
    this.opts.carry?.changed(room);
    room.rev++;
    this.hooks.roomChanged(room);
    this.dirty();
  }

  private commitGame(room: Room, state: unknown, events: unknown[]): void {
    room.state = state;
    room.seq++;
    this.hooks.gameChanged(room, events);
    this.dirty();
    // Qui la partie attend-elle maintenant ? (pour le tour automatique des absents)
    const waiting = new Set(getGame(room.game).engine?.waitingFor?.(state) ?? []);
    let changed = false;
    for (const id of [...room.awaitSince.keys()]) {
      if (!waiting.has(id)) {
        room.awaitSince.delete(id);
        changed = true;
      }
    }
    for (const id of waiting) {
      if (!room.awaitSince.has(id)) {
        room.awaitSince.set(id, this.now());
        changed = true;
      }
    }
    if (changed) this.bump(room);
  }

  /** Délai d'un tour automatique (réglages `afkSec` et `idleSec` du jeu, s'ils existent). 0 = jamais. */
  private autoDelay(room: Room, key: "afkSec" | "idleSec"): number {
    const sec = (room.settings as Partial<Record<typeof key, number>>)[key];
    return sec ? sec * 1000 : Number.POSITIVE_INFINITY;
  }

  /** Heure du tour automatique pour chaque joueur attendu : parti, déconnecté, ou connecté mais inactif. */
  private afkDeadlines(room: Room): Record<string, number> {
    const out: Record<string, number> = {};
    if (room.paused || room.state === null || this.opts.carry?.away(room)) return out;
    for (const [id, since] of room.awaitSince) {
      // Parti en cours de partie : joué tout de suite.
      if (room.departed.has(id)) {
        out[id] = since;
        continue;
      }
      const s = this.sessions.get(id);
      // Le délai court depuis son départ : on n'attend pas de nouveau à chacun de ses tours.
      const at = !s ? Number.POSITIVE_INFINITY : s.connected ? since + (room.asleep.has(id) ? ASLEEP_MS : this.autoDelay(room, "idleSec")) : Math.max(since, s.disconnectedAt + this.autoDelay(room, "afkSec"));
      if (Number.isFinite(at)) out[id] = at;
    }
    return out;
  }

  /**
   * Applique une action de façon idempotente. Retourne le refus (null = succès).
   * Une action déjà traitée renvoie son résultat d'origine sans être rejouée.
   */
  apply(s: Session, action: Action): Rejection {
    if (action.id <= s.lastActionId) return s.recentAcks.get(action.id) ?? null;
    let result: Rejection;
    try {
      result = this.exec(s, action);
    } catch (e) {
      this.hooks.failed?.(`${action.t} de ${s.name}`, e);
      result = { code: "internal" };
    }
    if (action.t === "game.move" && result?.code !== "elsewhere") {
      const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
      if (room) room.done[s.id] = action.id;
    }
    s.lastActionId = action.id;
    s.recentAcks.set(action.id, result);
    if (s.recentAcks.size > RECENT_ACKS) s.recentAcks.delete(s.recentAcks.keys().next().value as number);
    this.dirty();
    return result;
  }

  private exec(s: Session, a: Action): Rejection {
    const r = (code: ErrorCode, msg?: string): Rejection => ({ code, ...(msg ? { msg } : {}) });
    if (a.t.startsWith("admin.")) {
      const handle = this.opts.adminHandler;
      return handle && this.leads(s) ? handle(s, a as Extract<Action, { t: `admin.${string}` }>) : r("not_admin");
    }
    // Le code court se devine et ne change pas avec le lien : sans être administrateur, on entre par le lien.
    if ((a.t === "room.create" || a.t === "room.watch" || a.t === "room.join") && !this.leads(s)) return r("not_admin");
    switch (a.t) {
      case "room.watch": {
        const room = this.rooms.get(normalizeRoomCode(a.code) ?? "");
        if (!room) return r("room_not_found");
        if (s.roomCode) return r("already_in_room");
        if (this.opts.carry?.away(room)) return r("move_invalid", "Un joueur héberge cette partie : elle ne s'observe pas.");
        room.spectators.add(s.id);
        s.roomCode = room.code;
        this.bump(room);
        if (room.state !== null) this.hooks.gameChanged(room, []);
        return null;
      }
      case "room.create":
        return this.create(s, a.game);
      case "room.join":
        return this.join(s, a.code);
      case "room.leave":
        return this.leave(s);
    }
    const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
    if (!room) return r("not_in_room");
    if (!ANYONE_MAY.has(a.t) && !this.leads(s, room)) return r("not_host");
    if (a.t === "room.chat") {
      const text = cleanChat(a.text);
      if (!text) return r("bad_message");
      if (!s.chatBucket.take()) return r("rate_limited");
      room.chat.push({ at: this.now(), from: s.id, name: s.name, text });
      if (room.chat.length > 50) room.chat.shift();
      this.bump(room);
      return null;
    }
    // Un observateur regarde, il n'agit pas.
    if (room.spectators.has(s.id)) return r("move_invalid", "Tu observes cette partie : aucune action possible.");
    if (DOOR_ACTIONS.has(a.t)) return this.door(room, s, a);
    const seated = room.players.includes(s.id);
    switch (a.t) {
      case "game.move": {
        const engine = getGame(room.game).engine;
        if (!seated) return r("move_invalid", "Tu joueras la prochaine partie.");
        if (room.phase !== "playing" || !engine || room.state === null) return r("move_invalid", "Aucune partie en cours.");
        if (room.paused) return r("move_invalid", "La partie est en pause.");
        // Son coup n'est pas perdu : sa page le renvoie à celui qui porte.
        if (this.opts.carry?.away(room)) return r("elsewhere");
        const parsed = engine.moveSchema.safeParse(a.move);
        if (!parsed.success) return r("bad_message");
        const res = engine.apply(room.state, s.id, parsed.data, this.ctx());
        if (!res.ok) return r("move_invalid", res.error);
        // Il vient de jouer : son délai d'inactivité repart de zéro.
        room.awaitSince.delete(s.id);
        room.asleep.delete(s.id);
        this.commitGame(room, res.state, res.events);
        return null;
      }
      case "room.carrier":
      case "room.measure":
      case "room.link": {
        if (a.t !== "room.link" && room.hostId !== s.id) return r("not_host");
        const refusal = this.opts.carry ? this.opts.carry.act(room, s, a) : r("move_invalid");
        if (refusal) return refusal;
        break;
      }
      case "room.rename": {
        if (room.hostId !== s.id) return r("not_host");
        room.name = cleanRoomName(a.name) ?? room.name;
        break;
      }
      case "room.color": {
        if (!(PLAYER_COLORS as readonly number[]).includes(a.color)) return r("bad_message");
        if (room.phase !== "lobby" || !seated) return r("room_started");
        if (room.colors.get(s.id) === a.color) return null;
        if ([...room.colors.values()].includes(a.color)) return r("move_invalid", "Cette couleur est déjà prise.");
        s.color = a.color;
        room.colors.set(s.id, a.color);
        break;
      }
      case "room.pause": {
        if (room.hostId !== s.id) return r("not_host");
        if (room.phase !== "playing" || room.state === null) return r("move_invalid", "Aucune partie en cours.");
        if (!this.setPaused(room, a.paused)) return null;
        break;
      }
      case "room.ready":
        if (room.phase !== "lobby") return r("room_started");
        if (!seated) return r("room_full");
        if (a.ready) room.ready.add(s.id);
        else room.ready.delete(s.id);
        break;
      case "room.game": {
        if (room.hostId !== s.id) return r("not_host");
        if (room.phase !== "lobby") return r("room_started");
        if (room.game === a.game) return null;
        const settings = defaultSettings(a.game);
        if (room.players.length > settings.maxPlayers) return r("room_full");
        room.game = a.game;
        room.settings = settings;
        room.ready.clear();
        this.seatWaiting(room);
        break;
      }
      case "room.settings": {
        if (room.hostId !== s.id) return r("not_host");
        if (room.phase !== "lobby") return r("room_started");
        const res = parseSettings(room.game, a.settings, room.settings as never);
        if (!res.ok) return r("settings_invalid");
        if (room.players.length > res.value.maxPlayers) return r("settings_invalid");
        room.settings = res.value;
        room.ready.clear();
        this.seatWaiting(room);
        break;
      }
      case "room.start": {
        if (room.hostId !== s.id) return r("not_host");
        if (room.phase !== "lobby") return r("room_started");
        const everyoneReady = room.players.every((id) => id === room.hostId || room.ready.has(id));
        if (room.players.length < GAMES[room.game].minPlayers || !everyoneReady) return r("not_ready");
        const def = getGame(room.game);
        const refusal = def.canStart?.(room.settings as never, room.players.length);
        if (refusal) return r("not_ready", refusal);
        room.phase = "playing";
        room.match++;
        room.state = null;
        room.paused = false;
        room.departed.clear();
        room.done = {};
        const players = room.players.map((id) => ({
          id,
          name: this.sessions.get(id)?.name ?? "?",
          color: room.colors.get(id) ?? PLAYER_COLORS[0],
        }));
        this.bump(room);
        this.commitGame(room, (def.engine ?? def.realtime).create(players, room.settings as never, this.ctx()), []);
        this.opts.carry?.started(room, players);
        return null;
      }
      case "room.end":
        if (room.hostId !== s.id) return r("not_host");
        this.stopGame(room);
        break;
    }
    this.bump(room);
    return null;
  }

  /** Lien, porte, expulsion, reprise de place, fermeture : l'hôte seul, à un rythme humain, et journalisé. */
  private door(room: Room, s: Session, a: Action): Rejection {
    if (room.hostId !== s.id) return { code: "not_host" };
    if (!s.doorBucket.take()) return { code: "rate_limited" };
    let target = `${room.code} (${room.name})`;
    let refusal: Rejection = null;
    switch (a.t) {
      case "room.relink":
        this.relink(room);
        this.bump(room);
        break;
      case "room.door":
        if (room.closed === a.closed) return null;
        room.closed = a.closed;
        target += a.closed ? " : plus de nouveaux invités" : " : ouverte aux invités";
        this.bump(room);
        break;
      case "room.kick": {
        const who = this.sessions.get(a.player);
        if (!who || who === s || who.roomCode !== room.code) return { code: "move_invalid", msg: "Cette personne n'est plus dans la salle." };
        target = `${who.name} de ${target}`;
        this.expel(room, who);
        break;
      }
      case "room.admit": {
        const c = room.claims.get(a.claim);
        const who = c && !c.refused ? this.sessions.get(c.seat) : undefined;
        if (!c || !who) return { code: "move_invalid", msg: "Cette demande n'est plus d'actualité." };
        target = `place de ${who.name}, ${target} : ${a.ok ? "acceptée" : "refusée"}`;
        if (a.ok) refusal = this.admit(room, c, who);
        else Object.assign(c, { refused: true, seenAt: this.now() });
        this.bump(room);
        break;
      }
      case "room.close":
        this.deleteRoom(room, s.id);
        break;
    }
    this.hooks.audit?.(s, a.t, target, refusal === null);
    return refusal;
  }

  /** Nouveau lien : l'ancien ne permet plus d'entrer. Les invités déjà là gardent leur place. */
  private relink(room: Room): void {
    this.bySalon.delete(room.salon);
    room.salon = token(24);
    this.bySalon.set(room.salon, room);
    // Qui demandait une place avec l'ancien lien doit revenir avec le nouveau.
    this.dropClaims(room, () => true);
  }

  /** Pause ou reprise ; les échéances (enchères, chrono) reprennent là où elles en étaient. */
  private setPaused(room: Room, paused: boolean): boolean {
    if (room.paused === paused) return false;
    room.paused = paused;
    if (paused) {
      room.pausedAt = this.now();
      return true;
    }
    const engine = getGame(room.game).engine;
    // Portée par un joueur, la partie décale elle-même ses échéances.
    if (this.opts.carry?.away(room)) return true;
    if (engine?.shiftTime) this.commitGame(room, engine.shiftTime(room.state, this.now() - room.pausedAt), []);
    for (const id of room.awaitSince.keys()) room.awaitSince.set(id, this.now());
    return true;
  }

  /** La partie s'arrête, tout le monde revient au salon. */
  private stopGame(room: Room): void {
    room.phase = "lobby";
    room.state = null;
    room.paused = false;
    room.departed.clear();
    room.ready.clear();
    room.awaitSince.clear();
    room.asleep.clear();
    this.opts.carry?.stopped(room);
    this.seatWaiting(room);
  }

  // --- Partie portée par un joueur (voir carry.ts) ----------------------------------------------------

  /** Redit la salle à tout le monde. */
  refresh(room: Room): void {
    this.bump(room);
  }

  /** Un plateau et ce que la salle tient autour de lui, prêts à voyager. */
  tableOf(room: Room): Table {
    return {
      game: room.state, seq: room.seq, done: { ...room.done },
      since: Object.fromEntries(room.awaitSince), asleep: [...room.asleep], pausedAt: room.paused ? room.pausedAt : 0,
    };
  }

  /** La partie revient ici, dans cet état. `table` : un plateau, avec ses délais et le numéro des coups de chacun. */
  adopt(room: Room, state: unknown, table?: Table): void {
    if (room.state === null) return;
    room.state = state;
    if (table) {
      room.seq = Math.max(room.seq, table.seq);
      room.awaitSince = new Map(Object.entries(table.since));
      room.asleep = new Set(table.asleep);
      room.done = { ...table.done };
      if (room.paused) room.pausedAt = table.pausedAt || this.now();
    }
    this.bump(room);
    this.commitGame(room, state, []);
  }

  /** Une copie est arrivée de qui porte : elle est à enregistrer. */
  noted(): void {
    this.dirty();
  }

  /** Numéro le plus haut qu'on connaît à chacun, coup ou autre action. */
  numbers(room: Room): Record<string, number> {
    return Object.fromEntries(room.players.map((id) => [id, Math.max(room.done[id] ?? 0, this.sessions.get(id)?.lastActionId ?? 0)]));
  }

  /** Un mot de la table elle-même dans le chat. */
  say(room: Room, text: string): void {
    room.chat = [...room.chat, { at: this.now(), from: "", name: "Tripot", text }].slice(-50);
    this.bump(room);
  }

  /** Assied ceux qui attendent, dans l'ordre d'arrivée, tant qu'il y a des chaises. */
  private seatWaiting(room: Room): void {
    if (room.phase !== "lobby") return;
    for (const id of room.waiting) {
      if (room.players.length >= room.settings.maxPlayers) return;
      room.waiting.delete(id);
      const s = this.sessions.get(id);
      if (s) this.sit(room, s);
    }
  }

  /** Tous ceux qui ont une place, assis ou en attente. */
  private members(room: Room): Session[] {
    return [...room.players, ...room.waiting].flatMap((id) => this.sessions.get(id) ?? []);
  }

  /**
   * Qui mène la salle ? Celui qui l'a ouverte dès qu'il est là ; sinon l'hôte du moment, ou, s'il est absent
   * au-delà de la grâce, quelqu'un d'autre qui en a le droit. Jamais un invité : à défaut, la salle attend.
   */
  private settleHost(room: Room): void {
    const able = this.members(room).filter((m) => this.leads(m, room));
    const here = able.filter((m) => m.connected);
    const old = this.sessions.get(room.hostId);
    // Place d'avant les comptes, pas encore réclamée : son hôte garde la salle s'il n'y a personne d'autre pour elle.
    if (old && old.account === null && old.guest === null && !here.length) return;
    const now = able.find((m) => m.id === room.hostId);
    const lasting = now && (now.connected || this.now() - now.disconnectedAt <= this.grace);
    const host = here.find((m) => m.account === room.owner) ?? (lasting ? now : undefined) ?? here[0] ?? now ?? able[0];
    room.hostId = host?.id ?? "";
    room.owner ??= host?.account ?? null;
    room.ready.delete(room.hostId);
  }

  private create(s: Session, game: GameId): Rejection {
    if (s.roomCode) return { code: "already_in_room" };
    if (this.rooms.size >= this.opts.maxRooms) return { code: "server_full" };
    let code = roomCode();
    while (this.rooms.has(code)) code = roomCode();
    const room: Room = {
      code,
      name: `Salon de ${s.name}`,
      departed: new Set(),
      spectators: new Set(),
      chat: [],
      salon: token(24),
      game,
      settings: defaultSettings(game),
      phase: "lobby",
      match: 0,
      hostId: s.id,
      owner: s.account,
      elder: null,
      waiting: new Set(),
      closed: false,
      guests: new Map(),
      claims: new Map(),
      players: [],
      ready: new Set(),
      colors: new Map(),
      banned: new Set(),
      rev: 0,
      state: null,
      seq: 0,
      paused: false,
      pausedAt: 0,
      awaitSince: new Map(),
      asleep: new Set(),
      done: {},
      lastAuto: 0,
    };
    this.rooms.set(code, room);
    this.bySalon.set(room.salon, room);
    this.enter(room, s);
    return null;
  }

  /** Quelqu'un qui a un compte entre ; pendant une partie, il attend la suivante dans la salle. */
  join(s: Session, raw: string): Rejection {
    const code = normalizeRoomCode(raw);
    const room = code ? this.rooms.get(code) : undefined;
    if (!room) return { code: "room_not_found" };
    if (s.roomCode === room.code) return null;
    if (s.roomCode) return { code: "already_in_room" };
    if (s.account && room.banned.has(s.account)) return { code: "kicked" };
    const leads = this.leads(s, room);
    if (room.closed && !leads) return { code: "door_closed" };
    // Une salle sans hôte laisse toujours entrer qui peut la mener, même pleine.
    if (this.full(room) && !(room.hostId === "" && leads)) return { code: "room_full" };
    this.enter(room, s);
    return null;
  }

  private full(room: Room): boolean {
    return room.players.length + room.waiting.size >= room.settings.maxPlayers;
  }

  private enter(room: Room, s: Session): void {
    s.roomCode = room.code;
    room.waiting.add(s.id);
    this.seatWaiting(room);
    this.settleHost(room);
    this.bump(room);
  }

  private sit(room: Room, s: Session): void {
    const used = new Set(room.colors.values());
    const mine = s.color !== null && !used.has(s.color) ? s.color : undefined;
    room.colors.set(s.id, mine ?? PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[0]);
    room.players.push(s.id);
  }

  // --- Invités ---------------------------------------------------------------------

  private guestBy(room: Room, hash: string | null): Guest | undefined {
    return hash === null ? undefined : [...room.guests.values()].find((g) => g.hash === hash);
  }

  /** Ce navigateur est-il un invité, ou en demande-t-il la place ? Son jeton peut alors resservir. */
  knowsGuest(hash: string): boolean {
    return [...this.rooms.values()].some((r) => this.guestBy(r, hash) || [...r.claims.values()].some((c) => c.hash === hash));
  }

  hasSeat(hash: string): boolean {
    return [...this.rooms.values()].some((r) => !!this.guestBy(r, hash)?.seat);
  }

  /** La fiche de ce navigateur : dans ce salon s'il est donné, sinon la dernière qui a servi. */
  guestOf(hash: string | null, salon?: string): { room: Room; guest: Guest } | null {
    const room = salon ? this.bySalon.get(salon) : undefined;
    const all = [...this.rooms.values()].flatMap((r) => {
      const guest = this.guestBy(r, hash);
      return guest ? [{ room: r, guest }] : [];
    });
    return all.find((x) => x.room === room) ?? all.filter((x) => !x.guest.banned).sort((a, b) => b.guest.at - a.guest.at)[0] ?? null;
  }

  /** Invités assis ou en attente venus de cette adresse, tous salons confondus. */
  guestsFrom(net: string): number {
    return [...this.rooms.values()].reduce((n, r) => n + [...r.guests.values()].filter((g) => g.seat !== null && g.net === net).length, 0);
  }

  /** Pseudo libre dans ce salon : ni celui d'un compte, ni celui de quelqu'un qui est là, ni un sosie. */
  nameFree(room: Room, name: string, except: string | null = null): boolean {
    const look = nameLook(name);
    return !this.opts.reserved?.(name) && !this.members(room).some((m) => m.id !== except && nameLook(m.name) === look);
  }

  /** Le même pseudo, avec un numéro. */
  freeName(room: Room, name: string): string {
    if (this.nameFree(room, name)) return name;
    for (let k = 2; ; k++) {
      const end = ` ${k}`;
      const next = [...name].slice(0, NAME_MAX - end.length).join("").trim() + end;
      if (this.nameFree(room, next)) return next;
    }
  }

  /** Ce que montre le lien d'un salon à qui n'a pas de compte. */
  table(room: Room, hash: string | null): TableInfo | "kicked" {
    const g = this.guestBy(room, hash);
    if (g?.banned) return "kicked";
    const claim = [...room.claims.values()].find((c) => c.hash === hash);
    if (claim && !claim.refused) claim.seenAt = this.now();
    const host = this.sessions.get(room.hostId);
    const full = this.full(room);
    return {
      name: room.name,
      game: room.game,
      playing: room.phase === "playing",
      full,
      closed: room.closed,
      seat: g && (g.seat !== null || !full) ? g.name : null,
      away: this.members(room).filter((m) => m.guest !== null && !m.connected).map((m) => ({ id: m.id, name: m.name })),
      claim: claim ? { name: this.sessions.get(claim.seat)?.name ?? "?", refused: claim.refused } : null,
      host: host ? { name: host.name, here: host.connected } : null,
    };
  }

  /** Nouvel invité, ou le même navigateur qui choisit un autre pseudo après être sorti. Le pseudo est déjà vérifié. */
  welcome(room: Room, hash: string, name: string, net: string): void {
    const known = this.guestBy(room, hash);
    this.dropClaims(room, (c) => c.hash === hash);
    if (known?.seat) return;
    const g: Guest = known ?? { id: shortId(), hash, name, seat: null, banned: false, at: 0 };
    Object.assign(g, { name, net });
    room.guests.set(g.id, g);
    // Trop de fiches : on oublie d'abord ceux qui sont partis, puis les plus vieilles expulsions.
    const old = [...room.guests.values()].filter((x) => x.seat === null && x !== g).sort((a, b) => Number(a.banned) - Number(b.banned) || a.at - b.at);
    while (room.guests.size > MAX_GUESTS && old.length) room.guests.delete(old.shift()!.id);
    this.seatGuest(room, g);
  }

  private seatGuest(room: Room, g: Guest): Session {
    // Assis, il ne demande plus la place d'un autre : un navigateur n'en tient jamais deux.
    this.dropClaims(room, (c) => c.hash === g.hash);
    const s: Session = {
      id: shortId(),
      account: null,
      guest: g.id,
      client: null,
      name: g.name,
      color: null,
      roomCode: null,
      lastActionId: 0,
      recentAcks: new Map(),
      connected: false,
      expected: true,
      disconnectedAt: this.now(),
      ...this.buckets(),
    };
    this.sessions.set(s.id, s);
    g.seat = s.id;
    g.at = this.now();
    this.enter(room, s);
    return s;
  }

  /** L'invité de ce navigateur reprend sa place, ou en reçoit une s'il l'avait perdue faute d'être là. */
  resume(hash: string, net: string, salon?: string): Session | "unauthorized" | "kicked" | "room_full" {
    const found = this.guestOf(hash, salon);
    if (!found) return "unauthorized";
    const { room, guest } = found;
    if (guest.banned) return "kicked";
    guest.net = net;
    guest.at = this.now();
    const s = guest.seat ? this.sessions.get(guest.seat) : undefined;
    if (s) return s;
    if (this.full(room)) return "room_full";
    guest.name = this.freeName(room, guest.name);
    return this.seatGuest(room, guest);
  }

  /** Demande à reprendre la place d'un invité absent. Rien ne change avant l'accord de l'hôte. */
  claimSeat(room: Room, hash: string, seat: string, net: string): "seat_back" | "slow_down" | null {
    const who = this.sessions.get(seat);
    if (!who || who.guest === null || who.connected || who.roomCode !== room.code || this.guestBy(room, hash)?.seat) return "seat_back";
    this.dropClaims(room, (c) => c.hash === hash);
    const open = [...room.claims.values()].filter((c) => !c.refused);
    const from = (n: string) => open.filter((c) => c.net === n);
    if (from(net).length >= MAX_CLAIMS_PER_NET) return "slow_down";
    if (open.length >= MAX_CLAIMS) {
      // File pleine : l'adresse qui en a le plus cède sa dernière demande, si elle en a plus que celle-ci.
      const crowd = open.map((c) => from(c.net)).reduce((a, b) => (b.length > a.length ? b : a));
      if (crowd.length <= from(net).length + 1) return "slow_down";
      room.claims.delete(crowd.at(-1)!.id);
    }
    const c: Claim = { id: shortId(), hash, seat, net, refused: false, seenAt: this.now() };
    room.claims.set(c.id, c);
    this.bump(room);
    return null;
  }

  /** Un compte vient de prendre ce pseudo : les invités qui le portaient reçoivent un numéro. */
  yieldName(name: string): void {
    for (const room of this.rooms.values())
      for (const s of this.members(room)) {
        if (s.guest === null || nameLook(s.name) !== nameLook(name)) continue;
        const next = this.freeName(room, s.name);
        room.guests.get(s.guest)!.name = next;
        this.rename(s, next);
      }
  }

  dropClaim(room: Room, hash: string): void {
    if (this.dropClaims(room, (c) => c.hash === hash)) this.bump(room);
  }

  private dropClaims(room: Room, which: (c: Claim) => boolean): number {
    const gone = [...room.claims.values()].filter(which);
    for (const c of gone) room.claims.delete(c.id);
    return gone.length;
  }

  /** L'hôte a dit oui : la place passe à ce navigateur, l'ancien cookie ne vaut plus rien. */
  private admit(room: Room, c: Claim, who: Session): Rejection {
    const g = who.guest ? room.guests.get(who.guest) : undefined;
    if (!g || who.connected) return { code: "move_invalid", msg: "Son joueur est déjà revenu." };
    const own = this.guestBy(room, c.hash);
    if (own?.banned || own?.seat) {
      room.claims.delete(c.id);
      return { code: "move_invalid", msg: "Cette demande n'est plus d'actualité." };
    }
    if (own) room.guests.delete(own.id);
    g.hash = c.hash;
    g.net = c.net;
    g.at = this.now();
    // Le nouveau navigateur a tout le délai pour se connecter.
    who.disconnectedAt = this.now();
    this.dropClaims(room, (x) => x.seat === who.id || x.hash === c.hash);
    return null;
  }

  /** Expulsé : ni son compte, ni le navigateur de cet invité ne reviennent dans ce salon. */
  private expel(room: Room, s: Session): void {
    if (s.account) room.banned.add(s.account);
    this.leave(s, "kicked");
    if (s.account) this.hooks.told?.(s.id, "kicked");
  }

  /** La place d'un invité disparaît ; sa fiche reste, sauf s'il est parti de lui-même. */
  private unseat(room: Room, s: Session, why: "left" | "kicked" | "absent" | "room_closed"): void {
    const g = s.guest ? room.guests.get(s.guest) : undefined;
    this.dropClaims(room, (c) => c.seat === s.id || c.hash === g?.hash);
    this.sessions.delete(s.id);
    if (g) {
      g.seat = null;
      g.banned ||= why === "kicked";
      if (why === "left" || (why === "absent" && s.expected)) room.guests.delete(g.id);
    }
    if (why !== "absent") this.hooks.guestOut?.(s.id, why);
  }

  leave(s: Session, why: "left" | "kicked" | "absent" = "left"): Rejection {
    const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
    if (!room) return { code: "not_in_room" };
    if (room.spectators.delete(s.id)) {
      s.roomCode = null;
      this.hooks.leftRoom(s.id);
      this.bump(room);
      return null;
    }
    // Quitter une partie en cours : selon l'option du salon, tour automatique ou faillite.
    const rt = getGame(room.game).realtime;
    if (room.state !== null && rt && room.players.includes(s.id) && !rt.isOver(room.state)) rt.forfeit?.(room.state, s.id);
    const engine = getGame(room.game).engine;
    if (room.state !== null && engine && room.players.includes(s.id) && !engine.isOver(room.state)) {
      const mode = (room.settings as { leaveMode?: string }).leaveMode;
      if (mode !== "bankrupt" && engine.autoPlay && engine.waitingFor) {
        room.departed.add(s.id);
      } else if (engine.forfeit && !this.opts.carry?.away(room)) {
        const f = engine.forfeit(room.state, s.id, this.ctx());
        if (f) this.commitGame(room, f.state, f.events);
      }
    }
    room.players = room.players.filter((id) => id !== s.id);
    room.waiting.delete(s.id);
    room.ready.delete(s.id);
    room.colors.delete(s.id);
    s.roomCode = null;
    if (s.guest !== null) this.unseat(room, s, why);
    else this.hooks.leftRoom(s.id);
    if (room.players.length + room.waiting.size === 0) {
      this.deleteRoom(room);
      return null;
    }
    // Plus personne ne joue, mais on attend dans la salle : place aux suivants.
    if (room.players.length === 0 && room.phase === "playing") this.stopGame(room);
    else this.seatWaiting(room);
    // Parti de lui-même, il laisse la salle à qui prend la suite ; seulement absent, il la retrouvera.
    if (why !== "absent" && s.account !== null && room.owner === s.account) room.owner = null;
    this.settleHost(room);
    this.bump(room);
    return null;
  }

  // --- Administration ------------------------------------------------------------

  /** Action d'administration sur un salon. Retourne une description pour le journal, ou une erreur. */
  admin(action: "pause" | "resume" | "end" | "delete" | "kick" | "relink", code: string, player?: string, by?: string): { ok: boolean; target: string } {
    const room = this.rooms.get(code);
    if (!room) return { ok: false, target: code };
    const target = `${room.code} (${room.name})`;
    switch (action) {
      case "pause":
      case "resume":
        if (room.state === null || !this.setPaused(room, action === "pause")) return { ok: false, target };
        this.bump(room);
        return { ok: true, target };
      case "end":
        if (room.phase !== "playing") return { ok: false, target };
        this.stopGame(room);
        this.bump(room);
        return { ok: true, target };
      case "delete":
        this.deleteRoom(room, by);
        return { ok: true, target };
      case "kick": {
        const s = player ? this.sessions.get(player) : undefined;
        if (!s || s.roomCode !== room.code) return { ok: false, target };
        this.expel(room, s);
        return { ok: true, target: `${s.name} de ${target}` };
      }
      case "relink":
        this.relink(room);
        this.bump(room);
        return { ok: true, target };
    }
  }

  adminRooms() {
    return [...this.rooms.values()].map((r) => ({
      code: r.code,
      name: r.name,
      game: r.game,
      phase: r.phase,
      paused: r.paused,
      players: this.members(r).map((p) => ({ id: p.id, name: p.name, connected: p.connected, host: r.hostId === p.id, guest: p.guest !== null })),
    }));
  }

  /**
   * Supprime un salon et libère tous ceux qui y étaient, observateurs compris. Fiches et cookies d'invités meurent
   * avec lui. `by` : qui l'a voulu, les autres sont prévenus.
   */
  private deleteRoom(room: Room, by?: string): void {
    this.rooms.delete(room.code);
    this.bySalon.delete(room.salon);
    for (const id of [...room.players, ...room.waiting, ...room.spectators]) {
      const s = this.sessions.get(id);
      if (s) s.roomCode = null;
      if (s && s.guest !== null) {
        this.unseat(room, s, "room_closed");
        continue;
      }
      this.hooks.leftRoom(id);
      if (by !== undefined && id !== by) this.hooks.told?.(id, "room_closed");
    }
    this.dirty();
  }

  /** Échéances des parties (enchères, limite de temps). */
  tickGames(): void {
    for (const room of this.rooms.values()) this.guard(room, () => this.tickGame(room));
  }

  private tickGame(room: Room): void {
    const engine = getGame(room.game).engine;
    if (room.state === null || room.paused || !engine || this.opts.carry?.away(room)) return;
    const t = engine.tick?.(room.state, this.ctx());
    if (t) this.commitGame(room, t.state, t.events);
    // Joueur absent trop longtemps : la partie joue prudemment à sa place.
    if (!engine.autoPlay || this.now() - room.lastAuto < AUTO_GAP_MS) return;
    for (const [id, at] of Object.entries(this.afkDeadlines(room))) {
      if (this.now() < at) continue;
      const a = engine.autoPlay(room.state, id, this.ctx());
      if (a) {
        room.lastAuto = this.now();
        if (this.sessions.get(id)?.connected) room.asleep.add(id);
        this.commitGame(room, a.state, a.events);
        return;
      }
    }
  }

  /** Un moteur qui lève une exception met sa partie en pause : ni le serveur ni les autres salons ne tombent. */
  guard(room: Room, run: () => void): void {
    try {
      run();
    } catch (e) {
      this.hooks.failed?.(`partie ${room.game} du salon ${room.code}, mise en pause`, e);
      room.paused = true;
      room.pausedAt = this.now();
      this.bump(room);
    }
  }

  /** Une partie commencée et pas finie, en pause comprise. */
  private underway(room: Room): boolean {
    const { engine, realtime } = getGame(room.game);
    return room.state !== null && !((engine ?? realtime)?.isOver(room.state as never) ?? false);
  }

  /**
   * Nettoyage. En partie, la place d'un absent est gardée (reprise possible, y compris après un redémarrage).
   * En salle d'attente, il la perd après la grâce si d'autres sont là pour en profiter ; un salon que tout le
   * monde a quitté des yeux reste tel quel, son lien avec, jusqu'à sa fermeture.
   */
  sweep(): void {
    const now = this.now();
    const limit = now - this.grace;
    for (const room of [...this.rooms.values()]) {
      const members = this.members(room);
      const keep = this.underway(room) ? ABANDONED_ROOM_MS : IDLE_ROOM_MS;
      if (members.every((m) => !m.connected && m.disconnectedAt < now - keep)) {
        this.deleteRoom(room);
        continue;
      }
      if (this.dropClaims(room, (c) => c.seenAt < now - (c.refused ? 2 : 1) * CLAIM_SILENT_MS)) this.bump(room);
      const was = room.hostId;
      this.settleHost(room);
      if (room.hostId !== was) this.bump(room);
      // Un ping a vraiment bougé, ou vient d'être mesuré : on le montre.
      else if (room.players.some((id) => {
        const shown = this.pings.get(id) ?? null;
        return this.sessions.get(id)?.connected && this.pingOf(room, id) !== shown;
      })) this.bump(room);
    }
    for (const id of this.pings.keys()) if (!this.sessions.has(id)) this.pings.delete(id);
    for (const s of [...this.sessions.values()]) {
      if (s.expected && s.disconnectedAt < now - NO_SHOW_MS && !(s.roomCode && this.rooms.get(s.roomCode)?.phase === "playing" && this.rooms.get(s.roomCode)!.players.includes(s.id))) {
        this.drop(s);
        continue;
      }
      if (s.connected || s.disconnectedAt > limit) continue;
      const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
      if (room) {
        if (room.phase === "playing" && room.players.includes(s.id)) continue;
        // Personne pour le remplacer : on attend son retour, il n'y a que lui pour lancer.
        if (room.hostId === s.id) continue;
        if (!this.members(room).some((m) => m.connected)) continue;
      }
      this.drop(s);
    }
  }

  /** Absent depuis plus longtemps que la grâce, d'une salle où il n'a pas de partie en cours : il peut en changer. */
  mayMove(s: Session): boolean {
    const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
    return !!room && !s.connected && s.disconnectedAt < this.now() - this.grace && !(room.players.includes(s.id) && this.underway(room));
  }

  /** Compte désactivé : il quitte son salon. */
  dropAccount(account: string): void {
    const s = this.byAccount.get(account);
    if (s) this.drop(s);
  }

  /**
   * Compte supprimé : plus rien de lui dans les salles. Il en sort, ses messages s'effacent, une partie en cours l'appelle autrement. La salle qu'il
   * menait passe à un autre administrateur présent dedans ; sans personne pour la mener, elle ferme.
   */
  erase(account: string, name: string): void {
    const s = this.byAccount.get(account);
    const his = [...this.rooms.values()].filter((r) => r.owner === account || r.elder === account || (s !== undefined && r.hostId === s.id));
    for (const room of this.rooms.values()) {
      room.banned.delete(account);
      if (room.owner === account) room.owner = null;
      if (room.elder === account) room.elder = null;
      room.chat = room.chat.filter((m) => m.name !== name && m.from !== s?.id);
      if (s && room.state !== null) this.guard(room, () => this.unname(room, s.id));
      if (s) this.opts.carry?.forget(room, s.id, name, GONE);
    }
    if (s) this.drop(s);
    const alone = scrubber(name, account);
    for (const room of [...this.rooms.values()]) {
      if (his.includes(room) && !this.members(room).some((m) => this.leads(m, room))) {
        this.deleteRoom(room, "");
        continue;
      }
      if (his.includes(room)) this.settleHost(room);
      // « Salon de Ana », ou tout autre nom qui la cite.
      if (alone(room.name) !== room.name) room.name = `Salon de ${this.sessions.get(room.hostId)?.name ?? "personne"}`;
      room.chat = room.chat.map((m) => (m.from === "" ? { ...m, text: alone(m.text) } : m));
      this.bump(room);
    }
    this.dirty();
  }

  /** Une partie en cours garde le nom de ses joueurs : celui-ci le perd. */
  private unname(room: Room, id: string): void {
    const { engine, realtime } = getGame(room.game);
    if (realtime) {
      realtime.rename?.(room.state as never, id, GONE);
      return this.hooks.gameChanged(room, []);
    }
    const state = room.state as { players?: { id: string; name: string }[] };
    if (!engine || !state.players?.some((p) => p.id === id)) return;
    const next = { ...state, players: state.players.map((p) => (p.id === id ? { ...p, name: GONE } : p)) };
    // Partie portée par un joueur : ce n'est ici qu'une copie, personne ne l'attend.
    if (this.opts.carry?.away(room)) room.state = next;
    else this.commitGame(room, next, []);
  }

  drop(s: Session): void {
    if (s.roomCode) this.leave(s, "absent");
    this.sessions.delete(s.id);
    if (s.account) this.byAccount.delete(s.account);
    this.dirty();
  }

  /** Le salon tel que le voit `to` : le lien va à qui peut mener la salle, les demandes de reprise à son hôte. */
  view(room: Room, to?: Session): RoomView {
    return {
      code: room.code,
      name: room.name,
      departed: [...room.departed],
      spectators: [...room.spectators].map((id) => ({ id, name: this.sessions.get(id)?.name ?? "?" })),
      chat: room.chat.slice(-30),
      salon: to && !this.leads(to, room) ? "" : room.salon,
      closed: room.closed,
      claims: to && to.id === room.hostId ? [...room.claims.values()].filter((c) => !c.refused).map((c) => ({ id: c.id, name: this.sessions.get(c.seat)?.name ?? "?" })) : [],
      waiting: [...room.waiting].flatMap((id) => {
        const p = this.sessions.get(id);
        return p ? [{ id, name: p.name, connected: p.connected, host: room.hostId === id, guest: p.guest !== null }] : [];
      }),
      game: room.game,
      settings: room.settings,
      phase: room.phase,
      match: room.match,
      paused: room.paused,
      afk: this.afkDeadlines(room),
      carry: this.opts.carry?.view(room) ?? null,
      rev: room.rev,
      players: room.players.map((id) => {
        const p = this.sessions.get(id);
        return {
          id,
          name: p?.name ?? "?",
          color: room.colors.get(id) ?? PLAYER_COLORS[0],
          ready: room.ready.has(id),
          connected: p?.connected ?? false,
          host: room.hostId === id,
          guest: (p?.guest ?? null) !== null,
          ping: p?.connected ? this.pingOf(room, id) : null,
        };
      }),
    };
  }

  /** Ping montré dans chaque salle : il ne bouge que s'il a vraiment changé, pour ne pas renvoyer la salle pour quelques millisecondes. */
  private readonly pings = new Map<string, number>();
  private pingOf(room: Room, id: string): number | null {
    const ms = this.opts.carry?.pingOf(room, id) ?? this.opts.trip?.(id) ?? null;
    const was = this.pings.get(id);
    if (ms === null) return was ?? null;
    if (was !== undefined && Math.abs(ms - was) <= Math.max(8, was * 0.25)) return was;
    this.pings.set(id, Math.round(ms));
    return Math.round(ms);
  }

  // --- Persistance -----------------------------------------------------------

  snapshot(): LobbySnapshot {
    return {
      v: 2,
      sessions: [...this.sessions.values()].map((s) => ({
        id: s.id,
        account: s.account,
        guest: s.guest,
        ...(s.expected ? { expected: true } : {}),
        client: s.client,
        name: s.name,
        color: s.color,
        roomCode: s.roomCode,
        lastActionId: s.lastActionId,
        recentAcks: [...s.recentAcks.entries()],
      })),
      rooms: [...this.rooms.values()].map((r) => this.persistable(r)).map((r) => ({
        code: r.code,
        salon: r.salon,
        game: r.game,
        settings: r.settings,
        phase: r.phase,
        match: r.match,
        hostId: r.hostId,
        players: r.players,
        ready: [...r.ready],
        colors: [...r.colors.entries()],
        banned: [...r.banned],
        owner: r.owner,
        elder: r.elder,
        waiting: [...r.waiting],
        closed: r.closed,
        guests: [...r.guests.values()].map(({ net: _, ...g }) => g),
        rev: r.rev,
        done: r.done,
        carry: this.opts.carry?.keep(this.rooms.get(r.code)!) ?? null,
        state: r.state,
        seq: r.seq,
        paused: r.paused,
        pausedAt: r.pausedAt,
        name: r.name,
        departed: [...r.departed],
        spectators: [...r.spectators],
        chat: r.chat,
      })),
    };
  }

  /** Un match temps réel vit en mémoire seulement : sauvegardé, le salon repart en attente. */
  private persistable(r: Room): Room {
    const back = this.opts.carry?.saved(r);
    if (back) return { ...r, state: back.game, seq: Math.max(r.seq, back.seq), done: back.done, pausedAt: back.pausedAt || r.pausedAt };
    if (!getGame(r.game).realtime || r.state === null) return r;
    return { ...r, state: null, phase: "lobby", paused: false };
  }

  /** Salons dont le match temps réel doit avancer. */
  realtimeRooms(): Room[] {
    return [...this.rooms.values()].filter((r) => r.state !== null && r.phase === "playing" && !r.paused && getGame(r.game).realtime && !this.opts.carry?.away(r));
  }

  /** Restaure après redémarrage : tout le monde est « déconnecté » et peut reprendre sa place. */
  restore(snap: LobbySnapshot): void {
    const now = this.now();
    for (const x of snap.sessions) {
      const s: Session = { ...x, guest: x.guest ?? null, recentAcks: new Map(x.recentAcks), connected: false, disconnectedAt: now, ...this.buckets() };
      this.sessions.set(s.id, s);
      if (s.account) this.byAccount.set(s.account, s);
    }
    for (const x of snap.rooms) {
      // Une partie illisible ne doit pas empêcher les autres de revenir.
      try {
        this.restoreRoom(x, now);
      } catch (e) {
        this.hooks.failed?.(`restauration du salon ${x.code}`, e);
        this.rooms.delete(x.code);
        this.bySalon.delete(x.salon);
      }
    }
    // Personne ne reste rattaché à un salon qui ne le connaît pas : il verrait une partie figée.
    for (const s of this.sessions.values()) {
      const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
      if (!room?.players.includes(s.id) && !room?.waiting.has(s.id) && !room?.spectators.has(s.id)) s.roomCode = null;
      // Un invité n'est rien hors de son salon.
      if (s.guest !== null && (!s.roomCode || room?.guests.get(s.guest)?.seat !== s.id)) this.sessions.delete(s.id);
    }
    for (const room of this.rooms.values()) for (const id of room.spectators) if (!this.sessions.has(id)) room.spectators.delete(id);
  }

  private restoreRoom(x: LobbySnapshot["rooms"][number], now: number): void {
    if (!GAME_IDS.includes(x.game)) throw new Error(`jeu inconnu : ${String(x.game)}`);
    const { engine } = getGame(x.game);
    const settings = parseSettings(x.game, x.settings);
    const state = recolored(x.state !== null && engine?.upgrade ? engine.upgrade(x.state) : x.state);
    // Une place sans joueur connu bloquerait la salle : personne ne pourrait ni la tenir, ni l'en sortir.
    const here = (id: string) => {
      const s = this.sessions.get(id);
      return !!s && s.roomCode === x.code && (s.guest === null || !!x.guests?.some((g) => g.id === s.guest && g.seat === id));
    };
    const room: Room = {
      ...x,
      players: x.players.filter(here),
      settings: settings.ok ? settings.value : defaultSettings(x.game),
      state,
      match: x.match ?? 0,
      phase: x.state !== null && state === null ? "lobby" : x.phase,
      // Absent des sauvegardes d'avant la 0.6.1 : ces observateurs-là sortent du salon (voir restore).
      spectators: new Set(x.spectators ?? []),
      departed: new Set([...x.departed, ...(x.phase === "playing" ? x.players.filter((id) => !here(id)) : [])]),
      ready: new Set(x.ready.filter(here)),
      colors: seatColors(x.colors.filter(([id]) => here(id))),
      banned: new Set(x.banned ?? []),
      // Absents des sauvegardes d'avant les invités : l'hôte d'alors le reste, même sans être administrateur.
      elder: x.elder !== undefined ? x.elder : (this.sessions.get(x.hostId)?.account ?? null),
      owner: x.owner !== undefined ? x.owner : (this.sessions.get(x.hostId)?.account ?? null),
      waiting: new Set((x.waiting ?? []).filter(here)),
      closed: x.closed ?? false,
      guests: new Map((x.guests ?? []).map((g) => [g.id, { ...g, seat: g.seat && this.sessions.has(g.seat) ? g.seat : null }])),
      claims: new Map(),
      awaitSince: new Map(),
      asleep: new Set(),
      done: x.done ?? {},
      lastAuto: 0,
    };
    if (x.state !== null && state === null) {
      const text = `La partie en cours datait d'une version précédente de ${GAME_TITLES[x.game]} : elle ne peut pas continuer. Tout le monde est encore là, il suffit d'en relancer une.`;
      room.chat = [...room.chat, { at: now, from: "", name: "Tripot", text }].slice(-50);
    }
    if (room.state === null) room.paused = false;
    else {
      for (const id of engine?.waitingFor?.(room.state) ?? []) room.awaitSince.set(id, now);
      // Après un redémarrage, une partie reprend en pause : l'hôte relance quand tout le monde est là. Portée par un joueur, elle n'a pas cessé.
      if (!room.paused && !x.carry?.by) {
        room.paused = true;
        room.pausedAt = now;
      }
    }
    this.rooms.set(room.code, room);
    this.bySalon.set(room.salon, room);
    if (x.carry) this.opts.carry?.restored(room, x.carry);
    // Un match temps réel ne survit pas à un redémarrage : la salle est revenue en attente.
    this.seatWaiting(room);
  }
}

export interface LobbySnapshot {
  v: 2;
  sessions: (Omit<Session, "recentAcks" | "connected" | "disconnectedAt" | "chatBucket" | "doorBucket" | "guest"> & { recentAcks: [number, Rejection][]; guest?: string | null })[];
  rooms: (Omit<Room, "ready" | "colors" | "awaitSince" | "asleep" | "lastAuto" | "done" | "departed" | "spectators" | "match" | "banned" | "owner" | "elder" | "waiting" | "closed" | "guests" | "claims"> & {
    ready: string[];
    colors: [string, number][];
    departed: string[];
    spectators?: string[];
    /** Absent des sauvegardes d'avant les comptes. */
    banned?: string[];
    /** Absents des sauvegardes d'avant les invités. */
    owner?: string | null;
    elder?: string | null;
    waiting?: string[];
    closed?: boolean;
    guests?: Omit<Guest, "net">[];
    /** Absent des sauvegardes d'avant la 0.6.2. */
    match?: number;
    /** Absents des sauvegardes d'avant les parties portées par un joueur. */
    done?: Record<string, number>;
    carry?: KeptCarry | null;
  })[];
}
