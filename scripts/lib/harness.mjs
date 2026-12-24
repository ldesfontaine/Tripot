/*
 * Banc commun des parcours headless et du showcase : serveur de production jetable (port libre,
 * données temporaires), Chromium de Playwright, joueurs qui passent par la vraie interface, porte
 * d'entrée comprise : chacun reçoit une invitation et crée son compte.
 * Prérequis : pnpm build. CHROMIUM_PATH pour forcer un navigateur.
 */
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright-core";

export const OUT = "e2e-out";
/** Mot de passe des comptes d'essai, créés dans un dossier de données jetable. */
export const PASSWORD = "trois petits cagous";

export function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const root = join(homedir(), ".cache", "ms-playwright");
  if (!existsSync(root)) return undefined;
  for (const d of readdirSync(root).sort().reverse()) {
    for (const rel of ["chrome-headless-shell-linux64/chrome-headless-shell", "chrome-linux64/chrome", "chrome-linux/chrome"]) {
      const p = join(root, d, rel);
      if (d.startsWith("chromium") && existsSync(p)) return p;
    }
  }
  return undefined;
}

export const launchBrowser = (launch = {}) => chromium.launch({ executablePath: findChromium(), ...launch });

/** Port libre attribué par le système : aucun risque de collision entre parcours parallèles. */
const freePort = () =>
  new Promise((ok) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });

/**
 * @typedef {object} Bench Ce que reçoit un parcours.
 * @property {(...a: unknown[]) => void} log
 * @property {string} base
 * @property {string} hostLink Lien d'hôte affiché par le serveur (usage unique : le premier join s'en sert).
 * @property {(name: string, o?: { admin?: boolean }) => Promise<string>} invite Nouvelle invitation, par la commande en console.
 * @property {(name: string, link: string, o?: { admin?: boolean, query?: string, via?: string, viewport?: { width: number, height: number }, density?: number, before?: (p: import("playwright-core").Page) => Promise<unknown> }) => Promise<import("playwright-core").Page>} join
 * @property {import("playwright-core").Browser} browser
 * @property {string[]} errors
 * @property {(ms: number) => Promise<void>} restartServer
 * @property {() => number} pid
 */

/**
 * Lance serveur et navigateur, exécute `run`, nettoie toujours. Retourne le code de sortie :
 * 0 si `run` va au bout sans exception ni erreur dans la console des navigateurs. Une exception perdue
 * (minuteur, promesse sans suite) compte comme un échec de `run` ; `failed` reçoit la cause.
 * @param {string} tag
 * @param {(b: Bench) => Promise<void>} run
 * @param {{ root?: string, env?: Record<string, string>, nodeArgs?: string[], launch?: object, failed?: (e: unknown) => void, seed?: (dataDir: string) => unknown, needLink?: boolean }} [options]
 */
