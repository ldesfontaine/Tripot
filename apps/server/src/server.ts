import { randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer as createHttp, type Server } from "node:http";
import { createServer as createHttps } from "node:https";
import type { AddressInfo, Socket } from "node:net";
import {
  AUTH_TIMEOUT_MS,
  LagQueue,
  MAX_MESSAGE_BYTES,
  isAction,
  parseClientMessage,
  sanitizeName,
  getGame,
  type ErrorCode,
  type Hello,
  type ServerMessage,
} from "@tripot/shared";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import type { ServerConfig } from "./config.js";
import { createHttpHandler } from "./http.js";
import type { InviteStore } from "./invites.js";
import { Lobby, salonInviteId, type Room, type Session } from "./lobby.js";
import { StateFile } from "./persist.js";
import { clientIp, originAllowed } from "./net.js";
import { TokenBucket, WindowCounter } from "./rateLimit.js";

type ByeReason = Extract<ServerMessage, { t: "bye" }>["reason"];

/** Codes de fermeture applicatifs (4000-4999). Le client ne se reconnecte pas sur ceux marqués finaux. */
export const CLOSE_CODES: Record<ByeReason | "name_invalid", number> = {
  unauthorized: 4001,
  bad_version: 4002,
  rate_limited: 4003,
  replaced: 4004,
  timeout: 4005,
  server_full: 4006,
  name_invalid: 4007,
};

const MAX_STRIKES = 5;
const HEARTBEAT_MS = 15_000;
const MAX_BUFFERED = 512 * 1024;

interface Conn {
  ws: WebSocket;
  ip: string;
  session: Session | null;
  bucket: TokenBucket;
  strikes: number;
  alive: boolean;
  inLag: LagQueue;
  outLag: LagQueue;
  authTimer: NodeJS.Timeout | null;
  closing: boolean;
}

export type Logger = (msg: string) => void;

