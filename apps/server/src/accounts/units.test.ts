import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { securePrivateDir, withLock, writePrivate } from "../files.js";
import { InviteStore, hashToken, hostLink } from "../invites.js";
import { networkOf } from "../net.js";
import { AccountStore, nameKey, nameLook } from "./accounts.js";
import { readCookies, setCookie } from "./cookies.js";
import { LIFE, LoginStore, ROTATE_AFTER, ROTATE_GRACE } from "./logins.js";
import { Busy, PASSWORD_HASH, PasswordHasher, outdated, passwordProblem, type For } from "./password.js";
import { LoginThrottle } from "./throttle.js";

// De vrais calculs scrypt : sur une machine chargée, chacun peut prendre plusieurs secondes.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const ANA: For = { account: "ana" };
const root = mkdtempSync(join(tmpdir(), "tripot-comptes-"));
const fresh = () => mkdtempSync(join(root, "d-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("mots de passe", () => {
  it("sale chaque empreinte et reconnaît le bon mot de passe, accents composés ou non", async () => {
    const h = new PasswordHasher();
    const [a, b] = await Promise.all([h.hash("café crème à midi", ANA), h.hash("café crème à midi", ANA)]);
    expect(a).toMatch(PASSWORD_HASH);
    expect(a).not.toBe(b);
    expect(a).not.toContain("café");
    expect(await h.verify("cafe\u0301 cre\u0300me a\u0300 midi", a, ANA)).toBe(true);
    expect(await h.verify("café crème à minuit", a, ANA)).toBe(false);
    expect(await h.verify("n'importe quoi", null, ANA)).toBe(false);
    expect(outdated(a)).toBe(false);
    expect(outdated(a.replace("$15$8$3$", "$14$8$1$"))).toBe(true);
  });

  it("calcule hors de la boucle des parties, un seul à la fois, et refuse au-delà d'une file bornée", async () => {
    const h = new PasswordHasher();
    // La boucle de jeu passe toutes les 4 ms : on mesure le pire retard pendant quatre calculs.
    let last = performance.now();
    let worst = 0;
    const beat = setInterval(() => {
      const t = performance.now();
      worst = Math.max(worst, t - last);
      last = t;
    }, 4);
    const t0 = performance.now();
    await Promise.all([1, 2, 3, 4].map(() => h.verify("mot de passe d'essai", null, { stranger: "10.0.0.2" })));
    const took = performance.now() - t0;
    clearInterval(beat);
    expect(took).toBeGreaterThan(200);
    expect(worst).toBeLessThan(took / 4);
    const flood = Array.from({ length: 60 }, () => h.verify("x", "illisible", { stranger: "10.0.0.2" }).catch((e: unknown) => e));
    expect((await Promise.all(flood)).filter((e) => e instanceof Busy).length).toBe(19);
  });

  it("sert les joueurs connus d'abord, mais jamais au point d'oublier un inconnu", async () => {
    const h = new PasswordHasher();
    const order: string[] = [];
    const ask = (name: string, who: For) => h.verify("x", "illisible", who).catch((e: unknown) => order.push(e instanceof Busy ? `${name} refusé` : name));
    // Bob, vrai compte, s'acharne ; Ana arrive d'un navigateur neuf, Cleo de son PC habituel.
    const all = [ask("premier", { stranger: "a" }), ...[1, 2, 3, 4, 5].map((k) => ask(`Bob ${k}`, { account: "bob" })), ask("Ana", { stranger: "b" }), ask("Cleo", { account: "cleo" })];
    await Promise.all(all);
    expect(order.filter((x) => !x.endsWith("refusé"))).toEqual(["premier", "Bob 1", "Cleo", "Ana", "Bob 2", "Bob 3"]);
    expect(order.filter((x) => x.endsWith("refusé"))).toEqual(["Bob 4 refusé", "Bob 5 refusé"]);
  });

  it("file pleine : c'est l'adresse qui l'encombre qui perd sa place", async () => {
    const h = new PasswordHasher();
    const lost: string[] = [];
    const ask = (who: string) => h.verify("x", "illisible", { stranger: who }).catch((e: unknown) => e instanceof Busy && lost.push(who));
    await Promise.all([...Array.from({ length: 41 }, () => ask("bruyant")), ask("discret")]);
    expect(lost).toEqual(["bruyant"]);
  });

  it("refuse ce qui est court, courant ou tiré du pseudo, et accepte le reste", () => {
    const why = (p: string, name = "Lucas") => passwordProblem(p, name);
    expect(why("court")).toBe("password_short");
    expect(why("🎲".repeat(9))).toBe("password_short");
    expect(why("x7".repeat(65))).toBe("password_long");
    for (const p of ["motdepasse", "MotDePasse123!", "azertyuiop", "azertyuiop1", "password123", "1234567890", "0612345678", "aaaaaaaaaaaa", "soleil2024!!", "Marseille13!", "soleilsoleil", "abcdefghijkl", "qwertyuiop"]) expect(why(p), p).toBe("password_common");
    for (const p of ["lucas12345", "Lucas!!!!!", "tripot2026", "TripotTripot1"]) expect(["password_name", "password_common"], p).toContain(why(p));
    for (const p of ["trois petits cagous", "gratte-ciel mou 7", "vK3!pL9zQw", "correct cheval pile", "lucas adore les bulots"]) expect(why(p), p).toBeNull();
  });
});

