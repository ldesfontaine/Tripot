import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createIce, iceConfig } from "./ice.js";
import { SiteStore } from "./site.js";

const closing: (() => void)[] = [];
afterEach(() => closing.splice(0).forEach((f) => f()));

/** Un faux service de relais, sur cette machine. */
async function relay(answer: (n: number) => { status: number; body: unknown }) {
  const seen: { url: string; auth: string; body: unknown }[] = [];
  const s = createServer((req, res) => {
    let text = "";
    req.on("data", (d) => (text += d));
    req.on("end", () => {
      seen.push({ url: req.url!, auth: String(req.headers.authorization), body: JSON.parse(text) });
      const { status, body } = answer(seen.length);
      res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    });
  });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  closing.push(() => s.close());
  return { seen, url: `http://127.0.0.1:${(s.address() as AddressInfo).port}/v1/turn/keys` };
}

describe("se trouver entre navigateurs", () => {
  it("sans clé, aucun relais : seulement l'adresse STUN, réglable, ou rien du tout", async () => {
    const config = iceConfig({});
    expect(config.relay).toBeNull();
    expect(await createIce(config, () => {})()).toEqual([{ urls: ["stun:stun.cloudflare.com:3478"] }]);
    expect(await createIce(iceConfig({ TRIPOT_STUN: "" }), () => {})()).toEqual([]);
    expect(await createIce(iceConfig({ TRIPOT_STUN: "stun:a.invalid:3478, stun:b.invalid" }), () => {})()).toEqual([{ urls: ["stun:a.invalid:3478", "stun:b.invalid"] }]);
  });

  it("une adresse ou des clés de travers empêchent le démarrage", () => {
    for (const env of [{ TRIPOT_STUN: "https://a.invalid" }, { TRIPOT_STUN: "stun:a b" }, { TRIPOT_TURN_KEY_ID: "x" }, { TRIPOT_TURN_KEY_TOKEN: "x" }, { TRIPOT_TURN_KEY_ID: "../x", TRIPOT_TURN_KEY_TOKEN: "y" }]) expect(() => iceConfig(env), JSON.stringify(env)).toThrow();
  });

  it("avec des clés, des identifiants de courte durée, les mêmes pour tous pendant une demi-heure", async () => {
    const { seen, url } = await relay(() => ({ status: 201, body: { iceServers: [{ urls: ["turn:relais.invalid:3478?transport=udp"], username: "u", credential: "c" }] } }));
    let now = 0;
    const ice = createIce(iceConfig({ TRIPOT_STUN: "", TRIPOT_TURN_KEY_ID: "cle", TRIPOT_TURN_KEY_TOKEN: "secret", TRIPOT_TURN_API: url }), () => {}, () => now);
    const want = [{ urls: ["turn:relais.invalid:3478?transport=udp"], username: "u", credential: "c" }];
    expect(await Promise.all([ice(), ice()])).toEqual([want, want]);
    expect(seen).toEqual([{ url: "/v1/turn/keys/cle/credentials/generate-ice-servers", auth: "Bearer secret", body: { ttl: 21600 } }]);
    now = 31 * 60_000;
    await ice();
    expect(seen).toHaveLength(2);
  });

  it("un relais en panne ou qui répond n'importe quoi n'empêche pas de jouer", async () => {
    const { url } = await relay((n) => (n === 1 ? { status: 500, body: {} } : { status: 200, body: { iceServers: [{ urls: 3 }] } }));
    const trouble: unknown[] = [];
    const ice = createIce(iceConfig({ TRIPOT_STUN: "stun:a.invalid", TRIPOT_TURN_KEY_ID: "cle", TRIPOT_TURN_KEY_TOKEN: "secret", TRIPOT_TURN_API: url }), (e) => trouble.push(e));
    for (let k = 0; k < 2; k++) expect(await ice()).toEqual([{ urls: ["stun:a.invalid"] }]);
    expect(trouble).toHaveLength(2);
    expect(String(trouble)).not.toContain("secret");
  });
});

describe("réglages du site", () => {
  it("éteint par défaut, gardé au redémarrage, éteint si le fichier est illisible", () => {
    const dir = mkdtempSync(join(tmpdir(), "site-"));
    closing.push(() => rmSync(dir, { recursive: true, force: true }));
    expect(new SiteStore(dir).carry).toBe(false);
    new SiteStore(dir).set({ carry: true });
    expect(new SiteStore(dir).carry).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, "site.json"), "utf8"))).toEqual({ carry: true });
    expect(statSync(join(dir, "site.json")).mode & 0o777).toBe(0o600);
    writeFileSync(join(dir, "site.json"), "{carry");
    expect(new SiteStore(dir).carry).toBe(false);
    writeFileSync(join(dir, "site.json"), JSON.stringify({ carry: "oui" }));
    expect(new SiteStore(dir).carry).toBe(false);
  });
});
