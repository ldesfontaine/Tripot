import { mkdtempSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PROTOCOL_VERSION, type MView, type ServerMessage } from "@tripot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { loadConfig } from "./config.js";
import { InviteStore } from "./invites.js";
import { createTripotServer } from "./server.js";

let dir: string;
let port: number;
let invite: string;
let invites: InviteStore;
let server: ReturnType<typeof createTripotServer>;
let config: ReturnType<typeof loadConfig>;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "tripot-"));
  config = loadConfig({ TRIPOT_PORT: "0", TRIPOT_DATA_DIR: dir, TRIPOT_STATIC_DIR: "none" }, dir);
  invites = new InviteStore(config.dataDir);
  invite = invites.create("test").token;
  server = createTripotServer(config, invites);
  port = (await server.listen()).port;
});

afterAll(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

class Peer {
  ws: WebSocket;
  inbox: ServerMessage[] = [];
  closed: Promise<number>;
  private opened: Promise<void>;
  private waiters: (() => void)[] = [];

  constructor(origin = `http://127.0.0.1:${port}`) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { Origin: origin } });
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

  async hello(name: string, resume?: string, auth: object = { invite }) {
    await this.open();
    this.send({ t: "hello", v: PROTOCOL_VERSION, ...auth, name, ...(resume ? { resume } : {}) });
    return this.next("welcome");
  }
}

