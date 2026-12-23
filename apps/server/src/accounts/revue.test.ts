import { chmodSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { Agent, request } from "node:http";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { Visitor, linkToken, login } from "../../../../scripts/lib/account.js";
import { AuditLog } from "../audit.js";
import { hashToken } from "../invites.js";
import { GOOD, OTHER, Peer, bench, cookieName, invitation, member, newcomer, online, type Bench } from "../test-kit.js";

/* Les failles de la revue de sécurité du 22 décembre 2026 : un test par point, dans l'ordre du rapport. */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const nap = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let b: Bench;
afterEach(async () => {
  chmodSync(b.dir, 0o700);
  await b.close();
});

describe("1. le disque refuse d'écrire", () => {
  // Dossier en lecture seule : même effet qu'un disque plein sur nos écritures (fichier temporaire impossible).
  const full = () => chmodSync(b.dir, 0o500);
  const freed = () => chmodSync(b.dir, 0o700);
  const json = (f: string) => JSON.parse(readFileSync(join(b.dir, f), "utf8"));

  it("le serveur et les parties continuent, les sauvegardes d'avant restent lisibles, tout s'écrit ensuite", async () => {
    b = await bench();
    const ana = await newcomer(b, "Ana", true);
    const p = await online(ana);
    p.send({ t: "room.create", id: 1, game: "monoflop" });
    const { room } = await p.next("room", (m) => m.room !== null);
    member(b, "Partie");
    await expect.poll(() => json("state.json").rooms.length, { timeout: 5000 }).toBe(1);
    const before = readFileSync(join(b.dir, "state.json"), "utf8");
    full();
    // Les deux chemins du rapport : date de visite à écrire, session arrivée à expiration.
    const [mine] = b.server.logins.of(b.server.accounts.named("Ana")!.id);
    mine!.seenAt -= 61_000;
    b.server.logins.of(b.server.accounts.named("Partie")!.id)[0]!.createdAt -= 200 * 86_400_000;
    p.send({ t: "room.rename", id: 2, name: "Pendant la panne" });
    await nap(6500);
    p.send({ t: "ping", n: 7 });
    expect((await p.next("pong")).n).toBe(7);
    expect(b.server.logins.of(b.server.accounts.named("Partie")!.id)).toEqual([]);
    expect(readFileSync(join(b.dir, "state.json"), "utf8")).toBe(before);
    expect(b.logs.filter((l) => l.startsWith("ERREUR")).length).toBeLessThan(6);
    freed();
    await expect.poll(() => json("state.json").rooms[0].name, { timeout: 12_000 }).toBe("Pendant la panne");
    await expect.poll(() => json("logins.json").logins.length, { timeout: 12_000 }).toBe(1);
    await b.restart();
    expect((await (await online(new Visitor(b.url, { [cookieName(b)]: ana.jar.values().next().value! }))).next("room")).room?.code).toBe(room!.code);
  });

  it("une inscription impossible le dit, ne crée rien et laisse le lien intact ; désactiver marche quand même", async () => {
    b = await bench();
    const host = await online(member(b, "Chef", true));
    const bob = await online(await newcomer(b, "Bob"));
    const token = linkToken(invitation(b));
    const v = new Visitor(b.url);
    full();
    expect(await v.post("signup", { token, name: "Cleo", password: GOOD, keep: true })).toMatchObject({ status: 507, body: { error: "storage" }, set: [] });
    expect(b.server.accounts.named("Cleo")).toBeUndefined();
    const id = b.server.accounts.named("Bob")!.id;
    host.send({ t: "admin.disable", id: 1, account: id, disabled: true });
    expect((await host.next("ack")).ok).toBe(true);
    expect(await bob.closed).toBe(4001);
    host.send({ t: "admin.list", id: 2 });
    expect((await host.next("admin", (m) => m.data.unsaved.length > 0)).data.unsaved).toContain("comptes");
    freed();
    await expect.poll(() => json("accounts.json").accounts.find((a: { name: string }) => a.name === "Bob").disabled, { timeout: 12_000 }).toBe(true);
    await v.must("signup", { token, name: "Cleo", password: GOOD, keep: true });
  });

  it("un inconnu ne peut pas remplir le journal", async () => {
    b = await bench();
    const agent = new Agent({ keepAlive: true, maxSockets: 16 });
    const { port } = new URL(b.url);
    const send = (path: string) =>
      new Promise<void>((ok) => {
        const r = request({ agent, port, method: "POST", path, headers: { Origin: `http://${"a".repeat(12_000)}`, "Content-Type": "application/json" } }, (x) => x.resume().on("end", ok));
        r.on("error", () => ok());
        r.end("{}");
      });
    await Promise.all(Array.from({ length: 16 }, async () => {
      for (let k = 0; k < 40; k++) await send("/api/login");
    }));
    agent.destroy();
    expect(b.logs.join("\n").length).toBeLessThan(5_000);
    expect(b.logs.some((l) => l.includes("demande refusée"))).toBe(true);
  });

  it("le journal d'administration tourne au-delà de 2 Mo, serveur allumé", async () => {
    b = await bench();
    const log = new AuditLog(b.dir);
    for (let k = 0; k < 2600; k++) log.add({ admin: "x".repeat(900), action: "", target: "", ok: true });
    expect(statSync(join(b.dir, "audit.log")).size).toBeLessThan(1024 * 1024);
    expect(statSync(join(b.dir, "audit.log.1")).size).toBeGreaterThan(2 * 1024 * 1024);
  });
});

describe("2. un compte ordinaire qui s'acharne", () => {
  for (const [what, body] of [
    ["changement de mot de passe refusé", (v: Visitor) => v.post("password", { current: GOOD, next: "court" })],
    ["connexions réussies en boucle", (v: Visitor) => v.post("login", { name: "Troll", password: GOOD, keep: false })],
  ] as const) {
    it(`n'empêche pas une connexion depuis un navigateur neuf (${what})`, async () => {
      b = await bench();
      const troll = await newcomer(b, "Troll");
      await newcomer(b, "Bob");
      const calm = performance.now();
      await login(b.url, "Bob", GOOD);
      const one = performance.now() - calm;
      let go = true;
      const loops = Array.from({ length: 40 }, async () => {
        while (go) if ((await body(troll)).status === 503) await nap(5);
      });
      await nap(1500);
      const t0 = performance.now();
      const got = await Promise.race([new Visitor(b.url).post("login", { name: "Bob", password: GOOD, keep: false }).then((r) => r.status), nap(8000).then(() => 0)]);
      const took = performance.now() - t0;
      go = false;
      await Promise.all(loops);
      expect(got).toBe(200);
      // Deux calculs devant lui au plus, trois avec celui en cours : large marge pour une machine chargée.
      expect(took).toBeLessThan(Math.max(3000, one * 12));
    });
  }

  it("un nouveau mot de passe refusé ne coûte aucun calcul", async () => {
    b = await bench();
    const v = await newcomer(b, "Ana");
    const t0 = performance.now();
    for (let k = 0; k < 40; k++) expect((await v.post("password", { current: "faux", next: "court" })).body.error).toBe("password_short");
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});

describe("liens inventés", () => {
  it("ne retardent pas une vraie invitation, même depuis la même adresse", async () => {
    b = await bench();
    const v = new Visitor(b.url);
    const junk = await Promise.all(Array.from({ length: 60 }, (_, k) => v.post("link", { token: `lien-invente-${String(k).padStart(8, "0")}` })));
    expect(junk.filter((r) => r.status === 429).length).toBeGreaterThan(20);
    expect((await newcomer(b, "Ana")).jar.size).toBe(2);
  });
});

describe("3. prises muettes", () => {
  it("820 prises muettes ne ferment pas le site, ni à la même adresse, ni ailleurs", async () => {
    b = await bench();
    const port = Number(new URL(b.url).port);
    const hoard: Socket[] = [];
    const open = (localAddress: string) =>
      new Promise<Socket>((ok) => {
        const s = connect({ port, host: "127.0.0.1", localAddress });
        s.on("error", () => ok(s));
        s.on("connect", () => ok(s));
      });
    // Dix copains derrière une même adresse, sept prises chacun, ouvertes d'avance par leurs navigateurs.
    const friends = await Promise.all(Array.from({ length: 70 }, () => open("127.0.0.3")));
    for (let k = 0; k < 820; k++) hoard.push(await open("127.0.0.2"));
    await nap(300);
    const get = (localAddress: string) =>
      new Promise<number | string>((ok) => {
        const r = request({ port, host: "127.0.0.1", localAddress, path: "/healthz", agent: false }, (x) => (x.resume(), ok(x.statusCode!)));
        r.on("error", (e) => ok(e.message));
        r.end();
      });
    for (const ip of ["127.0.0.4", "127.0.0.3", "127.0.0.2"]) for (let k = 0; k < 3; k++) expect(await get(ip), ip).toBe(200);
    expect(friends.filter((s) => s.destroyed || s.readableEnded)).toEqual([]);
    for (const s of [...hoard, ...friends]) s.destroy();
  });
});

describe("4. proxy devant le serveur", () => {
  const xff = (ip: string) => ({ "X-Forwarded-For": ip });
  it("déclaré : l'acharné et sa victime ont chacun leur adresse ; l'en-tête inventé ne sert à rien", async () => {
    b = await bench({ TRIPOT_TRUSTED_PROXIES: "127.0.0.1" });
    await newcomer(b, "Bob");
    const bad = (ip: string) => new Visitor(b.url).post("login", { name: "Bob", password: "pas le bon mot", keep: false }, xff(ip));
    const tries = await Promise.all(Array.from({ length: 8 }, (_, k) => bad(`1.2.3.${k}, 10.8.0.66`)));
    expect(tries.filter((r) => r.status === 429).length).toBe(3);
    expect((await new Visitor(b.url).post("login", { name: "Bob", password: GOOD, keep: false }, xff("10.8.0.5"))).status).toBe(200);
    expect(b.logs.some((l) => l.includes("10.8.0.66"))).toBe(true);
  });

  it("pas déclaré : l'en-tête est ignoré, et le journal le dit une seule fois avec le réglage à mettre", async () => {
    b = await bench();
    for (let k = 0; k < 5; k++) await new Visitor(b.url).call("/healthz", { headers: xff(`10.8.0.${k}`) });
    const said = b.logs.filter((l) => l.includes("X-Forwarded-For"));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("TRIPOT_TRUSTED_PROXIES=127.0.0.1");
  });
});

describe("5. pseudos sosies", () => {
  it("refuse les autres alphabets, les lettres invisibles et ce qui se lit pareil, pas les vrais prénoms", async () => {
    b = await bench();
    await newcomer(b, "Lucio");
    const token = linkToken(invitation(b));
    const why = async (name: string) => (await new Visitor(b.url).post("signup", { token, name, password: GOOD, keep: false })).body.error;
    for (const name of ["Luci\u043e", "Lucio\u3164", "\u3164\u3164\u3164", "Lucio\u200b", "Lucio\u017f", "..."]) expect(await why(name), name).toBe("name_invalid");
    for (const name of ["Iucio", "1ucio", "Lucio.", "L ucio", "Lücio", "LUCIO"]) expect(await why(name), name).toBe("name_taken");
    for (const name of ["Zoé", "Łukasz", "Nguyễn", "Jean-Rémi", "D'Artagnan", "Bob 2"]) expect((await newcomer(b, name)).jar.size, name).toBe(2);
  });
});

describe("6. lien de mot de passe après coup", () => {
  it("changer son mot de passe, ou se déconnecter partout, annule un lien envoyé avant", async () => {
    b = await bench();
    const v = await newcomer(b, "Bob");
    const id = b.server.accounts.named("Bob")!.id;
    const sent = b.invites.create("Bob", "reset", id).token;
    await v.must("password", { current: GOOD, next: OTHER });
    expect((await new Visitor(b.url).post("reset", { token: sent, password: GOOD, keep: false })).body).toEqual({ error: "link" });
    expect((await v.session()).body.me.name).toBe("Bob");
    const again = b.invites.create("Bob", "reset", id).token;
    await v.must("logout", { everywhere: true });
    expect((await new Visitor(b.url).post("link", { token: again })).status).toBe(410);
  });
});

describe("7. ancien lien d'hôte", () => {
  it("ne sert plus dès qu'un administrateur existe, même né d'une invitation --admin", async () => {
    b = await bench();
    const old = "ancien-jeton-hote-0123";
    await b.restart(() => writeFileSync(join(b.dir, "invites.json"), JSON.stringify({ invites: [{ id: "vieux", label: "hôte", hash: hashToken(old), createdAt: "2026-01-01T00:00:00.000Z", revoked: false }] })));
    const v = new Visitor(b.url);
    expect((await v.post("link", { token: old })).body.host).toBe(true);
    await v.must("signup", { token: b.invites.create("Lucio", "admin").token, name: "Lucio", password: GOOD, keep: true });
    expect((await new Visitor(b.url).post("signup", { token: old, name: "Autre", password: GOOD, keep: false })).body).toEqual({ error: "link" });
    // Et un lien d'hôte créé après coup, par erreur, non plus.
    expect((await new Visitor(b.url).post("link", { token: b.invites.create("hôte", "host").token })).status).toBe(410);
  });
});

describe("8. WebSocket anonymes", () => {
  it("n'occupent jamais la place des joueurs, même depuis beaucoup d'adresses", async () => {
    b = await bench({ TRIPOT_TRUST_PROXY: "1" });
    const v = await newcomer(b, "Joueuse");
    const crowd: WebSocket[] = [];
    let refused = 0;
    for (let ip = 1; ip <= 17; ip++)
      for (let k = 0; k < 12; k++) {
        const ws = new WebSocket(`${b.url.replace("http", "ws")}/ws`, { headers: { Origin: b.url, "X-Forwarded-For": `203.0.113.${ip}` } });
        ws.on("error", () => refused++);
        crowd.push(ws);
      }
    await nap(1500);
    expect(refused).toBe(154);
    const p = new Peer(v);
    await p.hello();
    p.ws.close();
    // En IPv6 public, un /64 entier compte pour une seule adresse.
    for (const w of crowd) w.terminate();
    await nap(300);
    let open = 0;
    const net = Array.from({ length: 20 }, (_, k) => new WebSocket(`${b.url.replace("http", "ws")}/ws`, { headers: { Origin: b.url, "X-Forwarded-For": `2001:db8:1:2::${k + 1}` } }));
    for (const w of net) w.on("open", () => open++).on("error", () => {});
    await nap(800);
    expect(open).toBe(12);
    for (const w of net) w.terminate();
  });
});
