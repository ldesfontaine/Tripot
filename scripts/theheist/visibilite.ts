#!/usr/bin/env tsx
/*
 * Se voit-on autant qu'avant ? Même lieu, même lumière, chaque classe en corps jouet puis réaliste : contraste moyen du corps sur
 * ce qu'il cache, en niveaux sur 255. À l'ombre il doit rester faible ; sous une torche, vigile et voleur doivent se distinguer.
 *   tsx scripts/theheist/visibilite.ts [--out=/tmp/visi] [--lieu=rue,casino,metro]
 */
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Body, Shot, Who } from "../../apps/client/src/art/lumiere.ts";
import { launchBrowser } from "../lib/harness.mjs";

/* eslint-disable @typescript-eslint/no-explicit-any */
const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const out = arg("out", "/tmp/visi");
mkdirSync(out, { recursive: true });
/** Une ligne droite dégagée par lieu : place du sujet, regard de la caméra. */
const LINE = { rue: [24, 9, 0, 0], casino: [23, 24, 0, Math.PI / 2], metro: [30, 12.4, 1.1, 0] } as const;
const WHO: Who[] = ["ombre", "technicien", "tireur", "costaud"];
const COLOR = 0xd96542;
const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false, watch: null, fs: { allow: ["../.."] } }, optimizeDeps: { entries: ["src/art/lumiere.ts"] }, cacheDir: `/tmp/vite-visi-${process.pid}`, logLevel: "error" });
await vite.listen();
const browser = await launchBrowser();
try {
  await Promise.all((arg("lieu", "rue,casino,metro").split(",") as (keyof typeof LINE)[]).map(async (id) => {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    page.on("pageerror", (e) => console.error("page :", e.message));
    await page.goto(`${vite.resolvedUrls!.local[0]!}lumiere.html`);
    await page.waitForFunction(() => (window as any).__ready, null, { timeout: 90_000 });
    await page.evaluate((i) => (window as any).__lumiere.open(i, true, "moyenne"), id);
    const [x, y, z, yaw] = LINE[id];
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const at = (d: number, lit: boolean, bodies: Body[]): Shot => ({
      from: [x - c * d, y - s * d, z + 1.75], to: [x, y, z + 1.0], fov: 60, lamps: "aucune", bodies,
      torches: lit ? [{ slot: 0, x: x - c * (d - 0.4), y: y - s * (d - 0.4), z: z + 1.35, yaw, pitch: -0.02, range: 20, cos: Math.cos(0.26), power: 1.1 }] : [],
    });
    /** Écart entre l'image avec et sans le corps, là où il est. */
    const seen = (shot: Shot): Promise<{ gap: number; area: number; tone: number[] }> => page.evaluate((sh) => {
      const L = (window as any).__lumiere;
      const read = (q: unknown): Uint8ClampedArray => {
        L.shoot(q);
        L.shoot(q);
        const cv = document.querySelector("canvas")!;
        const g = new OffscreenCanvas(cv.width, cv.height).getContext("2d")!;
        g.drawImage(cv, 0, 0);
        return g.getImageData(0, 0, cv.width, cv.height).data;
      };
      const [bare, full] = [read({ ...sh, bodies: [] }), read(sh)];
      let [n, sum] = [0, 0];
      const tone = [0, 0, 0];
      for (let i = 0; i < full.length; i += 4) {
        const d = Math.abs(full[i]! - bare[i]!) * 0.3 + Math.abs(full[i + 1]! - bare[i + 1]!) * 0.55 + Math.abs(full[i + 2]! - bare[i + 2]!) * 0.15;
        if (d < 1) continue;
        n++, (sum += d);
        for (let k = 0; k < 3; k++) tone[k]! += full[i + k]!;
      }
      return { gap: n ? sum / n : 0, area: n, tone: tone.map((v) => Math.round(v / Math.max(1, n))) };
    }, shot);
    for (const [name, d, lit] of [["ombre", 4, false], ["ombre", 8, false], ["torche", 15, true]] as const) {
      for (const who of WHO) {
        const both = [];
        for (const toy of [true, false]) both.push(await seen(at(d, lit, [{ x, y, z, dir: yaw + Math.PI, who, color: COLOR, ...(toy ? { toy } : { real: "moyen" as const }) }])));
        console.log(`${id}, ${name} à ${d} m, ${who} : contraste ${both.map((b) => b.gap.toFixed(1)).join(" puis ")} ; surface ${both.map((b) => b.area).join(" puis ")} ; teinte ${both.map((b) => b.tone.join("/")).join(" puis ")}`);
      }
      // Les quatre côte à côte, réalistes, pour l'œil ; en haut les anciens.
      for (const toy of [true, false]) {
        await page.evaluate((sh) => ((window as any).__lumiere.shoot(sh), (window as any).__lumiere.shoot(sh)), at(d, lit, WHO.map((who, i) => ({ x: x - s * (i - 1.5) * 1.1, y: y + c * (i - 1.5) * 1.1, z, dir: yaw + Math.PI, who, color: COLOR, ...(toy ? { toy } : { real: "moyen" as const }) }))));
        await page.locator("canvas").first().screenshot({ path: `${out}/${id}-${name}${d}-${toy ? "avant" : "apres"}.png` });
      }
    }
    await page.context().close();
  }));
} finally {
  await browser.close();
  await vite.close();
  rmSync(vite.config.cacheDir, { recursive: true, force: true });
}