describe("serveur WebSocket", () => {
  it("refuse une origine étrangère dès l'upgrade", async () => {
    const p = new Peer("https://evil.example");
    await expect(p.open()).rejects.toThrow(/403/);
  });

  it("coupe une invitation invalide", async () => {
    const p = new Peer();
    await p.open();
    p.send({ t: "hello", v: PROTOCOL_VERSION, invite: "x".repeat(43), name: "Intrus" });
    expect(await p.next("bye")).toEqual({ t: "bye", reason: "unauthorized" });
    expect(await p.closed).toBe(4001);
  });

  it("coupe un client qui parle avant de s'authentifier", async () => {
    const p = new Peer();
    await p.open();
    p.send({ t: "room.create", id: 1, game: "monoflop" });
    expect(await p.closed).toBe(4001);
  });

  it("joue un aller-retour lobby complet entre deux joueurs", async () => {
    const a = new Peer();
    const b = new Peer();
    await a.hello("Ana");
    await b.hello("Bob");
    a.send({ t: "room.create", id: 1, game: "monoflop" });
    expect(await a.next("ack")).toEqual({ t: "ack", id: 1, ok: true });
    const { room } = await a.next("room", (m) => m.room !== null);
    b.send({ t: "room.join", id: 1, code: room!.code });
    await b.next("ack");
    const seen = await a.next("room", (m) => (m.room?.players.length ?? 0) === 2);
    expect(seen.room!.players.map((p) => p.name)).toEqual(["Ana", "Bob"]);
    b.send({ t: "room.start", id: 2 });
    expect(await b.next("ack", (m) => m.id === 2)).toEqual({ t: "ack", id: 2, ok: false, code: "not_host" });
    a.ws.close();
    b.ws.close();
  });

  it("reprend la session après coupure, sans rejouer une action déjà traitée", async () => {
    const a = new Peer();
    const w = await a.hello("Ana");
    a.send({ t: "room.create", id: 1, game: "jour-de-paie" });
    await a.next("ack");
    const code = (await a.next("room", (m) => m.room !== null)).room!.code;
    a.ws.terminate();
    await a.closed;

    const a2 = new Peer();
    const w2 = await a2.hello("Ana", w.resume);
    expect(w2.playerId).toBe(w.playerId);
    expect(w2.lastAck).toBe(1);
    expect((await a2.next("room")).room?.code).toBe(code);
    // Le client renvoie l'action 1 (ack perdu) : ré-acquittée, pas de second salon.
    a2.send({ t: "room.create", id: 1, game: "jour-de-paie" });
    expect(await a2.next("ack")).toEqual({ t: "ack", id: 1, ok: true });
    expect(server.lobby.rooms.has(code)).toBe(true);
    expect([...server.lobby.rooms.values()].filter((r) => r.hostId === w.playerId)).toHaveLength(1);
    a2.ws.close();
  });

  it("remplace l'ancienne connexion si la session est reprise ailleurs", async () => {
    const a = new Peer();
    const w = await a.hello("Ana");
    const a2 = new Peer();
    await a2.hello("Ana", w.resume);
    expect(await a.next("bye")).toEqual({ t: "bye", reason: "replaced" });
    expect(await a.closed).toBe(4004);
    a2.ws.close();
  });

  it("limite le débit puis coupe un client qui insiste", async () => {
    const a = new Peer();
    await a.hello("Spam");
    for (let i = 0; i < 80; i++) a.send({ t: "ping", n: i });
    expect(await a.next("error", (m) => m.code === "rate_limited")).toBeTruthy();
    expect(await a.closed).toBe(4003);
  });

  it("ignore le binaire hors d'un match temps réel, et coupe un client qui en abuse", async () => {
    const a = new Peer();
    await a.hello("Bin");
    for (let k = 0; k < 400; k++) a.ws.send(Buffer.from([1, 2, 3]));
    expect(await a.next("error", (m) => m.code === "rate_limited")).toBeTruthy();
    a.ws.close();
  });

  it("coupe immédiatement une invitation révoquée", async () => {
    const extra = invites.create("temp");
    const p = new Peer();
    await p.open();
    p.send({ t: "hello", v: PROTOCOL_VERSION, invite: extra.token, name: "Temp" });
    await p.next("welcome");
    // Une révocation par la CLI touche le fichier ; le serveur le relit au prochain hello.
    invites.revoke(extra.invite.id);
    const q = new Peer();
    await q.open();
    q.send({ t: "hello", v: PROTOCOL_VERSION, invite: extra.token, name: "Temp" });
    expect(await q.closed).toBe(4001);
    p.ws.close();
  });

  it("fait entrer un invité par le lien du salon, puis lance une partie de MonoFlop", async () => {
    const a = new Peer();
    await a.hello("Ana");
    a.send({ t: "room.create", id: 1, game: "monoflop" });
    const { room } = await a.next("room", (m) => m.room !== null);
    const g = new Peer();
    await g.hello("Gus", undefined, { salon: room!.salon });
    const joined = await g.next("room", (m) => m.room !== null);
    expect(joined.room!.code).toBe(room!.code);
    g.send({ t: "room.create", id: 1, game: "monoflop" });
    expect(await g.next("ack")).toMatchObject({ ok: false, code: "salon_only" });
    g.send({ t: "room.ready", id: 2, ready: true });
    await g.next("ack", (m) => m.id === 2);
    a.send({ t: "room.start", id: 2 });
    const game = await a.next("game");
    expect((game.state as MView).players).toHaveLength(2);
    expect("decks" in (game.state as object)).toBe(false);
    a.ws.close();
    g.ws.close();
  });

  it("refuse un lien de salon inconnu", async () => {
    const p = new Peer();
    await p.open();
    p.send({ t: "hello", v: PROTOCOL_VERSION, salon: "z".repeat(32), name: "Intrus" });
    expect(await p.closed).toBe(4001);
  });

  it("reprend une partie en cours après redémarrage du serveur", async () => {
    const a = new Peer();
    const w = await a.hello("Ana");
    a.send({ t: "room.create", id: 1, game: "monoflop" });
    const { room } = await a.next("room", (m) => m.room !== null);
    const b = new Peer();
    const wb = await b.hello("Bob", undefined, { salon: room!.salon });
    b.send({ t: "room.ready", id: 1, ready: true });
    await b.next("ack");
    a.send({ t: "room.start", id: 2 });
    const before = await a.next("game");
    a.ws.close();
    b.ws.close();
    await server.close();

    server = createTripotServer({ ...config, port: 0 }, invites);
    port = (await server.listen()).port;
    const a2 = new Peer();
    const w2 = await a2.hello("Ana", w.resume);
    expect(w2.playerId).toBe(w.playerId);
    const after = await a2.next("game");
    expect((after.state as MView).players).toEqual((before.state as MView).players);
    const b2 = new Peer();
    const wb2 = await b2.hello("Bob", wb.resume, { salon: room!.salon });
    expect(wb2.playerId).toBe(wb.playerId);
    a2.ws.close();
    b2.ws.close();
  });

  it("s'arrête tout de suite, même si un navigateur garde une connexion ouverte sans rien y envoyer", async () => {
    const d = mkdtempSync(join(tmpdir(), "tripot-"));
    const srv = createTripotServer(loadConfig({ TRIPOT_PORT: "0", TRIPOT_DATA_DIR: d, TRIPOT_STATIC_DIR: "none" }, d), new InviteStore(d));
    const idle = connect((await srv.listen()).port, "127.0.0.1");
    await new Promise((r) => idle.once("connect", r));
    idle.on("error", () => {});
    await new Promise((r) => setTimeout(r, 50));
    const stopped = srv.close().then(() => "arrêté");
    expect(await Promise.race([stopped, new Promise((r) => setTimeout(() => r("bloqué"), 1000))])).toBe("arrêté");
    idle.destroy();
    rmSync(d, { recursive: true, force: true });
  });

  it("refuse l'ancien lien après régénération, mais laisse revenir un invité déjà admis", async () => {
    const a = new Peer();
    await a.hello("Ana");
    a.send({ t: "room.create", id: 1, game: "monoflop" });
    const { room } = await a.next("room", (m) => m.room !== null);
    const g = new Peer();
    const wg = await g.hello("Gus", undefined, { salon: room!.salon });
    a.send({ t: "room.relink", id: 2 });
    const fresh = await a.next("room", (m) => m.room !== null && m.room.salon !== room!.salon);
    g.ws.terminate();
    const intrus = new Peer();
    await intrus.open();
    intrus.send({ t: "hello", v: PROTOCOL_VERSION, salon: room!.salon, name: "Intrus" });
    expect(await intrus.closed).toBe(4001);
    const back = new Peer();
    const wb = await back.hello("Gus", wg.resume, { salon: room!.salon });
    expect(wb.playerId).toBe(wg.playerId);
    expect((await back.next("room")).room?.salon).toBe(fresh.room!.salon);
    a.ws.close();
    back.ws.close();
  });

  it("ouvre le panneau admin aux invitations personnelles seulement, et journalise", async () => {
    const a = new Peer();
    await a.hello("Ana");
    a.send({ t: "room.create", id: 1, game: "monoflop" });
    const { room } = await a.next("room", (m) => m.room !== null);
    const g = new Peer();
    const wg = await g.hello("Gus", undefined, { salon: room!.salon });
    g.send({ t: "admin.list", id: 1 });
    expect(await g.next("ack")).toMatchObject({ ok: false, code: "not_admin" });
    a.send({ t: "admin.list", id: 2 });
    expect(await a.next("ack", (m) => m.id === 2)).toEqual({ t: "ack", id: 2, ok: true });
    const first = await a.next("admin");
    expect(first.data.rooms.some((r) => r.code === room!.code)).toBe(true);
    a.send({ t: "admin.kick", id: 3, code: room!.code, player: wg.playerId });
    // Une action réussie est acquittée comme telle (et pas « réservé aux administrateurs »).
    expect(await a.next("ack", (m) => m.id === 3)).toEqual({ t: "ack", id: 3, ok: true });
    expect(await g.next("error")).toEqual({ t: "error", code: "kicked" });
    const after = await a.next("admin", (m) => m.data.audit.some((e) => e.action === "admin.kick"));
    expect(after.data.audit[0]).toMatchObject({ action: "admin.kick", ok: true });
    const { readFileSync } = await import("node:fs");
    expect(readFileSync(join(dir, "audit.log"), "utf8")).toContain("admin.kick");
    a.ws.close();
    g.ws.close();
  });

  it("coupe un invité expulsé et lui refuse le retour, jeton de reprise compris", async () => {
    const a = new Peer();
    await a.hello("Ana");
    a.send({ t: "room.create", id: 1, game: "monoflop" });
    const { room } = await a.next("room", (m) => m.room !== null);
    const g = new Peer();
    const wg = await g.hello("Gus", undefined, { salon: room!.salon });
    a.send({ t: "admin.kick", id: 2, code: room!.code, player: wg.playerId });
    expect(await g.closed).toBe(4001);
    const back = new Peer();
    await back.open();
    back.send({ t: "hello", v: PROTOCOL_VERSION, salon: room!.salon, name: "Gus", resume: wg.resume });
    expect(await back.closed).toBe(4001);
    a.ws.close();
  });

  it("survit aux trames hostiles : JSON cassé, clés inconnues, prototype, binaire bidon, message géant", async () => {
    for (const raw of ["{", "null", "[]", '{"t":"hello"}', '{"t":"room.create","id":1,"game":"monoflop","x":1}', '{"__proto__":{"t":"hello"}}']) {
      const p = new Peer();
      await p.open();
      p.ws.send(raw);
      expect(await p.closed, raw).toBe(4001);
    }
    const big = new Peer();
    await big.hello("Gros");
    big.ws.send("x".repeat(5000));
    expect(await big.closed).toBe(1009);
    const ok = new Peer();
    expect((await ok.hello("Encore")).t).toBe("welcome");
    ok.ws.close();
  });

  it("limite les connexions par minute et par IP", async () => {
    const other = createTripotServer({ ...config, port: 0, dataDir: mkdtempSync(join(tmpdir(), "tripot-rate-")), limits: { ...config.limits, connectionsPerMinutePerIp: 2 } }, invites);
    const main = port;
    port = (await other.listen()).port;
    const [p1, p2, p3] = [new Peer(), new Peer(), new Peer()];
    await p1.open();
    await p2.open();
    await expect(p3.open()).rejects.toThrow(/429/);
    port = main;
    await other.close();
  });

  it("joue un match TheStick : inputs binaires en entrée, snapshots delta en sortie", async () => {
    const { encodeInputPacket, decodeSnapshot, Btn } = await import("@tripot/shared");
    const a = new Peer();
    await a.hello("Ana");
    a.send({ t: "room.create", id: 1, game: "thestick" });
    const { room } = await a.next("room", (m) => m.room !== null);
    const b = new Peer();
    await b.hello("Bob", undefined, { salon: room!.salon });
    b.send({ t: "room.ready", id: 1, ready: true });
    await b.next("ack");
    a.send({ t: "room.start", id: 2 });
    await a.next("game");
    const snaps: Uint8Array[] = [];
    a.ws.on("message", (d, bin) => bin && snaps.push(new Uint8Array(d as Buffer)));
    let seq = 0;
    for (let k = 0; k < 60; k++) {
      seq++;
      a.ws.send(encodeInputPacket({ ackSnap: 0xffff, viewTick: 0, inputs: [{ seq, buttons: k > 20 ? Btn.Right : 0 }] }));
      await new Promise((r) => setTimeout(r, 16));
    }
    await new Promise((r) => setTimeout(r, 200));
    expect(snaps.length).toBeGreaterThan(20);
    const first = decodeSnapshot(snaps[0]!, () => undefined);
    const last = decodeSnapshot(snaps.at(-1)!, () => undefined);
    expect(first && first !== "nobase" && last && last !== "nobase").toBe(true);
    const x0 = (first as { fighters: number[][] }).fighters[0]![0]!;
    const x1 = (last as { fighters: number[][] }).fighters[0]![0]!;
    expect(x1).toBeGreaterThan(x0);
    expect((last as { ackSeq: number }).ackSeq).toBeGreaterThan(40);
    a.ws.close();
    b.ws.close();
  });

  it("refuse de lancer un 2 contre 2 à deux joueurs", async () => {
    const a = new Peer();
    await a.hello("Ana");
    a.send({ t: "room.create", id: 1, game: "thestick" });
    const { room } = await a.next("room", (m) => m.room !== null);
    a.send({ t: "room.settings", id: 2, settings: { mode: "teams" } });
    const b = new Peer();
    await b.hello("Bob", undefined, { salon: room!.salon });
    b.send({ t: "room.ready", id: 1, ready: true });
    await b.next("ack");
    a.send({ t: "room.start", id: 3 });
    expect(await a.next("ack", (m) => m.id === 3)).toMatchObject({ ok: false, code: "not_ready", msg: expect.stringMatching(/2 contre 2/) });
    a.ws.close();
    b.ws.close();
  });
});
