#!/usr/bin/env tsx
/*
 * Se voit-on autant qu'avant ? Même lieu, même lumière, chaque classe en corps jouet puis réaliste : contraste moyen du corps sur
 * ce qu'il cache, en niveaux sur 255. À l'ombre il doit rester faible ; sous une torche, vigile et voleur doivent se distinguer.
 *   tsx scripts/theheist/visibilite.ts [--out=/tmp/visi] [--lieu=rue,casino,metro] [--images=dossier d'autres images de personnages]
 */
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Rng, dress, loadMap, type MapId } from "../../packages/shared/src/games/theheist/index.ts";
import type { Body, Shot, Who } from "../../apps/client/src/art/lumiere.ts";
import { launchBrowser } from "../lib/harness.mjs";

/* eslint-disable @typescript-eslint/no-explicit-any */
const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const out = arg("out", "/tmp/visi");
mkdirSync(out, { recursive: true });
/** Une ligne droite de seize mètres, dégagée sur la largeur d'un groupe : place du sujet, et regard de la caméra. */
function line(id: MapId): [number, number, number, number] {
  const { def, space } = loadMap(id, true);
  const z = id === "metro" ? 1.1 : 0;
  const props = dress(id, true, new Rng(7));
  let best: [number, number, number, number, number] = [0, 0, z, 0, -1];
  for (let x = 2; x < def.w - 2; x += 0.75) for (let y = 2; y < def.d - 2; y += 0.75) for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const [ax, ay] = [x - c * 15.5, y - s * 15.5];
    if (ax < 1 || ay < 1 || ax > def.w - 1 || ay > def.d - 1) continue;
    let clear = 0;
    for (const e of [-1.8, -0.9, 0, 0.9, 1.8]) for (const h of [0.15, 0.9, 1.7]) clear += props.every((o) => Math.abs((o.x - x) * s - (o.y - y) * c) > 0.5 + Math.abs(e) * 0.2 || Math.abs((o.x - x) * c + (o.y - y) * s + 7.5) > 8.5) && space.ray(ax - s * e, ay + c * e, z + h, x - s * e, y + c * e, z + h, true) > 15.4 && Math.abs(space.groundAt(x - s * e, y + c * e, z + 0.3, 0.2) - z) < 0.05 ? 1 : 0;
    if (clear > best[4]) best = [x, y, z, yaw, clear];
  }
  console.log(`${id} : sujet en ${best.slice(0, 2).map((v) => v.toFixed(1))}, regard ${best[3].toFixed(2)}, ligne dégagée à ${Math.round((best[4] / 15) * 100)} %`);
  return [best[0], best[1], best[2], best[3]];
}
const WHO: Who[] = ["ombre", "technicien", "tireur", "costaud"];
const COLOR = 0xd96542;
const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false, watch: null, fs: { allow: ["../.."] } }, optimizeDeps: { entries: ["src/art/lumiere.ts"] }, cacheDir: `/tmp/vite-visi-${process.pid}`, logLevel: "error" });
await vite.listen();
const browser = await launchBrowser();
try {
  await Promise.all((arg("lieu", "rue,casino,metro").split(",") as MapId[]).map(async (id) => {
    const page = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage();
    page.on("pageerror", (e) => console.error("page :", e.message));
    await page.addInitScript(() => void ((globalThis as any).__name ??= (f: unknown) => f));
    const other = arg("images", "");
    if (other) await page.route("**/theheist/*.webp*", (r) => { const f = resolve(other, basename(new URL(r.request().url()).pathname)); return existsSync(f) ? r.fulfill({ path: f, contentType: "image/webp" }) : r.continue(); });
    await page.goto(`${vite.resolvedUrls!.local[0]!}lumiere.html`);
    await page.waitForFunction(() => (window as any).__ready, null, { timeout: 90_000 });
    await page.evaluate((i) => (window as any).__lumiere.open(i, true, "moyenne"), id);
    const [x, y, z, yaw] = line(id);
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const at = (d: number, lit: boolean, bodies: Body[]): Shot => ({
      from: [x - c * d, y - s * d, z + 1.75], to: [x, y, z + 1.0], fov: 60, lamps: "aucune", bodies,
      torches: lit ? [{ slot: 0, x: x - c * (d - 0.4), y: y - s * (d - 0.4), z: z + 1.35, yaw, pitch: -0.02, range: 20, cos: Math.cos(0.26), power: 1.1 }] : [],
    });
    /** Écart entre l'image avec et sans le corps, là où il est. */
    const seen = (shot: Shot): Promise<{ gap: number; peak: number; area: number; tone: number[] }> => page.evaluate((sh) => {
      const L = (window as any).__lumiere;
      const read = (q: unknown): Uint8ClampedArray => {
        L.shoot(q);
        const cv = document.querySelector("canvas")!;
        const g = new OffscreenCanvas(cv.width, cv.height).getContext("2d")!;
        g.drawImage(cv, 0, 0);
        return g.getImageData(0, 0, cv.width, cv.height).data;
      };
      const [bare, full] = [read({ ...sh, bodies: [] }), read(sh)];
      let [n, sum] = [0, 0];
      const tone = [0, 0, 0];
      const all: number[] = [];
      for (let i = 0; i < full.length; i += 4) {
        const d = Math.abs(full[i]! - bare[i]!) * 0.3 + Math.abs(full[i + 1]! - bare[i + 1]!) * 0.55 + Math.abs(full[i + 2]! - bare[i + 2]!) * 0.15;
        if (d < 1) continue;
        n++, (sum += d), all.push(d);
        for (let k = 0; k < 3; k++) tone[k]! += full[i + k]!;
      }
      // Le vingtième le plus contrasté : ce qui accroche l'œil.
      return { gap: n ? sum / n : 0, peak: all.sort((a, b) => a - b)[Math.floor(n * 0.95)] ?? 0, area: n, tone: tone.map((v) => Math.round(v / Math.max(1, n))) };
    }, shot);
    // Le cas le plus dur : de dos, lampe éteinte, à l'ombre. Vigile et voleur doivent se distinguer sans se détacher davantage.
    const back = (d: number): Body[] => WHO.map((who, i) => ({ x: x - s * (i - 1.5) * 1.1, y: y + c * (i - 1.5) * 1.1, z, dir: yaw, who, color: COLOR, lit: 0, real: "moyen" as const }));
    for (const d of [5, 8]) {
      for (const [i, who] of WHO.entries()) {
        const b = await seen(at(d, false, [{ ...back(d)[i]!, x, y }]));
        console.log(`${id}, ombre de dos à ${d} m, ${who} : contraste ${b.gap.toFixed(1)}, au plus fort ${b.peak.toFixed(0)} ; teinte ${b.tone.join("/")}`);
      }
      await page.evaluate(([sh, fov]) => (window as any).__lumiere.shoot({ ...(sh as object), fov }), [at(d, false, back(d)), d === 5 ? 50 : 32] as const);
      await page.locator("canvas").first().screenshot({ path: `${out}/${id}-dos${d}.png` });
    }
    for (const [name, d, lit] of [["ombre", 5, false], ["torche", 15, true]] as const) {
      for (const who of WHO) {
        const both = [];
        for (const toy of [true, false]) both.push(await seen(at(d, lit, [{ x, y, z, dir: yaw + Math.PI, who, color: COLOR, ...(toy ? { toy } : { real: "moyen" as const }) }])));
        console.log(`${id}, ${name} à ${d} m, ${who} : contraste ${both.map((b) => b.gap.toFixed(1)).join(" puis ")} ; surface ${both.map((b) => b.area).join(" puis ")} ; teinte ${both.map((b) => b.tone.join("/")).join(" puis ")}`);
      }
      // Les quatre côte à côte, réalistes, pour l'œil ; en haut les anciens.
      for (const toy of [true, false]) {
        // De loin, la photo se rapproche : on juge ce que l'œil distingue sur un grand écran.
        await page.evaluate(([sh, fov]) => (window as any).__lumiere.shoot({ ...(sh as object), fov }), [at(d, lit, WHO.map((who, i) => ({ x: x - s * (i - 1.5) * 1.1, y: y + c * (i - 1.5) * 1.1, z, dir: yaw + Math.PI, who, color: COLOR, ...(toy ? { toy } : { real: "moyen" as const }) }))), lit ? 20 : 60] as const);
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
