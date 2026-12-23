#!/usr/bin/env tsx
/* Étude 3D : planches du mouvement, avant (en haut) et après (en bas). tsx scripts/etude/gestes.ts <dossier> */
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../lib/harness.mjs";

const out = process.argv[2] ?? "e2e-out/etude";
mkdirSync(out, { recursive: true });
const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false, watch: null, fs: { allow: ["../.."] } }, cacheDir: resolve("e2e-out/vite-gestes"), logLevel: "error" });
await vite.listen();
const browser = await launchBrowser();
try {
  for (const g of ["virage", "tir"]) {
    const page = await (await browser.newContext({ viewport: { width: 1920, height: 620 } })).newPage();
    page.on("pageerror", (e) => console.error(e.message));
    await page.goto(`${vite.resolvedUrls!.local[0]!}etude.html?geste=${g}`);
    await page.waitForFunction(() => (window as any).__geste, null, { timeout: 60_000 });
    await page.screenshot({ path: `${out}/geste-${g}.jpg`, type: "jpeg", quality: 84 });
    console.log(`${out}/geste-${g}.jpg`);
    await page.context().close();
  }
} finally {
  await browser.close();
  await vite.close();
}
