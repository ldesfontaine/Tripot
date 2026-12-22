#!/usr/bin/env tsx
/*
 * Rend les images du lobby (salle et affiches) avec les scènes des jeux, puis les écrit en WebP dans
 * apps/client/public/art. À relancer quand un décor change : pnpm art [scene…]
 */
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { JourDePaie, MonoFlop } from "../../packages/shared/src/index.ts";
import { launchBrowser } from "../lib/harness.mjs";
import { jourDePaieStep, monoflopStep } from "../lib/robots.ts";
import { playScene } from "../lib/stage.ts";
import { freeze, installBlinds, installClock, step } from "../lib/tape.mjs";

const SIZES = { den: [2400, 1350], monoflop: [900, 1200], "jour-de-paie": [900, 1200], thestick: [900, 1200], bernards: [900, 1200] } as const;
type SceneName = keyof typeof SIZES;
const wanted = (process.argv.slice(2) as SceneName[]).length ? (process.argv.slice(2) as SceneName[]) : (Object.keys(SIZES) as SceneName[]);

const names = ["Ana", "Bob", "Cleo", "Dan"];
// Une mise en scène ne se joue que pour l'affiche qui la demande.
const views = {
  monoflop: wanted.includes("monoflop") && MonoFlop.toView(playScene<MonoFlop.MState>({ game: "monoflop", names, seed: 7, step: monoflopStep, until: (s) => s.round >= 17 }).state),
  jdp: wanted.includes("jour-de-paie") && JourDePaie.toView(playScene<JourDePaie.JState>({ game: "jour-de-paie", names, seed: 7, step: jourDePaieStep, until: (s) => s.month >= 2 && s.players.every((p) => p.pos > 7 && p.pos < 27) }).state),
};

// Vite appartient au client : on le prend chez lui.
const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
await vite.listen();
const base = vite.resolvedUrls!.local[0]!;
const browser = await launchBrowser();
try {
  await Promise.all(
    wanted.map(async (scene) => {
      const [width, height] = SIZES[scene];
      const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
      page.on("pageerror", (e) => console.error(scene, e.message));
      await installBlinds(page);
      await installClock(page);
      await page.addInitScript((v) => {
        (window as unknown as { __views: unknown }).__views = v;
        localStorage.setItem("tripot.qualite", "haute");
      }, views);
      await page.goto(`${base}art.html?scene=${scene}`);
      await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready, null, { timeout: 60_000 });
      // Horloge figée, puis quelques images : flou, ombres et reflets sont posés, et plus rien ne tourne.
      await freeze(page);
      for (let k = 0; k < 3; k++) await step(page, 60);
      const png = await page.screenshot({ type: "png" });
      const webp = await page.evaluate(async (b64) => {
        const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        c.getContext("2d")!.drawImage(bmp, 0, 0);
        const bytes = new Uint8Array(await (await c.convertToBlob({ type: "image/webp", quality: 0.86 })).arrayBuffer());
        let s = "";
        for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
        return btoa(s);
      }, png.toString("base64"));
      const buf = Buffer.from(webp, "base64");
      writeFileSync(`apps/client/public/art/${scene}.webp`, buf);
      console.log(`${scene}.webp ${width}×${height}, ${Math.round(buf.length / 1024)} Ko`);
    }),
  );
} finally {
  await browser.close();
  await vite.close();
}
