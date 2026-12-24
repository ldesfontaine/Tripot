import { readFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { PROTOCOL_VERSION, type MView } from "@tripot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Visitor } from "../../../scripts/lib/account.js";
import { Peer, bench, member, type Bench } from "./test-kit.js";

let b0: Bench;
beforeAll(async () => {
  b0 = await bench();
});
afterAll(() => b0.close());

/** Un joueur connecté, prêt à ouvrir son WebSocket. */
const peer = (name: string, admin = false) => new Peer(member(b0, name, admin));

describe("serveur WebSocket", () => {
  it("refuse une origine étrangère dès l'upgrade", async () => {
    const p = new Peer(member(b0, "Ana"), { Origin: "https://evil.example" });
    await expect(p.open()).rejects.toThrow(/403/);
  });

  it("coupe une page sans session, et un cookie inventé", async () => {
    for (const cookies of [{}, { [`tripot-${new URL(b0.url).port}`]: "x".repeat(43) }]) {
      const p = new Peer(new Visitor(b0.url, cookies as Record<string, string>));
      await p.open();
      p.send({ t: "hello", v: PROTOCOL_VERSION, client: "onglet-de-test-0001" });
      expect(await p.next("bye")).toEqual({ t: "bye", reason: "unauthorized" });
      expect(await p.closed).toBe(4001);
    }
  });

  it("dit à une page d'avant la mise à jour de se recharger, même sans cookie", async () => {
    const p = new Peer(new Visitor(b0.url));
    await p.open();
    p.send({ t: "hello", v: 3, invite: "x".repeat(43), name: "Ana" });
    expect(await p.closed).toBe(4002);
  });

  it("retire sa salle à une page d'avant la mise à jour, pour qu'aucun voile ne reste sur le message", async () => {
    const p = new Peer(new Visitor(b0.url));
    await p.open();
    p.send({ t: "hello", v: 3, client: "onglet-d-avant-0001" });
    expect(await p.closed).toBe(4002);
    expect(p.inbox.map((m) => m.t)).toEqual(["room", "bye"]);
    expect(p.inbox[0]).toEqual({ t: "room", room: null });
  });

  it("coupe un client qui parle avant de se présenter", async () => {
    const p = peer("Ana 4", true);
    await p.open();
    p.send({ t: "room.create", id: 1, game: "monoflop" });
    expect(await p.closed).toBe(4001);
  });

  it("joue un aller-retour lobby complet entre deux joueurs", async () => {
    const a = peer("Ana 5", true);
    const b = peer("Bob 5", true);
    await a.hello();
    await b.hello();
    a.send({ t: "room.create", id: 1, game: "monoflop" });
    expect(await a.next("ack")).toEqual({ t: "ack", id: 1, ok: true });
    const { room } = await a.next("room", (m) => m.room !== null);
    b.send({ t: "room.join", id: 1, code: room!.code });
    await b.next("ack");
    const seen = await a.next("room", (m) => (m.room?.players.length ?? 0) === 2);
    expect(seen.room!.players.map((p) => p.name)).toEqual(["Ana 5", "Bob 5"]);
    b.send({ t: "room.start", id: 2 });
    expect(await b.next("ack", (m) => m.id === 2)).toEqual({ t: "ack", id: 2, ok: false, code: "not_host" });
    a.ws.close();
    b.ws.close();
  });

  it("reprend la session après coupure, sans rejouer une action déjà traitée", async () => {
    const a = peer("Ana 6", true);
    const w = await a.hello();
    a.send({ t: "room.create", id: 1, game: "jour-de-paie" });
    await a.next("ack");
    const code = (await a.next("room", (m) => m.room !== null)).room!.code;
    a.ws.terminate();
    await a.closed;

    const a2 = peer("Ana 6", true);
    const w2 = await a2.hello();
    expect(w2.playerId).toBe(w.playerId);
    expect(w2.lastAck).toBe(1);
    expect((await a2.next("room")).room?.code).toBe(code);
    // Le client renvoie l'action 1 (ack perdu) : ré-acquittée, pas de second salon.
    a2.send({ t: "room.create", id: 1, game: "jour-de-paie" });
    expect(await a2.next("ack")).toEqual({ t: "ack", id: 1, ok: true });
    expect(b0.server.lobby.rooms.has(code)).toBe(true);
    expect([...b0.server.lobby.rooms.values()].filter((r) => r.hostId === w.playerId)).toHaveLength(1);
    a2.ws.close();
  });

  it("remplace l'ancienne connexion si la session est reprise ailleurs", async () => {
    const a = peer("Ana 7", true);
    await a.hello();
    const a2 = peer("Ana 7", true);
    await a2.hello();
    expect(await a.next("bye")).toEqual({ t: "bye", reason: "replaced" });
    expect(await a.closed).toBe(4004);
    a2.ws.close();
  });

  it("limite le débit puis coupe un client qui insiste", async () => {
    const a = peer("Spam 8");
    await a.hello();
    for (let i = 0; i < 80; i++) a.send({ t: "ping", n: i });
    expect(await a.next("error", (m) => m.code === "rate_limited")).toBeTruthy();
    expect(await a.closed).toBe(4003);
  });

  it("ignore le binaire hors d'un match temps réel, et coupe un client qui en abuse", async () => {
    const a = peer("Bin 9");
    await a.hello();
    for (let k = 0; k < 400; k++) a.ws.send(Buffer.from([1, 2, 3]));
    expect(await a.next("error", (m) => m.code === "rate_limited")).toBeTruthy();
    a.ws.close();
  });

  it("en partie temps réel, l'avalanche d'un gel de vingt secondes n'expulse personne ; une inondation, si", async () => {
    const a = peer("Ana 9g", true);
    await a.hello();
    a.send({ t: "room.create", id: 1, game: "thestick" });
    const { room } = await a.next("room", (m) => m.room !== null);
    const b = peer("Bob 9g");
    await b.hello({ salon: room!.salon });
    b.send({ t: "room.ready", id: 1, ready: true });
    await b.next("ack");
    a.send({ t: "room.start", id: 2 });
    await a.next("game");
    const { encodeInputPacket } = await import("@tripot/shared");
    const flood = (n: number) => {
      for (let k = 1; k <= n; k++) a.ws.send(encodeInputPacket({ ackSnap: 0xffff, viewTick: 0, inputs: [{ seq: k & 0xffff, buttons: 0 }] }));
    };
    flood(1200);
    a.send({ t: "ping", n: 77 });
    expect(await a.next("pong", (m) => m.n === 77)).toBeTruthy();
    flood(4000);
    expect(await a.closed).toBe(4003);
    b.ws.close();
  });

  it("fait entrer un invité par le lien du salon, puis lance une partie de MonoFlop", async () => {
    const a = peer("Ana 11", true);
    await a.hello();
    a.send({ t: "room.create", id: 1, game: "monoflop" });
    const { room } = await a.next("room", (m) => m.room !== null);
    const g = peer("Gus 11");
    await g.hello({ salon: room!.salon });
    const joined = await g.next("room", (m) => m.room !== null);
    expect(joined.room!.code).toBe(room!.code);
    g.send({ t: "room.ready", id: 2, ready: true });
    await g.next("ack", (m) => m.id === 2);
    a.send({ t: "room.start", id: 2 });
    const game = await a.next("game");
    expect((game.state as MView).players).toHaveLength(2);
    expect("decks" in (game.state as object)).toBe(false);
    a.ws.close();
    g.ws.close();
  });

  it("annonce un lien de salon inconnu sans déconnecter la personne", async () => {
    const p = peer("Perdu");
    await p.hello({ salon: "z".repeat(32) });
    expect(await p.next("error")).toEqual({ t: "error", code: "room_closed" });
    expect((await p.next("room")).room).toBeNull();
    p.ws.close();
  });

  it("retrouve la partie en cours depuis un autre navigateur, et prévient l'ancien", async () => {
    const a = peer("Nomade", true);
    const w = await a.hello({ client: "onglet-du-bureau-01" });
    a.send({ t: "room.create", id: 1, game: "monoflop" });
    const { room } = await a.next("room", (m) => m.room !== null);
    const g = peer("Ami");
    await g.hello({ salon: room!.salon });
    g.send({ t: "room.ready", id: 1, ready: true });
    await g.next("ack");
    a.send({ t: "room.start", id: 2 });
    await a.next("game");
    // Une autre session du même compte, avec un autre cookie : même place, mais actions reprises à zéro.
    const a2 = peer("Nomade", true);
    const w2 = await a2.hello({ client: "onglet-du-salon-001" });
    expect(w2).toMatchObject({ playerId: w.playerId, resumed: false, lastAck: 2 });
    // L'ordre du tour est tiré au sort : on cherche le joueur, pas sa position.
    expect(((await a2.next("game")).state as MView).players.map((p) => p.id)).toContain(w.playerId);
    expect(await a.next("bye")).toEqual({ t: "bye", reason: "replaced" });
    a2.ws.close();
    g.ws.close();
  });

  it("reprend une partie en cours après redémarrage du serveur", async () => {
    const a = peer("Ana 13", true);
    const w = await a.hello();
    a.send({ t: "room.create", id: 1, game: "monoflop" });
    const { room } = await a.next("room", (m) => m.room !== null);
    const b = peer("Bob 13");
    const wb = await b.hello({ salon: room!.salon });
    b.send({ t: "room.ready", id: 1, ready: true });
    await b.next("ack");
    a.send({ t: "room.start", id: 2 });
    const before = await a.next("game");
    a.ws.close();
    b.ws.close();
    await b0.restart();
    const a2 = peer("Ana 13", true);
    const w2 = await a2.hello();
    expect(w2.playerId).toBe(w.playerId);
    const after = await a2.next("game");
    expect((after.state as MView).players).toEqual((before.state as MView).players);
    const b2 = peer("Bob 13");
    const wb2 = await b2.hello();
    expect(wb2.playerId).toBe(wb.playerId);
    a2.ws.close();
    b2.ws.close();
  });

  it("s'arrête tout de suite, même si un navigateur garde une connexion ouverte sans rien y envoyer", async () => {
    const other = await bench();
    const idle = connect(Number(new URL(other.url).port), "127.0.0.1");
    await new Promise((r) => idle.once("connect", r));
    idle.on("error", () => {});
    await new Promise((r) => setTimeout(r, 50));
    const stopped = other.close().then(() => "arrêté");
    expect(await Promise.race([stopped, new Promise((r) => setTimeout(() => r("bloqué"), 1000))])).toBe("arrêté");
    idle.destroy();
  });

  it("refuse l'ancien lien après régénération, mais laisse revenir un invité déjà admis", async () => {
    const a = peer("Ana 15", true);
    await a.hello();
    a.send({ t: "room.create", id: 1, game: "monoflop" });
    const { room } = await a.next("room", (m) => m.room !== null);
    const g = peer("Gus 15");
    const wg = await g.hello({ salon: room!.salon });
    a.send({ t: "room.relink", id: 2 });
    await a.next("room", (m) => m.room !== null && m.room.salon !== room!.salon);
    g.ws.terminate();
    const late = peer("Retardataire");
    await late.hello({ salon: room!.salon });
    expect(await late.next("error")).toEqual({ t: "error", code: "room_closed" });
    late.ws.close();
    const back = peer("Gus 15");
    const wb = await back.hello();
    expect(wb.playerId).toBe(wg.playerId);
    // Il retrouve la salle ; le lien, lui, ne va qu'à qui peut la mener.
    expect((await back.next("room")).room).toMatchObject({ code: room!.code, salon: "" });
    a.ws.close();
    back.ws.close();
  });

  it("ouvre le panneau admin aux comptes administrateurs seulement, et journalise", async () => {
    const a = peer("Ana 16", true);
    await a.hello();
    a.send({ t: "room.create", id: 1, game: "monoflop" });
    const { room } = await a.next("room", (m) => m.room !== null);
    const g = peer("Gus 16");
    const wg = await g.hello({ salon: room!.salon });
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
    expect(readFileSync(join(b0.dir, "audit.log"), "utf8")).toContain("admin.kick");
    a.ws.close();
    g.ws.close();
  });

  it("sort un joueur expulsé et lui refuse le retour dans cette salle", async () => {
    const a = peer("Ana 17", true);
    await a.hello();
    a.send({ t: "room.create", id: 1, game: "monoflop" });
    const { room } = await a.next("room", (m) => m.room !== null);
    const g = peer("Gus 17");
    const wg = await g.hello({ salon: room!.salon });
    a.send({ t: "admin.kick", id: 2, code: room!.code, player: wg.playerId });
    expect(await g.next("error")).toEqual({ t: "error", code: "kicked" });
    g.ws.close();
    const back = peer("Gus 17");
    await back.hello({ salon: room!.salon });
    expect(await back.next("error")).toEqual({ t: "error", code: "kicked" });
    back.send({ t: "room.join", id: 5, code: room!.code });
    expect(await back.next("ack")).toMatchObject({ ok: false, code: "not_admin" });
    a.ws.close();
    back.ws.close();
  });

  it("survit aux trames hostiles : JSON cassé, clés inconnues, prototype, binaire bidon, message géant", async () => {
    for (const raw of ["{", "null", "[]", '{"t":"hello"}', '{"t":"room.create","id":1,"game":"monoflop","x":1}', '{"__proto__":{"t":"hello"}}']) {
      const p = peer("Hostile");
      await p.open();
      p.ws.send(raw);
      expect(await p.closed, raw).toBe(4001);
    }
    const big = peer("Gros 18");
    await big.hello();
    big.ws.send("x".repeat(5000));
    expect(await big.closed).toBe(1009);
    const ok = peer("Encore");
    expect((await ok.hello()).t).toBe("welcome");
    ok.ws.close();
  });

  it("limite les connexions par adresse pour les inconnus, par compte pour les joueurs", async () => {
    const other = await bench({ TRIPOT_CONNECTIONS_PER_MINUTE_PER_IP: "2" });
    const stranger = () => new Peer(new Visitor(other.url));
    await stranger().open();
    await stranger().open();
    await expect(stranger().open()).rejects.toThrow(/429/);
    // Même adresse, mais connecté : l'inconnu ne ferme pas la porte à ses voisins.
    const ana = member(other, "Ana");
    await new Peer(ana).open();
    await new Peer(ana).open();
    await expect(new Peer(ana).open()).rejects.toThrow(/429/);
    await new Peer(member(other, "Bob")).open();
    await other.close();
  });

  it("joue un match TheStick : inputs binaires en entrée, snapshots delta en sortie", async () => {
    const { encodeInputPacket, decodeSnapshot, Btn } = await import("@tripot/shared");
    const a = peer("Ana 20", true);
    await a.hello();
    a.send({ t: "room.create", id: 1, game: "thestick" });
    const { room } = await a.next("room", (m) => m.room !== null);
    // Un terrain fixe : ailleurs, courir à droite peut mener dans une porte ou dans le vide.
    a.send({ t: "room.settings", id: 2, settings: { arena: "toits", events: "aucun" } });
    const b = peer("Bob 20");
    await b.hello({ salon: room!.salon });
    b.send({ t: "room.ready", id: 1, ready: true });
    await b.next("ack");
    a.send({ t: "room.start", id: 3 });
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
    const a = peer("Ana 21", true);
    await a.hello();
    a.send({ t: "room.create", id: 1, game: "thestick" });
    const { room } = await a.next("room", (m) => m.room !== null);
    a.send({ t: "room.settings", id: 2, settings: { mode: "teams" } });
    const b = peer("Bob 21");
    await b.hello({ salon: room!.salon });
    b.send({ t: "room.ready", id: 1, ready: true });
    await b.next("ack");
    a.send({ t: "room.start", id: 3 });
    expect(await a.next("ack", (m) => m.id === 3)).toMatchObject({ ok: false, code: "not_ready", msg: expect.stringMatching(/2 contre 2/) });
    a.ws.close();
    b.ws.close();
  });
});
