#!/usr/bin/env node
/*
 * Parcours headless TheStick : 2 joueurs, latence simulée côté serveur (~150 ms de RTT + gigue).
 * Vérifie que son propre bonhomme réagit tout de suite (prédiction) alors que l'adversaire
 * ne le voit bouger qu'après la latence, que les coups portent, et que la manche se termine.
 * Prérequis : pnpm build. Usage : pnpm e2e:thestick (captures dans e2e-out/).
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const OUT = "e2e-out";
const PORT = 19000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const log = (...a) => console.log("[e2e:thestick]", ...a);

function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const root = join(homedir(), ".cache", "ms-playwright");
  if (!existsSync(root)) return undefined;
  for (const d of readdirSync(root).sort().reverse())
    for (const rel of ["chrome-headless-shell-linux64/chrome-headless-shell", "chrome-linux64/chrome"]) {
      const p = join(root, d, rel);
      if (d.startsWith("chromium") && existsSync(p)) return p;
    }
  return undefined;
}

mkdirSync(OUT, { recursive: true });
const dataDir = mkdtempSync(join(tmpdir(), "tripot-e2e-stick-"));
const server = spawn(process.execPath, ["apps/server/dist/index.js"], {
  env: { ...process.env, TRIPOT_PORT: String(PORT), TRIPOT_DATA_DIR: dataDir, TRIPOT_PUBLIC_URL: BASE, TRIPOT_LAG_MS: "75", TRIPOT_JITTER_MS: "15" },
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
const fail = (msg) => {
  throw new Error(msg);
};

async function player(name, url) {
  const page = await (await browser.newContext({ viewport: { width: 1024, height: 640 } })).newPage();
  page.on("pageerror", (e) => errors.push(`[${name}] ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`[${name}] ${m.text()}`));
  await page.goto(url.replace(BASE + "/", BASE + "/?debug"));
  await page.fill("input", name);
  await page.keyboard.press("Enter");
  await page.locator("text=C'est parti").dispatchEvent("click").catch(() => {});
  return page;
}
const st = (p, fn, arg) => p.evaluate(fn, arg);

try {
  const a = await player("Ana", inviteLink);
  await a.locator(".pick", { hasText: "TheStick" }).dispatchEvent("click");
  await a.locator("text=Créer la salle").dispatchEvent("click");
  await a.waitForSelector(".salon-link");
  const minus = a.locator(".field", { hasText: "Durée de manche" }).locator("button[aria-label=moins]");
  for (let i = 0; i < 20 && (await minus.isEnabled()); i++) {
    await minus.click();
    await a.waitForTimeout(40);
  }
  const salon = await a.inputValue(".salon-link");
  const b = await player("Bob", salon);
  await b.waitForSelector(".room");
  await b.locator("text=Je suis prêt").dispatchEvent("click");
  await a.waitForSelector("button:has-text('Lancer la partie'):not([disabled])");
  await a.screenshot({ path: `${OUT}/stick-1-salon.png` });
  await a.locator("button:has-text('Lancer la partie')").dispatchEvent("click");
  for (const p of [a, b]) await p.waitForFunction(() => window.__thestick?.local?.(), null, { timeout: 20_000 });
  await a.waitForTimeout(2500); // atterrissage
  if (process.env.E2E_DEBUG) {
    await a.screenshot({ path: `${OUT}/stick-debug.png` });
    for (const p of [a, b]) log("debug", JSON.stringify(await st(p, () => ({ f: window.__thestick.fighters(), l: window.__thestick.local(), pend: window.__thestick.pending() }))));
    const fps = await st(a, () => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else r(n); }; requestAnimationFrame(f); }));
    log("fps", fps);
  }

  // 1. Réactivité : mon bonhomme bouge tout de suite ; l'adversaire le voit après la latence.
  const slot = await st(a, () => window.__thestick.fighters().find((f) => Math.abs(f.x - window.__thestick.local().x) < 1)?.slot ?? 0);
  const x0 = (await st(a, () => window.__thestick.local())).x;
  const seen0 = await st(b, (s) => window.__thestick.fighters().find((f) => f.slot === s)?.x, slot);
  await a.bringToFront();
  const t0 = Date.now();
  await a.keyboard.down("KeyD");
  let tLocal = -1;
  let tRemote = -1;
  const trace = [];
  while (Date.now() - t0 < 6000 && (tLocal < 0 || tRemote < 0)) {
    if (process.env.E2E_DEBUG) trace.push(`${Date.now() - t0}:${Math.round(await st(b, (s) => window.__thestick.fighters().find((f) => f.slot === s)?.x, slot))}`);
    if (tLocal < 0 && (await st(a, () => window.__thestick.local().x)) > x0 + 0.5) tLocal = Date.now() - t0;
    if (tRemote < 0 && (await st(b, (s) => window.__thestick.fighters().find((f) => f.slot === s)?.x, slot)) > seen0 + 0.5) tRemote = Date.now() - t0;
    await a.waitForTimeout(5);
  }
  await a.keyboard.up("KeyD");
  log(`réaction locale ${tLocal} ms · vue par l'adversaire ${tRemote} ms`);
  if (process.env.E2E_DEBUG) log("trace", trace.join(" "), "seen0", seen0, "slot", slot);
  if (tLocal < 0 || tRemote < 0) fail("mouvement non observé");
  if (tLocal > tRemote) fail("la prédiction locale devrait précéder la vue distante");
  await a.screenshot({ path: `${OUT}/stick-2-jeu.png` });

  // 2. Combat : un pilote automatique dans la page d'Ana appuie sur les touches comme un joueur
  //    (vrais événements clavier : tout passe par la prédiction et le réseau).
  await a.evaluate((mySlot) => {
    const held = new Set();
    const key = (code, down) => {
      if (down === held.has(code)) return;
      if (down) held.add(code);
      else held.delete(code);
      window.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code }));
    };
    let t = 0;
    window.__pilot = setInterval(() => {
      t++;
      const fs = window.__thestick.fighters();
      const me = fs.find((f) => f.slot === mySlot);
      const foe = fs.find((f) => f.slot !== mySlot && f.lives > 0);
      if (!me || !foe) return;
      const dx = foe.x - me.x;
      // Avancer vers Bob ; au contact, un petit appui pour se tourner vers lui avant de frapper.
      key("KeyD", dx > 30 || (dx > 0 && t % 6 === 4));
      key("KeyA", dx < -30 || (dx < 0 && t % 6 === 4));
      key("Space", t % 20 < 2 && Math.abs(dx) > 60);
      key("KeyJ", Math.abs(dx) < 70 && t % 6 < 2);
    }, 20);
  }, slot);
  let hit = false;
  for (let k = 0; k < 60 && !hit; k++) {
    await a.waitForTimeout(500);
    hit = (await st(b, () => window.__thestick.local().dmg)) > 0;
    if (process.env.E2E_DEBUG && k % 4 === 0)
      log("combat", JSON.stringify({ A: await st(a, () => ({ l: window.__thestick.local(), f: window.__thestick.fighters(), p: window.__thestick.pending() })), B: await st(b, () => ({ l: window.__thestick.local(), f: window.__thestick.fighters() })) }));
  }
  log(`coup porté : ${hit}`);
  await a.screenshot({ path: `${OUT}/stick-3-combat.png` });
  if (!hit) fail("aucun coup n'a porté");

  await a.evaluate(() => clearInterval(window.__pilot));
  // 3. Fin de manche (60 s) : écran de fin chez les deux joueurs.
  await a.waitForSelector(".cad-end:not([hidden])", { timeout: 90_000 });
  await b.waitForSelector(".cad-end:not([hidden])", { timeout: 5_000 });
  await a.waitForTimeout(500);
  await a.screenshot({ path: `${OUT}/stick-4-fin.png` });
  const corr = await st(a, () => window.__thestick.corrections());
  log(`fin de manche : ${await a.locator(".cad-end h1").textContent()} · correction médiane ${corr.sort((x, y) => x - y)[Math.floor(corr.length / 2)]?.toFixed(1) ?? "?"} px`);
  if (errors.length) log("erreurs navigateur :\n" + errors.join("\n"));
  exitCode = errors.length === 0 ? 0 : 1;
} catch (e) {
  log("échec :", e.message ?? e);
  if (errors.length) log("erreurs navigateur :\n" + errors.join("\n"));
} finally {
  await browser.close();
  await new Promise((r) => {
    server.once("exit", r);
    server.kill();
  });
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 3 });
}
process.exit(exitCode);
