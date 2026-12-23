#!/usr/bin/env tsx
/*
 * Les personnages réalistes sous la lumière du jeu, à côté des actuels, sans partie.
 *   tsx scripts/theheist/persos.ts [--out=/tmp/persos] [--lieu=metro] [--cran=haut] [--w=1280 --h=720]
 */
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Body, Shot } from "../../apps/client/src/art/lumiere.ts";
import { launchBrowser } from "../lib/harness.mjs";

/* eslint-disable @typescript-eslint/no-explicit-any */
const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const out = arg("out", "/tmp/persos");
mkdirSync(out, { recursive: true });
const rad = Math.PI / 180;
const real = arg("cran", "haut") as NonNullable<Body["real"]>;
const [X, Y, Z] = arg("lieu", "metro") === "metro" ? [17, 12.4, 1.1] : [23, 14, 0];
const duo = (dir: number, gap = 0.62): Body[] => [{ x: X, y: Y + gap, z: Z, dir: dir * rad, toy: true }, { x: X, y: Y - gap, z: Z, dir: dir * rad, real }];
const cam = (dist: number, up: number, to: number, side = 0): Pick<Shot, "from" | "to"> => ({ from: [X - dist, Y + side, Z + up], to: [X, Y, Z + to] });
const torch = { slot: 0, x: X - 4.2, y: Y + 0.8, z: Z + 1.35, yaw: -10 * rad, pitch: -0.05, range: 14, cos: Math.cos(15 * rad), power: 1.2 };
const SHOTS: Record<string, Shot> = {
  pres: { ...cam(1.9, 1.45, 1.22), fov: 44, lamps: "toutes", bodies: duo(196, 0.40) },
  jeu: { ...cam(5.4, 2.1, 1.0), fov: 60, lamps: "toutes", bodies: duo(200) },
  dos: { ...cam(3.0, 1.95, 1.15, 0.4), fov: 60, lamps: "toutes", bodies: duo(5, 0.7) },
  torche: { ...cam(4.0, 1.7, 1.0), fov: 48, lamps: "aucune", torches: [torch], bodies: duo(190) },
  contre: { from: [X + 3.6, Y, Z + 1.5], to: [X, Y, Z + 1.0], fov: 50, lamps: "aucune", torches: [{ ...torch, power: 1.6 }], bodies: duo(-10) },
};
const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false, watch: null, fs: { allow: ["../.."] } }, optimizeDeps: { entries: ["src/art/lumiere.ts"] }, cacheDir: `/tmp/vite-persos-${process.pid}`, logLevel: "error" });
await vite.listen();
const browser = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: Number(arg("w", "1280")), height: Number(arg("h", "720")) } })).newPage();
  page.on("pageerror", (e) => console.error("page :", e.message));
  page.on("console", (m) => m.type() === "error" && console.error("page :", m.text().slice(0, 1500)));
  await page.goto(`${vite.resolvedUrls!.local[0]!}lumiere.html`);
  await page.waitForFunction(() => (window as any).__ready, null, { timeout: 90_000 });
  await page.evaluate(([i, q]) => (window as any).__lumiere.open(i, true, q), [arg("lieu", "metro"), real === "bas" ? "basse" : "haute"] as const);
  for (const [name, shot] of Object.entries(SHOTS)) {
    const r = await page.evaluate((s) => ((window as any).__lumiere.shoot(s), (window as any).__lumiere.shoot(s)), shot);
    await page.locator("canvas").first().screenshot({ path: `${out}/${name}.png` });
    console.log(name, `${r.calls} appels, ${r.triangles} triangles`);
  }
} finally {
  await browser.close();
  await vite.close();
  rmSync(vite.config.cacheDir, { recursive: true, force: true });
}
