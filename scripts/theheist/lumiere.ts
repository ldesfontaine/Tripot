#!/usr/bin/env tsx
/*
 * Photos de l'éclairage, sans partie : la même vue éteinte, aux lampes, à la torche.
 *   tsx scripts/theheist/lumiere.ts [--out=/tmp/lum] [--lieu=casino] [--cran=haute,basse] [--etat=lampes,coupe,torche] [--vue=0] [--w=1280 --h=720] [--nuit='{"lamps":1.4}']
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../lib/harness.mjs";
import { blind, installBlinds } from "../lib/tape.mjs";
import { VIEWS } from "./vues.ts";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const ETATS = "lampes,coupe,torche";
const out = arg("out", "/tmp/lum");
mkdirSync(out, { recursive: true });
const viewport = { width: Number(arg("w", "1280")), height: Number(arg("h", "720")) };
const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false, watch: null, fs: { allow: ["../.."] } }, optimizeDeps: { entries: ["src/art/lumiere.ts"] }, cacheDir: "/tmp/vite-lum", logLevel: "error" });
await vite.listen();
const browser = await launchBrowser();
try {
  await Promise.all(arg("lieu", "casino").split(",").flatMap((id) => arg("cran", "haute").split(",").map(async (q) => {
    const page = await (await browser.newContext({ viewport })).newPage();
    await installBlinds(page);
    page.on("pageerror", (e) => console.error("page :", e.message));
    page.on("console", (m) => m.type() === "error" && console.error("page :", m.text().slice(0, 1500)));
    await page.goto(`${vite.resolvedUrls!.local[0]!}lumiere.html`);
    await page.waitForFunction(() => (window as any).__ready, null, { timeout: 90_000 });
    const ready = await page.evaluate(([i, s, c, n]) => (window as any).__lumiere.open(i, s, c, n), [id, arg("zone", "petite") === "petite", q, JSON.parse(arg("nuit", "{}"))] as const);
    console.log(`${id} ${q} : prêt en ${ready.toFixed(0)} ms`);
    if (process.argv.includes("--cout")) {
      await blind(page, true);
      for (const n of [0, 1, 3]) console.log(`${id} ${q}, ${n} torches`, JSON.stringify(await page.evaluate((k) => (window as any).__lumiere.cost(330, k), n), (_, v) => (typeof v === "number" ? +v.toFixed(2) : v)));
      await blind(page, false);
    }
    if (process.argv.includes("--options")) console.log(`${id} ${q}`, JSON.stringify(await page.evaluate(() => { const l = (window as any).__lumiere; return { ...l.options(), octets: l.light.internals.bytes, lampes: l.def.lamps.length }; }), (_, v) => (typeof v === "number" ? +v.toFixed(2) : v)));
    if (process.argv.includes("--ecart"))
      for (const objects of [false, true]) {
        const g = await page.evaluate(([o]) => (window as any).__lumiere.gap(4, 11, o), [objects] as const);
        console.log(`${id} ${q}, ${objects ? "avec les objets" : "murs seuls"} : ${g.n} points, dont ${g.lit} éclairés ; écart moyen ${g.mean.toFixed(4)}, 99 % sous ${g.p99.toFixed(3)} ; décisions différentes ${((100 * g.flips) / g.n).toFixed(2)} % ; dans un faisceau mais à l'ombre : ${g.dark} points pour les règles, ${g.seen} à l'image`);
      }
    for (const v of arg("vue", "0").split(",").map(Number))
      for (const e of arg("etat", ETATS).split(",")) {
        const shot = VIEWS[id as "casino"][v]!(e);
        const r = await page.evaluate((s) => ((window as any).__lumiere.shoot(s), (window as any).__lumiere.shoot(s)), shot);
        const file = `${out}/${id}${v}-${q}-${e}.png`;
        await page.locator("canvas").first().screenshot({ path: file });
        console.log(file, `${r.calls} appels, ${r.triangles} triangles`);
      }
    await page.context().close();
  })));
  // La planche : une ligne par lieu, cran et vue ; une colonne par état.
  const page = await (await browser.newContext({ viewport: { width: 1920, height: 200 } })).newPage();
  const states = arg("etat", ETATS).split(",");
  const rows = arg("lieu", "casino").split(",").flatMap((id) => arg("vue", "0").split(",").flatMap((v) => arg("cran", "haute").split(",").map((q) => states.map((e) => [`${id}${v}-${q}-${e}`, readFileSync(`${out}/${id}${v}-${q}-${e}.png`).toString("base64")] as const))));
  await page.setContent(`<style>body{margin:0;background:#222;font:600 15px sans-serif;color:#fff}div{display:grid;grid-template-columns:repeat(${states.length},1fr);gap:4px}figure{margin:0;position:relative}img{width:100%;display:block}figcaption{position:absolute;left:6px;top:4px;text-shadow:0 0 4px #000}</style><div>${rows.flat().map(([n, d]) => `<figure><img src="data:image/png;base64,${d}"><figcaption>${n}</figcaption></figure>`).join("")}</div>`);
  await page.screenshot({ path: `${out}/planche.jpg`, type: "jpeg", quality: 88, fullPage: true });
} finally {
  await browser.close();
  await vite.close();
}
