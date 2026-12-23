#!/usr/bin/env tsx
/*
 * Étude 3D : photographie le coin de casino dans chaque version, et relève ce que chacune demande à la carte graphique.
 *   tsx scripts/etude/photos.ts --out=<dossier> [--versions=actuel-haut,realiste-haut] [--etats=allumee,eteinte,torche] [--vues=jeu,coffret,mur,perso,sol] [--w=1280 --h=720] [--calcul] [--moteurs=<dossier>]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../lib/harness.mjs";

const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const out = arg("out", "e2e-out/etude");
mkdirSync(out, { recursive: true });
const [w, h] = [Number(arg("w", "1280")), Number(arg("h", "720"))];
/** Dossier où PlayCanvas est installé à part : voir scripts/etude/moteurs. */
const moteurs = arg("moteurs", process.env.ETUDE_MOTEURS ?? "");
const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false, watch: null, fs: { allow: ["../..", ...(moteurs ? [moteurs] : [])] } }, resolve: { alias: moteurs ? { playcanvas: `${moteurs}/node_modules/playcanvas/build/playcanvas.mjs` } : {} }, optimizeDeps: { entries: ["src/art/etude/essai.ts"] }, cacheDir: resolve("e2e-out/vite-etude"), logLevel: "error" });
await vite.listen();
const browser = await launchBrowser();
const tout: Record<string, unknown> = {};
try {
  await Promise.all(arg("versions", "actuel-haut,realiste-haut").split(",").map(async (id) => {
    const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
    page.on("pageerror", (e) => console.error(id, ":", e.message));
    page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && !m.text().includes("GPU stall") && console.error(id, ":", m.text().slice(0, 1800)));
    if (moteurs) await page.addInitScript((u) => void ((window as any).__autre = u), `/@fs${resolve("scripts/etude/moteurs/playcanvas.js")}`);
    await page.goto(`${vite.resolvedUrls!.local[0]!}etude.html?photo`);
    await page.waitForFunction(() => (window as any).__etude, null, { timeout: 60_000 });
    const ouverture = await page.evaluate(([i, w, h, p]) => (window as any).__etude.ouvre(i, w, h, p), [id, w, h, JSON.parse(arg("choix", "{}"))] as const);
    const etats: Record<string, unknown> = {};
    for (const e of arg("etats", "allumee,eteinte,torche").split(",")) {
      for (const v of arg("vues", "jeu").split(",")) {
        const r = await page.evaluate(([e, v]) => (window as any).__etude.photo(e, 0, v), [e, v] as const);
        const nom = `${id}-${e}${v === "jeu" ? "" : `-${v}`}`;
        await page.locator("canvas").screenshot({ path: `${out}/${nom}.png` });
        etats[nom] = r;
        console.log(nom, JSON.stringify(r));
      }
    }
    if (process.argv.includes("--calcul")) for (const e of ["allumee", "torche"]) console.log(id, "calcul", e, (await page.evaluate((e) => (window as any).__etude.calcul(e), e)).toFixed(2), "ms");
    tout[id] = { ouverture, etats };
    console.log(id, "ouverture", JSON.stringify(ouverture, (_, v) => (typeof v === "number" ? Math.round(v) : v)));
    await page.context().close();
  }));
  writeFileSync(`${out}/releve.json`, JSON.stringify(tout, null, 1));
} finally {
  await browser.close();
  await vite.close();
}
