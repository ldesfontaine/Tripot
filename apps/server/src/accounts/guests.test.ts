import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PROTOCOL_VERSION, type MView, type TableInfo } from "@tripot/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Visitor } from "../../../../scripts/lib/account.js";
import { Peer, bench, cookieName, member, online, openRoom, type Bench } from "../test-kit.js";

vi.setConfig({ testTimeout: 20_000 });

/* Entrer par le lien d'une salle, sans compte : par le vrai serveur, HTTP et WebSocket. */

let b: Bench;
beforeAll(async () => {
  b = await bench();
});
afterAll(() => b.close());

class Friend extends Visitor {}
const guestCookie = (at: { url: string } | Visitor) => cookieName(at).replace("tripot-", "tripot-invite-");
const enter = async (v: Visitor, token: string, name: string): Promise<Peer> => {
  await v.must("guest", { token, name });
  return online(v);
};
const table = async (v: Visitor, token: string) => (await v.post<TableInfo & { error?: string }>("table", { token })).body;
const act = async (p: Peer, id: number, a: object) => {
  p.send({ ...a, id });
  return p.next("ack", (m) => m.id === id);
};

describe("entrer", () => {
  it("un pseudo suffit ; le cookie est illisible par la page, le jeton n'est écrit nulle part en clair", async () => {
    const { host, room } = await openRoom(b, "Ana 1");
    const v = new Friend(b.url);
    expect(await table(v, room.salon)).toMatchObject({ name: "Salon de Ana 1", playing: false, seat: null, away: [], host: { name: "Ana 1", here: true } });
    const r = await v.post("guest", { token: room.salon, name: "Gus" });
    expect(r.body).toMatchObject({ seat: "Gus" });
    expect(r.set[0]).toMatch(new RegExp(`^${guestCookie(v)}=[\\w-]{43}; Path=/; HttpOnly; SameSite=Strict; Max-Age=`));
    const token = v.jar.get(guestCookie(v))!;
    expect(JSON.stringify(r.body)).not.toContain(token);
    const p = new Peer(v);
    expect(await p.hello()).toMatchObject({ name: "Gus", admin: false, guest: true });
    const seen = (await p.next("room")).room!;
    expect(seen).toMatchObject({ code: room.code, salon: "" });
    expect(seen.players.map((x) => [x.name, x.guest])).toEqual([["Ana 1", false], ["Gus", true]]);
    expect((await v.session()).body).toEqual({ me: null, empty: false, guest: { name: "Gus" } });
    await expect.poll(() => readFileSync(join(b.dir, "state.json"), "utf8"), { timeout: 5000 }).toContain("Gus");
    for (const f of readdirSync(b.dir)) expect(readFileSync(join(b.dir, f), "utf8"), f).not.toContain(token);
    expect(b.logs.join("\n")).not.toContain(token);
    expect(b.logs.join("\n")).not.toContain(room.salon);
    p.ws.close();
    host.ws.close();
  });

  it("un lien inconnu, remplacé ou d'une salle fermée donne exactement la même réponse", async () => {
    const { host, room } = await openRoom(b, "Ana 2");
    await act(host, 2, { t: "room.relink" });
    const now = (await host.next("room", (m) => m.room !== null && m.room.salon !== room.salon)).room!.salon;
    const v = new Friend(b.url);
    const replies = [await v.post("table", { token: room.salon }), await v.post("table", { token: "x".repeat(32) })];
    await act(host, 3, { t: "room.close" });
    replies.push(await v.post("table", { token: now }), await v.post("guest", { token: now, name: "Gus" }), await v.post("claim", { token: now, seat: "abc" }));
    for (const r of replies) expect([r.status, r.body, r.set]).toEqual([410, { error: "room_closed" }, []]);
    host.ws.close();
  });

  it("refuse le pseudo d'un compte ou d'un présent, en propose un, et ne pose alors aucun cookie", async () => {
    const { host, room } = await openRoom(b, "Ana 3");
    member(b, "Zorro");
    const g = await enter(new Friend(b.url), room.salon, "Gus");
    const v = new Friend(b.url);
    for (const [name, suggest] of [["Zorro", "Zorro 2"], ["z0rro", "z0rro 2"], ["gus", "gus 2"]] as const) {
      const r = await v.post("guest", { token: room.salon, name });
      expect([r.status, r.body, r.set]).toEqual([409, { error: "name_taken", suggest }, []]);
    }
    expect((await v.post("guest", { token: room.salon, name: "<b>" })).body).toEqual({ error: "name_invalid" });
    for (const p of [g, host]) p.ws.close();
  });

  it("porte fermée : plus de nouveaux, les présents reviennent", async () => {
    const { host, room } = await openRoom(b, "Ana 4");
    const v = new Friend(b.url);
    const p = await enter(v, room.salon, "Gus");
    await act(host, 2, { t: "room.door", closed: true });
    expect((await new Friend(b.url).post("guest", { token: room.salon, name: "Bob" })).body).toEqual({ error: "door_closed" });
    p.ws.close();
    await p.closed;
    const back = new Peer(v);
    expect(await back.hello()).toMatchObject({ name: "Gus" });
    back.ws.close();
    host.ws.close();
  });
});

