#!/usr/bin/env tsx
/*
 * Les nouvelles matières quand quelque chose manque : carte sans BC5, téléchargement coupé, carte graphique perdue puis rendue. À chaque fois,
 * la même vue du casino doit revenir.   tsx scripts/theheist/pannes.ts [dossier]
 */
import { mkdirSync } from "node:fs";
import { blind } from "../lib/tape.mjs";
import { studio } from "./plateau.ts";

const out = process.argv[2] ?? "e2e-out/pannes";
mkdirSync(out, { recursive: true });
const st = await studio();
let bad = 0;
const check = (name: string, ok: boolean, more = ""): void => ((bad += ok ? 0 : 1), console.log(`${ok ? "bon " : "RATÉ"} ${name} ${more}`));
try {
  const s = await st.open({ map: "casino", names: ["Ana"], play: true, calm: true, quality: "basse", width: 960, height: 540, learned: ["objet", "vitrine", "issue", "leurre", "tourne", "tir", "scanner", "fumee"] });
  await s.page.evaluate(() => Object.assign((window as any).__world.actors[0].body, { x: 32, y: 19, z: 0, vx: 0, vy: 0, yaw: 2.57, face: 2.57 }));
  await s.look(2.57, -0.16);
  const ready = (): Promise<boolean> => s.page.evaluate(() => !!(window as any).__heist.stage().surface?.sheets.ready);
  const probed = (): Promise<boolean> => s.page.evaluate(() => (window as any).__heist.stage().surface?.uniforms.uProbeK.value.y === 1);
  const wait = async (): Promise<void> => {
    for (let i = 0; i < 40 && !((await ready()) && (await probed())); i++) await s.page.waitForTimeout(300), await s.run(100, 50);
    // La sonde vient d'être prise à l'aveugle : on la reprend en dessinant pour de vrai.
    await blind(s.page, false);
    await s.page.evaluate(() => { const g = (window as any).__heist; g.stage().probe(g.scene()); });
    await blind(s.page, true);
    await s.run(400, 100);
  };
  /** Clarté moyenne et contraste fin de l'image. */
  const shot = async (name: string): Promise<[number, number]> => {
    const png = await s.page.screenshot({ path: `${out}/${name}.png` });
    return s.page.evaluate(async (src) => {
      const i = await createImageBitmap(await (await fetch(src)).blob());
      const c = new OffscreenCanvas(i.width, i.height).getContext("2d")!;
      c.drawImage(i, 0, 0);
      const d = c.getImageData(0, 90, i.width, i.height - 180).data;
      let [sum, edge] = [0, 0];
      for (let k = 4; k < d.length; k += 4) (sum += d[k + 1]!), (edge += Math.abs(d[k + 1]! - d[k - 3]!));
      return [sum / (d.length / 4), edge / (d.length / 4)] as [number, number];
    }, `data:image/png;base64,${png.toString("base64")}`);
  };
  const same = (a: [number, number], b: [number, number]): boolean => Math.abs(a[0] - b[0]) < 1 && Math.abs(a[1] - b[1]) < 0.35;
  const text = (a: [number, number]): string => `clarté ${a[0].toFixed(1)}, détail ${a[1].toFixed(2)}`;
  await wait();
  await s.run(4000, 200);
  const ref = await shot("normal");
  check("cas normal", (await ready()) && (await probed()), text(ref));

  await s.page.evaluate(() => { const g = (window as any).__heist.stage(); g.renderer.forceContextLoss(); });
  await s.page.waitForTimeout(300);
  await s.run(200, 50);
  await s.page.evaluate(() => (window as any).__heist.stage().renderer.forceContextRestore());
  await s.page.waitForTimeout(600);
  await s.run(300, 50);
  await wait();
  const back = await shot("carte-rendue");
  check("carte graphique perdue puis rendue", same(ref, back), text(back));

  await s.page.route("**/sheets/*.webp*", (r) => r.abort());
  const reopen = (bc5: boolean): Promise<void> => s.page.evaluate((bc5) => {
    const g = (window as any).__heist.stage();
    const has = Object.getPrototypeOf(g).__has ?? (Object.getPrototypeOf(g).__has = g.renderer.extensions.has);
    g.renderer.extensions.has = (n: string) => (bc5 || n !== "EXT_texture_compression_rgtc") && has(n);
    g.surface?.dispose();
    g.surface = null;
    g.applyMatter();
  }, bc5);
  await reopen(true);
  await s.run(200, 50);
  await s.page.waitForTimeout(2500);
  const cut = await ready();
  await s.page.unroute("**/sheets/*.webp*");
  await s.run(4300, 100);
  await wait();
  const late = await shot("telechargement-repris");
  check("téléchargement coupé puis repris", !cut && same(ref, late), text(late));

  await reopen(false);
  await s.run(200, 50);
  await wait();
  const plain = await shot("sans-bc5");
  const [bytes, format] = await s.page.evaluate(() => { const x = (window as any).__heist.stage().surface.sheets; return [x.bytes, x.relief.value.isCompressedArrayTexture ? "BC5" : "à plat"] as const; });
  check("sans BC5", format === "à plat" && same(ref, plain), `${text(plain)}, ${(bytes / 1e6).toFixed(1)} Mo ${format}`);
} finally {
  await st.close();
}
process.exit(bad ? 1 : 0);
