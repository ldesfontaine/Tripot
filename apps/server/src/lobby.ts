import {
  GAMES,
  GAME_IDS,
  GAME_TITLES,
  PLAYER_COLORS,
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
} from "@tripot/shared";
import { roomCode, shortId, token } from "./ids.js";
import { TokenBucket } from "./rateLimit.js";

/** Espace entre deux coups automatiques, pour laisser les animations se jouer. */
/** Délai d'un joueur connecté mais endormi : assez pour se réveiller, pas assez pour bloquer la table. */
const ASLEEP_MS = 10_000;
const AUTO_GAP_MS = 800;
/** Un salon dont tous les joueurs sont absents depuis ce délai est supprimé. */
const ABANDONED_ROOM_MS = 12 * 3600_000;
/** Même chose pour une partie finie : il n'y a plus rien à reprendre. */
const FINISHED_ROOM_MS = 30 * 60_000;
const RECENT_ACKS = 64;

export type Rejection = { code: ErrorCode; msg?: string } | null;

/** Un joueur : une place par compte, la même depuis n'importe quel navigateur. */
export interface Session {
  id: string;
  /** Compte du joueur ; null pour une place d'avant les comptes, que son joueur n'a pas encore réclamée. */
  account: string | null;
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
  hostId: string;
  players: string[];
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
  lastAuto: number;
}

export interface LobbyHooks {
  roomChanged(room: Room): void;
  leftRoom(sessionId: string): void;
  gameChanged(room: Room, events: unknown[]): void;
  /** Quelque chose de persistant a changé. */
  dirty?(): void;
  /** Une exception dans un moteur de jeu : elle reste confinée à son salon. */
  failed?(where: string, error: unknown): void;
}

export interface LobbyOptions {
  maxRooms: number;
  /** Actions admin.* (le serveur détient comptes, invitations et journal). */
  adminHandler?: (s: Session, a: Extract<Action, { t: `admin.${string}` }>) => Rejection;
  /** Qui peut observer une partie (administrateurs). */
  canWatch?: (s: Session) => boolean;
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

  private chatBucket(): TokenBucket {
    return new TokenBucket(6, 1 / 1.5, () => this.now());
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
      client: null,
      name,
      color,
      roomCode: null,
      lastActionId: 0,
      recentAcks: new Map(),
      connected: true,
      disconnectedAt: 0,
      chatBucket: this.chatBucket(),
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
    if (!s || s.account !== null || this.byAccount.has(account)) return false;
    s.account = account;
    this.byAccount.set(account, s);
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
    const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
    if (!connected) s.disconnectedAt = this.now();
    // De retour : il a tout son temps, son absence ne compte pas comme de l'inactivité.
    else if (room?.awaitSince.has(s.id)) room.awaitSince.set(s.id, this.now());
    this.touch(s);
  }

  private touch(s: Session): void {
    const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
    if (room) this.bump(room);
  }

