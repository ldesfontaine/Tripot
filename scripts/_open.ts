import { withTripot } from "./lib/harness.mjs";
import { seedTakes } from "./lib/takes.ts";
import { beJoueur } from "./lib/stage.ts";
import { installBlinds } from "./lib/tape.mjs";
await withTripot("open", async ({ browser, base }: any) => {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  await installBlinds(page); await page.addInitScript(() => {
    (window as any).__blind = true; (window as any).__t = {};
    const P = WebGL2RenderingContext.prototype as any;
    for (const k of Object.getOwnPropertyNames(P)) { let d; try { d = Object.getOwnPropertyDescriptor(P, k); } catch { continue; } if (typeof d?.value !== "function") continue; const f = d.value; P[k] = function (...a: any[]) { const t = performance.now(); const r = f.apply(this, a); const e = performance.now() - t; const s = ((window as any).__t[k] ??= { n: 0, ms: 0 }); s.n++; s.ms += e; return r; }; }
    const C = CanvasRenderingContext2D.prototype as any;
    for (const k of ["getImageData", "putImageData"]) { const f = C[k]; C[k] = function (...a: any[]) { const t = performance.now(); const r = f.apply(this, a); const s = ((window as any).__t[k] ??= { n: 0, ms: 0 }); s.n++; s.ms += performance.now() - t; return r; }; }
    const log = (n: string) => console.log("T", n, performance.now().toFixed(0));
    new MutationObserver(() => { if (document.querySelector(".table") && !(window as any).a) { (window as any).a = 1; log("table"); void document.fonts.ready.then(() => log("fonts")); } if (document.querySelector(".table-stage canvas") && !(window as any).b) { (window as any).b = 1; log("canvas"); requestAnimationFrame(() => { log("raf1"); requestAnimationFrame(() => log("raf2")); }); setTimeout(() => log("t0"), 0); } }).observe(document, { childList: true, subtree: true });
  });
  page.on("console", (m: any) => m.text().startsWith("T") && console.log(m.text()));
  await beJoueur(page, base, 0, { "tripot.qualite": "basse" });
  await page.goto(`${base}/?debug`);
  await page.waitForFunction(() => !!(window as any).__plateau, null, { timeout: 90000, polling: 100 });
  console.log(await page.evaluate(() => Object.entries((window as any).__t).sort((a: any, b: any) => b[1].ms - a[1].ms).slice(0, 8).map(([k, v]: any) => `${k} ${v.n}x ${v.ms.toFixed(0)} ms`).join("\n") + "\nfin " + performance.now().toFixed(0)));
}, { seed: (d: string) => seedTakes("monoflop", d) } as any);
process.exit(0);
