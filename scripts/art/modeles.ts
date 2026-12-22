#!/usr/bin/env tsx
/*
 * Regarde les modèles de l'atelier dans le vrai moteur de rendu, et écrit une planche PNG.
 * Usage : pnpm modeles:voir <sortie.png> <modèle,modèle…> [--cran=bas] [--clips=walk,run] [--pose=run --t=0.2]
 *         [--pieces=acc_casque] [--cols=2] [--w=1600] [--h=300 par ligne]
 */
import { rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../lib/harness.mjs";

const [out, files, ...rest] = process.argv.slice(2);
if (!out || !files) throw new Error("Usage : pnpm modeles:voir sortie.png theheist/voleur[,…]");
const opt = Object.fromEntries(rest.map((a) => a.replace(/^--/, "").split("=") as [string, string]));
const paths = files.split(",").map((f) => (f.includes("/") ? f : `theheist/${f}`));
const lines = opt.clips ? opt.clips.split(",").length : Math.ceil((paths.length * (opt.noeuds?.split(",").length ?? 1)) / Number(opt.cols ?? 1));
const viewport = { width: Number(opt.w ?? 1600), height: Number(opt.h ?? 300) * lines };

const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1" }, logLevel: "error", cacheDir: `/tmp/vite-modeles-${process.pid}` });
await vite.listen();
const browser = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.on("pageerror", (e) => console.error(e.message));
  page.on("console", (m) => m.type() === "error" && console.error(m.text()));
  await page.goto(`${vite.resolvedUrls!.local[0]!}art.html?${new URLSearchParams({ ...opt, scene: "modeles", f: paths.join(",") })}`);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready, null, { timeout: 90_000 });
  writeFileSync(out, await page.screenshot({ type: "png" }));
  console.log(out);
} finally {
  await browser.close();
  await vite.close();
  // Rien ne reste en mémoire vive.
  rmSync(vite.config.cacheDir, { recursive: true, force: true });
}
