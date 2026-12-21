#!/usr/bin/env node
/*
 * Parcours headless : 3 joueurs (hôte + 2 invités par lien de salon) jouent une partie de
 * MonoFlop via l'interface jusqu'à au moins une faillite (et si possible la fin de partie).
 * Prérequis : `pnpm build`. Navigateur : Chromium de Playwright (CHROMIUM_PATH pour forcer).
 * Usage : pnpm e2e   (captures dans e2e-out/)
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const OUT = "e2e-out";
const PORT = 18000 + Math.floor(Math.random() * 1000);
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

const log = (...a) => console.log("[e2e]", ...a);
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
  // 2. L'hôte crée un salon MonoFlop et règle une partie courte (peu d'argent, pas de prime).
  const host = await newPlayer("Ana", inviteLink);
  await host.locator("text=C'est parti").dispatchEvent("click").catch(() => {});
  await host.locator("text=Créer la salle").dispatchEvent("click");
  await host.waitForSelector(".salon-link");
  const field = (label) => host.locator(".field", { hasText: label });
  const toMin = async (label) => {
    const minus = field(label).locator("button[aria-label=moins]");
    for (let i = 0; i < 30 && (await minus.isEnabled()); i++) {
      await minus.click();
      await host.waitForTimeout(40);
    }
  };
  await toMin("Argent de départ");
  await toMin("Prime au passage");
  await field("Enchères").locator(".switch").click();
  await host.waitForFunction(() => !document.querySelector(".field .switch[aria-checked=true]") || true);
  await host.waitForTimeout(500);
  const salon = await host.inputValue(".salon-link");
  log("lien du salon :", salon.replace(/salon=.*/, "salon=…"));

  // 3. Deux invités arrivent par le lien du salon et se déclarent prêts.
  const guests = [];
  for (const n of ["Bob", "Cy"]) {
    const g = await newPlayer(n, salon);
    await g.locator("text=C'est parti").dispatchEvent("click").catch(() => {});
    await g.waitForSelector(".room");
    await g.locator("text=Je suis prêt").dispatchEvent("click");
    guests.push(g);
  }
  await host.waitForSelector("button:has-text('Lancer la partie'):not([disabled])");
  await host.screenshot({ path: `${OUT}/1-salon.png` });
  await host.locator("button:has-text('Lancer la partie')").dispatchEvent("click");
  const pages = [host, ...guests];
  for (const p of pages) await p.waitForSelector(".cad-actions");
  await host.waitForTimeout(1500);
  await host.screenshot({ path: `${OUT}/2-debut.png` });

  // 4. Chaque joueur fait l'action principale proposée, jusqu'à la fin.
  const PRIORITY = [/^Acheter le terrain/, /^Payer \d/, /^Lancer|^Relancer|^Tenter/, /^Finir le tour/, /^Ne pas acheter/];
  let actions = 0;
  let shotMid = false;
  let bankrupt = false;
  while (actions < MAX_ACTIONS) {
    if (await host.locator(".cad-end:not([hidden])").count()) break;
    let acted = false;
    for (const p of pages) {
      const btns = p.locator(".cad-actions button:not([disabled])");
      const n = await btns.count();
      if (!n) continue;
      const labels = await btns.allTextContents();
      let idx = -1;
      for (const re of PRIORITY) {
        idx = labels.findIndex((l) => re.test(l));
        if (idx >= 0) break;
      }
      if (idx < 0) {
        // Dette impayable : on confirme la faillite (deux clics).
        const b = labels.findIndex((l) => /faillite/i.test(l));
        if (b < 0) continue;
        idx = b;
      }
      // dispatchEvent plutôt que click() : en rendu WebGL logiciel (headless), les contrôles
      // d'actionnabilité de Playwright attendent des frames qui arrivent trop lentement.
      await btns.nth(idx).dispatchEvent("click", undefined, { timeout: 2000 }).catch((e) => process.env.E2E_DEBUG && log("clic raté", labels[idx], String(e).split("\n").slice(0, 12).join(" | ")));
      actions++;
      acted = true;
      break;
    }
    if (!acted) await host.waitForTimeout(60);
    if (acted && actions % 25 === 0) log(`${actions} actions`);
    if (process.env.E2E_DEBUG && (actions % 10 === 0 || !acted)) {
      const st = [];
      for (const p of pages) st.push(JSON.stringify(await p.locator(".cad-actions").innerText().catch(() => "?")));
      log(actions, acted, st.join(" | "));
    }
    if (!shotMid && actions === 120) {
      shotMid = true;
      await host.screenshot({ path: `${OUT}/3-milieu.png` });
    }
    if (!bankrupt && (await host.locator(".cad-log li", { hasText: "fait faillite" }).count())) {
      bankrupt = true;
      log(`première faillite après ${actions} actions`);
      await host.waitForTimeout(800);
      await host.screenshot({ path: `${OUT}/4-faillite.png` });
    }
  }
  const ended = (await host.locator(".cad-end:not([hidden])").count()) > 0;
  await host.waitForTimeout(500);
  await host.screenshot({ path: `${OUT}/5-fin.png` });
  const winner = ended ? await host.locator(".cad-end h1").textContent() : null;
  log(`actions : ${actions} · faillite : ${bankrupt} · fin : ${ended}${winner ? ` · ${winner}` : ""}`);
  if (errors.length) log("erreurs navigateur :\n" + errors.join("\n"));
  exitCode = bankrupt && errors.length === 0 ? 0 : 1;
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