export async function withTripot(tag, run, { root = ".", env = {}, nodeArgs = [], launch = {}, failed, seed, needLink = !seed } = {}) {
  const log = (...a) => console.log(`[${tag}]`, ...a);
  mkdirSync(OUT, { recursive: true });
  const dataDir = mkdtempSync(join(tmpdir(), "tripot-e2e-"));
  seed?.(dataDir);
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  let server;
  const boot = () => {
    server = spawn(process.execPath, [...nodeArgs, "apps/server/dist/index.js"], {
      cwd: resolve(root),
      env: { ...process.env, TRIPOT_PORT: String(port), TRIPOT_DATA_DIR: dataDir, TRIPOT_PUBLIC_URL: base, ...env },
      stdio: ["ignore", "pipe", "inherit"],
    });
  };
  /** Arrête le serveur (il sauvegarde en sortant) et attend sa fin. */
  const halt = () =>
    new Promise((r) => {
      if (server.exitCode !== null) return r();
      server.once("exit", r);
      server.kill();
    });
  boot();
  // Interrompu (Ctrl+C, délai dépassé) : ne laisse pas de serveur orphelin derrière soi.
  const abort = () => {
    server.kill();
    process.exit(143);
  };
  for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, abort);
  let crash;
  const crashed = new Promise((_, ko) => (crash = ko));
  crashed.catch(() => {});
  for (const ev of ["uncaughtException", "unhandledRejection"]) process.on(ev, crash);
  const errors = [];
  let browser;
  let code = 1;
  try {
    const hostLink = await new Promise((ok, ko) => {
      let buf = "";
      // Au démarrage, il prépare les lieux : cinq à huit secondes de calcul, bien plus sur une machine partagée.
      const t = setTimeout(() => ko(new Error("le serveur n'a pas donné de lien d'hôte")), 60_000);
      server.stdout.on("data", (d) => {
        buf += d;
        const m = /(http:\/\/\S+#invite=[\w-]+)/.exec(buf);
        // Avec une mise en scène, l'invitation est déjà connue : pas de lien dans la console.
        if ((m || !needLink) && buf.includes("écoute")) {
          clearTimeout(t);
          ok(m?.[1]);
        }
      });
    });
    browser = await launchBrowser(launch);

    const invite = async (name, { admin = false } = {}) => {
      const args = ["apps/server/dist/invite-cli.js", "create", name, ...(admin ? ["--admin"] : [])];
      const { stdout } = await promisify(execFile)(process.execPath, args, { cwd: resolve(root), env: { ...process.env, TRIPOT_DATA_DIR: dataDir, TRIPOT_PUBLIC_URL: base } });
      return /(http:\/\/\S+#invite=[\w-]+)/.exec(stdout)[1];
    };
    let hostCame = false;

    /**
     * Ouvre un navigateur neuf et y crée un compte. `link` : lien d'hôte (le premier s'en sert, les suivants
     * reçoivent une invitation avec administration) ou lien d'une salle (on y entre dès le compte créé).
     * `via` : adresse d'un relais par où passer, pour un joueur loin.
     * `admin` : une invitation avec administration, quand un robot s'est déjà servi du lien d'hôte.
     */
    const join_ = async (name, link, { query = "", via = base, viewport = { width: 1280, height: 800 }, density = 1, before, admin = false } = {}) => {
      const own = link === hostLink && !hostCame && !admin;
      if (own) hostCame = true;
      const door = own ? hostLink : await invite(name, { admin: link === hostLink });
      const table = /#(salon=[\w-]+)/.exec(link)?.[1];
      const page = await (await browser.newContext({ viewport, deviceScaleFactor: density })).newPage();
      page.on("pageerror", (e) => errors.push(`[${name}] ${e.message}`));
      // Une interface réseau qui apparaît sur la machine (Docker) coupe les chargements en cours : la page doit s'en remettre seule.
      page.on("console", (m) => m.type() === "error" && !m.text().includes("ERR_NETWORK_CHANGED") && errors.push(`[${name}] ${m.text()}`));
      // tsx nomme les fonctions qu'on envoie dans la page avec cette aide : elle doit y exister.
      await page.addInitScript("globalThis.__name ??= (f) => f");
      // Sans carte graphique ici : l'avis du jeu est tenu pour lu, les images restent celles du jeu.
      // Une page vide (about:blank, entre deux visites) n'a pas de mémoire, et y toucher est une erreur.
      await page.addInitScript(() => void (location.protocol.startsWith("http") && localStorage.setItem("tripot.avis.carte", "1")));
      await before?.(page);
      await page.goto(door.replace(`${base}/`, `${via}/${query ? `?${query}` : ""}`) + (table ? `&${table}` : ""));
      await page.fill("#pseudo", name);
      await page.fill("#mot-de-passe", PASSWORD);
      await page.keyboard.press("Enter");
      // Le mot de bienvenue ne s'ouvre qu'à l'accueil, jamais par-dessus une salle.
      // Un compte ordinaire n'a pas d'accueil : il attend le lien d'une salle.
      if (!table && link !== hostLink) await page.locator(".note", { hasText: "Demande un lien à un admin" }).waitFor();
      else if (!table) await page.locator("button:has-text(\"C'est parti\")").dispatchEvent("click");
      return page;
    };

    /** Coupure franche : le serveur s'arrête, reste absent `ms`, puis repart sur les mêmes données. */
    const restartServer = async (ms) => {
      const known = errors.length;
      await halt();
      await new Promise((r) => setTimeout(r, ms));
      boot();
      // Machine chargée : le serveur peut mettre plusieurs secondes à écouter de nouveau.
      for (let i = 0; i < 80 && !(await fetch(base).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 250));
      // Pendant la coupure, le navigateur signale ses tentatives de connexion : c'est attendu.
      await new Promise((r) => setTimeout(r, 3000));
      errors.splice(known, errors.length, ...errors.slice(known).filter((e) => !/WebSocket connection|ERR_CONNECTION_REFUSED/.test(e)));
    };
    await Promise.race([run({ log, base, hostLink, invite, join: join_, browser, errors, restartServer, pid: () => server.pid }), crashed]);
    if (errors.length) failed?.(new Error(`erreur dans la page : ${errors[0]}`));
    code = errors.length ? 1 : 0;
  } catch (e) {
    log("échec :", e);
    failed?.(e);
  } finally {
    if (errors.length) log("erreurs navigateur :\n" + errors.join("\n"));
    await browser?.close();
    await halt();
    for (const ev of ["uncaughtException", "unhandledRejection"]) process.removeListener(ev, crash);
    for (const sig of ["SIGINT", "SIGTERM"]) process.removeListener(sig, abort);
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 3 });
  }
  return code;
}