describe("sessions", () => {
  const store = (o: { dir?: string; now?: () => number } = {}) => {
    const ended = vi.fn();
    const stolen = vi.fn();
    const dir = o.dir ?? fresh();
    return { dir, ended, stolen, logins: new LoginStore(dir, { ended, stolen }, o.now) };
  };

  it("ne garde que l'empreinte du jeton, et retrouve la session après un redémarrage", () => {
    const { dir, logins } = store();
    const { login, token } = logins.open("ana", true);
    const file = join(dir, "logins.json");
    expect(readFileSync(file, "utf8")).not.toContain(token);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(store({ dir }).logins.find(token)?.id).toBe(login.id);
    expect(logins.find("x".repeat(43))).toBeNull();
    expect(logins.find(null)).toBeNull();
  });

  it("expire sans visite, et de toute façon au bout de la durée totale", () => {
    for (const kept of [true, false]) {
      const life = kept ? LIFE.kept : LIFE.short;
      let t = 1_000_000;
      const { logins, ended } = store({ now: () => t });
      const idle = logins.open("ana", kept).token;
      t += life.idle + 1;
      expect(logins.find(idle)).toBeNull();
      expect(ended).toHaveBeenCalledOnce();
      const busy = logins.open("ana", kept).token;
      const born = t;
      while (t - born < life.total - life.idle / 2) {
        t += life.idle / 2;
        expect(logins.find(busy)).not.toBeNull();
      }
      t = born + life.total + 1;
      logins.sweep();
      expect(ended).toHaveBeenCalledTimes(2);
      expect(logins.find(busy)).toBeNull();
    }
  });

  it("change le jeton chaque jour, sans perdre un onglet ni une réponse égarée", () => {
    let t = 0;
    const { logins, stolen } = store({ now: () => t });
    const { login, token: one } = logins.open("ana", true);
    expect(logins.rotate(login, one)).toBeNull();
    t += ROTATE_AFTER;
    const lost = logins.rotate(login, one)!;
    // La réponse s'est perdue : l'ancien jeton reste bon, et un autre est donné plus tard.
    expect(logins.find(one)?.id).toBe(login.id);
    expect(logins.rotate(login, one)).toBeNull();
    t += ROTATE_GRACE + 1;
    const two = logins.rotate(login, one)!;
    expect(logins.find(lost)).toBeNull();
    // Le nouveau est arrivé : un autre onglet a encore une minute avec l'ancien.
    expect(logins.find(two)?.id).toBe(login.id);
    t += ROTATE_GRACE - 1;
    expect(logins.find(one)?.id).toBe(login.id);
    expect(stolen).not.toHaveBeenCalled();
  });

  it("un ancien jeton rejoué trahit une copie : toute la session tombe", () => {
    let t = 0;
    const { logins, stolen, ended } = store({ now: () => t });
    const { login, token: one } = logins.open("ana", true);
    t += ROTATE_AFTER;
    const two = logins.rotate(login, one)!;
    logins.find(two);
    t += ROTATE_GRACE + 1;
    expect(logins.find(one)).toBeNull();
    expect(stolen).toHaveBeenCalledOnce();
    expect(ended).toHaveBeenCalledOnce();
    expect(logins.find(two)).toBeNull();
  });

  it("borne le nombre de sessions par compte et oublie les appareils quand on coupe tout", () => {
    let t = 0;
    const { logins } = store({ now: () => ++t });
    const first = logins.open("ana", true).token;
    for (let k = 0; k < 20; k++) logins.open("ana", true);
    expect(logins.of("ana")).toHaveLength(20);
    expect(logins.find(first)).toBeNull();
    const pc = logins.remember("ana", null);
    expect(logins.remember("bob", pc)).toBe(pc);
    // Un jeton d'appareil proposé par le navigateur sans avoir été donné n'est pas repris.
    expect(logins.remember("bob", "invente-par-quelqu-un")).not.toBe("invente-par-quelqu-un");
    expect(logins.knows("ana", pc)).toBe(true);
    logins.endAccount("ana");
    expect(logins.of("ana")).toHaveLength(0);
    expect(logins.knows("ana", pc)).toBe(false);
    expect(logins.knows("bob", pc)).toBe(true);
  });

  it("met de côté un fichier illisible : on se reconnecte, rien d'autre", () => {
    const dir = fresh();
    writeFileSync(join(dir, "logins.json"), "{ cassé");
    expect(store({ dir }).logins.of("ana")).toEqual([]);
  });
});

