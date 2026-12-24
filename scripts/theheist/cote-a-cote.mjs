/* Deux tournages de la même scène, image contre image : node scripts/theheist/cote-a-cote.mjs <avant> <après> <sortie> scène… */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { launchBrowser } from "../lib/harness.mjs";

const [before, after, out, ...names] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 640, height: 270 } });
const data = (f) => `data:image/jpeg;base64,${readFileSync(f).toString("base64")}`;
await page.setContent(`<style>body{margin:0;display:flex}div{width:320px;height:270px;overflow:hidden;position:relative}img{position:absolute;left:-80px;height:270px}b{position:absolute;left:10px;top:8px;color:#fff;font:700 17px sans-serif;text-shadow:0 1px 4px #000}</style><div><img id=a><b>Avant</b></div><div><img id=b><b>Maintenant</b></div>`);
for (const name of names)
  for (const f of readdirSync(before).filter((x) => x.startsWith(`${name}-`) && x.endsWith(".jpg"))) {
    await page.evaluate(async ([a, b]) => { for (const [id, src] of [["a", a], ["b", b]]) { const i = document.getElementById(id); i.src = src; await i.decode(); } }, [data(`${before}/${f}`), data(`${after}/${f}`)]);
    writeFileSync(`${out}/${f}`, await page.screenshot({ type: "jpeg", quality: 92 }));
  }
await browser.close();
