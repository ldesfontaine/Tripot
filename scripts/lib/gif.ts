import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser } from "playwright-core";

/** Un GIF se lit partout, téléphone compris ; au-delà de cinq millions d'octets, il n'arrive plus. */
const GIF_MAX = 5_000_000;

/** Convertit des images JPEG en GIF, dans une page ; trop lourd, il est refait plus petit. */
export async function gif(browser: Browser, frames: Buffer[], file: string, width: number, fps: number, max = GIF_MAX): Promise<void> {
  const page = await browser.newPage();
  const lib = readFileSync(createRequire(import.meta.url).resolve("gifenc").replace(/gifenc\.js$/, "gifenc.esm.js"), "utf8");
  await page.evaluate(async (src) => void Object.assign(window, { G: await import(`data:text/javascript;base64,${src}`) }), Buffer.from(lib).toString("base64"));
  let out: Buffer;
  do {
    await page.evaluate(() => void Object.assign(window, { enc: (window as unknown as { G: any }).G.GIFEncoder() }));
    for (const f of frames)
      await page.evaluate(async ([b64, w, delay]) => {
        const { G, enc } = window as unknown as { G: any; enc: any };
        const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
        const h = Math.round((bmp.height / bmp.width) * (w as number));
        const g = new OffscreenCanvas(w as number, h).getContext("2d")!;
        g.imageSmoothingQuality = "high";
        g.drawImage(bmp, 0, 0, w as number, h);
        const { data } = g.getImageData(0, 0, w as number, h);
        const palette = G.quantize(data, 128, { format: "rgb565" });
        enc.writeFrame(G.applyPalette(data, palette, "rgb565"), w, h, { palette, delay });
      }, [f.toString("base64"), width, 1000 / fps] as const);
    const b64 = await page.evaluate(() => {
      const { enc } = window as unknown as { enc: any };
      enc.finish();
      const b: Uint8Array = enc.bytes();
      let s = "";
      for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
      return btoa(s);
    });
    out = Buffer.from(b64, "base64");
    width = Math.round((width * 0.92) / 2) * 2;
  } while (out.length > max);
  writeFileSync(file, out);
  await page.close();
}
