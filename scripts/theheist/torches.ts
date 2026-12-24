#!/usr/bin/env tsx
/*
 * Les torches et le noir, vus à la même place par chaque rendu : un mur proche, une salle, une torche de face, et le noir d'un voleur et d'un vigile.
 *   tsx scripts/theheist/torches.ts --out=dossier [--lieu=casino] [--rendu=0,2] [--vues=mur,salle,face,voleur,vigile] [--cran=moyenne] [--temps] [--verite : un sol où l'on est caché paraît-il éclairé ?]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Body, Shot, Who } from "../../apps/client/src/art/lumiere.ts";
import { launchBrowser } from "../lib/harness.mjs";
import { blind, installBlinds } from "../lib/tape.mjs";
import { viteCache } from "../lib/cache.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const out = arg("out", "e2e-out/torches");
mkdirSync(out, { recursive: true });
type P = readonly [x: number, y: number, z: number, yaw: number];
const rad = Math.PI / 180;
/** Où se tient celui qu'on suit : contre un mur, devant une salle. */
export const PLACES: Record<string, { mur: P; salle: P; noir: P }> = {
  casino: { mur: [40, 24, 0, 90], salle: [39, 18, 0, 270], noir: [40, 10, 0, 90] },
  rue: { mur: [44, 8, 0, 0], salle: [8, 11, 0, 0], noir: [36, 28, 0, 180] },
  metro: { mur: [44, 4, 1.1, 270], salle: [27, 12, 1.1, 90], noir: [28, 17, 1.1, 180] },
};
const GUARD = { half: 14 * rad, range: 12, power: 1.1 };
const WIDE = { half: 30 * rad, range: 8.5, power: 1.1 };
const body = (x: number, y: number, z: number, dir: number, who: Who): Body => ({ x, y, z, dir, who, real: "moyen", color: who === "tireur" || who === "costaud" ? 0x4f8fd6 : 0xd96542 });
/** Le point à `f` mètres devant et `s` mètres à droite. */
const at = ([x, y, , yaw]: P, f: number, s: number): [number, number] => [x + Math.cos(yaw * rad) * f + Math.sin(yaw * rad) * s, y + Math.sin(yaw * rad) * f - Math.cos(yaw * rad) * s];
const torch = (slot: number, x: number, y: number, z: number, yaw: number, t = GUARD, pitch = -0.07): NonNullable<Shot["torches"]>[number] => ({ slot, x: x + Math.cos(yaw) * 0.45 + Math.sin(yaw) * 0.22, y: y + Math.sin(yaw) * 0.45 - Math.cos(yaw) * 0.22, z: z + 1.3, yaw, pitch, range: t.range, cos: Math.cos(t.half), power: t.power });
const behind = (p: P, who: Who, more: Partial<Shot>): Shot => {
  const [ex, ey] = at(p, -2.6, 0.75);
  const [tx, ty] = at(p, 6, 0.75);
  return { anchor: [...at(p, 0, 0.3), p[2] + 1.6], from: [ex, ey, p[2] + 1.95], to: [tx, ty, p[2] + 1.25], fov: 62, lamps: "aucune", ...more, bodies: [body(p[0], p[1], p[2], p[3] * rad, who), ...(more.bodies ?? [])] };
};
export const VUES: Record<string, (id: string) => Shot> = {
  mur: (id) => { const p = PLACES[id]!.mur; return behind(p, "tireur", { torches: [torch(0, p[0], p[1], p[2], p[3] * rad)] }); },
  large: (id) => { const p = PLACES[id]!.salle; return behind(p, "costaud", { torches: [torch(0, p[0], p[1], p[2], p[3] * rad, WIDE)] }); },
  salle: (id) => { const p = PLACES[id]!.salle; const [vx, vy] = at(p, 6, 0.5); return behind(p, "tireur", { torches: [torch(0, p[0], p[1], p[2], p[3] * rad)], bodies: [body(vx, vy, p[2], (p[3] + 180) * rad, "technicien")] }); },
  // Un voleur dans l'ombre ; un vigile le cherche, un peu de côté.
  face: (id) => { const p = PLACES[id]!.salle; const [gx, gy] = at(p, 7, -0.6); const yaw = (p[3] + 180 - 9) * rad; return behind(p, "technicien", { night: 13, torches: [torch(0, gx, gy, p[2], yaw)], bodies: [body(gx, gy, p[2], yaw, "tireur")] }); },
  // Le même voleur, là où le serveur le juge caché, puis éclairé.
  cache: (id) => behind(PLACES[id]!.noir, "ombre", { night: 17, mine: 0 }),
  vu: (id) => behind(PLACES[id]!.noir, "ombre", { night: 17, mine: 1 }),
  voleur: (id) => behind(PLACES[id]!.noir, "ombre", { night: 17 }),
  vigile: (id) => behind(PLACES[id]!.noir, "tireur", { night: 0 }),
};
if (process.argv[1]?.endsWith("torches.ts")) {
  const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
  const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false, watch: null, fs: { allow: ["../.."] } }, optimizeDeps: { entries: ["src/art/lumiere.ts"] }, cacheDir: viteCache("torches"), logLevel: "error" });
  await vite.listen();
  const browser = await launchBrowser();
  try {
    const page = await (await browser.newContext({ viewport: { width: Number(arg("w", "960")), height: Number(arg("h", "540")) } })).newPage();
    await installBlinds(page);
    await page.addInitScript({ content: "globalThis.__name ??= (f) => f;" });
    page.on("pageerror", (e) => console.error("page :", e.message.slice(0, 600)));
    page.on("console", (m) => m.type() === "error" && console.error("page :", m.text().slice(0, 900)));
    await page.goto(`${vite.resolvedUrls!.local[0]!}lumiere.html`);
    await page.waitForFunction(() => (window as any).__ready, null, { timeout: 90_000 });
    await blind(page, false);
    for (const id of arg("lieu", "casino").split(","))
      for (const torch of arg("rendu", "0,2").split(",").map(Number)) {
        const sight = arg("penombre", "");
        await page.evaluate(([i, c, m]) => (window as any).__lumiere.open(i, true, c, {}, m), [id, arg("cran", "moyenne"), { torch, ...(sight ? { sight: JSON.parse(sight) } : {}) }] as const);
        for (const v of arg("vues", "mur,salle,face,voleur,vigile").split(",")) {
          if (process.argv.includes("--verite")) {
            const t = await page.evaluate((shot) => (window as any).__lumiere.truth(shot) as { hidden: number[]; lit: number[] }, VUES[v]!(id));
            const at = (l: number[], k: number): number => [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * k))] ?? 0;
            const low = at(t.lit, 0.1);
            const lies = t.hidden.filter((q) => q >= low).length;
            console.log(`${id}, ${v}, rendu ${torch} : sol caché ${t.hidden.length} points, clarté médiane ${at(t.hidden, 0.5).toFixed(4)}, 95 % sous ${at(t.hidden, 0.95).toFixed(4)} ; sol éclairé ${t.lit.length} points, médiane ${at(t.lit, 0.5).toFixed(4)}, 90 % au-dessus de ${low.toFixed(4)} ; cachés aussi clairs qu'un sol éclairé : ${((100 * lies) / Math.max(1, t.hidden.length)).toFixed(1)} %`);
            continue;
          }
          const r = await page.evaluate(([shot, timed]) => {
            const L = (window as any).__lumiere;
            L.shoot(shot);
            const cost = L.shoot(shot);
            const url = document.querySelector("canvas")!.toDataURL("image/jpeg", 0.93);
            const day = L.daylight();
            return { cost, url, day, layers: shot.torches?.length ? L.layers(shot) : 0, ms: timed ? L.paint(shot, 12) : 0 };
          }, [VUES[v]!(id), process.argv.includes("--temps")] as const);
          writeFileSync(`${out}/${id}-${v}-${torch}.jpg`, Buffer.from(r.url.split(",")[1]!, "base64"));
          console.log(`${id}, ${v}, rendu ${torch} : ${r.cost.calls} dessins, ${r.cost.triangles} triangles ; en plein jour, relief lisible sur ${(100 * r.day.relief).toFixed(0)} %, noir sur ${(100 * r.day.black).toFixed(0)} %${r.layers ? ` ; tranches : ${r.layers.toFixed(2)} passages par pixel` : ""}${r.ms ? `, ${r.ms.toFixed(0)} ms de rendu logiciel` : ""}`);
        }
      }
  } finally {
    await browser.close();
    await vite.close();
  }
}
