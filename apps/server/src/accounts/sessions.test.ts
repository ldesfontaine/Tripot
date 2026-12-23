import { PROTOCOL_VERSION } from "@tripot/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Visitor, linkToken, login, signup } from "../../../../scripts/lib/account.js";
import { GOOD, OTHER, Peer, bench, cookieName, invitation, member, newcomer, online, openRoom, type Bench } from "../test-kit.js";
import { ROTATE_AFTER, ROTATE_GRACE } from "./logins.js";

// De vrais calculs scrypt : sur une machine chargée, chacun peut prendre plusieurs secondes.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/* Couper une session, administrer les comptes : l'effet est immédiat, WebSocket compris. */

let b: Bench;
beforeAll(async () => {
  b = await bench();
});
afterAll(() => b.close());

const invite = (label?: string) => invitation(b, label);
const join_ = (name: string, admin = false) => newcomer(b, name, admin);

/** Vieillit le jeton de ce navigateur. */
const age = (v: Visitor, ms: number) => void (b.server.logins.find(v.jar.get(cookieName(v))!)!.rotatedAt -= ms);

describe("couper une session", () => {
  it("se déconnecter ferme aussitôt le WebSocket ouvert, et le cookie ne vaut plus rien", async () => {
    const v = await join_("Sortie");
    const copy = new Visitor(b.url, Object.fromEntries(v.jar));
    const p = await online(v);
    const r = await v.post("logout", { everywhere: false });
    expect(r.set[0]).toMatch(/Max-Age=0/);
    expect(await p.closed).toBe(4001);
    expect((await copy.session()).body.me).toBeNull();
    const again = new Peer(copy);
    await again.open();
    again.send({ t: "hello", v: PROTOCOL_VERSION, client: "onglet-de-test-0001" });
    expect(await again.closed).toBe(4001);
  });

  it("une connexion ouverte avant la coupure, mais pas encore présentée, tombe aussi", async () => {
    const v = await join_("Tardive");
    const p = new Peer(v);
    await p.open();
    await v.must("logout", { everywhere: false });
    expect(await p.closed).toBe(4001);
  });

  it("une action envoyée juste après la coupure n'est pas jouée", async () => {
    const v = await join_("Rapide", true);
    const p = await online(v);
    const l = b.server.logins.find(v.jar.get(cookieName(v))!)!;
    b.server.logins.end(l.id);
    p.send({ t: "room.create", id: 1, game: "monoflop" });
    await p.closed;
    expect([...b.server.lobby.rooms.values()].some((r) => r.name.includes("Rapide"))).toBe(false);
  });

  it("changer de mot de passe coupe les autres navigateurs, garde celui-ci avec un jeton neuf", async () => {
    const here = await join_("Prudente");
    const there = await login(b.url, "Prudente", GOOD);
    const stolen = new Visitor(b.url, Object.fromEntries(here.jar));
    const far = await online(there);
    expect((await here.post("password", { current: "mauvais mot", next: OTHER })).body).toEqual({ error: "password_wrong" });
    expect((await here.post("password", { current: GOOD, next: "motdepasse12" })).body).toEqual({ error: "password_common" });
    expect((await there.session()).body.me).not.toBeNull();
    const near = await online(here);
    await far.closed;
    expect((await here.post("password", { current: GOOD, next: OTHER })).status).toBe(200);
    expect((await there.session()).body.me).toBeNull();
    // Une copie de l'ancien cookie de ce navigateur ne vaut plus rien non plus, sans délai.
    expect((await stolen.session()).body.me).toBeNull();
    expect((await here.session()).body.me.name).toBe("Prudente");
    near.send({ t: "ping", n: 1 });
    await near.next("pong");
    near.ws.close();
    expect((await new Visitor(b.url).post("login", { name: "Prudente", password: GOOD, keep: true })).status).toBe(401);
    await login(b.url, "Prudente", OTHER);
  });

  it("« partout » coupe tous les navigateurs", async () => {
    const [one, two] = [await join_("Partout"), await login(b.url, "Partout", GOOD)];
    const p = await online(two);
    await one.must("logout", { everywhere: true });
    expect(await p.closed).toBe(4001);
    for (const v of [one, two]) expect((await v.session()).body.me).toBeNull();
  });

  it("un cookie volé puis rejoué après la rotation coupe tout le monde, WebSocket compris", async () => {
    const v = await join_("Volee");
    const thief = new Visitor(b.url, Object.fromEntries(v.jar));
    age(v, ROTATE_AFTER);
    expect((await v.session()).set).toHaveLength(1);
    expect(v.jar.get(cookieName(v))).not.toBe(thief.jar.get(cookieName(v)));
    await v.session();
    const p = await online(v);
    b.server.logins.find(v.jar.get(cookieName(v))!)!.prev!.until! -= ROTATE_GRACE + 1;
    expect((await thief.session()).body.me).toBeNull();
    expect(await p.closed).toBe(4001);
    expect((await v.session()).body.me).toBeNull();
    expect(b.logs.some((l) => l.includes("session de Volee coupée"))).toBe(true);
  });
});