describe("limites d'essais", () => {
  it("ralentit une paire pseudo et adresse sans la fermer", () => {
    let t = 0;
    const th = new LoginThrottle(() => t);
    for (let k = 0; k < 5; k++) expect(th.attempt("10.0.0.2", "ana", null).wait).toBe(0);
    const { wait } = th.attempt("10.0.0.2", "ana", null);
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(10_000);
    // Une autre adresse n'est pas concernée, ni un autre joueur de la même.
    expect(th.attempt("10.0.0.3", "ana", null).wait).toBe(0);
    expect(th.attempt("10.0.0.2", "bob", null).wait).toBe(0);
    t += wait;
    expect(th.attempt("10.0.0.2", "ana", null).wait).toBe(0);
  });

  it("un acharné, même à la même adresse, ne prive pas un navigateur déjà connu", () => {
    let t = 0;
    const th = new LoginThrottle(() => t);
    for (let k = 0; k < 2000; k++) {
      t += 100;
      const a = th.attempt("10.0.0.2", k % 2 ? "ana" : `nom ${k}`, null);
      if (!a.wait) a.bad();
    }
    expect(th.attempt("10.0.0.2", "ana", null).wait).toBeGreaterThan(0);
    const mine = th.attempt("10.0.0.2", "ana", "appareil d'ana");
    expect(mine).toMatchObject({ wait: 0, delay: 0 });
  });

  it("contre beaucoup d'adresses, chaque essai attend un peu, trois secondes au plus, et n'est jamais refusé", () => {
    const th = new LoginThrottle(() => 0);
    for (let k = 0; k < 200; k++) {
      const a = th.attempt(`10.0.${k}.1`, "ana", null);
      expect(a.wait).toBe(0);
      expect(a.delay).toBeLessThanOrEqual(3000);
      a.bad();
    }
    expect(th.attempt("10.9.9.9", "ana", null).delay).toBe(3000);
    expect(th.attempt("10.9.9.9", "bob", null).delay).toBe(0);
  });

  it("rend l'essai réussi, sans fin pour l'adresse mais pas pour le compte, et compte une adresse IPv6 par réseau", () => {
    const th = new LoginThrottle(() => 0);
    const loop = (known: string | null) => {
      let ok = 0;
      for (; ok < 50; ok++) {
        const a = th.attempt("10.0.0.2", "ana", known);
        if (a.wait) break;
        a.good();
      }
      return ok;
    };
    // Quelques reconnexions d'affilée sont naturelles ; en boucle, elles attendent comme le reste…
    expect([loop(null), loop("ana")]).toEqual([10, 15]);
    // … et ses voisins de la même adresse n'en souffrent pas.
    for (let k = 0; k < 20; k++) expect(th.attempt("10.0.0.2", `voisin ${k}`, null).wait).toBe(0);
    expect(networkOf("2001:db8:1:2:aaaa::1")).toBe(networkOf("2001:db8:1:2:bbbb:0:0:9"));
    expect(networkOf("2001:db8:1:3::1")).not.toBe(networkOf("2001:db8:1:2::1"));
    // Sur un réseau privé, chaque appareil du VPN a son adresse : ils ne partagent pas leurs limites.
    expect(networkOf("fd00:8::2")).not.toBe(networkOf("fd00:8::7"));
    expect(networkOf("10.0.0.2")).toBe("10.0.0.2");
  });
});

