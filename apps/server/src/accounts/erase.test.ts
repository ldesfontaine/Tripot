import { chmodSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PROTOCOL_VERSION, getGame } from "@tripot/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Visitor, linkToken } from "../../../../scripts/lib/account.js";
import { orderDemotion } from "../demotions.js";
import { GONE, scrubber, scrubJson } from "../scrub.js";
import { GOOD, Peer, bench, cookieName, member, newcomer, online, type Bench } from "../test-kit.js";

/* Supprimer un compte : qui le peut, ce qui tombe aussitôt, et ce qui reste de lui (rien). */

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

let b: Bench;
let up: Bench | null = null;
const open = async () => (up = b = await bench());
afterEach(async () => {
  if (!up) return;
  chmodSync(up.dir, 0o700);
  await up.close();
  up = null;
});

const id = (name: string) => b.server.accounts.named(name)!.id;
/** Une action, et la réponse du serveur. Les numéros montent, comme dans la page. */
const counts = new WeakMap<Peer, number>();
const act = async (p: Peer, a: object) => {
  const n = (counts.get(p) ?? 0) + 1;
  counts.set(p, n);
  p.send({ ...a, id: n });
  return p.next("ack", (m) => m.id === n);
};
const erase = (p: Peer, account: string) => act(p, { t: "admin.erase", account });
/** Tout ce que le serveur garde sur le disque, copies comprises. */
const kept = (dir = b.dir): string =>
  readdirSync(dir, { withFileTypes: true }).map((f) => (f.isDirectory() ? kept(join(dir, f.name)) : `${f.name}\n${readFileSync(join(dir, f.name), "utf8")}`)).join("\n");
/** Un copain arrivé par le lien d'une salle. */
const joined = async (v: Visitor, room: { salon: string; code: string }) => {
  const p = new Peer(v);
  await p.hello({ salon: room.salon });
  await p.next("room", (m) => m.room?.code === room.code);
  return p;
};
const created = async (p: Peer, game: string) => {
  await act(p, { t: "room.create", game });
  return (await p.next("room", (m) => m.room !== null)).room!;
};

describe("qui peut supprimer qui", () => {
  it("jamais soi-même, jamais l'hôte du site, un administrateur seulement par l'hôte ; il en reste toujours un", async () => {
    await open();
    const chef = await online(member(b, "Chef", true));
    const bea = await online(member(b, "Bea", true));
    member(b, "Cleo", true);
    member(b, "Dan");
    for (const [who, target] of [[chef, "Chef"], [bea, "Bea"], [bea, "Chef"], [bea, "Cleo"]] as const) {
      expect((await erase(who, id(target))).ok, target).toBe(false);
      expect(b.server.accounts.named(target), target).toBeDefined();
    }
    await act(chef, { t: "admin.list" });
    await act(bea, { t: "admin.list" });
    const may = async (p: Peer) => (await p.next("admin")).data.accounts.filter((a) => a.erasable).map((a) => a.name);
    expect(await may(chef)).toEqual(["Bea", "Cleo", "Dan"]);
    expect(await may(bea)).toEqual(["Dan"]);
    expect((await erase(bea, id("Dan"))).ok).toBe(true);
    expect((await erase(chef, id("Cleo"))).ok).toBe(true);
    expect((await erase(chef, id("Bea"))).ok).toBe(true);
    expect(await bea.closed).toBe(4001);
    expect(b.server.accounts.list().map((a) => a.name)).toEqual(["Chef"]);
    expect((await erase(chef, "inconnu")).ok).toBe(false);
  });

  it("un compte ordinaire et un invité sont refusés", async () => {
    await open();
    const host = await online(member(b, "Chef", true));
    const room = await created(host, "thestick");
    member(b, "Cible");
    const dan = await joined(member(b, "Dan"), room);
    expect(await erase(dan, id("Cible"))).toMatchObject({ ok: false });
    const v = new Visitor(b.url);
    await v.must("guest", { token: room.salon, name: "Passant" });
    const guest = await online(v);
    expect(await erase(guest, id("Cible"))).toMatchObject({ ok: false });
    expect(b.server.accounts.named("Cible")).toBeDefined();
  });
});

