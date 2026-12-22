#!/usr/bin/env tsx
/* Photographie une scène de l'atelier : tsx scripts/art/sheet.ts "scene=stick-planche&page=objets" sortie.png [largeur] [hauteur] */
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../lib/harness.mjs";

const [query = "", out = "e2e-out/planche.png", w = "1980", h = "1670"] = process.argv.slice(2);
const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
await vite.listen();
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) } });
page.on("pageerror", (e) => console.error(e.message));
page.on("console", (m) => m.type() === "error" && console.error(m.text()));
await page.goto(`${vite.resolvedUrls!.local[0]!}art.html?${query}`);
await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready, null, { timeout: 60_000 });
await page.screenshot({ path: out });
await browser.close();
await vite.close();
process.exit(0);
