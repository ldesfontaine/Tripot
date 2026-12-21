import {
  GAMES,
  RECONNECT_GRACE_MS,
  defaultSettings,
  normalizeRoomCode,
  parseSettings,
  type Action,
  type AnySettings,
  type ErrorCode,
  type GameId,
  type RoomView,
} from "@tripot/shared";
import { roomCode, shortId, token } from "./ids.js";

/** Couleurs joueurs : prune/orange/chauds + froids bleutés. Aucun vert ni teal. */
export const PLAYER_COLORS = [0xd96542, 0xb999c7, 0xe8b04a, 0xe0607e, 0x8c9cff, 0xf2e6d8, 0xc2417a, 0x9a6bff] as const;

export interface Session {
  id: string;
  resume: string;
  inviteId: string;
  name: string;
  roomCode: string | null;
  /** Dernier id d'action traité (idempotence). */
  lastActionId: number;
  /** Résultats récents, pour ré-acquitter à l'identique une action renvoyée. */
  recentAcks: Map<number, ErrorCode | null>;
  connected: boolean;
  disconnectedAt: number;
}

export interface Room {
  code: string;
  game: GameId;
  settings: AnySettings;
  phase: "lobby" | "playing";
  hostId: string;
  players: string[];
  ready: Set<string>;
  colors: Map<string, number>;
  rev: number;
}

export interface LobbyHooks {
  /** Un salon a changé : diffuser son état à ses membres. */
  roomChanged(room: Room): void;
  /** Une session n'est plus dans aucun salon. */
  leftRoom(sessionId: string): void;
}

const RECENT_ACKS = 64;

/** Logique pure des sessions et salons (aucune E/S) : testable unitairement. */
export class Lobby {
  readonly sessions = new Map<string, Session>();
  private readonly byResume = new Map<string, Session>();
  readonly rooms = new Map<string, Room>();

  constructor(
    private readonly hooks: LobbyHooks,
    private readonly opts: { maxRooms: number; now?: () => number; graceMs?: number } = { maxRooms: 50 },
  ) {}

  private now(): number {
    return this.opts.now?.() ?? Date.now();
  }

  createSession(inviteId: string, name: string): Session {
    const s: Session = {
      id: shortId(),
      resume: token(24),
      inviteId,
      name,
      roomCode: null,
      lastActionId: 0,
      recentAcks: new Map(),
      connected: true,
      disconnectedAt: 0,
    };
    this.sessions.set(s.id, s);
    this.byResume.set(s.resume, s);
    return s;
  }

  /** Reprend une session existante. Le jeton de reprise est lié à l'invitation qui l'a créée. */
  resumeSession(resume: string, inviteId: string): Session | null {
    const s = this.byResume.get(resume);
    if (!s || s.inviteId !== inviteId) return null;
    return s;
  }

  rename(s: Session, name: string): void {
    if (s.name === name) return;
    s.name = name;
    this.touch(s);
  }

  setConnected(s: Session, connected: boolean): void {
    s.connected = connected;
    if (!connected) s.disconnectedAt = this.now();
    this.touch(s);
  }

  private touch(s: Session): void {
    const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
    if (room) this.bump(room);
  }

  private bump(room: Room): void {
    room.rev++;
    this.hooks.roomChanged(room);
  }

  /**
   * Applique une action de façon idempotente. Retourne le code d'erreur (null = succès).
   * Une action déjà traitée renvoie son résultat d'origine sans être rejouée.
   */
  apply(s: Session, action: Action): ErrorCode | null {
    if (action.id <= s.lastActionId) return s.recentAcks.get(action.id) ?? null;
    const result = this.exec(s, action);
    s.lastActionId = action.id;
    s.recentAcks.set(action.id, result);
    if (s.recentAcks.size > RECENT_ACKS) s.recentAcks.delete(s.recentAcks.keys().next().value as number);
    return result;
  }