describe("ce qui tombe aussitôt", () => {
  it("ses pages, ses sessions, son mot de passe et tous les liens qui venaient de lui", async () => {
    await open();
    const chef = await online(await newcomer(b, "Chef", true));
    const v = await newcomer(b, "Bea", true);
    const [one, two] = [await online(v), await online(new Visitor(b.url, { [cookieName(b)]: v.jar.get(cookieName(b))! }))];
    void one;
    await act(two, { t: "admin.invite", label: "Sa copine", admin: true });
    const hers = linkToken((await two.next("link")).url);
    const reset = b.invites.create("Bea", "reset", id("Bea")).token;
    const raw = new Visitor(b.url, Object.fromEntries(v.jar));
    expect((await erase(chef, id("Bea"))).ok).toBe(true);
    expect(await two.closed).toBe(4001);
    expect((await raw.session()).body.me ?? null).toBeNull();
    const back = new Peer(raw);
    await back.open();
    back.send({ t: "hello", v: PROTOCOL_VERSION, client: "onglet-de-test-0009" });
    expect(await back.closed).toBe(4001);
    expect((await new Visitor(b.url).post("login", { name: "Bea", password: GOOD, keep: false })).status).toBe(401);
    for (const token of [hers, reset]) expect((await new Visitor(b.url).post("link", { token })).status).toBe(410);
  });

  it("une connexion en plein calcul au moment de la suppression n'ouvre rien", async () => {
    await open();
    const chef = await online(member(b, "Chef", true));
    await newcomer(b, "Bob");
    const bob = id("Bob");
    const tries = Array.from({ length: 3 }, () => new Visitor(b.url).post("login", { name: "Bob", password: GOOD, keep: true }));
    // Le calcul du mot de passe prend des dizaines de millisecondes : la suppression passe au milieu.
    await new Promise((r) => setTimeout(r, 15));
    expect((await erase(chef, bob)).ok).toBe(true);
    await Promise.all(tries);
    expect(b.server.logins.of(bob)).toEqual([]);
    expect(kept()).not.toContain(bob);
    expect((await new Visitor(b.url).post("login", { name: "Bob", password: GOOD, keep: true })).status).toBe(401);
  });

  it("le pseudo redevient libre, sans rien rendre à qui le reprend", async () => {
    await open();
    const chef = await online(member(b, "Chef", true));
    const old = await newcomer(b, "Bea", true);
    expect((await erase(chef, id("Bea"))).ok).toBe(true);
    const fresh = await newcomer(b, "Bea");
    expect((await old.session()).body.me ?? null).toBeNull();
    const p = await online(fresh);
    expect((await act(p, { t: "admin.list" })).ok).toBe(false);
  });
});

describe("ses salles", () => {
  it("passent à un autre administrateur présent dedans ; sans personne pour les mener, elles ferment", async () => {
    await open();
    const chef = await online(member(b, "Chef", true));
    const bea = await online(member(b, "Bea", true));
    const first = await created(bea, "thestick");
    await act(chef, { t: "room.join", code: first.code });
    await chef.next("room", (m) => m.room?.code === first.code);
    expect((await erase(chef, id("Bea"))).ok).toBe(true);
    const after = (await chef.next("room", (m) => m.room?.players.length === 1 && m.room.name !== first.name)).room!;
    expect(after.players.find((p) => p.host)?.name).toBe("Chef");
    expect(JSON.stringify(after)).not.toContain("Bea");

    const cleo = await online(member(b, "Cleo", true));
    const second = await created(cleo, "monoflop");
    const dan = await joined(member(b, "Dan"), second);
    expect((await erase(chef, id("Cleo"))).ok).toBe(true);
    await dan.next("room", (m) => m.room === null);
    expect(b.server.lobby.rooms.has(second.code)).toBe(false);
  });

  for (const game of ["monoflop", "jour-de-paie", "thestick", "theheist"] as const) {
    it(`${game} : la partie en cours continue sans son nom`, async () => {
      await open();
      const chef = await online(member(b, "Chef", true));
      const room = await created(chef, game);
      const zelda = await joined(member(b, "Zelda"), room);
      const dan = await joined(member(b, "Dan"), room);
      for (const p of [zelda, dan]) await act(p, { t: "room.ready", ready: true });
      expect((await act(chef, { t: "room.start" })).ok).toBe(true);
      await chef.next("game");
      const his = id("Zelda");
      expect((await erase(chef, his)).ok).toBe(true);
      const view = await chef.next("game", (m) => JSON.stringify(m.state).includes(GONE));
      expect(JSON.stringify(view.state)).not.toContain("Zelda");
      expect(b.server.lobby.rooms.get(room.code)!.state).not.toBeNull();
      expect(kept()).not.toMatch(/Zelda/i);
      expect(kept()).not.toContain(his);
      await b.restart();
      expect(kept()).not.toMatch(/Zelda/i);
      // Les jeux de plateau reprennent où ils en étaient ; un match en temps réel ne survit pas à un redémarrage.
      if (getGame(game).engine) expect(b.server.lobby.rooms.get(room.code)?.state ?? null).not.toBeNull();
    });
  }
});