/** Clic direct : en rendu logiciel, les contrôles d'actionnabilité de Playwright attendent trop. */
export const click = (page, sel, opts) => page.locator(sel, opts).first().dispatchEvent("click");

/** En partie, tout est dans le menu : on l'ouvre, et on choisit. Une page (Salle, Réglages) reste ouverte ; le reste referme le menu. */
export async function menu(page, label) {
  if (!(await page.locator(".menu-list").isVisible())) await click(page, ".corner-logo");
  const item = page.locator(".menu-item", { hasText: label }).first();
  await item.waitFor();
  await item.dispatchEvent("click");
  await page.locator(".menu-list").waitFor({ state: "hidden" });
}
/** Referme le menu, où qu'on y soit : une pression, puis on attend son effet. Sur une machine chargée, une pression de trop le rouvrirait. */
export async function closeMenu(page) {
  const where = () => page.evaluate(() => document.querySelector(".menu-pane")?.dataset.page ?? "");
  for (let was = await where(); was; was = await where()) {
    await page.keyboard.press("Escape");
    await page.waitForFunction((w) => (document.querySelector(".menu-pane")?.dataset.page ?? "") !== w, was, { timeout: 15_000 });
  }
}

/** En partie, la coupure se dit à côté du logo. */
export const reconnecting = (page) => page.locator(".corner-alert", { hasText: "Reconnexion en cours" });

/** L'hôte crée une salle pour ce jeu (identifiant) et retourne le lien d'invitation. */
export async function createRoom(host, game, roomName) {
  await click(host, `.poster.${game}`);
  if (roomName) await host.fill('input[placeholder^="Nom de la salle"]', roomName);
  await click(host, "button:has-text('Ouvrir une salle')");
  await host.locator(".salon-link").first().waitFor();
  return host.inputValue(".salon-link");
}

/** Descend (ou monte) un réglage numérique jusqu'à sa borne. */
export async function setToLimit(host, label, dir = "moins") {
  const btn = host.locator(".field", { hasText: label }).locator(`button[aria-label=${dir}]`);
  for (let i = 0; i < 60 && (await btn.isEnabled()); i++) {
    await btn.dispatchEvent("click");
    await host.waitForTimeout(30);
  }
}

export async function ready(guest) {
  await guest.locator(".room").first().waitFor();
  await click(guest, "text=Je suis prêt");
}

export async function start(host) {
  await host.locator("button:has-text('Lancer la partie'):not([disabled])").first().waitFor();
  await click(host, "button:has-text('Lancer la partie')");
}
