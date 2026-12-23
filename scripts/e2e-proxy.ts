#!/usr/bin/env tsx
/*
 * L'image de production derrière un vrai proxy HTTPS (Caddy, certificat local), dans les deux montages
 * documentés : proxy sur la machine devant le conteneur, puis proxy et Tripot en conteneurs sur un même
 * réseau. Dans Chromium : compte, cookies Secure, WebSocket chiffré, rechargement. Puis les adresses : un
 * acharné et sa victime passent par le proxy, chacun avec la sienne.
 *   pnpm e2e:proxy     (Docker requis ; l'image caddy:2-alpine est téléchargée la première fois)
 */
import { execFileSync } from "node:child_process";
import { createHash, X509Certificate } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "node:tls";
import { PASSWORD, createRoom, launchBrowser } from "./lib/harness.mjs";

const HOST = "jeux.test";
const NET = "172.30.77.0/24";
const docker = (...a: string[]) => execFileSync("docker", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const quiet = (...a: string[]) => {
  try {
    docker(...a);
  } catch {
    // Déjà parti.
  }
};
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
const must = (ok: unknown, what: string) => {
  if (!ok) throw new Error(what);
};
const until = async <T>(what: string, get: () => T | Promise<T>): Promise<NonNullable<T>> => {
  for (let k = 0; k < 80; k++) {
    const v = await Promise.resolve().then(get).catch(() => null);
    if (v) return v;
    await nap(250);
  }
  throw new Error(`${what} : rien après 20 s`);
};

mkdirSync("e2e-out", { recursive: true });
docker("build", "--pull", "-q", "-t", "tripot:e2e-proxy", ".");

interface Setup {
  tag: string;
  /** Port HTTPS du proxy et port HTTP direct du conteneur, sur 127.0.0.1. */
  https: number;
  http: number;
  trusted: string;
  start(o: { tripot: string; caddy: string; config: string; run: string[] }): void;
}

const setups: Setup[] = [
  {
    tag: "proxy sur la machine",
    https: 18443,
    http: 18798,
    trusted: "passerelle",
    start({ caddy, config, run }) {
      docker(...run, "-p", "127.0.0.1:18798:8787", "tripot:e2e-proxy");
      docker("run", "-d", "--rm", "--name", caddy, "--network", "host", "-v", `${config}:/etc/caddy/Caddyfile:ro`, "caddy:2-alpine");
    },
  },
  {
    tag: "proxy en conteneur",
    https: 18444,
    http: 18799,
    trusted: NET,
    start({ tripot, caddy, config, run }) {
      docker("network", "create", "--subnet", NET, `${tripot}-net`);
      docker(...run, "--network", `${tripot}-net`, "-p", "127.0.0.1:18799:8787", "tripot:e2e-proxy");
      docker("run", "-d", "--rm", "--name", caddy, "--network", `${tripot}-net`, "-p", "127.0.0.1:18444:18444", "-v", `${config}:/etc/caddy/Caddyfile:ro`, "caddy:2-alpine");
    },
  },
];

const dir = mkdtempSync(join(tmpdir(), "tripot-proxy-"));
const names = (k: number) => [`tripot-e2e-proxy-${process.pid}-${k}`, `tripot-e2e-caddy-${process.pid}-${k}`] as const;

function start(s: Setup, k: number): void {
  const [tripot, caddy] = names(k);
  const config = join(dir, `Caddyfile-${k}`);
  const target = k ? `${tripot}:8787` : `127.0.0.1:${s.http}`;
  writeFileSync(config, `{\n  admin off\n  auto_https disable_redirects\n  https_port ${s.https}\n  http_port ${s.https + 100}\n}\n${HOST} {\n  tls internal\n  reverse_proxy ${target}\n}\n`);
  const run = ["run", "-d", "--rm", "--name", tripot, "--init", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--memory", "160m", "--pids-limit", "64", "--tmpfs", "/data:uid=65532,gid=65532", "-e", `TRIPOT_PUBLIC_URL=https://${HOST}`, "-e", `TRIPOT_TRUSTED_PROXIES=${s.trusted}`];
  s.start({ tripot, caddy, config, run });
}

function stop(k: number): void {
  const [tripot, caddy] = names(k);
  quiet("rm", "-f", caddy);
  quiet("rm", "-f", tripot);
  if (k) quiet("network", "rm", `${tripot}-net`);
}

async function check(s: Setup, k: number): Promise<void> {
  const log = (...a: unknown[]) => console.log(`[${s.tag}]`, ...a);
  const [tripot, caddy] = names(k);
  let browser: Awaited<ReturnType<typeof launchBrowser>> | undefined;
  try {
    const logs = () => docker("logs", tripot);
    const link = await until("lien d'hôte", () => /https:\S+#invite=[\w-]+/.exec(logs())?.[0]);
    log(/Proxys déclarés.*/.exec(logs())?.[0]);
    const ca = await until("autorité locale", () => docker("exec", caddy, "cat", "/data/caddy/pki/authorities/local/root.crt"));
    // Le certificat est vérifié : Node connaît l'autorité, Chromium n'accepte que cette clé-là.
    const pin = await until("certificat", () => new Promise<string>((ok, ko) => {
      const c = connect({ host: "127.0.0.1", port: s.https, servername: HOST, ca }, () => {
        const cert = new X509Certificate(c.getPeerCertificate(true).raw);
        ok(createHash("sha256").update(cert.publicKey.export({ type: "spki", format: "der" })).digest("base64"));
        c.destroy();
      });
      c.on("error", ko);
    }));
    browser = await launchBrowser({ args: [`--host-resolver-rules=MAP ${HOST}:443 127.0.0.1:${s.https}`, `--ignore-certificate-errors-spki-list=${pin}`] });

    // 1. Chromium : compte, cookies, WebSocket.
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const sockets: string[] = [];
    page.on("websocket", (w) => sockets.push(w.url()));
    await page.addInitScript(() => localStorage.setItem("tripot.onboarded", "1"));
    await page.goto(link);
    await page.fill("#pseudo", "Lucio");
    await page.fill("#mot-de-passe", PASSWORD);
    await page.keyboard.press("Enter");
    await page.locator(".den .counter").waitFor();
    const cookies = await context.cookies();
    for (const name of ["__Host-tripot", "__Host-tripot-pc"]) {
      const c = cookies.find((x) => x.name === name);
      must(c && c.secure && c.httpOnly && c.sameSite === "Strict" && c.path === "/" && c.domain === HOST, `cookie ${name} : ${JSON.stringify({ ...c, value: "…" })}`);
    }
    must((await page.evaluate(() => document.cookie)) === "", "la page lit un cookie");
    must(sockets[0] === `wss://${HOST}/ws`, `WebSocket : ${sockets[0]}`);
    const room = await createRoom(page, "monoflop");
    must(room.startsWith(`https://${HOST}/#salon=`), "le lien de salle n'est pas en HTTPS");
    await page.reload();
    await page.locator(".room").waitFor();
    // L'invitation créée depuis l'administration porte l'adresse publique.
    await page.locator(".bar-btn", { hasText: "Administration" }).click();
    await page.fill(".admin form input", "Bob");
    await page.keyboard.press("Enter");
    await page.locator(".modal-card .btn.danger", { hasText: "Créer le lien" }).click();
    const invite = await page.locator(".admin-link input").inputValue();
    must(invite.startsWith(`https://${HOST}/#invite=`), "l'invitation n'a pas l'adresse publique");
    must(errors.length === 0, `erreurs de page : ${errors.join(" | ")}`);
    log("Chromium : compte, cookies __Host- Secure, wss, rechargement, liens en https");

    // Un pote sans compte : le lien, un pseudo, la salle, et sa place après un rechargement.
    const friend = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const guest = await friend.newPage();
    guest.on("pageerror", (e) => errors.push(e.message));
    guest.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await guest.goto(room);
    await guest.fill("#pseudo", "Gus");
    await guest.keyboard.press("Enter");
    await guest.locator(".room").waitFor();
    await guest.reload();
    await guest.locator(".room").waitFor();
    const seat = (await friend.cookies()).find((x) => x.name === "__Host-tripot-invite");
    must(seat && seat.secure && seat.httpOnly && seat.sameSite === "Strict" && seat.path === "/" && seat.domain === HOST, "cookie d'invité mal posé en HTTPS");
    must(!logs().includes(seat!.value) && !logs().includes(room.split("salon=")[1]!), "un jeton est dans le journal du serveur");
    must(errors.length === 0, `erreurs de page : ${errors.join(" | ")}`);
    log("invité sans compte : cookie __Host- Secure, rechargement, aucun jeton au journal");

    // 2. Le même cookie présenté en clair, sans passer par le proxy, ne vaut rien sous un autre nom.
    const value = cookies.find((x) => x.name === "__Host-tripot")!.value;
    const clear = await fetch(`http://127.0.0.1:${s.http}/api/session`, { headers: { Cookie: `tripot-${s.http}=${value}; tripot=${value}` } }).then((r) => r.json());
    must(clear.me === null, "un cookie non Secure est accepté");

    // 3. Adresses : l'acharné en 127.0.0.2, la victime en 127.0.0.3, tous deux par le proxy.
    const post = (from: string, name: string, body: object, headers: Record<string, string> = {}) =>
      new Promise<{ status: number; body: any }>((ok, ko) => {
        const r = request({ host: "127.0.0.1", port: s.https, servername: HOST, ca, localAddress: from, method: "POST", path: `/api/${name}`, headers: { Host: HOST, Origin: `https://${HOST}`, "Content-Type": "application/json", ...headers } }, (res) => {
          let d = "";
          res.on("data", (x) => (d += x)).on("end", () => ok({ status: res.statusCode!, body: JSON.parse(d) }));
        });
        r.on("error", ko).end(JSON.stringify(body));
      });
    must((await post("127.0.0.3", "signup", { token: invite.split("=")[1], name: "Bob", password: PASSWORD, keep: true })).status === 200, "inscription de Bob par le proxy");
    const tries = [];
    for (let n = 0; n < 9; n++) tries.push((await post("127.0.0.2", "login", { name: "Bob", password: `essai ${n}`, keep: false }, { "X-Forwarded-For": `9.9.9.${n}` })).status);
    must(tries.filter((x) => x === 429).length === 4, `l'acharné n'est pas freiné, ou change d'adresse à volonté : ${tries}`);
    const seen = [...new Set([...logs().matchAll(/connexion refusée depuis (\S+)/g)].map((m) => m[1]))];
    log("adresse de l'acharné vue par Tripot :", seen.join(", "));
    must(seen.length === 1 && !seen[0]!.startsWith("9.9.9."), "l'adresse vient du client");
    if (k === 0) {
      // Le proxy voit de vraies adresses distinctes : la victime n'attend pas, même d'un navigateur neuf.
      must(seen[0] === "127.0.0.2", "mauvaise adresse");
      must((await post("127.0.0.3", "login", { name: "Bob", password: PASSWORD, keep: false })).status === 200, "la victime est bloquée");
      log("la victime entre pendant l'acharnement");
    }
    must(!logs().includes("n'est pas un proxy déclaré"), "le proxy n'est pas reconnu");
    must(!logs().includes("ERREUR"), "erreur au journal");
  } catch (e) {
    try {
      console.error(docker("logs", "--tail", "15", tripot).replace(/invite=\S+/g, "invite=…"));
    } catch {
      // Conteneur jamais parti.
    }
    throw e;
  } finally {
    await browser?.close();
  }
}

// Tous les conteneurs d'abord, retirés à la fin : créer ou défaire un réseau Docker pendant que Chromium charge une
// page lui fait couper ses demandes (ERR_NETWORK_CHANGED).
let results: PromiseSettledResult<void>[] = [];
try {
  setups.forEach(start);
  await nap(3000);
  results = await Promise.allSettled(setups.map(check));
} finally {
  setups.forEach((_, k) => stop(k));
  rmSync(dir, { recursive: true, force: true });
}
for (const [k, r] of results.entries()) if (r.status === "rejected") console.error(`[${setups[k]!.tag}] échec :`, r.reason);
quiet("rmi", "tripot:e2e-proxy");
process.exit(results.some((r) => r.status === "rejected") ? 1 : 0);
