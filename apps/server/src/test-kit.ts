import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PROTOCOL_VERSION, type ServerMessage } from "@tripot/shared";
import { WebSocket } from "ws";
import { Visitor, signup } from "../../../scripts/lib/account.js";
import { loadConfig, type ServerConfig } from "./config.js";
import { InviteStore, inviteLink } from "./invites.js";
import { createTripotServer } from "./server.js";

/* Banc des tests du serveur : un vrai serveur sur un port libre, de vrais WebSocket. */

export interface Bench {
  dir: string;
  config: ServerConfig;
  invites: InviteStore;
  server: ReturnType<typeof createTripotServer>;
  url: string;
  logs: string[];
  /** Arrête puis relance sur les mêmes données. */
  restart(between?: () => void): Promise<void>;
  close(): Promise<void>;
}

export async function bench(env: NodeJS.ProcessEnv = {}, dir = mkdtempSync(join(tmpdir(), "tripot-"))): Promise<Bench> {
  const config = loadConfig({ TRIPOT_PORT: "0", TRIPOT_DATA_DIR: dir, TRIPOT_STATIC_DIR: "none", ...env }, dir);
  const b = { dir, config, logs: [] as string[] } as Bench;
  const start = async () => {
    b.invites = new InviteStore(dir);
    b.server = createTripotServer(config, b.invites, (m) => b.logs.push(m));
    b.url = `http://127.0.0.1:${(await b.server.listen()).port}`;
  };
  await start();
  b.restart = async (between) => {
    await b.server.close();
    between?.();
    await start();
  };
  b.close = async () => {
    await b.server.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return b;
}

/** Empreinte d'un mot de passe que personne ne connaît : pour les comptes que les tests ouvrent directement. */
const ANY = `scrypt$15$8$3$${"A".repeat(22)}$${"A".repeat(43)}`;

/** Compte déjà connecté, sans passer par la page : les tests de la porte elle-même sont dans accounts/. */
export function member(b: Bench, name: string, admin = false): Visitor {
  const a = b.server.accounts.named(name) ?? b.server.accounts.add({ name, password: ANY, admin });
  const { token } = b.server.logins.open(a.id, true);
  return new Visitor(b.url, { [cookieName(b)]: token });
}

export const GOOD = "trois petits cagous";
export const OTHER = "quatre grands notous";

export const cookieName = (at: { url: string } | Visitor): string => `tripot-${new URL("origin" in at ? at.origin : at.url).port}`;
export const invitation = (b: Bench, label = "invité", admin = false): string => inviteLink(b.url, b.invites.create(label, admin ? "admin" : "player").token);
/** Compte créé par la vraie porte, avec le mot de passe GOOD. */
export const newcomer = (b: Bench, name: string, admin = false): Promise<Visitor> => signup(invitation(b, undefined, admin), name, GOOD);

/** Un administrateur en ligne, dans la salle qu'il vient d'ouvrir. */
export async function openRoom(b: Bench, name: string, game = "monoflop") {
  const host = await online(member(b, name, true));
  host.send({ t: "room.create", id: 1, game });
  const room = (await host.next("room", (m) => m.room !== null)).room!;
  return { host, room };
}

export async function online(v: Visitor): Promise<Peer> {
  const p = new Peer(v);
  await p.hello();
  return p;
}

export class Peer {
  ws: WebSocket;
  inbox: ServerMessage[] = [];
  closed: Promise<number>;
  private opened: Promise<void>;
  private waiters: (() => void)[] = [];

  constructor(who: Visitor, headers: Record<string, string> = {}) {
    this.ws = new WebSocket(who.wsUrl, { headers: { ...who.headers, ...headers } });
    this.ws.on("message", (d, bin) => {
      if (bin) return;
      this.inbox.push(JSON.parse(d.toString()) as ServerMessage);
      this.waiters.splice(0).forEach((w) => w());
    });
    this.closed = new Promise((r) => this.ws.on("close", (code) => r(code)));
    this.opened = new Promise((res, rej) => {
      this.ws.once("open", () => res());
      this.ws.once("error", rej);
    });
    this.opened.catch(() => {});
  }

  open(): Promise<void> {
    return this.opened;
  }

  send(m: object): void {
    this.ws.send(JSON.stringify(m));
  }

  async next<T extends ServerMessage["t"]>(t: T, pred: (m: Extract<ServerMessage, { t: T }>) => boolean = () => true) {
    for (;;) {
      const i = this.inbox.findIndex((m) => m.t === t && pred(m as Extract<ServerMessage, { t: T }>));
      if (i >= 0) return this.inbox.splice(i, 1)[0] as Extract<ServerMessage, { t: T }>;
      await new Promise<void>((r) => this.waiters.push(r));
    }
  }

  async hello(o: { client?: string; salon?: string } = {}) {
    await this.open();
    this.send({ t: "hello", v: PROTOCOL_VERSION, client: o.client ?? "onglet-de-test-0001", ...(o.salon ? { salon: o.salon } : {}) });
    return this.next("welcome");
  }
}
