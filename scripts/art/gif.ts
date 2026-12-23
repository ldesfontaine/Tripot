#!/usr/bin/env tsx
/*
 * GIF d'une scène d'atelier qui sait se dessiner à un instant donné (`window.__film(t)`).
 * Usage : tsx scripts/art/gif.ts <dossier> "nom|640x480|12|6|scene=perso&film=tour&v=haut" …   (images par seconde, durée en secondes)
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../lib/harness.mjs";

/* eslint-disable @typescript-eslint/no-explicit-any */
const MAX = 5_000_000;
const { GIFEncoder, applyPalette, quantize } = createRequire(import.meta.url)("gifenc") as any;
const [out = "/tmp/gif", ...films] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false, watch: null }, logLevel: "error", cacheDir: `/tmp/vite-gif-${process.pid}` });
await vite.listen();
const browser = await launchBrowser();
try {
  for (const f of films) {
    const [name, size, fps, seconds, query] = f.split("|") as [string, string, string, string, string];
    const [w, h] = size.split("x").map(Number) as [number, number];
    const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
    page.on("pageerror", (e: Error) => console.error(name, e.message));
    await page.goto(`${vite.resolvedUrls!.local[0]!}art.html?${query}`);
    await page.waitForFunction(() => (window as any).__ready && (window as any).__film, null, { timeout: 90_000 });
    const frames: Uint8Array[] = [];
    const n = Math.round(Number(fps) * Number(seconds));
    for (let k = 0; k < n; k++) {
      const b64 = await page.evaluate((t: number) => {
        (window as any).__film(t);
        const src = document.querySelector("canvas")!;
        const c = ((window as any).__c ??= new OffscreenCanvas(src.width, src.height)) as OffscreenCanvas;
        const g = c.getContext("2d", { willReadFrequently: true })!;
        g.drawImage(src, 0, 0);
        // Le nom des versions, posé par la page à côté du dessin.
        g.font = "600 14px 'DM Sans Variable'";
        g.fillStyle = "#fff";
        for (const d of document.querySelectorAll<HTMLElement>("body > div[style*=fixed]")) g.fillText(d.textContent!, parseFloat(d.style.left), 22);
        const p = g.getImageData(0, 0, src.width, src.height).data;
        let s = "";
        for (let i = 0; i < p.length; i += 32768) s += String.fromCharCode(...p.subarray(i, i + 32768));
        return btoa(s);
      }, k / Number(fps));
      frames.push(new Uint8Array(Buffer.from(b64, "base64")));
    }
    await page.close();
    for (let colors = 160; ; colors = Math.round(colors * 0.7)) {
      const enc = GIFEncoder();
      let shown: Uint8Array | null = null;
      for (const p of frames) {
        const palette = quantize(p, colors, { format: "rgb565" }) as number[][];
        const index = applyPalette(p, palette, "rgb565") as Uint8Array;
        const none = palette.length;
        palette.push([0, 0, 0]);
        const next: Uint8Array = shown ? shown.slice() : new Uint8Array(index.length * 3);
        for (let i = 0; i < index.length; i++) {
          const c = palette[index[i]!]!;
          // Un point presque inchangé reste celui d'avant : le fichier fond.
          if (shown && Math.abs(shown[i * 3]! - c[0]!) + Math.abs(shown[i * 3 + 1]! - c[1]!) + Math.abs(shown[i * 3 + 2]! - c[2]!) < 14) index[i] = none;
          else (next[i * 3] = c[0]!), (next[i * 3 + 1] = c[1]!), (next[i * 3 + 2] = c[2]!);
        }
        shown = next;
        enc.writeFrame(index, w, h, { palette, delay: 1000 / Number(fps), transparent: true, transparentIndex: none, dispose: 1 });
      }
      enc.finish();
      const b = enc.bytes() as Uint8Array;
      if (b.length <= MAX || colors < 24) {
        writeFileSync(`${out}/${name}.gif`, b);
        console.log(`${name}.gif ${(b.length / 1e6).toFixed(2)} Mo, ${n} images, ${colors} couleurs`);
        break;
      }
    }
  }
} finally {
  await browser.close();
  await vite.close();
  rmSync(vite.config.cacheDir, { recursive: true, force: true });
}
