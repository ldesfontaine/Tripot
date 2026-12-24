import { randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer as createHttp, type IncomingMessage, type Server } from "node:http";
import { createServer as createHttps } from "node:https";
import type { AddressInfo, Socket } from "node:net";
import {
  AUTH_TIMEOUT_MS,
  LagQueue,
  MAX_MESSAGE_BYTES,
  isAction,
  parseClientMessage,
  getGame,
  type Action,
  type AdminView,
  type ErrorCode,
  type Hello,
  type ServerMessage,
} from "@tripot/shared";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import type { ServerConfig } from "./config.js";
import { COPY_MARK } from "@tripot/shared/carry";
import { Carriers } from "./carry.js";
import { createHttpHandler } from "./http.js";
import { createIce } from "./ice.js";
import { AccountStore, nameKey, type Account } from "./accounts/accounts.js";
import { createApi } from "./accounts/api.js";
import { createGuests } from "./accounts/guests.js";
import { readCookies } from "./accounts/cookies.js";
import { LoginStore, type Login } from "./accounts/logins.js";
import { PasswordHasher } from "./accounts/password.js";
import { LoginThrottle } from "./accounts/throttle.js";
import { keepCopy, securePrivateDir } from "./files.js";
import { scrubber, scrubCopies } from "./scrub.js";
import { hashToken, inviteLink, type InviteStore } from "./invites.js";
import { Lobby, cleanRoomName, type Rejection, type Room, type Session } from "./lobby.js";
import { StateFile } from "./persist.js";
import { SiteStore } from "./site.js";
import { AuditLog } from "./audit.js";
import { clearDemotion, pendingDemotions } from "./demotions.js";
import { clientIp, isLoopback, networkOf, originAllowed } from "./net.js";
import { createJournal, quote, type Logger } from "./journal.js";
import { SocketGuard } from "./sockets.js";
import { TokenBucket, WindowCounter } from "./rateLimit.js";
import { FixedStep } from "./realtime.js";

type ByeReason = Extract<ServerMessage, { t: "bye" }>["reason"];

/** Codes de fermeture applicatifs (4000-4999). Le client ne se reconnecte pas sur ceux marqués finaux. */
export const CLOSE_CODES: Record<ByeReason, number> = {
  unauthorized: 4001,
  bad_version: 4002,
  rate_limited: 4003,
  replaced: 4004,
  timeout: 4005,
  server_full: 4006,
  left: 4007,
  kicked: 4008,
  room_closed: 4009,
  room_full: 4010,
};

/** Infractions tolérées d'affilée ; une est oubliée toutes les 30 s. */
const MAX_STRIKES = 5;
const HEARTBEAT_MS = 15_000;
/**
 * Après un gel du réseau, tout ce qu'un joueur a envoyé arrive d'un coup : 60 paquets par seconde de gel, et un lien
 * muet est coupé au plus tard au deuxième battement. Le surplus se jette sans punir ; au-delà, ce n'est plus un gel.
 */
const MAX_BACKLOG = (2 * HEARTBEAT_MS * 60) / 1000 + 200;
/** Connexions ouvertes et encore muettes, par invité assis. */
const MAX_MUTE_PER_SEAT = 3;
/** Après un au revoir, le temps laissé à la page pour raccrocher elle-même. */
const BYE_MS = 2_000;
const MAX_BUFFERED = 512 * 1024;

interface Conn {
  ws: WebSocket;
  ip: string;
  /** Session de connexion lue dans le cookie à l'ouverture ; null : page pas (ou plus) connectée. */
  login: Login | null;
  /** Cookie d'invité (haché) de qui n'a pas de session : relu au moment de se présenter. */
  guest: string | null;
  /** Le même, s'il était connu d'une salle à l'ouverture. */
  seat: string | null;
  /** Compteur de connexions : par compte, ou par adresse pour un inconnu. */
  key: string;
  /** Adresse du site vue par ce navigateur, pour composer les liens qu'il demande. */
  origin: string;
  session: Session | null;
  bucket: TokenBucket;
  binBucket: TokenBucket;
  /** Paquets temps réel jetés sans punir. */
  backlog: TokenBucket;
  strikes: TokenBucket;
  alive: boolean;
  /** Dernier battement envoyé, et aller-retour mesuré avec lui (ms). */
  beatAt: number;
  trip: number | null;
  inLag: LagQueue;
  outLag: LagQueue;
  authTimer: NodeJS.Timeout | null;
  closing: boolean;
  /** Panneau d'administration ouvert : reçoit les mises à jour. */
  adminOpen: boolean;
}

/** Fichiers copiés à part au premier démarrage avec les comptes, pour pouvoir revenir en arrière. */
const BEFORE_ACCOUNTS = "avant-comptes";

