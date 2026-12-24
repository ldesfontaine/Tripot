#!/usr/bin/env tsx
/*
 * Une course à vitesse constante avance-t-elle d'autant à chaque image ? Vraies minuteries de Chrome, travail par image simulé.
 *   tsx scripts/theheist/cadence.ts [travail par image, ms : 2,6,11] [période de la minuterie des gestes, ms : 8]
 * « avant » : la place à l'écran vient de la dernière minuterie passée ; « après » : de l'heure de l'image elle-même.
 */
import { launchBrowser } from "../lib/harness.mjs";

const loads = (process.argv[2] ?? "2,6,11").split(",").map(Number);
const every = Number(process.argv[3] ?? 8);
const browser = await launchBrowser();
const page = await browser.newPage();
await page.setContent("<canvas></canvas>");
await page.evaluate("globalThis.__name = (f) => f");
console.log("| Travail par image | Façon | Écart moyen d'avance, par image | 95 % des images sous |\n|---|---|---|---|");
for (const load of loads) {
  const r = await page.evaluate(([work, every]) => new Promise<Record<string, [number, number]>>((ok) => {
    const TICK = 1000 / 60;
    let acc = 0, ticks = 0, last = performance.now();
    const step = (now: number): void => { acc += now - last; last = now; while (acc >= TICK) (acc -= TICK), ticks++; };
    const timer = setInterval(() => step(performance.now()), every);
    const rows: [t: number, old: number, fresh: number][] = [];
    const draw = (now: number): void => {
      const old = ticks + Math.min(1, acc / TICK);
      // Même minuterie, mais l'avance se lit à l'heure de l'image.
      const fresh = ticks + (acc + now - last) / TICK;
      rows.push([now, old * TICK, fresh * TICK]);
      const end = performance.now() + work * (0.7 + Math.random() * 0.6);
      while (performance.now() < end);
      if (rows.length < 420) return void requestAnimationFrame(draw);
      clearInterval(timer);
      const out: Record<string, [number, number]> = {};
      for (const [name, k] of [["avant", 1], ["après", 2]] as const) {
        const e = rows.slice(60).map((q, i, all) => (i ? Math.abs(q[k] - all[i - 1]![k] - (q[0] - all[i - 1]![0])) : 0)).slice(1).sort((a, b) => a - b);
        out[name] = [e.reduce((a, b) => a + b, 0) / e.length, e[Math.floor(e.length * 0.95)]!];
      }
      ok(out);
    };
    requestAnimationFrame(draw);
  }), [load, every] as const);
  // À 5,6 m/s, une milliseconde d'écart fait 5,6 mm.
  for (const k of ["avant", "après"]) console.log(`| ${load} ms | ${k} | ${r[k]![0].toFixed(2)} ms, ${(r[k]![0] * 0.56).toFixed(1)} cm à la course | ${r[k]![1].toFixed(2)} ms, ${(r[k]![1] * 0.56).toFixed(1)} cm |`);
}
await browser.close();
