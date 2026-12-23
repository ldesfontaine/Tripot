import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Visitor, linkToken, signup } from "../../../../scripts/lib/account.js";
import { GOOD, OTHER, Peer, bench, cookieName, invitation, newcomer, online, type Bench } from "../test-kit.js";

// De vrais calculs scrypt : sur une machine chargée, chacun peut prendre plusieurs secondes.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/* La porte d'entrée, attaquée par le vrai HTTP et le vrai WebSocket. */

let b: Bench;
beforeAll(async () => {
  b = await bench();
});
afterAll(() => b.close());

const invite = (label?: string) => invitation(b, label);
const join_ = (name: string) => newcomer(b, name);

describe("créer son compte", () => {
  it("par un lien, qui propose le pseudo de l'invitation, ne sert qu'une fois et connecte aussitôt", async () => {
    const link = invite("Bob");
    const v = new Visitor(b.url);
    const token = linkToken(link);
    expect((await v.post("link", { token })).body).toEqual({ kind: "account", name: "Bob", host: false });
    const made = await v.post("signup", { token, name: "Bob", password: GOOD, keep: true });
    expect(made.body).toEqual({ name: "Bob", admin: false, color: null });
    const [session, device] = made.set;
    for (const c of [session!, device!]) expect(c).toMatch(/; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+$/);
    expect((await v.session()).body).toEqual({ me: { name: "Bob", admin: false, color: null }, empty: true, guest: null });
    const p = await online(v);
    p.ws.close();

    const thief = new Visitor(b.url);
    expect(await thief.post("signup", { token, name: "Voleur", password: GOOD, keep: true })).toMatchObject({ status: 410, body: { error: "link" }, set: [] });
    expect((await thief.post("link", { token })).status).toBe(410);
    expect(b.server.accounts.named("Voleur")).toBeUndefined();
  });

  it("deux demandes simultanées avec le même lien ne font qu'un compte", async () => {
    const token = linkToken(invite());
    const all = await Promise.all(["Un", "Deux", "Trois"].map((name) => new Visitor(b.url).post("signup", { token, name: `Course ${name}`, password: GOOD, keep: false })));
    expect(all.map((r) => r.status).sort()).toEqual([200, 410, 410]);
    expect(b.server.accounts.list().filter((a) => a.name.startsWith("Course"))).toHaveLength(1);
  });

  it("refuse un lien expiré ou annulé, et toute inscription sans lien", async () => {
    const late = b.invites.create("Tard");
    const file = join(b.dir, "invites.json");
    const f = JSON.parse(readFileSync(file, "utf8"));
    f.invites.find((i: { id: string }) => i.id === late.invite.id).expiresAt = new Date(Date.now() - 1000).toISOString();
    writeFileSync(file, JSON.stringify(f));
    const gone = b.invites.create("Annulé");
    b.invites.revoke(gone.invite.id);
    const v = new Visitor(b.url);
    for (const token of [late.token, gone.token, "x".repeat(43)]) expect((await v.post("signup", { token, name: "Intrus", password: GOOD, keep: true })).body).toEqual({ error: "link" });
    expect((await v.post("signup", { name: "Intrus", password: GOOD, keep: true })).body).toEqual({ error: "refused" });
  });

  it("explique ce qui ne va pas sans consommer le lien", async () => {
    await join_("Pris");
    const token = linkToken(invite());
    const v = new Visitor(b.url);
    const why = async (name: string, password: string) => (await v.post("signup", { token, name, password, keep: true })).body.error;
    expect(await why("x", GOOD)).toBe("name_invalid");
    expect(await why("<b>gras</b>", GOOD)).toBe("name_invalid");
    expect(await why("PRIS", GOOD)).toBe("name_taken");
    expect(await why("Neuf", "court")).toBe("password_short");
    expect(await why("Neuf", "motdepasse123")).toBe("password_common");
    expect((await v.post("signup", { token, name: "Neuf", password: GOOD, keep: true })).status).toBe(200);
  });
});

