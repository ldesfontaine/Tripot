import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser } from "playwright-core";

/* eslint-disable @typescript-eslint/no-explicit-any */
/** GIF par différences : ce qui n'a pas bougé reste transparent, le fichier est bien plus léger. */
export async function gif(browser: Browser, frames: Buffer[], file: string, width: number, fps = 10, max = 5_000_000, still = 9): Promise<number> {
  const page = await browser.newPage();
  const lib = readFileSync(createRequire(import.meta.url).resolve("gifenc").replace(/gifenc\.js$/, "gifenc.esm.js"), "utf8");
  await page.evaluate(async (src) => void Object.assign(window, { G: await import(`data:text/javascript;base64,${src}`) }), Buffer.from(lib).toString("base64"));
  let out: Buffer;
  for (let colors = 96, keep = still; ; ) {
    await page.evaluate(() => void Object.assign(window, { enc: (window as any).G.GIFEncoder(), shown: null }));
    for (const f of frames)
      await page.evaluate(async ([b64, w, delay, colors, keep]) => {
        const win = window as any;
        const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
        const h = Math.round((bmp.height / bmp.width) * (w as number));
        const g = new OffscreenCanvas(w as number, h).getContext("2d")!;
        g.imageSmoothingQuality = "high";
        g.drawImage(bmp, 0, 0, w as number, h);
        const { data } = g.getImageData(0, 0, w as number, h);
        const palette = win.G.quantize(data, colors as number, { format: "rgb565" }) as number[][];
        const index = win.G.applyPalette(data, palette, "rgb565") as Uint8Array;
        const none = palette.length;
        palette.push([0, 0, 0]);
        const shown: Uint8Array | null = win.shown;
        const next = new Uint8Array(index.length * 3);
        for (let i = 0; i < index.length; i++) {
          const c = palette[index[i]!]!;
          const k = i * 3;
          if (shown && Math.abs(shown[k]! - data[i * 4]!) < (keep as number) && Math.abs(shown[k + 1]! - data[i * 4 + 1]!) < (keep as number) && Math.abs(shown[k + 2]! - data[i * 4 + 2]!) < (keep as number)) {
            index[i] = none;
            for (let j = 0; j < 3; j++) next[k + j] = shown[k + j]!;
          } else for (let j = 0; j < 3; j++) next[k + j] = c[j]!;
        }
        win.shown = next;
        win.enc.writeFrame(index, w, h, { palette, delay, transparent: true, transparentIndex: none, dispose: 1 });
      }, [f.toString("base64"), width, 1000 / fps, colors, keep] as const);
    const b64 = await page.evaluate(() => {
      const enc = (window as any).enc;
      enc.finish();
      const b: Uint8Array = enc.bytes();
      let s = "";
      for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
      return btoa(s);
    });
    out = Buffer.from(b64, "base64");
    console.log(`${file} : ${width} px, ${colors} couleurs, ${(out.length / 1e6).toFixed(1)} Mo`);
    if (out.length <= max) break;
    // D'abord moins de couleurs, ensuite seulement moins large.
    if (colors > 48) (colors = Math.round(colors * 0.7)), (keep += 3);
    else width = Math.round((width * 0.93) / 2) * 2;
  }
  writeFileSync(file, out);
  await page.close();
  return width;
}