describe("rien de lui ne reste", () => {
  it("ni sur le disque, ni après un redémarrage : comptes, sessions, liens, salles, messages, journal, copies", async () => {
    await open();
    const chef = await online(await newcomer(b, "Chef", true));
    const z = await newcomer(b, "Zelda", true);
    const zelda = await online(z);
    const room = await created(zelda, "monoflop");
    await act(chef, { t: "room.join", code: room.code });
    await chef.next("room", (m) => m.room?.code === room.code);
    await act(zelda, { t: "room.chat", text: "coucou de moi" });
    await chef.next("room", (m) => m.room?.chat.some((c) => c.text === "coucou de moi") === true);
    await act(zelda, { t: "admin.invite", label: "Copine", admin: false });
    await zelda.next("link");
    await act(chef, { t: "admin.invite", label: "Zelda", admin: false });
    await chef.next("link");
    const his = id("Zelda");
    orderDemotion(b.dir, his);
    b.invites.create("Zelda", "reset", his);
    mkdirSync(join(b.dir, "avant-comptes"));
    writeFileSync(join(b.dir, "avant-comptes", "state.json"), JSON.stringify({ sessions: [{ name: "Zelda" }, { name: "Zeldarine" }] }));
    writeFileSync(join(b.dir, "state.illisible-1700000000000.json"), `{"sessions":[{"name":"Zelda","account":"${his}"`);
    expect(kept()).toContain("Zelda");
    expect((await erase(chef, his)).ok).toBe(true);
    const clean = () => {
      const all = kept().replaceAll("Zeldarine", "");
      expect(all).not.toContain(his);
      expect(all).not.toContain("coucou de moi");
      // Reste l'invitation encore ouverte que Chef a créée à ce nom : elle attend quelqu'un d'autre.
      expect(all.split("\n").filter((l) => l.includes("Zelda") && !/"label"/.test(l))).toEqual([]);
    };
    clean();
    expect(kept()).toContain("Zeldarine");
    await act(chef, { t: "admin.list" });
    const { data } = await chef.next("admin", (m) => !m.data.accounts.some((a) => a.id === his));
    expect(JSON.stringify([data.accounts, data.rooms, data.audit])).not.toContain("Zelda");
    expect(data.audit[0]).toMatchObject({ admin: "Chef", action: "admin.erase", ok: true });
    await b.restart();
    clean();
    expect(b.server.lobby.rooms.get(room.code)!.chat.some((c) => c.name === "Zelda")).toBe(false);
  });

  it("disque plein : il est parti quand même, l'alerte s'affiche, et le fichier suit dès que la place revient", async () => {
    await open();
    const chef = await online(await newcomer(b, "Chef", true));
    const bob = await online(await newcomer(b, "Zelda"));
    const his = id("Zelda");
    chmodSync(b.dir, 0o500);
    expect((await erase(chef, his)).ok).toBe(true);
    expect(await bob.closed).toBe(4001);
    expect((await new Visitor(b.url).post("login", { name: "Zelda", password: GOOD, keep: false })).status).toBe(401);
    await act(chef, { t: "admin.list" });
    expect((await chef.next("admin", (m) => m.data.unsaved.length > 0)).data.unsaved).toContain("comptes");
    chmodSync(b.dir, 0o700);
    await expect.poll(() => kept(), { timeout: 15_000 }).not.toContain(his);
    await expect.poll(() => kept(), { timeout: 15_000 }).not.toContain("Zelda");
  });

  it("coupure au milieu : le compte est parti, le démarrage suivant balaie le reste", async () => {
    await open();
    const chef = await online(await newcomer(b, "Chef", true));
    const room = await created(chef, "monoflop");
    await joined(await newcomer(b, "Zelda"), room);
    const his = id("Zelda");
    await b.restart(() => {
      const f = join(b.dir, "accounts.json");
      const all = JSON.parse(readFileSync(f, "utf8"));
      writeFileSync(f, JSON.stringify({ ...all, accounts: all.accounts.filter((a: { id: string }) => a.id !== his) }));
    });
    expect(b.server.lobby.rooms.get(room.code)!.players).toHaveLength(1);
    expect(b.server.logins.of(his)).toEqual([]);
    await b.restart();
    const all = ["accounts.json", "logins.json", "state.json"].map((f) => readFileSync(join(b.dir, f), "utf8")).join("\n");
    expect(all).not.toContain(his);
    expect(all).not.toContain("Zelda");
  });

  it("un pseudo ne s'efface que tout seul, et jamais dans une clé", () => {
    const s = scrubber("Al", "id-0001");
    expect(s("Al a invité Alice, Malal et « Al »")).toBe(`${GONE} a invité Alice, Malal et « ${GONE} »`);
    expect(JSON.parse(scrubJson(JSON.stringify({ name: "name", n: 1, admin: "id-0001" }), scrubber("name", "id-0001")))).toEqual({ name: GONE, n: 1, admin: "supprimé" });
    expect(scrubber("a.b (c)", "x-1")("vu a.b (c) hier")).toBe(`vu ${GONE} hier`);
  });
});