  private bump(room: Room): void {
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
    if (room.paused || room.state === null) return out;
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
      return handle ? handle(s, a as Extract<Action, { t: `admin.${string}` }>) : r("not_admin");
    }
    switch (a.t) {
      case "room.watch": {
        if (!this.opts.canWatch?.(s)) return r("not_admin");
        const room = this.rooms.get(normalizeRoomCode(a.code) ?? "");
        if (!room) return r("room_not_found");
        if (s.roomCode) return r("already_in_room");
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
    switch (a.t) {
      case "game.move": {
        const engine = getGame(room.game).engine;
        if (room.phase !== "playing" || !engine || room.state === null) return r("move_invalid", "Aucune partie en cours.");
        if (room.paused) return r("move_invalid", "La partie est en pause.");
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
      case "room.rename": {
        if (room.hostId !== s.id) return r("not_host");
        room.name = cleanRoomName(a.name) ?? room.name;
        break;
      }
      case "room.relink": {
        if (room.hostId !== s.id) return r("not_host");
        this.relink(room);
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
        const players = room.players.map((id) => ({
          id,
          name: this.sessions.get(id)?.name ?? "?",
          color: room.colors.get(id) ?? PLAYER_COLORS[0],
        }));
        this.bump(room);
        this.commitGame(room, (def.engine ?? def.realtime).create(players, room.settings as never, this.ctx()), []);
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

  /** Nouveau lien : l'ancien ne permet plus d'entrer. Les invités déjà là gardent leur place. */
  private relink(room: Room): void {
    this.bySalon.delete(room.salon);
    room.salon = token(24);
    this.bySalon.set(room.salon, room);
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
      lastAuto: 0,
    };
    this.rooms.set(code, room);
    this.bySalon.set(room.salon, room);
    this.addPlayer(room, s);
    return null;
  }

  join(s: Session, raw: string): Rejection {
    const code = normalizeRoomCode(raw);
    const room = code ? this.rooms.get(code) : undefined;
    if (!room) return { code: "room_not_found" };
    if (s.roomCode === room.code) return null;
    if (s.roomCode) return { code: "already_in_room" };
    if (s.account && room.banned.has(s.account)) return { code: "kicked" };
    if (room.phase !== "lobby") return { code: "room_started" };
    if (room.players.length >= room.settings.maxPlayers) return { code: "room_full" };
    this.addPlayer(room, s);
    return null;
  }

  private addPlayer(room: Room, s: Session): void {
    const used = new Set(room.colors.values());
    const mine = s.color !== null && !used.has(s.color) ? s.color : undefined;
    room.colors.set(s.id, mine ?? PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[0]);
    room.players.push(s.id);
    s.roomCode = room.code;
    this.bump(room);
  }

  leave(s: Session): Rejection {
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
    if (room.state !== null && rt && !rt.isOver(room.state)) rt.forfeit?.(room.state, s.id);
    const engine = getGame(room.game).engine;
    if (room.state !== null && engine && !engine.isOver(room.state)) {
      const mode = (room.settings as { leaveMode?: string }).leaveMode;
      if (mode !== "bankrupt" && engine.autoPlay && engine.waitingFor) {
        room.departed.add(s.id);
      } else if (engine.forfeit) {
        const f = engine.forfeit(room.state, s.id, this.ctx());
        if (f) this.commitGame(room, f.state, f.events);
      }
    }
    room.players = room.players.filter((id) => id !== s.id);
    room.ready.delete(s.id);
    room.colors.delete(s.id);
    s.roomCode = null;
    this.hooks.leftRoom(s.id);
    if (room.players.length === 0) {
      this.deleteRoom(room);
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

  // --- Administration ------------------------------------------------------------

  /** Action d'administration sur un salon. Retourne une description pour le journal, ou une erreur. */
  admin(action: "pause" | "resume" | "end" | "delete" | "kick" | "relink", code: string, player?: string): { ok: boolean; target: string } {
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
        this.deleteRoom(room);
        return { ok: true, target };
      case "kick": {
        const s = player ? this.sessions.get(player) : undefined;
        if (!s || s.roomCode !== room.code) return { ok: false, target };
        // Un joueur expulsé ne revient pas dans ce salon, ni par son lien ni par son code.
        if (s.account) room.banned.add(s.account);
        this.leave(s);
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
      players: r.players.map((id) => {
        const p = this.sessions.get(id);
        return { id, name: p?.name ?? "?", connected: p?.connected ?? false, host: r.hostId === id };
      }),
    }));
  }

  /** Supprime un salon et libère tous ceux qui y étaient, observateurs compris. */
  private deleteRoom(room: Room): void {
    for (const id of [...room.players, ...room.spectators]) {
      const s = this.sessions.get(id);
      if (s) s.roomCode = null;
      this.hooks.leftRoom(id);
    }
    this.rooms.delete(room.code);
    this.bySalon.delete(room.salon);
    this.dirty();
  }

  /** Échéances des parties (enchères, limite de temps). */
  tickGames(): void {
    for (const room of this.rooms.values()) this.guard(room, () => this.tickGame(room));
  }

  private tickGame(room: Room): void {
    const engine = getGame(room.game).engine;
    if (room.state === null || room.paused || !engine) return;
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

  /**
   * Nettoyage : en salon d'attente, un déconnecté perd sa place après la période de grâce.
   * En partie, sa place est gardée (reprise possible, y compris après redémarrage du serveur).
   */
  sweep(): void {
    const now = this.now();
    const limit = now - (this.opts.graceMs ?? RECONNECT_GRACE_MS);
    for (const room of [...this.rooms.values()]) {
      const members = room.players.map((id) => this.sessions.get(id));
      const { engine, realtime } = getGame(room.game);
      const over = room.state !== null && ((engine ?? realtime)?.isOver(room.state as never) ?? false);
      const keep = over ? FINISHED_ROOM_MS : ABANDONED_ROOM_MS;
      if (members.every((m) => !m || (!m.connected && m.disconnectedAt < now - keep))) {
        this.deleteRoom(room);
      }
    }
    for (const s of this.sessions.values()) {
      if (s.connected || s.disconnectedAt > limit) continue;
      const room = s.roomCode ? this.rooms.get(s.roomCode) : undefined;
      if (room?.phase === "playing") continue;
      this.drop(s);
    }
  }

  /** Compte désactivé : il quitte son salon. */
  dropAccount(account: string): void {
    const s = this.byAccount.get(account);
    if (s) this.drop(s);
  }

  drop(s: Session): void {
    if (s.roomCode) this.leave(s);
    this.sessions.delete(s.id);
    if (s.account) this.byAccount.delete(s.account);
    this.dirty();
  }

  view(room: Room): RoomView {
    return {
      code: room.code,
      name: room.name,
      departed: [...room.departed],
      spectators: [...room.spectators].map((id) => ({ id, name: this.sessions.get(id)?.name ?? "?" })),
      chat: room.chat.slice(-30),
      salon: room.salon,
      game: room.game,
      settings: room.settings,
      phase: room.phase,
      match: room.match,
      paused: room.paused,
      afk: this.afkDeadlines(room),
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

  // --- Persistance -----------------------------------------------------------

  snapshot(): LobbySnapshot {
    return {
      v: 2,
      sessions: [...this.sessions.values()].map((s) => ({
        id: s.id,
        account: s.account,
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
        rev: r.rev,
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
    if (!getGame(r.game).realtime || r.state === null) return r;
    return { ...r, state: null, phase: "lobby", paused: false };
  }

  /** Salons dont le match temps réel doit avancer. */
  realtimeRooms(): Room[] {
    return [...this.rooms.values()].filter((r) => r.state !== null && r.phase === "playing" && !r.paused && getGame(r.game).realtime);
  }

  /** Restaure après redémarrage : tout le monde est « déconnecté » et peut reprendre sa place. */
  restore(snap: LobbySnapshot): void {
    const now = this.now();
    for (const x of snap.sessions) {
      const s: Session = { ...x, recentAcks: new Map(x.recentAcks), connected: false, disconnectedAt: now, chatBucket: this.chatBucket() };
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
      if (!room?.players.includes(s.id) && !room?.spectators.has(s.id)) s.roomCode = null;
    }
    for (const room of this.rooms.values()) for (const id of room.spectators) if (!this.sessions.has(id)) room.spectators.delete(id);
  }

  private restoreRoom(x: LobbySnapshot["rooms"][number], now: number): void {
    if (!GAME_IDS.includes(x.game)) throw new Error(`jeu inconnu : ${String(x.game)}`);
    const { engine } = getGame(x.game);
    const settings = parseSettings(x.game, x.settings);
    const state = x.state !== null && engine?.upgrade ? engine.upgrade(x.state) : x.state;
    const room: Room = {
      ...x,
      settings: settings.ok ? settings.value : defaultSettings(x.game),
      state,
      match: x.match ?? 0,
      phase: x.state !== null && state === null ? "lobby" : x.phase,
      // Absent des sauvegardes d'avant la 0.6.1 : ces observateurs-là sortent du salon (voir restore).
      spectators: new Set(x.spectators ?? []),
      departed: new Set(x.departed),
      ready: new Set(x.ready),
      colors: new Map(x.colors),
      banned: new Set(x.banned ?? []),
      awaitSince: new Map(),
      asleep: new Set(),
      lastAuto: 0,
    };
    if (x.state !== null && state === null) {
      const text = `La partie en cours datait d'une version précédente de ${GAME_TITLES[x.game]} : elle ne peut pas continuer. Tout le monde est encore là, il suffit d'en relancer une.`;
      room.chat = [...room.chat, { at: now, from: "", name: "Tripot", text }].slice(-50);
    }
    if (room.state === null) room.paused = false;
    else {
      for (const id of engine?.waitingFor?.(room.state) ?? []) room.awaitSince.set(id, now);
      // Après un redémarrage, une partie reprend en pause : l'hôte relance quand tout le monde est là.
      if (!room.paused) {
        room.paused = true;
        room.pausedAt = now;
      }
    }
    this.rooms.set(room.code, room);
    this.bySalon.set(room.salon, room);
  }
}

export interface LobbySnapshot {
  v: 2;
  sessions: (Omit<Session, "recentAcks" | "connected" | "disconnectedAt" | "chatBucket"> & { recentAcks: [number, Rejection][] })[];
  rooms: (Omit<Room, "ready" | "colors" | "awaitSince" | "asleep" | "lastAuto" | "departed" | "spectators" | "match" | "banned"> & {
    ready: string[];
    colors: [string, number][];
    departed: string[];
    spectators?: string[];
    /** Absent des sauvegardes d'avant les comptes. */
    banned?: string[];
    /** Absent des sauvegardes d'avant la 0.6.2. */
    match?: number;
  })[];
}
