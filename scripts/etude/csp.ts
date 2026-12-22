#!/usr/bin/env tsx
/*
 * Étude 3D : ce que la CSP du site permet vraiment, essayé dans Chromium avec l'en-tête exact du serveur, puis avec chaque assouplissement.
 *   tsx scripts/etude/csp.ts
 */
import { createServer } from "node:http";
import { CSP } from "../../apps/server/src/http.ts";
import { launchBrowser } from "../lib/harness.mjs";

const CAS: Record<string, string> = {
  "aujourd'hui": CSP,
  "+ 'wasm-unsafe-eval'": CSP.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'"),
  "+ worker-src blob:": `${CSP}; worker-src 'self' blob:`,
  "+ script-src blob:": CSP.replace("script-src 'self'", "script-src 'self' blob:"),
  "+ img-src blob:": CSP.replace("img-src 'self'", "img-src 'self' blob:"),
};
const PAGE = `<!doctype html><title>csp</title><canvas></canvas><script type="module" src="/essai.js"></script>`;
const ESSAI = `
const oui = async (f) => { try { await f(); return "oui"; } catch (e) { return "non"; } };
const VIDE = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0);
const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const charge = (src) => new Promise((ok, non) => { const i = new Image(); i.onload = ok; i.onerror = non; i.src = src; });
const ouvrier = (u, o) => new Promise((ok, non) => { const w = new Worker(u, o); w.onmessage = ok; w.onerror = non; setTimeout(non, 1500); });
const gl = document.querySelector("canvas").getContext("webgl2");
window.r = {
  "WebAssembly": await oui(() => WebAssembly.compile(VIDE)),
  "eval": await oui(() => (0, eval)("1")),
  "script depuis blob: (Unity)": await oui(() => import(URL.createObjectURL(new Blob(["export default 1"], { type: "text/javascript" })))),
  "image depuis blob: (GLTFLoader)": await oui(() => charge(URL.createObjectURL(new Blob([png], { type: "image/png" })))),
  "ouvrier depuis blob: (KTX2Loader, Draco)": await oui(() => ouvrier(URL.createObjectURL(new Blob(["postMessage(1)"], { type: "text/javascript" })))),
  "ouvrier depuis un fichier du site": await oui(() => ouvrier("/ouvrier.js", { type: "module" })),
  "fetch puis createImageBitmap": await oui(async () => createImageBitmap(await (await fetch("/point.png")).blob())),
  "décompression gzip du navigateur": await oui(async () => new Response(new Blob([png]).stream().pipeThrough(new CompressionStream("gzip")).pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()),
  "texture BC5 envoyée à la carte": await oui(() => { if (!gl.getExtension("EXT_texture_compression_rgtc")) throw 0; gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.compressedTexImage2D(gl.TEXTURE_2D, 0, 0x8dbd, 4, 4, 0, new Uint8Array(16)); if (gl.getError()) throw 0; }),
  "texture BC7 envoyée à la carte": await oui(() => { if (!gl.getExtension("EXT_texture_compression_bptc")) throw 0; gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.compressedTexImage2D(gl.TEXTURE_2D, 0, 0x8e8c, 4, 4, 0, new Uint8Array(16)); if (gl.getError()) throw 0; }),
};`;
let csp = CSP;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const server = createServer((q, r) => {
  const [type, corps] = q.url === "/essai.js" ? ["text/javascript", ESSAI] : q.url === "/ouvrier.js" ? ["text/javascript", "postMessage(1)"] : q.url === "/point.png" ? ["image/png", png] : ["text/html", PAGE];
  r.writeHead(200, { "Content-Type": type, "Content-Security-Policy": csp, "X-Content-Type-Options": "nosniff", "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Resource-Policy": "same-origin" }).end(corps);
}).listen(0, "127.0.0.1");
await new Promise((ok) => server.once("listening", ok));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
const browser = await launchBrowser();
try {
  const table: Record<string, Record<string, string>> = {};
  for (const [nom, v] of Object.entries(CAS)) {
    csp = v;
    const page = await (await browser.newContext()).newPage();
    await page.goto(base);
    await page.waitForFunction(() => (window as any).r, null, { timeout: 15_000 });
    for (const [k, ok] of Object.entries(await page.evaluate(() => (window as any).r as Record<string, string>))) (table[k] ??= {})[nom] = ok;
    await page.context().close();
  }
  console.table(table);
} finally {
  await browser.close();
  server.close();
}