describe("un invité n'a accès qu'à sa salle", () => {
  it("son cookie ne vaut ni session, ni autre salle, ni demande de compte ; un cookie inventé n'est pas adopté", async () => {
    const one = await openRoom(b, "Ana 5");
    const two = await openRoom(b, "Bea 5");
    const v = new Friend(b.url);
    const p = await enter(v, one.room.salon, "Gus");
    expect(await table(v, two.room.salon)).toMatchObject({ seat: null });
    expect((await v.post("password", { current: "x", next: "y" })).body).toEqual({ error: "signed_out" });
    expect((await v.post("color", { color: null })).body).toEqual({ error: "signed_out" });
    for (const [k, a] of [{ t: "room.join", code: two.room.code }, { t: "room.create", game: "monoflop" }, { t: "room.watch", code: two.room.code }, { t: "admin.list" }, { t: "admin.invite", label: "x", admin: true }].entries()) expect(await act(p, k + 1, a), a.t).toMatchObject({ ok: false, code: "not_admin" });
    expect(p.inbox.some((m) => m.t === "admin" || m.t === "link")).toBe(false);
    // Le jeton d'invité présenté comme une session de compte.
    const fake = new Visitor(b.url, { [cookieName(b)]: v.jar.get(guestCookie(v))! });
    expect((await fake.session()).body.me).toBeNull();
    const forged = new Visitor(b.url, { [guestCookie(b)]: "f".repeat(43) });
    const f = new Peer(forged);
    await f.open();
    f.send({ t: "hello", v: PROTOCOL_VERSION, client: "onglet-de-test-0001", salon: one.room.salon });
    expect(await f.closed).toBe(4001);
    await forged.must("guest", { token: one.room.salon, name: "Eve" });
    expect(forged.jar.get(guestCookie(b))).not.toBe("f".repeat(43));
    for (const x of [p, one.host, two.host]) x.ws.close();
  });

  it("une demande venue d'un autre site est refusée", async () => {
    const { host, room } = await openRoom(b, "Ana 6");
    for (const name of ["table", "guest", "claim"]) expect((await new Friend(b.url).post(name, { token: room.salon, name: "Gus", seat: null }, { Origin: "https://evil.example" })).status).toBe(403);
    host.ws.close();
  });
});