describe("liens à usage unique", () => {
  it("servent une fois, expirent, s'annulent, et le fichier n'en garde que l'empreinte", () => {
    let t = Date.now();
    const dir = fresh();
    const s = new InviteStore(dir, () => t);
    const { invite, token } = s.create("Bob");
    expect(readFileSync(join(dir, "invites.json"), "utf8")).not.toContain(token);
    expect(statSync(join(dir, "invites.json")).mode & 0o777).toBe(0o600);
    expect(s.verify(token)?.id).toBe(invite.id);
    expect(s.use(invite.id)).toBe(true);
    expect(s.use(invite.id)).toBe(false);
    expect(s.verify(token)).toBeNull();
    const late = s.create("Cy");
    t += 7 * 24 * 3600_000 + 1;
    expect(s.verify(late.token)).toBeNull();
    expect(s.use(late.invite.id)).toBe(false);
    const gone = s.create("Dan");
    expect(s.revoke(gone.invite.id)).toBe(true);
    expect(s.verify(gone.token)).toBeNull();
  });

  it("un seul lien de mot de passe à la fois par compte, un seul lien d'hôte neuf", () => {
    const s = new InviteStore(fresh());
    const [one, two] = [s.create("Bob", "reset", "id-bob"), s.create("Bob", "reset", "id-bob")];
    expect(s.verify(one.token)).toBeNull();
    expect(s.verify(two.token)).not.toBeNull();
    const [h1, h2] = [hostLink(s, undefined), hostLink(s, undefined)];
    expect(s.verify(h1.token)).toBeNull();
    expect(s.verify(h2.token)?.kind).toBe("host");
    expect(s.verify(two.token)).not.toBeNull();
  });

  it("deux processus qui écrivent en même temps ne se marchent pas dessus", () => {
    const dir = fresh();
    const [server, cli] = [new InviteStore(dir), new InviteStore(dir)];
    const a = server.create("Ana");
    const b = cli.create("Bob");
    expect(server.use(a.invite.id)).toBe(true);
    expect(cli.create("Cy").invite.label).toBe("Cy");
    expect(new InviteStore(dir).active().map((i) => i.label)).toEqual(["Bob", "Cy"]);
    expect(server.use(b.invite.id)).toBe(true);
  });

  it("garde les invitations d'avant les comptes, sans limite de durée, à usage unique", () => {
    const dir = fresh();
    const old = (id: string, label: string, revoked = false) => ({ id, label, hash: hashToken(`jeton-${id}-xxxxxxxx`), createdAt: "2025-01-01T00:00:00.000Z", revoked });
    writeFileSync(join(dir, "invites.json"), JSON.stringify({ invites: [old("1", "hôte"), old("2", "Bob"), old("3", "Parti", true), old("4", "hôte (dev)")] }));
    const s = new InviteStore(dir);
    expect(s.verify("jeton-1-xxxxxxxx")?.kind).toBe("host");
    expect(s.verify("jeton-2-xxxxxxxx")?.kind).toBe("player");
    expect(s.verify("jeton-3-xxxxxxxx")).toBeNull();
    // Un lien d'hôte affiché au démarrage n'annule pas celui que l'hôte a peut-être déjà.
    hostLink(s, undefined);
    expect(s.verify("jeton-1-xxxxxxxx")).not.toBeNull();
    expect(s.use("2")).toBe(true);
    expect(new InviteStore(dir).verify("jeton-2-xxxxxxxx")).toBeNull();
  });
});