export function createTripotServer(config: ServerConfig, invites: InviteStore, log: Logger = () => {}) {
  const handler = createHttpHandler({ staticDir: config.staticDir, tls: config.tls !== null });
  const http: Server = config.tls
    ? createHttps({ cert: readFileSync(config.tls.certFile), key: readFileSync(config.tls.keyFile) }, handler)
    : createHttp(handler);
  http.headersTimeout = 10_000;
  http.requestTimeout = 15_000;

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES, perMessageDeflate: false });
  const conns = new Set<Conn>();
  const connBySession = new Map<string, Conn>();
  const perIp = new Map<string, number>();
  const authFailures = new WindowCounter(10 * 60_000);

  const stateFile = new StateFile(config.dataDir);
  let dirty = false;

  /** Chaque joueur reçoit sa propre vue (le moteur y retire les informations cachées). */
  function sendGame(c: Conn, room: Room, events: unknown[]): void {
    const engine = getGame(room.game).engine;
    if (room.state === null || !engine || !c.session) return;
    send(c, { t: "game", seq: room.seq, state: engine.view(room.state, c.session.id), events });
  }

  const lobby = new Lobby(
    {
      dirty() {
        dirty = true;
      },
      gameChanged(room, events) {
        for (const id of room.players) {
          const c = connBySession.get(id);
          if (c) sendGame(c, room, events);
        }
      },
      roomChanged(room) {
        const view = lobby.view(room);
        for (const id of room.players) {
          const c = connBySession.get(id);
          if (c) send(c, { t: "room", room: view });
        }
      },
      leftRoom(sessionId) {
        const c = connBySession.get(sessionId);
        if (c) send(c, { t: "room", room: null });
      },
    },
    { maxRooms: config.limits.maxRooms, rng: (n) => randomInt(n) },
  );
  const saved = stateFile.load();
  if (saved) {
    lobby.restore(saved);
    log(`Reprise de ${lobby.rooms.size} salon(s) sauvegardé(s).`);
  }

  function persist(): void {
    if (!dirty) return;
    dirty = false;
    try {
      stateFile.save(lobby.snapshot());
    } catch (e) {
      log(`échec de sauvegarde : ${(e as Error).message}`);
    }
  }

  function inviteActive(inviteId: string): boolean {
    return inviteId.startsWith("salon:") ? lobby.rooms.has(inviteId.slice(6)) : invites.isActive(inviteId);
  }

  function send(c: Conn, msg: ServerMessage): void {
    const data = JSON.stringify(msg);
    c.outLag.push(() => {
      if (c.ws.readyState !== WebSocket.OPEN) return;
      if (c.ws.bufferedAmount > MAX_BUFFERED) {
        // Client qui ne lit plus : on coupe plutôt que de gonfler la mémoire.
        c.ws.terminate();
        return;
      }
      c.ws.send(data);
    });
  }

  function bye(c: Conn, reason: ByeReason | "name_invalid"): void {
    if (c.closing) return;
    c.closing = true;
    if (reason === "name_invalid") send(c, { t: "error", code: "name_invalid" });
    else send(c, { t: "bye", reason });
    c.outLag.push(() => c.ws.close(CLOSE_CODES[reason], reason));
  }

  function strike(c: Conn, code: ErrorCode): void {
    c.strikes++;
    if (c.strikes >= MAX_STRIKES) bye(c, code === "rate_limited" ? "rate_limited" : "unauthorized");
    else send(c, { t: "error", code });
  }

  function onHello(c: Conn, msg: Hello): void {
    if (authFailures.count(c.ip) >= config.limits.authFailuresPerIp) return bye(c, "unauthorized");
    invites.reload();
    // Accès : invitation personnelle (hôte), ou lien d'un salon existant (invité de ce salon).
    const invite = msg.invite ? invites.verify(msg.invite) : null;
    const salonRoom = msg.salon ? lobby.roomBySalon(msg.salon) : undefined;
    // Lien de salon régénéré entre-temps : un invité déjà admis revient avec son jeton de reprise.
    const resumedGuest = !invite && !salonRoom && msg.resume ? lobby.salonInviteByResume(msg.resume) : null;
    if (!invite && !salonRoom && !resumedGuest) {
      authFailures.add(c.ip);
      log(`auth refusée depuis ${c.ip}`);
      return bye(c, "unauthorized");
    }
    const inviteId = invite ? invite.id : salonRoom ? salonInviteId(salonRoom.code) : resumedGuest!;
    const name = sanitizeName(msg.name);
    if (!name) return bye(c, "name_invalid");

    let session = msg.resume ? lobby.resumeSession(msg.resume, inviteId) : null;
    let resume = msg.resume ?? "";
    if (session) {
      const old = connBySession.get(session.id);
      if (old && old !== c) {
        old.session = null;
        bye(old, "replaced");
      }
    } else {
      const created = lobby.createSession(inviteId, name);
      session = created.session;
      resume = created.resume;
    }
    if (c.authTimer) clearTimeout(c.authTimer);
    c.authTimer = null;
    c.session = session;
    connBySession.set(session.id, c);
    lobby.rename(session, name);
    lobby.setConnected(session, true);

    send(c, {
      t: "welcome",
      playerId: session.id,
      name: session.name,
      resume,
      lastAck: session.lastActionId,
      serverTime: Date.now(),
    });
    let room = session.roomCode ? lobby.rooms.get(session.roomCode) : undefined;
    // Arrivée par un lien de salon : on y entre directement.
    if (!room && salonRoom) {
      const err = lobby.join(session, salonRoom.code);
      if (err) send(c, { t: "error", code: err.code });
      room = session.roomCode ? lobby.rooms.get(session.roomCode) : undefined;
    }
    send(c, { t: "room", room: room ? lobby.view(room) : null });
    if (room) sendGame(c, room, []);
  }

  function onMessage(c: Conn, data: RawData, isBinary: boolean): void {
    if (c.closing) return;
    if (!c.bucket.take()) return strike(c, "rate_limited");
    if (isBinary) return c.session ? strike(c, "bad_message") : bye(c, "unauthorized");

    const parsed = parseClientMessage(data.toString());
    if (!parsed.ok) {
      if (!c.session) return bye(c, parsed.code === "bad_version" ? "bad_version" : "unauthorized");
      return strike(c, parsed.code);
    }
    const msg = parsed.msg;

    if (!c.session) {
      if (msg.t !== "hello") return bye(c, "unauthorized");
      return onHello(c, msg);
    }
    if (msg.t === "hello") return strike(c, "bad_message");
    if (msg.t === "ping") return send(c, { t: "pong", n: msg.n, serverTime: Date.now() });
    if (isAction(msg)) {
      const err = lobby.apply(c.session, msg);
      send(c, err ? { t: "ack", id: msg.id, ok: false, ...err } : { t: "ack", id: msg.id, ok: true });
    }
  }

  function reject(socket: Socket, status: number, text: string): void {
    socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  }

  http.on("upgrade", (req, socket: Socket, head) => {
    const ip = clientIp(req.socket.remoteAddress, req.headers["x-forwarded-for"], config.trustProxy);
    const path = (req.url ?? "").split("?")[0];
    if (path !== "/ws") return reject(socket, 404, "Not Found");
    if (!originAllowed(req.headers.origin, req.headers.host, config.allowedOrigins)) {
      log(`origine refusée : ${String(req.headers.origin)} depuis ${ip}`);
      return reject(socket, 403, "Forbidden");
    }
    if (conns.size >= config.limits.maxConnections || (perIp.get(ip) ?? 0) >= config.limits.maxConnectionsPerIp) {
      return reject(socket, 503, "Service Unavailable");
    }
    if (authFailures.count(ip) >= config.limits.authFailuresPerIp) return reject(socket, 429, "Too Many Requests");
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, ip));
  });

  function onConnection(ws: WebSocket, ip: string): void {
    const c: Conn = {
      ws,
      ip,
      session: null,
      bucket: new TokenBucket(30, 15),
      strikes: 0,
      alive: true,
      inLag: new LagQueue({ ...config.lag }),
      outLag: new LagQueue({ ...config.lag }),
      authTimer: null,
      closing: false,
    };
    conns.add(c);
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
    c.authTimer = setTimeout(() => bye(c, "timeout"), AUTH_TIMEOUT_MS);

    ws.on("pong", () => (c.alive = true));
    ws.on("message", (data, isBinary) => c.inLag.push(() => onMessage(c, data, isBinary)));
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      if (c.authTimer) clearTimeout(c.authTimer);
      conns.delete(c);
      const n = (perIp.get(ip) ?? 1) - 1;
      if (n <= 0) perIp.delete(ip);
      else perIp.set(ip, n);
      const s = c.session;
      if (s && connBySession.get(s.id) === c) {
        connBySession.delete(s.id);
        lobby.setConnected(s, false);
      }
    });
  }

  const heartbeat = setInterval(() => {
    for (const c of conns) {
      if (!c.alive) {
        c.ws.terminate();
        continue;
      }
      c.alive = false;
      c.ws.ping();
    }
  }, HEARTBEAT_MS);

  const housekeeping = setInterval(() => {
    lobby.sweep();
    authFailures.sweep();
    invites.reload();
    // Révocation à chaud : invitation révoquée ou salon disparu → sessions coupées.
    for (const c of conns) {
      if (c.session && !inviteActive(c.session.inviteId)) {
        const s = c.session;
        c.session = null;
        connBySession.delete(s.id);
        lobby.drop(s);
        bye(c, "unauthorized");
      }
    }
  }, 5_000);
  const gameClock = setInterval(() => lobby.tickGames(), 250);
  const saver = setInterval(persist, 1_000);

  return {
    lobby,
    listen(): Promise<AddressInfo> {
      return new Promise((resolveListen, rejectListen) => {
        http.once("error", rejectListen);
        http.listen(config.port, config.host, () => resolveListen(http.address() as AddressInfo));
      });
    },
    close(): Promise<void> {
      clearInterval(heartbeat);
      clearInterval(housekeeping);
      clearInterval(gameClock);
      clearInterval(saver);
      persist();
      for (const c of conns) c.ws.terminate();
      return new Promise((r) => http.close(() => r()));
    },
  };
}
