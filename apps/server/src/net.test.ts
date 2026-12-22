import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { clientIp, defaultGateway, isLoopback, isPrivateAddress, originAllowed, trustedProxies } from "./net.js";
import { createHttpHandler, safePath } from "./http.js";
import { TokenBucket, WindowCounter } from "./rateLimit.js";
import { loadConfig } from "./config.js";
import { InviteStore } from "./invites.js";
import { StateFile } from "./persist.js";
import { FixedStep } from "./realtime.js";

describe("adresses", () => {
  it("reconnaît boucle locale et plages privées", () => {
    expect(isLoopback("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateAddress("192.168.1.10")).toBe(true);
    expect(isPrivateAddress("100.101.1.1")).toBe(true);
    expect(isPrivateAddress("172.32.0.1")).toBe(false);
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
  });

  it("n'utilise X-Forwarded-For que derrière un proxy local de confiance", () => {
    const local = trustedProxies("127.0.0.1");
    expect(clientIp("203.0.113.9", "1.2.3.4", local)).toBe("203.0.113.9");
    expect(clientIp("::ffff:127.0.0.1", "6.6.6.6, 1.2.3.4", local)).toBe("1.2.3.4");
    expect(clientIp("127.0.0.1", "1.2.3.4", trustedProxies(""))).toBe("127.0.0.1");
    expect(clientIp("127.0.0.1", "pas-une-ip", local)).toBe("127.0.0.1");
    expect(clientIp("127.0.0.1", undefined, local)).toBe("127.0.0.1");
  });

  it("reconnaît le proxy devant un conteneur, seul ou en chaîne, et rien d'autre", () => {
    const list = trustedProxies("passerelle, 172.30.0.0/24, fd00:30::/64", () => "172.17.0.1");
    expect(list.names).toEqual(["172.17.0.1", "172.30.0.0/24", "fd00:30::/64"]);
    expect(clientIp("172.17.0.1", "10.8.0.5", list)).toBe("10.8.0.5");
    // Le client a inventé la première adresse ; deux de nos proxys se suivent.
    expect(clientIp("172.17.0.1", "1.1.1.1, 10.8.0.5, 172.30.0.7", list)).toBe("10.8.0.5");
    expect(clientIp("fd00:30::9", "10.8.0.5", list)).toBe("10.8.0.5");
    expect(clientIp("172.17.0.2", "10.8.0.5", list)).toBe("172.17.0.2");
    expect(clientIp("172.31.0.1", "10.8.0.5", list)).toBe("172.31.0.1");
  });

  it("refuse un réglage de proxy faux ou trop large, et lit la passerelle du système", () => {
    for (const bad of ["0.0.0.0/0", "::/0", "10.0.0.0/33", "proxy.local", "10.0.0.1/abc"]) expect(() => trustedProxies(bad), bad).toThrow(/TRIPOT_TRUSTED_PROXIES/);
    expect(() => trustedProxies("passerelle", () => null)).toThrow(/passerelle/);
    const table = "Iface\tDestination\tGateway \tFlags\neth0\t00000000\t010011AC\t0003\neth0\t000011AC\t00000000\t0001\n";
    expect(defaultGateway(table)).toBe("172.17.0.1");
    expect(defaultGateway("")).toBeNull();
    expect(loadConfig({ TRIPOT_TRUST_PROXY: "1" }, "/tmp").proxies.has("127.0.0.1")).toBe(true);
    expect(loadConfig({}, "/tmp").proxies.has("127.0.0.1")).toBe(false);
  });

  it("nom public connu : un autre nom de domaine est refusé, une adresse IP reste admise", () => {
    const ok = (host: string) => originAllowed(`http://${host}`, host, [], "jeux.example");
    expect([ok("jeux.example"), ok("10.8.0.1:8787"), ok("[fd00::1]:8787"), ok("localhost:8787")]).toEqual([true, true, true, true]);
    expect(ok("mechant.example:8787")).toBe(false);
    // Sans nom public, on ne peut pas trancher : tout nom passe.
    expect(originAllowed("http://nas:8787", "nas:8787", [])).toBe(true);
  });

  it("vérifie l'origine des WebSockets", () => {
    expect(originAllowed("https://jeu.example", "jeu.example", [])).toBe(true);
    expect(originAllowed("https://evil.example", "jeu.example", [])).toBe(false);
    expect(originAllowed(undefined, "jeu.example", [])).toBe(false);
    expect(originAllowed("null", "jeu.example", [])).toBe(false);
    expect(originAllowed("https://a.example", "b.example", ["https://a.example"])).toBe(true);
  });
});

describe("fichiers statiques", () => {
  it("empêche toute sortie du dossier racine", () => {
    expect(safePath("/srv/www", "/assets/a.js")).toBe("/srv/www/assets/a.js");
    expect(safePath("/srv/www", "/../etc/passwd")).toBe("/srv/www/etc/passwd");
    expect(safePath("/srv/www", "/%2e%2e/%2e%2e/etc/passwd")).toBe("/srv/www/etc/passwd");
    expect(safePath("/srv/www", "/a%00.js")).toBeNull();
    expect(safePath("/srv/www", "/%E0%A4%A")).toBeNull();
  });
});

describe("sauvegarde", () => {
  it("met de côté un fichier illisible au lieu de l'écraser", () => {
    const dir = mkdtempSync(join(tmpdir(), "tripot-state-"));
    const f = new StateFile(dir);
    const log = vi.fn();
    expect(f.load(log)).toBeNull();
    for (const bad of ["{ pas du json", '{"v":1,"sessions":"x","rooms":[]}', '{"v":2}']) {
      writeFileSync(f.path, bad);
      expect(f.load(log)).toBeNull();
    }
    expect(log).toHaveBeenCalledTimes(3);
    expect(readdirSync(dir).some((n) => n.startsWith("state.illisible-"))).toBe(true);
    f.save({ v: 2, sessions: [], rooms: [] });
    expect(f.load(log)).toEqual({ v: 2, sessions: [], rooms: [] });
    expect(statSync(f.path).mode & 0o777).toBe(0o600);
    rmSync(dir, { recursive: true });
  });

  it("garde la dernière liste d'invitations valide si le fichier est abîmé en service", () => {
    const dir = mkdtempSync(join(tmpdir(), "tripot-inv-"));
    const store = new InviteStore(dir);
    const { invite } = store.create("Ana");
    writeFileSync(join(dir, "invites.json"), "{ cassé");
    const onError = vi.fn();
    store.tryReload(onError);
    expect(onError).toHaveBeenCalledOnce();
    expect(store.active().map((i) => i.id)).toEqual([invite.id]);
    rmSync(dir, { recursive: true });
  });
});

describe("boucle temps réel", () => {
  it("avance à pas fixe et plafonne le rattrapage", () => {
    let t = 0;
    const loop = new FixedStep(10, () => t);
    let n = 0;
    const step = () => n++;
    t = 35;
    loop.run(step);
    expect(n).toBe(3);
    t = 45;
    loop.run(step);
    expect(n).toBe(4);
    t = 60_000;
    loop.run(step);
    expect(n).toBe(14);
  });
});

describe("limitation de débit", () => {
  it("vide puis recharge le seau à jetons", () => {
    let t = 0;
    const b = new TokenBucket(3, 1, () => t);
    expect([b.take(), b.take(), b.take(), b.take()]).toEqual([true, true, true, false]);
    t = 1000;
    expect(b.take()).toBe(true);
    expect(b.take()).toBe(false);
  });

  it("compte sur une fenêtre glissante", () => {
    let t = 0;
    const w = new WindowCounter(1000, () => t);
    w.add("ip");
    w.add("ip");
    expect(w.count("ip")).toBe(2);
    t = 1500;
    expect(w.count("ip")).toBe(0);
  });
});

describe("configuration", () => {
  it("écoute sur la boucle locale par défaut", () => {
    expect(loadConfig({}, "/tmp").host).toBe("127.0.0.1");
  });

  it("refuse d'écouter en clair sur une interface publique", () => {
    expect(() => loadConfig({ TRIPOT_HOST: "0.0.0.0" }, "/tmp")).toThrow(/clair/);
    expect(() => loadConfig({ TRIPOT_HOST: "203.0.113.5" }, "/tmp")).toThrow(/clair/);
    expect(loadConfig({ TRIPOT_HOST: "192.168.1.5" }, "/tmp").host).toBe("192.168.1.5");
    expect(loadConfig({ TRIPOT_HOST: "0.0.0.0", TRIPOT_TLS_CERT: "c", TRIPOT_TLS_KEY: "k" }, "/tmp").tls).not.toBeNull();
  });

  it("lit les origines autorisées", () => {
    expect(loadConfig({ TRIPOT_ALLOWED_ORIGINS: "https://a.example, https://b.example" }, "/tmp").allowedOrigins).toEqual([
      "https://a.example",
      "https://b.example",
    ]);
  });
});

describe("service des fichiers", () => {
  it("compresse, met en cache les assets, refuse les autres méthodes et pose les en-têtes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tripot-static-"));
    mkdirSync(join(dir, "assets"));
    mkdirSync(join(dir, "models"));
    writeFileSync(join(dir, "models/a.glb"), "m".repeat(5000));
    writeFileSync(join(dir, "index.html"), "<!doctype html>accueil");
    writeFileSync(join(dir, "assets/a.js"), "x".repeat(5000));
    const srv = createServer(createHttpHandler({ staticDir: dir, tls: false }));
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    const js = await fetch(`${base}/assets/a.js`, { headers: { "accept-encoding": "br" } });
    expect(js.headers.get("content-encoding")).toBe("br");
    expect(js.headers.get("cache-control")).toContain("immutable");
    expect((await js.text()).length).toBe(5000);
    const model = await fetch(`${base}/models/a.glb?v=0123456789`, { headers: { "accept-encoding": "br" } });
    expect([model.headers.get("content-type"), model.headers.get("content-encoding")]).toEqual(["model/gltf-binary", "br"]);
    expect(model.headers.get("cache-control")).toContain("immutable");
    expect((await fetch(`${base}/models/a.glb`)).headers.get("cache-control")).toBe("no-cache");
    const page = await fetch(`${base}/une/route`, { headers: { "accept-encoding": "identity" } });
    expect(await page.text()).toContain("accueil");
    expect(page.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect((await fetch(`${base}/assets/absent.js`)).status).toBe(404);
    expect((await fetch(base, { method: "POST" })).status).toBe(405);
    expect((await fetch(base, { method: "HEAD" })).status).toBe(200);
    srv.closeAllConnections();
    srv.close();
    rmSync(dir, { recursive: true });
  });
});