describe("comptes et fichiers", () => {
  it("un pseudo est unique, sans regarder majuscules, accents ni espaces doublés", () => {
    const dir = fresh();
    const s = new AccountStore(dir);
    const password = `scrypt$15$8$3$${"A".repeat(22)}$${"A".repeat(43)}`;
    const a = s.add({ name: "Léo Du Bar", password, admin: true });
    expect(() => s.add({ name: "leo du bar", password, admin: false })).toThrow();
    expect(nameKey("  LÉO   du BAR ")).toBe("leo du bar");
    // Se connecter demande le vrai pseudo ; un sosie n'est refusé qu'à la création.
    expect([s.named("Leodubar"), s.lookalike("Leodubar.")]).toEqual([undefined, a]);
    expect(nameLook("Bernard")).not.toBe(nameLook("Benard"));
    const again = new AccountStore(dir);
    expect(again.named("leo du bar")).toEqual(a);
    expect(again.owner()?.name).toBe("Léo Du Bar");
    expect(statSync(join(dir, "accounts.json")).mode & 0o777).toBe(0o600);
  });

  it("refuse de démarrer sur un fichier de comptes abîmé, plutôt que de repartir de zéro", () => {
    const dir = fresh();
    writeFileSync(join(dir, "accounts.json"), "{ cassé");
    expect(() => new AccountStore(dir)).toThrow();
    expect(readFileSync(join(dir, "accounts.json"), "utf8")).toBe("{ cassé");
  });

  it("resserre les droits de l'existant et repart d'un temporaire neuf", () => {
    const dir = fresh();
    writeFileSync(join(dir, "state.json"), "{}", { mode: 0o644 });
    writeFileSync(join(dir, "x.json.tmp"), "reste", { mode: 0o666 });
    securePrivateDir(dir);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(join(dir, "state.json")).mode & 0o777).toBe(0o600);
    writePrivate(join(dir, "x.json"), "neuf");
    expect(readFileSync(join(dir, "x.json"), "utf8")).toBe("neuf");
    expect(statSync(join(dir, "x.json")).mode & 0o777).toBe(0o600);
  });

  it("un verrou abandonné par un processus mort ne bloque pas", () => {
    const file = join(fresh(), "f.json");
    writeFileSync(`${file}.lock`, "");
    utimesSync(`${file}.lock`, new Date(0), new Date(0));
    expect(withLock(file, () => "passé")).toBe("passé");
  });

  it("la commande de secours marche serveur éteint, sans toucher aux comptes", () => {
    const dir = fresh();
    const s = new AccountStore(dir);
    s.add({ name: "Lucas", password: `scrypt$15$8$3$${"A".repeat(22)}$${"A".repeat(43)}`, admin: true });
    const before = readFileSync(join(dir, "accounts.json"), "utf8");
    const run = (...args: string[]) => spawnSync("apps/server/node_modules/.bin/tsx", ["apps/server/src/invite-cli.ts", ...args], { encoding: "utf8", env: { ...process.env, TRIPOT_DATA_DIR: dir, TRIPOT_PUBLIC_URL: "https://jeux.example" } }).stdout;
    const out = run("host");
    expect(out).toMatch(/nouveau mot de passe d'hôte \(Lucas\)/);
    const token = /https:\/\/jeux\.example\/#invite=([\w-]+)/.exec(out)![1]!;
    expect(new InviteStore(dir).verify(token)).toMatchObject({ kind: "rescue", account: s.owner()!.id });
    expect(run("list")).toMatch(/Lucas, administration/);
    expect(run("list")).not.toContain(token);
    expect(readFileSync(join(dir, "accounts.json"), "utf8")).toBe(before);
  });
});

describe("cookies", () => {
  it("sont illisibles par la page, limités au site, et distincts par port", () => {
    const c = setCookie("session", "x".repeat(43), "127.0.0.1:8790", false, 60_000);
    expect(c).toBe(`tripot-8790=${"x".repeat(43)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=60`);
    expect(setCookie("session", "x".repeat(43), "jeux.example", true, null)).toBe(`__Host-tripot=${"x".repeat(43)}; Path=/; HttpOnly; SameSite=Strict; Secure`);
    expect(readCookies(`tripot-8787=${"y".repeat(43)}; tripot-8790=${"x".repeat(43)}`, "127.0.0.1:8790", false).session).toBe("x".repeat(43));
  });

  it("en HTTPS, un cookie posé en clair par un voisin est ignoré", () => {
    expect(readCookies(`tripot=${"y".repeat(43)}`, "jeux.example", true).session).toBeNull();
    expect(readCookies(`tripot=${"y".repeat(43)}; __Host-tripot=${"x".repeat(43)}`, "jeux.example", false).session).toBe("x".repeat(43));
    expect(readCookies("tripot=<script>", "jeux.example", false).session).toBeNull();
  });
});