describe("coupure, reprise, expulsion", () => {
  it("coupé en pleine partie puis serveur redémarré : même place ; d'un autre navigateur, seulement avec l'accord de l'hôte", async () => {
    const { host, room } = await openRoom(b, "Ana 7");
    const v = new Friend(b.url);
    const p = await enter(v, room.salon, "Gus");
    await act(p, 1, { t: "room.ready", ready: true });
    await act(host, 2, { t: "room.start" });
    const mine = ((await p.next("game")).state as MView).players.find((x) => x.name === "Gus")!.id;

    // En partie, un nouveau venu attend : il voit la salle, jamais le jeu.
    const late = await enter(new Friend(b.url), room.salon, "Tardif");
    expect((await late.next("room")).room!.waiting.map((w) => w.name)).toEqual(["Tardif"]);

    p.ws.terminate();
    await b.restart();
    const back = new Peer(at(v));
    expect((await back.hello()).playerId).toBe(mine);
    expect((await back.next("room")).room).toMatchObject({ code: room.code, phase: "playing", paused: true });
    back.ws.terminate();
    await back.closed;

    const boss = await online(member(b, "Ana 7", true));
    const other = new Friend(b.url);
    let seen = await table(other, room.salon);
    await expect.poll(async () => (seen = await table(other, room.salon)).away.map((a) => a.name)).toContain("Gus");
    const asked = await other.must<TableInfo>("claim", { token: room.salon, seat: seen.away.find((a) => a.name === "Gus")!.id });
    expect(asked).toMatchObject({ seat: null, claim: { name: "Gus", refused: false } });
    const early = new Peer(other);
    await early.open();
    early.send({ t: "hello", v: PROTOCOL_VERSION, client: "onglet-de-test-0002" });
    expect(await early.closed).toBe(4001);
    const { claims } = (await boss.next("room", (m) => (m.room?.claims.length ?? 0) > 0)).room!;
    expect(claims).toMatchObject([{ name: "Gus" }]);
    expect(await act(boss, 3, { t: "room.admit", claim: claims[0]!.id, ok: true })).toMatchObject({ ok: true });
    expect(await table(other, room.salon)).toMatchObject({ seat: "Gus", claim: null });
    const moved = await online(other);
    expect((await moved.next("game")).state).toBeTruthy();
    // L'ancien navigateur n'a plus rien.
    expect((await at(v).session()).body.guest).toBeNull();
    const old = new Peer(at(v));
    await old.open();
    old.send({ t: "hello", v: PROTOCOL_VERSION, client: "onglet-de-test-0001" });
    expect(await old.closed).toBe(4001);
    expect(b.server.lobby.adminRooms().find((r) => r.code === room.code)!.players.map((x) => x.name)).toContain("Gus");
    expect(readFileSync(join(b.dir, "audit.log"), "utf8")).toMatch(/room\.admit.*Gus.*acceptée/);
    expect(late.inbox.some((m) => m.t === "game")).toBe(false);
    for (const x of [moved, boss]) x.ws.close();
  });

  it("expulsé : coupé tout de suite, et ce cookie ne rouvre rien", async () => {
    const { host, room } = await openRoom(b, "Ana 8");
    const v = new Friend(b.url);
    const p = await enter(v, room.salon, "Gus");
    const { room: seen } = await host.next("room", (m) => m.room?.players.length === 2);
    await act(host, 2, { t: "room.kick", player: seen!.players[1]!.id });
    expect(await p.closed).toBe(4008);
    for (const [name, body] of [["table", {}], ["guest", { name: "Autre" }], ["claim", { seat: "x" }]] as const) expect((await v.post(name, { token: room.salon, ...body })).body, name).toEqual({ error: "kicked" });
    const again = new Peer(v);
    await again.open();
    again.send({ t: "hello", v: PROTOCOL_VERSION, client: "onglet-de-test-0001", salon: room.salon });
    expect(await again.closed).toBe(4008);
    host.ws.close();
  });

  it("il part de lui-même, ou la salle ferme : sa connexion tombe avec sa place", async () => {
    const { host, room } = await openRoom(b, "Ana 9");
    const v = new Friend(b.url);
    const p = await enter(v, room.salon, "Gus");
    p.send({ t: "room.leave", id: 1 });
    expect(await p.closed).toBe(4007);
    expect(await table(v, room.salon)).toMatchObject({ seat: null, away: [] });
    const q = await enter(v, room.salon, "Gus");
    await act(host, 2, { t: "room.close" });
    expect(await q.closed).toBe(4009);
    expect((await v.session()).body.guest).toBeNull();
    host.ws.close();
  });
});

