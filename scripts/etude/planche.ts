#!/usr/bin/env tsx
/*
 * Étude 3D : assemble des images en une planche légendée, et mesure l'écart entre deux images.
 *   tsx scripts/etude/planche.ts <sortie.jpg> --cols=2 --large=960 "Légende=chemin.png" …
 *   tsx scripts/etude/planche.ts --ecart a.png b.png
 */
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { launchBrowser } from "../lib/harness.mjs";

const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const libres = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const data = (f: string): string => `data:image/${extname(f).slice(1).replace("jpg", "jpeg")};base64,${readFileSync(f).toString("base64")}`;
const browser = await launchBrowser();
try {
  const page = await (await browser.newContext({ viewport: { width: Number(arg("large", "960")) * Number(arg("cols", "2")), height: 200 } })).newPage();
  if (process.argv.includes("--ecart")) {
    const r = await page.evaluate(async ([a, b]) => {
      // Une boucle plutôt qu'une fonction nommée : esbuild y glisse un nom que la page ne connaît pas.
      const lus: Uint8ClampedArray[] = [];
      for (const s of [a!, b!]) {
        const i = await createImageBitmap(await (await fetch(s)).blob());
        const c = new OffscreenCanvas(i.width, i.height).getContext("2d")!;
        c.drawImage(i, 0, 0);
        lus.push(c.getImageData(0, 0, i.width, i.height).data);
      }
      const [p, q] = [lus[0]!, lus[1]!];
      const d = new Float64Array(p.length / 4);
      for (let i = 0; i < d.length; i++) d[i] = (Math.abs(p[i * 4]! - q[i * 4]!) + Math.abs(p[i * 4 + 1]! - q[i * 4 + 1]!) + Math.abs(p[i * 4 + 2]! - q[i * 4 + 2]!)) / 3;
      const t = [...d].sort((x, y) => x - y);
      return { moyen: d.reduce((x, y) => x + y, 0) / d.length, mediane: t[t.length >> 1], p95: t[Math.floor(t.length * 0.95)], p99: t[Math.floor(t.length * 0.99)] };
    }, [data(libres[0]!), data(libres[1]!)]);
    console.log(libres.map((f) => f.split("/").pop()).join(" / "), JSON.stringify(r, (_, v) => (typeof v === "number" ? +v.toFixed(2) : v)), "sur 255");
  } else {
    const [out, ...ims] = libres;
    const cases = ims.map((s) => { const k = s.lastIndexOf("="); return `<figure><img src="${data(s.slice(k + 1))}"><figcaption>${s.slice(0, k)}</figcaption></figure>`; }).join("");
    await page.setContent(`<style>body{margin:0;background:#17120f}div{display:grid;grid-template-columns:repeat(${arg("cols", "2")},1fr);gap:6px}figure{margin:0;position:relative}img{width:100%;display:block}figcaption{position:absolute;left:0;top:0;padding:5px 11px;font:600 ${arg("corps", "19")}px system-ui,sans-serif;color:#fff;background:#17120fcc;border-radius:0 0 8px 0}</style><div>${cases}</div>`);
    await page.screenshot({ path: out!, type: "jpeg", quality: Number(arg("q", "84")), fullPage: true });
    console.log(out);
  }
} finally {
  await browser.close();
}
