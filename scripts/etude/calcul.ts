#!/usr/bin/env tsx
/*
 * Étude 3D : temps du code par image, moteur par moteur, sans les pixels (les dessins sont comptés mais pas exécutés : il n'y a pas de carte
 * graphique ici). Une version à la fois, pour qu'aucune ne gêne l'autre.
 *   ETUDE_MOTEURS=<dossier> tsx scripts/etude/calcul.ts [--versions=…] [--objets=300,1500]
 */
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../lib/harness.mjs";
import { blind, installBlinds } from "../lib/tape.mjs";

const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const moteurs = process.env.ETUDE_MOTEURS ?? "";
const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false, watch: null, fs: { allow: ["../..", ...(moteurs ? [moteurs] : [])] } }, resolve: { alias: moteurs ? { playcanvas: `${moteurs}/node_modules/playcanvas/build/playcanvas.mjs` } : {} }, optimizeDeps: { entries: ["src/art/etude/essai.ts"] }, cacheDir: resolve("e2e-out/vite-etude"), logLevel: "error" });
await vite.listen();
const browser = await launchBrowser({ args: ["--js-flags=--expose-gc"] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1520, height: 855 } })).newPage();
  page.on("pageerror", (e) => console.error("page :", e.message));
  await installBlinds(page);
  if (moteurs) await page.addInitScript((u) => void ((window as any).__autre = u), `/@fs${resolve("scripts/etude/moteurs/playcanvas.js")}`);
    await page.goto(`${vite.resolvedUrls!.local[0]!}etude.html?photo`);
  await page.waitForFunction(() => (window as any).__etude, null, { timeout: 60_000 });
  await blind(page, true);
  const versions = arg("versions", "actuel-bas,realiste-bas,playcanvas-bas,actuel-haut,realiste-haut").split(",").filter(Boolean);
  for (const id of [...versions, ...versions.toReversed()]) {
    await page.evaluate(([i, w, h]) => (window as any).__etude.ouvre(i, w, h), [id, 1520, 855] as const);
    const r = await page.evaluate(() => [["allumee", 200], ["torche", 200]].map(([e, n]) => (window as any).__etude.calcul(e, n)));
    const tas = await page.evaluate(() => ((globalThis as any).gc?.(), (performance as any).memory.usedJSHeapSize / 1e6));
    console.log(id.padEnd(16), `lampes ${r[0].toFixed(2)} ms, torche ${r[1].toFixed(2)} ms, tas ${tas.toFixed(0)} Mo`);
  }
  // En alternant, trois tours : la charge de la machine pèse sur les deux.
  for (const n of arg("objets", "300,1500").split(",").map(Number)) {
    const r: Record<string, number[]> = { webgl: [], playcanvas: [] };
    for (let t = 0; t < 3; t++) for (const m of t % 2 ? ["playcanvas", "webgl"] : ["webgl", "playcanvas"]) r[m]!.push(await page.evaluate(([m, n]) => (window as any).__etude.objets(m, n), [m, n] as const));
    for (const [m, v] of Object.entries(r)) console.log(`${n} objets, ${m}`.padEnd(28), v.map((x) => x.toFixed(2)).join(" / "), "ms");
  }
} finally {
  await browser.close();
  await vite.close();
}
