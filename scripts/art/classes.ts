#!/usr/bin/env tsx
/*
 * Revue des classes de TheHeist, plusieurs planches en un seul navigateur.
 * Usage : tsx scripts/art/classes.ts <dossier> "nom|1600x700|f=tireur&clips=long_tenu:run" …   (paramètres : apps/client/src/art/classes.ts, ou scene=modeles&f=…)
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../lib/harness.mjs";

const [out = "/tmp/classes", ...shots] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false, watch: null }, logLevel: "error", cacheDir: `/tmp/vite-classes-${process.pid}` });
await vite.listen();
const browser = await launchBrowser();
try {
  const next = async (): Promise<void> => {
    for (let s = shots.shift(); s; s = shots.shift()) {
      const [name, size, query = ""] = s.split("|") as [string, string, string?];
      const [width, height] = size.split("x").map(Number) as [number, number];
      const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
      page.on("pageerror", (e: Error) => console.error(name, e.message));
      page.on("console", (m: { type(): string; text(): string }) => m.type() === "error" ? console.error(name, m.text()) : m.type() === "info" && console.log(name, m.text()));
      await page.goto(`${vite.resolvedUrls!.local[0]!}art.html?${query.includes("scene=") ? "" : "scene=classes&"}${query}`);
      await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready, null, { timeout: 90_000 });
      writeFileSync(`${out}/${name}.png`, await page.screenshot({ type: "png" }));
      await page.close();
    }
  };
  await Promise.all([next(), next(), next()]);
} finally {
  await browser.close();
  await vite.close();
  // Rien ne reste en mémoire vive.
  rmSync(vite.config.cacheDir, { recursive: true, force: true });
}