describe("se connecter", () => {
  it("donne exactement la même réponse, au même rythme, que le pseudo existe ou non", async () => {
    await join_("Connue");
    const time = async (name: string) => {
      const t0 = performance.now();
      const r = await new Visitor(b.url).post("login", { name, password: "pas le bon du tout", keep: true });
      expect(r).toEqual({ status: 401, body: { error: "credentials" }, set: [] });
      return performance.now() - t0;
    };
    const known: number[] = [];
    const unknown: number[] = [];
    // Mesures alternées : une machine chargée ralentit les deux de la même façon.
    for (let k = 0; k < 5; k++) {
      known.push(await time("Connue"));
      unknown.push(await time(`Inconnue ${k}`));
    }
    const mid = (l: number[]) => l.sort((x, y) => x - y)[2]!;
    expect(mid(known)).toBeGreaterThan(50);
    expect(mid(unknown) / mid(known)).toBeGreaterThan(0.6);
    expect(mid(unknown) / mid(known)).toBeLessThan(1.6);
  });

  it("à force d'essais, fait attendre l'attaquant sans fermer la porte au joueur, même à la même adresse", async () => {
    const own = await bench();
    const friend = await newcomer(own, "Copain");
    await friend.post("logout", { everywhere: false });
    const attacker = new Visitor(own.url);
    const tries = [];
    for (let k = 0; k < 9; k++) tries.push(await attacker.post("login", { name: "Copain", password: `essai numéro ${k}`, keep: true }));
    expect(tries.map((r) => r.status)).toEqual([401, 401, 401, 401, 401, 429, 429, 429, 429]);
    expect(tries.at(-1)!.body).toMatchObject({ error: "slow_down", wait: expect.any(Number) });
    expect(tries.at(-1)!.body.wait).toBeLessThanOrEqual(10);
    // Un pseudo inconnu est freiné pareil : rien à en apprendre.
    const ghost = [];
    for (let k = 0; k < 6; k++) ghost.push((await attacker.post("login", { name: "Fantome", password: `essai numéro ${k}`, keep: true })).status);
    expect(ghost).toEqual([401, 401, 401, 401, 401, 429]);
    // Le joueur, sur son PC habituel et derrière la même adresse, entre tout de suite.
    expect((await friend.post("login", { name: "copain", password: GOOD, keep: true })).status).toBe(200);
    // Et ses voisins aussi, sur un PC neuf.
    await newcomer(own, "Voisine");
    expect((await new Visitor(own.url).post("login", { name: "Voisine", password: GOOD, keep: true })).status).toBe(200);
    await own.close();
  });

  it("donne un jeton neuf à chaque connexion : un jeton planté d'avance ne sert à rien", async () => {
    await join_("Fixee");
    const planted = "p".repeat(43);
    const v = new Visitor(b.url, { [cookieName(new Visitor(b.url))]: planted });
    await v.must("login", { name: "Fixee", password: GOOD, keep: true });
    expect(v.jar.get(cookieName(v))).not.toBe(planted);
    expect((await new Visitor(b.url, { [cookieName(v)]: planted }).session()).body.me).toBeNull();
    // La session d'avant, dans ce même navigateur, est fermée.
    const before = new Visitor(b.url, Object.fromEntries(v.jar));
    await v.must("login", { name: "Fixee", password: GOOD, keep: true });
    expect((await before.session()).body.me).toBeNull();
    expect((await v.session()).body.me.name).toBe("Fixee");
  });

  it("sans « rester connecté », le cookie part avec le navigateur", async () => {
    await join_("Passage");
    const v = new Visitor(b.url);
    const r = await v.post("login", { name: "Passage", password: GOOD, keep: false });
    expect(r.set[0]).not.toMatch(/Max-Age/);
  });

  it("en HTTPS, pose un cookie Secure et n'en lit pas d'autre", async () => {
    const own = await bench({ TRIPOT_PUBLIC_URL: "https://jeux.example" });
    const v = new Visitor(own.url);
    const token = own.invites.create("Ana").token;
    const r = await v.post("signup", { token, name: "Ana", password: GOOD, keep: true });
    const port = new URL(own.url).port;
    expect(r.set[0]).toMatch(new RegExp(`^__Host-tripot-${port}=[\\w-]{43}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=`));
    const value = v.jar.get(`__Host-tripot-${port}`)!;
    expect((await v.session()).body.me.name).toBe("Ana");
    expect((await new Visitor(own.url, { [`tripot-${port}`]: value }).session()).body.me).toBeNull();
    await own.close();
  });
});

describe("demandes d'ailleurs", () => {
  it("refuse toute origine étrangère ou absente, un formulaire, une autre méthode, une clé en trop", async () => {
    const v = await join_("Origine");
    const body = { everywhere: true };
    for (const Origin of ["https://evil.example", "null", b.url.replace("http:", "https:").replace(/\d+$/, "1")]) expect((await v.post("logout", body, { Origin })).body).toEqual({ error: "refused" });
    expect((await v.post("logout", body, { "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect((await v.post("logout", body, { "Content-Type": "text/plain" })).status).toBe(403);
    expect((await v.post("logout", body, { "Content-Type": "application/x-www-form-urlencoded" })).status).toBe(403);
    const bare = await new Promise<number>((ok) => {
      const r = request(`${b.url}/api/logout`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: v.cookie } }, (res) => ok(res.statusCode!));
      r.end(JSON.stringify(body));
    });
    expect(bare).toBe(403);
    expect((await v.call("/api/logout")).status).toBe(405);
    expect((await v.post("session", {})).status).toBe(405);
    expect((await v.post("constructor", {})).status).toBe(404);
    expect((await v.post("logout", { ...body, admin: true })).status).toBe(403);
    expect((await v.post("logout", { everywhere: "x".repeat(9000) })).status).toBe(403);
    // Rien de tout cela n'a coupé la session.
    expect((await v.session()).body.me.name).toBe("Origine");
    await expect(new Peer(v, { Origin: "https://evil.example" }).open()).rejects.toThrow(/403/);
  });

  it("ne met jamais une réponse de compte en cache", async () => {
    const res = await fetch(`${b.url}/api/session`);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("secrets", () => {
  it("ni mot de passe ni jeton dans les journaux ou les fichiers, et tous les fichiers sont privés", async () => {
    const own = await bench();
    const link = invitation(own, "Secret");
    const v = await signup(link, "Secret", GOOD);
    // Mot de passe tapé par mégarde dans la case du pseudo.
    await v.post("login", { name: OTHER, password: OTHER, keep: true });
    await v.post("login", { name: "Secret", password: OTHER, keep: true });
    const p = await online(v);
    p.ws.close();
    await v.must("password", { current: GOOD, next: OTHER });
    await own.server.close();
    const files = readdirSync(own.dir).filter((f) => statSync(join(own.dir, f)).isFile());
    expect(files).toEqual(expect.arrayContaining(["accounts.json", "audit.log", "invites.json", "logins.json", "state.json"]));
    const everything = [...own.logs, ...files.map((f) => readFileSync(join(own.dir, f), "utf8"))].join("\n");
    for (const secret of [GOOD, OTHER, linkToken(link), ...v.jar.values()]) expect(everything).not.toContain(secret);
    for (const f of files) expect(statSync(join(own.dir, f)).mode & 0o777, f).toBe(0o600);
    expect(statSync(own.dir).mode & 0o777).toBe(0o700);
  });
});