  private exec(s: Session, a: Action): ErrorCode | null {
    switch (a.t) {
      case "room.create":
        return this.create(s, a.game);
      case "room.join":
        return this.join(s, a.code);
      case "room.leave":
        return this.leave(s);
    }
    const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
    if (!room) return "not_in_room";
    switch (a.t) {
      case "room.ready":
        if (room.phase !== "lobby") return "room_started";
        if (a.ready) room.ready.add(s.id);
        else room.ready.delete(s.id);
        break;
      case "room.game": {
        if (room.hostId !== s.id) return "not_host";
        if (room.phase !== "lobby") return "room_started";
        if (room.game === a.game) return null;
        const settings = defaultSettings(a.game);
        if (room.players.length > settings.maxPlayers) return "room_full";
        room.game = a.game;
        room.settings = settings;
        room.ready.clear();
        break;
      }
      case "room.settings": {
        if (room.hostId !== s.id) return "not_host";
        if (room.phase !== "lobby") return "room_started";
        const res = parseSettings(room.game, a.settings, room.settings as never);
        if (!res.ok) return "settings_invalid";
        if (room.players.length > res.value.maxPlayers) return "settings_invalid";
        room.settings = res.value;
        room.ready.clear();
        break;
      }
      case "room.start": {
        if (room.hostId !== s.id) return "not_host";
        if (room.phase !== "lobby") return "room_started";
        const everyoneReady = room.players.every((id) => id === room.hostId || room.ready.has(id));
        if (room.players.length < GAMES[room.game].minPlayers || !everyoneReady) return "not_ready";
        room.phase = "playing";
        break;
      }
      case "room.end":
        if (room.hostId !== s.id) return "not_host";
        room.phase = "lobby";
        room.ready.clear();
        break;
    }
    this.bump(room);
    return null;
  }

  private create(s: Session, game: GameId): ErrorCode | null {
    if (s.roomCode) return "already_in_room";
    if (this.rooms.size >= this.opts.maxRooms) return "server_full";
    let code = roomCode();
    while (this.rooms.has(code)) code = roomCode();
    const room: Room = {
      code,
      game,
      settings: defaultSettings(game),
      phase: "lobby",
      hostId: s.id,
      players: [],
      ready: new Set(),
      colors: new Map(),
      rev: 0,
    };
    this.rooms.set(code, room);
    this.addPlayer(room, s);
    return null;
  }

  private join(s: Session, raw: string): ErrorCode | null {
    const code = normalizeRoomCode(raw);
    const room = code ? this.rooms.get(code) : undefined;
    if (!room) return "room_not_found";
    if (s.roomCode === room.code) return null;
    if (s.roomCode) return "already_in_room";
    if (room.phase !== "lobby") return "room_started";
    if (room.players.length >= room.settings.maxPlayers) return "room_full";
    this.addPlayer(room, s);
    return null;
  }

  private addPlayer(room: Room, s: Session): void {
    const used = new Set(room.colors.values());
    room.colors.set(s.id, PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[0]);
    room.players.push(s.id);
    s.roomCode = room.code;
    this.bump(room);
  }

  leave(s: Session): ErrorCode | null {
    const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
    if (!room) return "not_in_room";
    room.players = room.players.filter((id) => id !== s.id);
    room.ready.delete(s.id);
    room.colors.delete(s.id);
    s.roomCode = null;
    this.hooks.leftRoom(s.id);
    if (room.players.length === 0) {
      this.rooms.delete(room.code);
      return null;
    }
    if (room.hostId === s.id) {
      // L'hôte part : la main passe au premier joueur connecté (sinon au premier tout court).
      room.hostId = room.players.find((id) => this.sessions.get(id)?.connected) ?? room.players[0]!;
      room.ready.delete(room.hostId);
    }
    this.bump(room);
    return null;
  }

  /** Supprime les sessions déconnectées depuis plus que la période de grâce. */
  sweep(): Session[] {
    const limit = this.now() - (this.opts.graceMs ?? RECONNECT_GRACE_MS);
    const dropped: Session[] = [];
    for (const s of this.sessions.values()) {
      if (s.connected || s.disconnectedAt > limit) continue;
      if (s.roomCode) this.leave(s);
      this.drop(s);
      dropped.push(s);
    }
    return dropped;
  }

  drop(s: Session): void {
    if (s.roomCode) this.leave(s);
    this.sessions.delete(s.id);
    this.byResume.delete(s.resume);
  }

  view(room: Room): RoomView {
    return {
      code: room.code,
      game: room.game,
      settings: room.settings,
      phase: room.phase,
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
        };
      }),
    };
  }
}
