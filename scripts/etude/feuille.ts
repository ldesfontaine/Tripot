#!/usr/bin/env tsx
/* Étude 3D : moyenne de chaque tuile d'une feuille, telle que le navigateur la lit. Un relief plat doit rendre 127 ou 128. tsx scripts/etude/feuille.ts <image.webp>… */
import { readFileSync } from "node:fs";
import { launchBrowser } from "../lib/harness.mjs";

const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  for (const f of process.argv.slice(2)) {
    const r = await page.evaluate(async (s) => {
      const i = await createImageBitmap(await (await fetch(s)).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
      const g = new OffscreenCanvas(i.width, i.height).getContext("2d")!;
      g.drawImage(i, 0, 0);
      const h = i.width / 2;
      return [[0, 0], [h, 0], [0, h], [h, h]].map(([x, y]) => { const d = g.getImageData(x! + 16, y! + 16, h - 32, h - 32).data; let t = 0; for (let k = 0; k < d.length; k += 4) t += d[k]!; return +((t * 4) / d.length).toFixed(1); });
    }, `data:image/webp;base64,${readFileSync(f).toString("base64")}`);
    console.log(f.split("/").pop(), "relief x", r[0], "relief y", r[1], "rugosité", r[2], "mélange", r[3]);
  }
} finally {
  await browser.close();
}
