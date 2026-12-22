#!/usr/bin/env tsx
/*
 * Un plan filmé à sa vraie cadence, depuis l'atelier (vrai moteur, temps virtuel).
 * Usage : tsx scripts/bernards/film.ts sortie.webm "night=1,moment=caught,players=3" [secondes=5]
 */
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../lib/harness.mjs";
import { recorder } from "../lib/tape.mjs";

const [out = "/tmp/film.webm", spec = "", seconds = "5"] = process.argv.slice(2);
const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false, watch: null }, cacheDir: `/tmp/vite-film-${process.pid}`, logLevel: "error" });
await vite.listen();
const browser = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: 960, height: 600 } })).newPage();
  page.on("pageerror", (e) => console.error(e.message));
  await page.addInitScript(() => localStorage.setItem("tripot.qualite", "moyenne"));
  await page.goto(`${vite.resolvedUrls!.local[0]}art.html?scene=bernards&${new URLSearchParams(spec.split(",").map((x) => x.split("=") as [string, string]))}`);
  // Vite recharge parfois la page une fois, le temps de préparer ses dépendances.
    for (let k = 0; k < 2; k++) {
      await page.waitForFunction(() => (window as any).__still, null, { timeout: 120_000 });
      await page.waitForTimeout(1500);
    }
  const FPS = 20;
  const rec = recorder(page, out, { fps: FPS, bitrate: "4M" });
  for (let k = 0; k < Number(seconds) * FPS; k++) {
    await page.evaluate((ms) => void (window as any).__still.step(ms), 1000 / FPS);
    await rec.frame();
    if (k % 25 === 12) await page.screenshot({ path: out.replace(/\.webm$/, `-${Math.floor(k / 25)}.png`) });
  }
  await rec.end();
  console.log(out);
} finally {
  await browser.close();
  await vite.close();
}
