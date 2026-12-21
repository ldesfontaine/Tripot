#!/usr/bin/env node
/*
 * Parcours headless Jour de paie : 3 joueurs (hôte + 2 invités par lien de salon) jouent une
 * partie d'un mois via l'interface (dé, choix, votes, pierre-feuille-ciseaux) jusqu'à la fin.
 * Prérequis : `pnpm build`. Navigateur : Chromium de Playwright (CHROMIUM_PATH pour forcer).
 * Usage : pnpm e2e:jdp   (captures dans e2e-out/)
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const OUT = "e2e-out";
const PORT = 20000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const MAX_ACTIONS = 3000;

function findChromium() {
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

const log = (...a) => console.log("[e2e:jdp]", ...a);
mkdirSync(OUT, { recursive: true });
const dataDir = mkdtempSync(join(tmpdir(), "tripot-e2e-"));

// 1. Serveur de prod sur un port libre, données jetables.
const server = spawn(process.execPath, ["apps/server/dist/index.js"], {
  env: { ...process.env, TRIPOT_PORT: String(PORT), TRIPOT_DATA_DIR: dataDir, TRIPOT_PUBLIC_URL: BASE },
  stdio: ["ignore", "pipe", "inherit"],
});
const inviteLink = await new Promise((resolve, reject) => {
  let buf = "";
  const t = setTimeout(() => reject(new Error("pas de lien d'invitation")), 10_000);
  server.stdout.on("data", (d) => {
    buf += d;
    const m = /(http:\/\/\S+#invite=[\w-]+)/.exec(buf);
    if (m && buf.includes("écoute")) {
      clearTimeout(t);
      resolve(m[1]);
    }
  });
});

const browser = await chromium.launch({ executablePath: findChromium() });
const errors = [];
let exitCode = 1;

async function newPlayer(name, url) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`[${name}] ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`[${name}] ${m.text()}`));
  await page.goto(url.replace(BASE + "/", BASE + "/?fast"));
  await page.fill("input", name);
  await page.keyboard.press("Enter");
  return page;
}

try {
  // 2. L'hôte crée un salon Jour de paie sur un seul mois.
  const host = await newPlayer("Ana", inviteLink);
  await host.locator("text=C'est parti").dispatchEvent("click").catch(() => {});
  await host.locator(".pick", { hasText: "Jour de paie" }).dispatchEvent("click");
  await host.locator("text=Créer la salle").dispatchEvent("click");
  await host.waitForSelector(".salon-link");
  const minus = host.locator(".field", { hasText: "Nombre de mois" }).locator("button[aria-label=moins]");
  for (let i = 0; i < 12 && (await minus.isEnabled()); i++) {
    await minus.click();
    await host.waitForTimeout(40);
  }
  const salon = await host.inputValue(".salon-link");
  const guests = [];
  for (const n of ["Bob", "Cy"]) {
    const g = await newPlayer(n, salon);
    await g.locator("text=C'est parti").dispatchEvent("click").catch(() => {});
    await g.waitForSelector(".room");
    await g.locator("text=Je suis prêt").dispatchEvent("click");
    guests.push(g);
  }
  await host.waitForSelector("button:has-text('Lancer la partie'):not([disabled])");
  await host.screenshot({ path: `${OUT}/jdp-1-salon.png` });
  await host.locator("button:has-text('Lancer la partie')").dispatchEvent("click");
  const pages = [host, ...guests];
  for (const p of pages) await p.waitForSelector(".cad-actions");
  await host.waitForTimeout(1500);
  await host.screenshot({ path: `${OUT}/jdp-2-debut.png` });

  // 3. Chaque joueur fait ce que l'interface propose (jamais la banque volontaire).
  const kinds = new Set();
  let actions = 0;
  while (actions < MAX_ACTIONS) {
    if (await host.locator(".cad-end:not([hidden])").count()) break;
    let acted = false;
    for (const p of pages) {
      const btns = p.locator(".cad-actions button:not([disabled])");
      const labels = await btns.allTextContents();
      let idx = labels.findIndex((l) => !/^Emprunter|^Rembourser/.test(l));
      // Pierre-feuille-ciseaux : un choix au hasard, comme un humain.
      if (/^(Pierre|Feuille|Ciseaux)$/.test(labels[idx] ?? "")) idx += Math.floor(Math.random() * 3);
      if (idx < 0) continue;
      const l = labels[idx];
      kinds.add(/^Voter/.test(l) ? "vote" : /^(Pierre|Feuille|Ciseaux)$/.test(l) ? "pfc" : /^Lancer/.test(l) ? "dé" : /^Finir/.test(l) ? "fin" : "choix");
      if (process.env.E2E_DEBUG) log(`clic ${pages.indexOf(p)} : ${l}`);
      await btns.nth(idx).dispatchEvent("click", undefined, { timeout: 2000 }).catch(() => {});
      actions++;
      acted = true;
      break;
    }
    if (!acted) await host.waitForTimeout(60);
    if (acted && actions % 25 === 0) log(`${actions} actions`);
    if (actions === 40) await host.screenshot({ path: `${OUT}/jdp-3-milieu.png` });
  }
  log(`types d'actions jouées : ${[...kinds].join(", ")}`);
  const ended = (await host.locator(".cad-end:not([hidden])").count()) > 0;
  await host.waitForTimeout(500);
  await host.screenshot({ path: `${OUT}/jdp-4-fin.png` });
  const winner = ended ? await host.locator(".cad-end h1").textContent() : null;
  log(`actions : ${actions} · fin : ${ended}${winner ? ` · ${winner}` : ""}`);
  if (errors.length) log("erreurs navigateur :\n" + errors.join("\n"));
  exitCode = ended && errors.length === 0 ? 0 : 1;
} catch (e) {
  log("échec :", e);
} finally {
  await browser.close();
  // Le serveur sauvegarde à l'arrêt : on attend sa sortie avant de nettoyer.
  await new Promise((r) => {
    server.once("exit", r);
    server.kill();
  });
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 3 });
}
process.exit(exitCode);