describe("limites", () => {
  it("cinq amis entrent d'un coup depuis la même box ; un acharné est freiné, sans gêner une autre adresse", async () => {
    const own = await bench({ TRIPOT_TRUSTED_PROXIES: "127.0.0.1" });
    const { host, room } = await openRoom(own, "Ana");
    const from = (ip: string) => ({ "X-Forwarded-For": ip });
    const names = ["Bob", "Cleo", "Dan", "Eve", "Fred"];
    const all = await Promise.all(names.map((name) => new Visitor(own.url).post("guest", { token: room.salon, name }, from("203.0.113.7"))));
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect((await new Visitor(own.url).post("guest", { token: room.salon, name: "Gina" }, from("203.0.113.7"))).body).toEqual({ error: "room_full" });
    // Essayer des pseudos pour deviner les comptes : vingt, puis il faut attendre.
    let slow = 0;
    for (let k = 0; k < 40; k++) slow += Number((await new Visitor(own.url).post("guest", { token: room.salon, name: `Nom ${k}` }, from("198.51.100.9"))).status === 429);
    expect(slow).toBeGreaterThan(10);
    // Des liens au hasard : freinés, et la vraie salle reste joignable de la même adresse.
    let wrong = 0;
    for (let k = 0; k < 45; k++) wrong += Number((await new Visitor(own.url).post("table", { token: `au-hasard-${String(k).padStart(8, "0")}` }, from("198.51.100.9"))).status === 429);
    expect(wrong).toBeGreaterThan(5);
    expect((await new Visitor(own.url).post("table", { token: room.salon }, from("198.51.100.9"))).status).toBe(200);
    expect((await new Visitor(own.url).post("table", { token: room.salon }, from("203.0.113.8"))).status).toBe(200);
    host.ws.close();
    await own.close();
  });

  it("des cookies d'invité accumulés ne prennent pas les connexions des autres", async () => {
    const own = await bench({ TRIPOT_MAX_CONNECTIONS: "40" });
    const { host, room } = await openRoom(own, "Ana");
    const held: Peer[] = [];
    let refused = 0;
    for (const name of ["Bob", "Cleo", "Dan"]) {
      const v = new Visitor(own.url);
      await v.must("guest", { token: room.salon, name });
      for (let k = 0; k < 10; k++) {
        const p = new Peer(v);
        await p.open().then(() => held.push(p), () => refused++);
      }
    }
    expect(held.length).toBeLessThanOrEqual(9);
    expect(refused).toBeGreaterThanOrEqual(21);
    const boss = await online(member(own, "Bea", true));
    for (const p of [...held, boss, host]) p.ws.terminate();
    await own.close();
  });

  it("des inconnus qui saturent les connexions n'empêchent pas un invité assis de revenir", async () => {
    const own = await bench({ TRIPOT_MAX_CONNECTIONS_PER_IP: "4", TRIPOT_MAX_STRANGERS: "6" });
    const { host, room } = await openRoom(own, "Ana");
    const v = new Visitor(own.url);
    const first = await enter(v, room.salon, "Gus");
    first.ws.terminate();
    const mute: Peer[] = [];
    let refused = 0;
    for (let k = 0; k < 12; k++) {
      const p = new Peer(new Visitor(own.url));
      await p.open().then(() => mute.push(p), () => refused++);
    }
    expect(refused).toBeGreaterThan(5);
    for (let k = 0; k < 8; k++) {
      const p = new Peer(v);
      expect(await p.hello()).toMatchObject({ name: "Gus" });
      p.ws.terminate();
      await p.closed;
    }
    for (const p of [...mute, host]) p.ws.terminate();
    await own.close();
  });

  it("un voisin de box qui tient plusieurs places n'empêche pas un invité assis de revenir", async () => {
    const own = await bench({ TRIPOT_MAX_GUESTS_PER_IP: "6" });
    const { host, room } = await openRoom(own, "Ana");
    const v = new Visitor(own.url);
    const first = await enter(v, room.salon, "Gus");
    first.ws.terminate();
    await first.closed;
    const mute: Peer[] = [];
    let refused = 0;
    for (const name of ["Bob", "Cleo", "Dan"]) {
      const n = new Visitor(own.url);
      await n.must("guest", { token: room.salon, name });
      for (let k = 0; k < 3; k++) {
        const p = new Peer(n);
        await p.open().then(() => mute.push(p), () => refused++);
      }
    }
    expect(refused).toBeGreaterThan(0);
    for (let k = 0; k < 5; k++) {
      const p = new Peer(v);
      expect(await p.hello()).toMatchObject({ name: "Gus" });
      p.ws.terminate();
      await p.closed;
    }
    for (const p of [...mute, host]) p.ws.terminate();
    await own.close();
  });

  it("un compte expulsé ne revient pas comme invité dans le même navigateur, et un voisin acharné ne bloque pas un invité assis", async () => {
    const { host, room } = await openRoom(b, "Ana 10");
    const paul = member(b, "Paul 10");
    const p = new Peer(paul);
    const { playerId } = await p.hello({ salon: room.salon });
    const v = new Friend(b.url);
    const g = await enter(v, room.salon, "Gus");
    await act(host, 2, { t: "room.kick", player: playerId });
    for (const [name, body] of [["guest", { name: "Autre" }], ["claim", { seat: "x" }]] as const) expect((await paul.post(name, { token: room.salon, ...body })).body, name).toEqual({ error: "kicked" });
    const flood = await Promise.all(Array.from({ length: 90 }, () => new Friend(b.url).post("table", { token: room.salon })));
    expect(flood.some((r) => r.status === 429)).toBe(true);
    expect(await table(v, room.salon)).toMatchObject({ seat: "Gus" });
    for (const x of [p, g, host]) x.ws.close();
  });

  it("borne les invités présents par adresse", async () => {
    const own = await bench({ TRIPOT_MAX_GUESTS_PER_IP: "2" });
    const { host, room } = await openRoom(own, "Ana");
    for (const name of ["Bob", "Cleo"]) await new Visitor(own.url).must("guest", { token: room.salon, name });
    expect((await new Visitor(own.url).post("guest", { token: room.salon, name: "Dan" })).body).toEqual({ error: "crowd" });
    host.ws.close();
    await own.close();
  });
});

/** Le même navigateur, après un redémarrage qui a changé de port (le nom du cookie en dépend). */
function at(v: Visitor): Visitor {
  return new Visitor(b.url, { [guestCookie(b)]: v.jar.get(guestCookie(v))! });
}