export function createTripotServer(config: ServerConfig, invites: InviteStore, out: Logger = () => {}) {
  securePrivateDir(config.dataDir);
  const journal = createJournal(out);
  const log = journal.say;
  /** Fichiers que le disque refuse d'écrire, montrés à l'administration. */
  const unsaved = new Set<string>();
  const WIPE = "suppression d'un compte";
  /** `null` : l'écriture est passée. */
  const diskTrouble = (what: string) => (e: unknown) => {
    if (e === null) return void unsaved.delete(what);
    unsaved.add(what);
    journal.trouble(`sauvegarde : ${what}`, e);
  };
  /** Travail périodique : une panne est notée et n'arrête ni le serveur ni les parties. */
  const safely = (what: string, run: () => void) => {
    try {
      run();
    } catch (e) {
      journal.trouble(what, e);
    }
  };
  const accounts = new AccountStore(config.dataDir);
  const audit = new AuditLog(config.dataDir, diskTrouble("journal d'administration"));
  const logins = new LoginStore(
    config.dataDir,
    {
      ended: (l) => cutLogin(l),
      stolen(l) {
        const name = accounts.get(l.account)?.name ?? "?";
        log(`session de ${name} coupée : un ancien jeton a été présenté (copie probable)`);
        audit.add({ admin: name, action: "session copiée, coupée", target: name, ok: true });
      },
    },
    undefined,
    log,
    diskTrouble("sessions"),
  );
  const throttle = new LoginThrottle();
  const secureOnly = config.tls !== null || config.publicUrl.startsWith("https:");
  // Nom public connu : les autres noms de domaine sont refusés. Pas pour une adresse de la boucle locale, que les
  // scripts donnent par défaut.
  const publicName = config.publicUrlGiven ? new URL(config.publicUrl).hostname : null;
  const publicHost = publicName && publicName !== "localhost" && !isLoopback(publicName) ? publicName : null;
  const guests = createGuests({ lobby: () => lobby, throttle, journal, maxPerAddress: config.limits.maxGuestsPerIp });
  const api = createApi({
    guests,
    accounts,
    logins,
    invites,
    hasher: new PasswordHasher(),
    throttle,
    allowedOrigins: config.allowedOrigins,
    proxies: config.proxies,
    publicHost,
    secureOnly,
    journal,
    created(a, seat) {
      lobby.yieldName(a.name);
      if (seat && lobby.claim(seat, a.id, a.name)) log(`${a.name} retrouve sa place dans la partie en cours`);
    },
    recolored: (a) => lobby.recolor(a.id, a.color),
    note(who, action, target) {
      audit.add({ admin: who, action, target, ok: true });
      pushAdmin();
    },
  });
  const handler = createHttpHandler({ staticDir: config.staticDir, tls: config.tls !== null, api });
  // Vérifie les délais toutes les cinq secondes : par défaut, une demande jamais finie en gagne trente.
  const timing = { connectionsCheckingInterval: 5_000 };
  const http: Server = config.tls
    ? createHttps({ ...timing, cert: readFileSync(config.tls.certFile), key: readFileSync(config.tls.keyFile) }, handler)
    : createHttp(timing, handler);
  http.headersTimeout = 10_000;
  http.requestTimeout = 15_000;
  const sockets = new SocketGuard({ total: config.limits.maxSockets, perSource: config.limits.maxSocketsPerIp }, (ip) => config.proxies.has(ip));
  // Dernier recours : le tri se fait dans SocketGuard, qui a besoin de voir arriver la prise pour choisir.
  http.maxConnections = config.limits.maxSockets + 200;
  http.on("connection", (s: Socket) => sockets.add(s));
  http.on("request", (req, res) => {
    sockets.mark(req.socket, "busy");
    res.once("close", () => sockets.mark(req.socket, "idle"));
  });

  /** Un proxy oublié dans la configuration fait passer tout le monde pour une seule adresse : on le dit. */
  const strangeProxies = new Set<string>();
  function noticeProxy(remote: string | undefined, header: unknown): void {
    if (header === undefined || config.proxies.has(remote) || strangeProxies.size >= 5) return;
    const ip = networkOf(remote ?? "?");
    if (strangeProxies.has(ip)) return;
    strangeProxies.add(ip);
    log(`X-Forwarded-For reçu de ${ip}, qui n'est pas un proxy déclaré : ignoré. Si c'est le tien : TRIPOT_TRUSTED_PROXIES=${ip}`);
  }
  http.on("request", (req) => noticeProxy(req.socket.remoteAddress, req.headers["x-forwarded-for"]));

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES, perMessageDeflate: false });
  const conns = new Set<Conn>();
  const connBySession = new Map<string, Conn>();
  const perKey = new Map<string, number>();
  const connectRate = new WindowCounter(60_000);

  const stateFile = new StateFile(config.dataDir);
  let adminTimer: NodeJS.Timeout | null = null;

  /** Le compte de ce joueur, s'il est actif. */
  function accountOf(s: Session): Account | undefined {
    const a = s.account ? accounts.get(s.account) : undefined;
    return a?.disabled ? undefined : a;
  }

  function isAdmin(s: Session): boolean {
    return accountOf(s)?.admin ?? false;
  }

  /** Pourquoi `by` ne peut pas supprimer `who` ; vide : il peut. Le compte d'hôte est le plus ancien administrateur : il en reste donc toujours un. */
  function eraseRefusal(by: Account | undefined, who: Account): string {
    const owner = accounts.owner()?.id;
    if (who.id === by?.id) return "On ne supprime pas son propre compte.";
    if (who.id === owner) return "Le compte d'hôte du site ne se supprime pas.";
    return who.admin && by?.id !== owner ? "Seul l'hôte du site peut supprimer un administrateur." : "";
  }

  function adminView(by: Account | undefined): AdminView {
    return {
      rooms: lobby.adminRooms(),
      accounts: accounts.list().map((a) => {
        const mine = logins.of(a.id);
        return { id: a.id, name: a.name, admin: a.admin, disabled: a.disabled, erasable: !eraseRefusal(by, a), online: lobby.find(a.id)?.connected ?? false, sessions: mine.length, seenAt: mine.length ? Math.max(...mine.map((l) => l.seenAt)) : null };
      }),
      unsaved: [...unsaved],
      invites: invites.active().map((i) => ({ id: i.id, label: i.label, kind: i.account ? "password" : i.kind === "admin" ? "admin" : "account", createdAt: i.createdAt, expiresAt: i.expiresAt })),
      site: { carry: site.carry, relay: config.ice.relay !== null },
      audit: audit.last(50),
    };
  }

  /** Envoie le tableau de bord à tous les administrateurs connectés. */
  function pushAdmin(): void {
    for (const c of conns) if (c.session && c.adminOpen && isAdmin(c.session)) send(c, { t: "admin", data: adminView(accountOf(c.session)) });
  }

  /**
   * Retraits de rôle demandés en console. Chaque étape peut être refaite : une panne laisse la demande en place,
   * sans retenir les suivantes.
   */
  function applyDemotions(): void {
    for (const id of pendingDemotions(config.dataDir)) safely("retrait d'un rôle d'administrateur", () => applyDemotion(id));
  }

  function applyDemotion(id: string): void {
    const who = accounts.get(id);
    // L'hôte garde son rôle, quoi que dise le fichier.
    if (who && who.id !== accounts.owner()?.id) {
      if (who.admin) demote(who);
      // Même si le compte était déjà écrit : une coupure a pu rendre une salle d'avant le retrait.
      lobby.demoted(who.id);
      invites.revokeLinksOf(who.id);
    }
    accounts.flush();
    // Les salles aussi, avant d'oublier la demande : relues d'avant, elles lui rendraient sa place d'observateur.
    stateFile.save(lobby.snapshot());
    clearDemotion(config.dataDir, id);
    pushAdmin();
  }

  function demote(who: Account): void {
    try {
      accounts.update(who, { admin: false }, true);
    } catch (e) {
      // Le rôle est retiré quand même ; ce sera écrit dès que le disque le permettra.
      diskTrouble("comptes")(e);
    }
    // Ses pages se reconnectent d'elles-mêmes, sans l'administration.
    for (const c of conns) {
      if (c.login?.account !== who.id) continue;
      c.closing = true;
      c.ws.terminate();
    }
    audit.add({ admin: "console", action: "rôle d'administrateur retiré", target: who.name, ok: true });
    log(`${who.name} n'est plus administrateur (demandé en console)`);
  }

  function handleAdmin(s: Session, a: Extract<Action, { t: `admin.${string}` }>): Rejection {
    safely("retrait d'un rôle d'administrateur", applyDemotions);
    if (!isAdmin(s)) return { code: "not_admin" };
    const c = connBySession.get(s.id);
    if (a.t === "admin.list") {
      if (c) {
        c.adminOpen = true;
        send(c, { t: "admin", data: adminView(accountOf(s)) });
      }
      return null;
    }
    let res: { ok: boolean; target: string };
    if (a.t === "admin.invite") {
      const label = cleanRoomName(a.label) ?? "invité";
      if (c) sendLink(c, invites.create(label, a.admin ? "admin" : "player", undefined, accountOf(s)!.id), a.admin ? "admin" : "account");
      res = { ok: !!c, target: `invitation ${a.admin ? "d'administrateur " : ""}« ${label} »` };
    } else if (a.t === "admin.revoke") {
      const inv = invites.active().find((i) => i.id === a.invite);
      res = { ok: !!inv && invites.revoke(a.invite), target: inv ? `lien « ${inv.label} »` : a.invite };
    } else if (a.t === "admin.site") {
      try {
        site.set({ carry: a.carry });
        unsaved.delete("réglages du site");
      } catch (e) {
        diskTrouble("réglages du site")(e);
      }
      for (const room of lobby.rooms.values()) lobby.refresh(room);
      res = { ok: true, target: `hébergement par un joueur : ${a.carry ? "permis" : "coupé"}` };
    } else if (a.t === "admin.erase") {
      const who = accounts.get(a.account);
      const no = who ? eraseRefusal(accountOf(s), who) : "";
      if (no) return { code: "move_invalid", msg: no };
      if (who) erase(who);
      // Le journal dit qu'un compte a été supprimé, et par qui. Pas lequel : ce serait garder son nom.
      res = { ok: !!who, target: "" };
    } else if (a.t === "admin.disable" || a.t === "admin.reset" || a.t === "admin.logout") {
      const who = accounts.get(a.account);
      // Un administrateur ne touche pas à un autre : cela se fait en console, par qui tient le serveur.
      if (who?.admin) return { code: "move_invalid", msg: "Un compte d'administration se gère depuis la console du serveur." };
      res = { ok: !!who && manage(a, who, c), target: who ? `compte ${who.name}` : a.account };
    } else {
      const kind = a.t === "admin.pause" ? (a.paused ? "pause" : "resume") : (a.t.slice(6) as "end" | "delete" | "kick" | "relink");
      res = lobby.admin(kind, a.code, a.t === "admin.kick" ? a.player : undefined, s.id);
    }
    audit.add({ admin: s.name, action: a.t, target: res.target, ok: res.ok });
    log(`admin ${s.name} : ${a.t} ${res.target} → ${res.ok ? "ok" : "refusé"}`);
    pushAdmin();
    return res.ok ? null : { code: "move_invalid", msg: "Action impossible (cible introuvable ou déjà faite)." };
  }

  function manage(a: Extract<Action, { t: "admin.disable" | "admin.reset" | "admin.logout" }>, who: Account, c: Conn | undefined): boolean {
    if (a.t === "admin.reset") {
      if (!c || who.disabled) return false;
      sendLink(c, invites.create(who.name, "reset", who.id, c.session?.account ?? undefined), "password");
      return true;
    }
    if (a.t === "admin.disable") {
      try {
        accounts.update(who, { disabled: a.disabled }, true);
        unsaved.delete("comptes");
      } catch (e) {
        // Le compte est coupé quand même ; ce sera écrit dès que le disque le permettra.
        diskTrouble("comptes")(e);
      }
      if (!a.disabled) return true;
      safely("annulation des liens", () => invites.revokeAll((i) => i.account === who.id));
    }
    logins.endAccount(who.id);
    // Désactivé, il libère sa place ; simplement déconnecté, il la retrouvera.
    if (a.t === "admin.disable") lobby.dropAccount(who.id);
    return true;
  }

  /**
   * Supprime un compte. Le compte d'abord : dès cet instant plus rien ne l'ouvre, et une panne au milieu ne laisse que des restes sans porte, que le
   * prochain démarrage balaie. Chaque étape se fait même si la précédente a échoué.
   */
  function erase(who: Account): void {
    try {
      accounts.erase(who);
      unsaved.delete("comptes");
    } catch (e) {
      // Il est parti quand même ; ce sera écrit dès que le disque le permettra.
      diskTrouble("comptes")(e);
    }
    const scrub = scrubber(who.name, who.id);
    // Ses pages tombent aussitôt.
    logins.endAccount(who.id);
    safely("salles d'un compte supprimé", () => lobby.erase(who.id, who.name));
    wiping.push(
      () => invites.forget(who.id, (label) => nameKey(label) === nameKey(who.name)),
      () => clearDemotion(config.dataDir, who.id),
      () => audit.forget(scrub),
      () => scrubCopies(config.dataDir, scrub),
    );
    wipe();
    dirty = true;
    persist(true);
  }

  /** Ce qui reste à effacer des fichiers après une suppression : refait jusqu'à ce que le disque l'accepte. */
  let wiping: (() => void)[] = [];
  function wipe(): void {
    if (!wiping.length) return;
    wiping = wiping.filter((run) => {
      try {
        run();
        return false;
      } catch (e) {
        diskTrouble(WIPE)(e);
        return true;
      }
    });
    if (!wiping.length) unsaved.delete(WIPE);
  }

  /** Lien à usage unique, envoyé au seul administrateur qui l'a demandé. */
  function sendLink(c: Conn, made: ReturnType<InviteStore["create"]>, kind: "account" | "admin" | "password"): void {
    const url = inviteLink(config.publicUrlGiven ? config.publicUrl : c.origin, made.token);
    send(c, { t: "link", kind, name: made.invite.label, url, expiresAt: made.invite.expiresAt! });
  }

  /** Session terminée (déconnexion, compte désactivé, mot de passe changé, expiration) : ses connexions tombent aussitôt. */
  function cutLogin(l: Login): void {
    for (const c of conns) {
      if (c.login?.id !== l.id) continue;
      c.login = null;
      release(c);
      bye(c, "unauthorized");
    }
  }

  /** Cette connexion ne parle plus pour ce joueur ; sa place l'attend. */
  function release(c: Conn): void {
    const s = c.session;
    c.session = null;
    if (!s || connBySession.get(s.id) !== c) return;
    connBySession.delete(s.id);
    lobby.setConnected(s, false);
  }

  let dirty = false;

  /** Chaque joueur reçoit sa propre vue (le moteur y retire les informations cachées). */
  function sendGame(c: Conn, room: Room, events: unknown[]): void {
    const def = getGame(room.game);
    // Qui attend la partie suivante ne voit pas celle-ci : il pourrait renseigner un joueur.
    if (room.state === null || !c.session || room.waiting.has(c.session.id) || carry.away(room)) return;
    const done = carry.doneOf(room, c.session.id);
    send(c, { t: "game", seq: room.seq, state: (def.engine ?? def.realtime).view(room.state, c.session.id), events, ...(done === undefined ? {} : { done }) });
  }

  function sendBinary(c: Conn, data: Uint8Array): void {
    c.outLag.push(() => {
      if (c.ws.readyState !== WebSocket.OPEN) return;
      if (c.ws.bufferedAmount > MAX_BUFFERED) {
        c.ws.terminate();
        return;
      }
      c.ws.send(data);
    });
  }

  /** Un tick de tous les matchs temps réel : snapshots binaires à chaque joueur et observateur. */
  const rtLoop = new FixedStep(1000 / 60);
  function realtimeTick(): void {
    for (const room of lobby.realtimeRooms()) {
      lobby.guard(room, () => {
        const rt = getGame(room.game).realtime!;
        if (rt.isOver(room.state)) return;
        const { viewChanged } = rt.step(room.state);
        for (const id of [...room.players, ...room.spectators]) {
          const c = connBySession.get(id);
          if (!c) continue;
          const snap = rt.snapshotFor(room.state, id);
          if (snap) sendBinary(c, snap);
          if (viewChanged) sendGame(c, room, []);
        }
      });
    }
  }

  const site = new SiteStore(config.dataDir);
  const carry: Carriers = new Carriers({
    lobby: () => lobby,
    enabled: () => site.carry,
    ice: createIce(config.ice, (e) => journal.trouble("relais", e)),
    send: (id, msg) => {
      const c = connBySession.get(id);
      if (c) send(c, msg);
    },
    trip: (id) => connBySession.get(id)?.trip ?? null,
    rng: (n) => randomInt(n),
    say: log,
  });

  const lobby = new Lobby(
    {
      dirty() {
        dirty = true;
        // Tableau de bord admin : mise à jour groupée.
        if (!adminTimer) adminTimer = setTimeout(() => {
          adminTimer = null;
          pushAdmin();
        }, 400);
      },
      gameChanged(room, events) {
        for (const id of [...room.players, ...room.spectators]) {
          const c = connBySession.get(id);
          if (c) sendGame(c, room, events);
        }
      },
      roomChanged(room) {
        for (const id of [...room.players, ...room.waiting, ...room.spectators]) {
          const c = connBySession.get(id);
          if (c?.session) send(c, { t: "room", room: lobby.view(room, c.session) });
        }
      },
      guestOut(sessionId, why) {
        const c = connBySession.get(sessionId);
        if (!c) return;
        connBySession.delete(sessionId);
        c.session = null;
        bye(c, why);
      },
      told(sessionId, code) {
        const c = connBySession.get(sessionId);
        if (c) send(c, { t: "error", code });
      },
      audit(s, action, target, ok) {
        audit.add({ admin: s.name, action, target, ok });
        log(`hôte ${s.name} : ${action} ${target} → ${ok ? "ok" : "refusé"}`);
      },
      leftRoom(sessionId) {
        const c = connBySession.get(sessionId);
        if (c) send(c, { t: "room", room: null });
      },
      failed(where, error) {
        journal.trouble(where, error);
      },
    },
    { maxRooms: config.limits.maxRooms, rng: (n) => randomInt(n), adminHandler: (s, a) => handleAdmin(s, a), isAdmin: (s) => isAdmin(s), carry, trip: (id) => connBySession.get(id)?.trip ?? null, reserved: (name) => accounts.lookalike(name) !== undefined },
  );
  const saved = stateFile.load(log);
  // Rien n'a encore été réécrit : la copie est bien celle d'avant.
  if ((stateFile.old || invites.active().some((i) => i.expiresAt === null)) && keepCopy(config.dataDir, BEFORE_ACCOUNTS, ["invites.json", "state.json"])) log(`Données d'avant les comptes copiées dans ${BEFORE_ACCOUNTS}/.`);
  if (saved) {
    lobby.restore(saved);
    log(`Reprise de ${lobby.rooms.size} salon(s) sauvegardé(s).`);
    // Partie commencée avant les comptes : le lien qu'avait chaque joueur le ramène à sa place.
    const seats = stateFile.oldSeats.filter((x) => lobby.sessions.has(x.id));
    invites.attachSeats(seats.flatMap((x) => (x.invite ? [{ invite: x.invite, seat: x.id }] : [])));
    invites.addSeats(seats.flatMap((x) => (x.invite ? [] : [{ label: x.name, hash: x.resumeHash, seat: x.id }])));
    if (stateFile.oldSeats.length) stateFile.save(lobby.snapshot());
    // Un compte supprimé à la main dans le fichier ne laisse pas de joueur derrière lui.
    for (const s of [...lobby.sessions.values()]) if (s.account && !accounts.get(s.account)) lobby.erase(s.account, s.name);
  }
  logins.endOrphans((id) => accounts.get(id) !== undefined);

  // Demandé pendant que le serveur était éteint.
  safely("retrait d'un rôle d'administrateur", applyDemotions);

  let retryAt = 0;
  function persist(last = false): void {
    if (!dirty || (!last && Date.now() < retryAt)) return;
    dirty = false;
    try {
      stateFile.save(lobby.snapshot());
      unsaved.delete("parties");
    } catch (e) {
      // La sauvegarde précédente est intacte. On réessaie dans cinq secondes, même si plus rien ne bouge.
      dirty = true;
      retryAt = Date.now() + 5_000;
      diskTrouble("parties")(e);
    }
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

  function bye(c: Conn, reason: ByeReason): void {
    if (c.closing) return;
    c.closing = true;
    send(c, { t: "bye", reason });
    c.outLag.push(() => {
      c.ws.close(CLOSE_CODES[reason], reason);
      setTimeout(() => c.ws.terminate(), BYE_MS).unref();
    });
  }

  function strike(c: Conn, code: ErrorCode): void {
    if (!c.strikes.take()) bye(c, code === "rate_limited" ? "rate_limited" : "unauthorized");
    else send(c, { t: "error", code });
  }

  /** Le joueur de cette connexion : son compte, ou la place d'invité que tient son navigateur. */
  function whoIs(c: Conn, salon: string | undefined): Session | ByeReason {
    // Relu maintenant : la session a pu être coupée depuis l'ouverture de la connexion.
    if (!c.login) return c.guest ? lobby.resume(c.guest, networkOf(c.ip), salon) : "unauthorized";
    const login = logins.get(c.login.id);
    const account = login && accounts.get(login.account);
    return !account || account.disabled ? "unauthorized" : lobby.sessionOf(account.id, account.name, account.color);
  }

  function onHello(c: Conn, msg: Hello): void {
    const session = whoIs(c, msg.salon);
    if (typeof session === "string") return bye(c, session);
    const free = lobby.mayMove(session);
    // Une place par compte : ouvrir Tripot ailleurs prend la main, l'ancienne page est prévenue.
    const old = connBySession.get(session.id);
    if (old && old !== c) {
      old.session = null;
      bye(old, "replaced");
    }
    const resumed = session.client === msg.client;
    session.client = msg.client;
    if (c.authTimer) clearTimeout(c.authTimer);
    c.authTimer = null;
    c.session = session;
    connBySession.set(session.id, c);
    lobby.setConnected(session, true);
    beat(c);

    send(c, {
      t: "welcome",
      playerId: session.id,
      name: session.name,
      resumed,
      lastAck: session.lastActionId,
      serverTime: Date.now(),
      admin: isAdmin(session),
      guest: session.guest !== null,
    });
    if (session.guest !== null) {
      const room = lobby.rooms.get(session.roomCode!)!;
      send(c, { t: "room", room: lobby.view(room, session) });
      sendGame(c, room, []);
      return carry.greet(session);
    }
    const salonRoom = msg.salon ? lobby.roomBySalon(msg.salon) : undefined;
    if (msg.salon && !salonRoom) send(c, { t: "error", code: "room_closed" });
    let room = session.roomCode ? lobby.rooms.get(session.roomCode) : undefined;
    // Arrivée par un lien de salon : on y entre directement, sauf si l'on est déjà à une table.
    if (salonRoom && salonRoom !== room) {
      if (free) lobby.leave(session, "absent");
      const err = lobby.join(session, salonRoom.code);
      if (err) send(c, { t: "error", code: err.code });
      room = session.roomCode ? lobby.rooms.get(session.roomCode) : undefined;
    }
    send(c, { t: "room", room: room ? lobby.view(room, session) : null });
    if (room) sendGame(c, room, []);
    carry.greet(session);
  }

  function onMessage(c: Conn, data: RawData, isBinary: boolean): void {
    if (c.closing) return;
    if (isBinary) {
      // Canal temps réel : ~60 paquets/s attendus, seau dédié.
      if (!c.session) return bye(c, "unauthorized");
      const room = c.session.roomCode ? lobby.rooms.get(c.session.roomCode) : undefined;
      const rt = room ? getGame(room.game).realtime : undefined;
      if (!c.binBucket.take()) {
        const playing = !!room && !!rt && room.players.includes(c.session.id);
        if (!playing || !c.backlog.take()) strike(c, "rate_limited");
        return;
      }
      const bytes = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);
      // Une copie de la partie, même en retard : ce n'est pas un geste, elle ne compte pas comme une faute.
      if (room && (carry.away(room) || bytes[0] === COPY_MARK)) return void carry.binary(c.session, room, bytes);
      if (!room || !rt || room.state === null || room.paused || !room.players.includes(c.session.id)) return;
      if (!rt.input(room.state, c.session.id, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength))) strike(c, "bad_message");
      return;
    }
    if (!c.bucket.take()) return strike(c, "rate_limited");

    const parsed = parseClientMessage(data.toString());
    if (!parsed.ok) {
      // Une page d'avant la mise à jour : on lui retire sa salle, sans quoi son voile « Partie en pause » reste posé sur « Recharger la page ».
      if (!c.session && parsed.code === "bad_version") send(c, { t: "room", room: null });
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
    // Compté à part : se relier demande des messages en rafale, et un voisin bavard ne doit pas faire couper celui qui lui répond.
    if (msg.t === "signal" || msg.t === "links") return void (carry.hear(c.session, msg) && c.bucket.give());
    if (isAction(msg)) {
      const err = lobby.apply(c.session, msg);
      send(c, err ? { t: "ack", id: msg.id, ok: false, ...err } : { t: "ack", id: msg.id, ok: true });
    }
  }

  /**
   * Une panne en traitant ce qu'une page envoie ferme sa connexion, et rien d'autre. Au journal : la sorte
   * d'erreur et où elle est née, sans son message, qui peut reprendre ce qui a été reçu.
   */
  function contained(c: Conn, what: string, run: () => void): void {
    try {
      run();
    } catch (e) {
      const at = e instanceof Error ? (e.stack ?? "").split("\n").filter((l) => /^\s+at .*:\d+:\d+\)?$/.test(l)) : [];
      journal.trouble(what, [e instanceof Error ? e.constructor.name : typeof e, ...at].join("\n"));
      c.closing = true;
      c.ws.terminate();
    }
  }

  function reject(socket: Socket, status: number, text: string): void {
    // Sans écouteur, une erreur sur cette socket (client déjà parti) ferait tomber le serveur.
    socket.on("error", () => socket.destroy());
    socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  }

  /**
   * WebSocket de pages sans compte qui ne se sont pas (encore) présentées. Deux files qui ne se gênent pas : les
   * inconnus, et les invités déjà venus, pour qu'aucun inconnu n'empêche un joueur coupé de revenir.
   */
  function crowded(net: string, seat: string | null): boolean {
    if (conns.size >= config.limits.maxConnections * 0.8) return true; // Le reste est réservé aux comptes.
    const mute = [...conns].filter((c) => !c.login && !c.session && (c.seat !== null) === (seat !== null));
    const near = mute.filter((c) => networkOf(c.ip) === net).length;
    if (seat === null) return mute.length >= config.limits.maxStrangers || near >= config.limits.maxConnectionsPerIp;
    const own = mute.filter((c) => c.seat === seat).length;
    // La première connexion de qui tient une place passe toujours : ses voisins de box ne peuvent rien y prendre.
    if (own === 0 && lobby.hasSeat(seat)) return false;
    return own >= MAX_MUTE_PER_SEAT || near >= config.limits.maxGuestsPerIp;
  }

  http.on("upgrade", (req, socket: Socket, head) => {
    try {
      upgrade(req, socket, head);
    } catch (e) {
      journal.trouble("ouverture d'un WebSocket", e);
      reject(socket, 500, "Internal Server Error");
    }
  });

  function upgrade(req: IncomingMessage, socket: Socket, head: Buffer): void {
    noticeProxy(req.socket.remoteAddress, req.headers["x-forwarded-for"]);
    const ip = clientIp(req.socket.remoteAddress, req.headers["x-forwarded-for"], config.proxies);
    const path = (req.url ?? "").split("?")[0];
    if (path !== "/ws") return reject(socket, 404, "Not Found");
    if (!originAllowed(req.headers.origin, req.headers.host, config.allowedOrigins, publicHost)) {
      journal.noisy(networkOf(ip), `origine refusée : ${quote(req.headers.origin)} depuis ${ip}`);
      return reject(socket, 403, "Forbidden");
    }
    const jar = readCookies(req.headers.cookie, req.headers.host, secureOnly);
    const login = logins.find(jar.session);
    const guest = !login && jar.guest ? hashToken(jar.guest) : null;
    const seat = guest !== null && lobby.guestOf(guest) !== null ? guest : null;
    // Une adresse peut être partagée (VPN, proxy) : un joueur connecté est compté par compte, et seuls les
    // inconnus le sont par adresse. Ils ont aussi leur propre plafond, pour ne jamais prendre la place des joueurs.
    const key = login ? `compte:${login.account}` : seat ? `invité:${seat}` : networkOf(ip);
    const full = conns.size >= config.limits.maxConnections || (perKey.get(key) ?? 0) >= config.limits.maxConnectionsPerIp;
    if (full || (!login && crowded(networkOf(ip), seat))) return reject(socket, 503, "Service Unavailable");
    if (connectRate.count(key) >= config.limits.connectionsPerMinutePerIp) return reject(socket, 429, "Too Many Requests");
    connectRate.add(key);
    wss.handleUpgrade(req, socket, head, (ws) => {
      sockets.mark(socket, "ws");
      onConnection(ws, { ip, key, login, guest, seat, origin: new URL(req.headers.origin!).origin });
    });
  }

  function onConnection(ws: WebSocket, who: Pick<Conn, "ip" | "key" | "login" | "guest" | "seat" | "origin">): void {
    const { key } = who;
    const c: Conn = {
      ws,
      ...who,
      session: null,
      bucket: new TokenBucket(30, 15),
      binBucket: new TokenBucket(240, 150),
      backlog: new TokenBucket(MAX_BACKLOG, 10),
      strikes: new TokenBucket(MAX_STRIKES - 1, 1 / 30),
      alive: true,
      beatAt: 0,
      trip: null,
      inLag: new LagQueue({ ...config.lag }),
      outLag: new LagQueue({ ...config.lag }),
      authTimer: null,
      closing: false,
      adminOpen: false,
    };
    conns.add(c);
    perKey.set(key, (perKey.get(key) ?? 0) + 1);
    c.authTimer = setTimeout(() => bye(c, "timeout"), AUTH_TIMEOUT_MS);

    ws.on("pong", () => {
      c.alive = true;
      if (c.beatAt) c.trip = performance.now() - c.beatAt;
      c.beatAt = 0;
    });
    ws.on("message", (data, isBinary) => c.inLag.push(() => contained(c, isBinary ? "réception binaire" : "réception d'un message", () => onMessage(c, data, isBinary))));
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      if (c.authTimer) clearTimeout(c.authTimer);
      conns.delete(c);
      const n = (perKey.get(key) ?? 1) - 1;
      if (n <= 0) perKey.delete(key);
      else perKey.set(key, n);
      // La place se libère même si la suite échoue : la panne ne doit pas sortir d'ici.
      safely("départ d'une page", () => release(c));
    });
  }

  const beat = (c: Conn): void => {
    c.beatAt = performance.now();
    c.ws.ping();
  };
  const heartbeat = setInterval(() => {
    for (const c of conns) {
      if (!c.alive) {
        c.ws.terminate();
        continue;
      }
      c.alive = false;
      beat(c);
    }
  }, HEARTBEAT_MS);

  const housekeeping = setInterval(() => {
    safely("ménage des salons", () => lobby.sweep());
    connectRate.sweep();
    throttle.sweep();
    guests.sweep();
    sockets.sweep();
    journal.sweep();
    // Une page ouverte compte comme une visite ; une session arrivée au bout est coupée, page ouverte ou non.
    for (const c of conns) if (c.login) logins.touch(c.login);
    logins.sweep();
    if (logins.flush()) unsaved.delete("sessions");
    wipe();
    safely("comptes en attente d'écriture", () => {
      accounts.flush();
      unsaved.delete("comptes");
    });
  }, 5_000);
  const gameClock = setInterval(() => {
    safely("retrait d'un rôle d'administrateur", applyDemotions);
    lobby.tickGames();
    safely("parties portées par un joueur", () => carry.tick());
  }, 250);
  const rtClock = setInterval(() => rtLoop.run(realtimeTick), 4);
  const saver = setInterval(() => persist(), 1_000);

  return {
    lobby,
    accounts,
    logins,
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
      clearInterval(rtClock);
      if (adminTimer) clearTimeout(adminTimer);
      clearInterval(saver);
      persist(true);
      logins.flush();
      safely("comptes en attente d'écriture", () => accounts.flush());
      for (const c of conns) c.ws.terminate();
      return new Promise((r) => {
        http.close(() => r());
        // close() attend les connexions ouvertes, y compris celles que les navigateurs ouvrent d'avance
        // sans rien y envoyer : l'arrêt n'en finirait pas.
        http.closeAllConnections();
      });
    },
  };
}
