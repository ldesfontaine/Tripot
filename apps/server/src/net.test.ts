import { describe, expect, it } from "vitest";
import { clientIp, isLoopback, isPrivateAddress, originAllowed } from "./net.js";
import { safePath } from "./http.js";
import { TokenBucket, WindowCounter } from "./rateLimit.js";
import { loadConfig } from "./config.js";

describe("adresses", () => {
  it("reconnaît boucle locale et plages privées", () => {
    expect(isLoopback("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateAddress("192.168.1.10")).toBe(true);
    expect(isPrivateAddress("100.101.1.1")).toBe(true);
    expect(isPrivateAddress("172.32.0.1")).toBe(false);
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
  });

  it("n'utilise X-Forwarded-For que derrière un proxy local de confiance", () => {
    expect(clientIp("203.0.113.9", "1.2.3.4", true)).toBe("203.0.113.9");
    expect(clientIp("127.0.0.1", "6.6.6.6, 1.2.3.4", true)).toBe("1.2.3.4");
    expect(clientIp("127.0.0.1", "1.2.3.4", false)).toBe("127.0.0.1");
    expect(clientIp("127.0.0.1", "pas-une-ip", true)).toBe("127.0.0.1");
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

describe("lien d'hôte", () => {
  it("régénère le lien d'hôte en révoquant l'ancien", async () => {
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { InviteStore } = await import("./invites.js");
    const store = new InviteStore(mkdtempSync(join(tmpdir(), "tripot-inv-")));
    const guest = store.create("Bob").token;
    const first = store.renewHost("hôte");
    const second = store.renewHost("hôte");
    expect(store.verify(first)).toBeNull();
    expect(store.verify(second)?.label).toBe("hôte");
    expect(store.verify(guest)?.label).toBe("Bob");
  });
});