describe("administration des comptes", () => {
  let host: Peer;
  let id = 0;
  const admin = async (a: object) => {
    const n = ++id;
    host.send({ ...a, id: n });
    return host.next("ack", (m) => m.id === n);
  };
  beforeAll(async () => {
    host = await online(member(b, "Patronne", true));
  });

  it("un compte normal n'y a pas accès, quelle que soit l'action", async () => {
    const v = await join_("Curieux");
    const p = await online(v);
    const target = b.server.accounts.named("Patronne")!.id;
    const tries = [{ t: "admin.list" }, { t: "admin.invite", label: "Pote", admin: true }, { t: "room.create", game: "monoflop" }, { t: "admin.disable", account: target, disabled: true }, { t: "admin.reset", account: target }, { t: "admin.logout", account: target }, { t: "admin.revoke", invite: "x" }, { t: "admin.end", code: "ABCDE" }, { t: "room.watch", code: "ABCDE" }];
    for (const [k, a] of tries.entries()) {
      p.send({ ...a, id: k + 1 });
      expect(await p.next("ack", (m) => m.id === k + 1), a.t).toMatchObject({ ok: false, code: "not_admin" });
    }
    expect(p.inbox.some((m) => m.t === "admin" || m.t === "link")).toBe(false);
    p.ws.close();
  });

  it("invite : le lien va au seul demandeur, marche, et n'apparaît ni au tableau ni au journal", async () => {
    const other = await online(member(b, "Associee", true));
    other.send({ t: "admin.list", id: 1 });
    await admin({ t: "admin.list" });
    expect((await admin({ t: "admin.invite", label: "Zoé", admin: false })).ok).toBe(true);
    const link = await host.next("link");
    expect(link).toMatchObject({ kind: "account", name: "Zoé" });
    const token = linkToken(link.url);
    const board = await other.next("admin", (m) => m.data.invites.some((i) => i.label === "Zoé"));
    expect(JSON.stringify(board)).not.toContain(token);
    expect(other.inbox.some((m) => m.t === "link")).toBe(false);
    const zoe = await signup(link.url, "Zoé", GOOD);
    expect((await zoe.session()).body.me.admin).toBe(false);
    other.ws.close();
  });

  it("désactive : tout est coupé, la connexion refusée, puis réactive", async () => {
    const v = await join_("Exclu");
    const { host: other, room } = await openRoom(b, "Hotesse A");
    const p = new Peer(v);
    await p.hello({ salon: room.salon });
    const account = b.server.accounts.named("Exclu")!.id;
    expect((await admin({ t: "admin.disable", account, disabled: true })).ok).toBe(true);
    expect(await p.closed).toBe(4001);
    expect(b.server.lobby.find(account)).toBeUndefined();
    expect((await v.session()).body.me).toBeNull();
    // Le vrai mot de passe dit pourquoi ; un mauvais ne révèle rien.
    expect((await v.post("login", { name: "Exclu", password: GOOD, keep: true })).body).toEqual({ error: "disabled" });
    expect((await v.post("login", { name: "Exclu", password: OTHER, keep: true })).body).toEqual({ error: "credentials" });
    expect((await admin({ t: "admin.reset", account })).ok).toBe(false);
    expect((await admin({ t: "admin.disable", account, disabled: false })).ok).toBe(true);
    await login(b.url, "Exclu", GOOD);
    other.ws.close();
  });

  it("réinitialise : l'ancien mot de passe tient jusqu'à l'usage du lien, puis tout est coupé", async () => {
    const v = await join_("Oublieux");
    const account = b.server.accounts.named("Oublieux")!.id;
    await admin({ t: "admin.reset", account });
    const { url } = await host.next("link", (m) => m.kind === "password");
    expect((await v.session()).body.me.name).toBe("Oublieux");
    const w = new Visitor(b.url);
    const token = linkToken(url);
    expect((await w.post("link", { token })).body).toEqual({ kind: "password", name: "Oublieux", host: false });
    // Un lien de mot de passe ne crée pas de compte.
    expect((await w.post("signup", { token, name: "Autre", password: GOOD, keep: true })).body).toEqual({ error: "link" });
    const p = await online(v);
    expect((await w.post("reset", { token, password: OTHER, keep: true })).body.name).toBe("Oublieux");
    expect(await p.closed).toBe(4001);
    expect((await v.session()).body.me).toBeNull();
    expect((await w.post("reset", { token, password: GOOD, keep: true })).status).toBe(410);
    expect((await w.session()).body.me.name).toBe("Oublieux");
    // Et une invitation ne change le mot de passe de personne.
    expect((await w.post("reset", { token: linkToken(invite()), password: GOOD, keep: true })).body).toEqual({ error: "link" });
  });

  it("déconnecte partout : la place en partie est gardée", async () => {
    const v = await join_("Dehors");
    const { host: other, room } = await openRoom(b, "Hotesse B");
    const p = new Peer(v);
    await p.hello({ salon: room.salon });
    await p.next("room", (m) => m.room !== null);
    const account = b.server.accounts.named("Dehors")!.id;
    expect((await admin({ t: "admin.logout", account })).ok).toBe(true);
    expect(await p.closed).toBe(4001);
    expect(b.server.lobby.rooms.get(room.code)!.players).toHaveLength(2);
    const back = await online(await login(b.url, "Dehors", GOOD));
    expect((await back.next("room")).room?.code).toBe(room.code);
    back.ws.close();
    other.ws.close();
  });

  it("ne touche ni à un autre administrateur, ni à soi-même", async () => {
    for (const name of ["Associee", "Patronne"]) {
      const account = b.server.accounts.named(name)!.id;
      for (const a of [{ t: "admin.disable", disabled: true }, { t: "admin.reset" }, { t: "admin.logout" }]) expect(await admin({ ...a, account })).toMatchObject({ ok: false, code: "move_invalid" });
      expect(b.server.accounts.named(name)!.disabled).toBe(false);
    }
  });
});

describe("mon compte", () => {
  it("garde une couleur préférée, prise dans la palette", async () => {
    const v = await join_("Coloree", true);
    const p = await online(v);
    p.send({ t: "room.create", id: 1, game: "monoflop" });
    await p.next("room", (m) => m.room !== null);
    expect((await v.post("color", { color: 0x9a6bff })).body).toEqual({ name: "Coloree", admin: true, color: 0x9a6bff });
    expect((await p.next("room", (m) => m.room?.players[0]?.color === 0x9a6bff)).room).not.toBeNull();
    expect((await v.post("color", { color: 0x00ff00 })).status).toBe(403);
    expect((await new Visitor(b.url).post("color", { color: null })).body).toEqual({ error: "signed_out" });
    p.ws.close();
  });
});
