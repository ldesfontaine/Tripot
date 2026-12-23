#!/usr/bin/env tsx
/*
 * Planches d'animation : rejoue un événement dans la vraie page, à horloge virtuelle, et range ses images
 * dans une planche (une vignette toutes les `pas` millisecondes). Sert à juger chaque animation à l'œil.
 * Usage : pnpm build && tsx scripts/planches.ts <monoflop|jour-de-paie> [noms…] [--root=dossier] [--qualite=haute]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import type { Browser, Page } from "playwright-core";
import { withTripot } from "./lib/harness.mjs";
import { openPlateau } from "./lib/plateau.ts";
import { JDP, MONOFLOP, seedTakes, type Hook, type Take } from "./lib/takes.ts";
import { blind, skip, step } from "./lib/tape.mjs";

async function sheet(browser: Browser, frames: { t: number; jpg: Buffer }[], file: string, w: number): Promise<void> {
  const p = await browser.newPage({ viewport: { width: (w + 4) * Math.min(6, frames.length) + 4, height: 700 } });
  await p.setContent(`<body style="margin:0;background:#1b1420;display:grid;grid-template-columns:repeat(${Math.min(6, frames.length)},${w}px);gap:4px;padding:4px;width:max-content;font:12px sans-serif;color:#fff">${frames.map((f) => `<div style="position:relative"><img width="${w}" src="data:image/jpeg;base64,${f.jpg.toString("base64")}"><b style="position:absolute;left:4px;top:2px;text-shadow:0 0 3px #000">${f.t}</b></div>`).join("")}`);
  await p.waitForFunction(() => [...document.images].every((i) => i.complete));
  await p.screenshot({ path: file, fullPage: true, type: "jpeg", quality: 82 });
  await p.close();
}

async function film<V, E>(browser: Browser, page: Page, name: string, take: Take<V, E>, dir: string, width: number): Promise<void> {
  const view = (await page.evaluate(() => (window as unknown as Hook).__plateau.view())) as V;
  // Le premier rôle revient au joueur local : ses traits de crayon, ses comptes.
  if (take.from) {
    take.from(view);
    await page.evaluate((v) => (window as unknown as Hook).__plateau.play(v, []), view);
    await skip(page, 4000, 90);
  }
  const events = take.act(view);
  await page.evaluate(([v, e]) => (window as unknown as Hook).__plateau.play(v, e as unknown[]), [view, events] as const);
  const frames: { t: number; jpg: Buffer }[] = [];
  for (let t = 0; t < take.ms; t += take.every) {
    // Les animations vivent au rythme d'un écran lent, la vignette est prise au bout du pas.
    const n = Math.max(1, Math.round(take.every / 34));
    await blind(page, true);
    for (let k = 1; k < n; k++) await step(page, take.every / n);
    await blind(page, false);
    await step(page, take.every / n);
    frames.push({ t: t + take.every, jpg: await page.screenshot({ type: "jpeg", quality: 88 }) });
  }
  if (frames.length === 1) writeFileSync(`${dir}/${name}.jpg`, frames[0]!.jpg);
  else await sheet(browser, frames, `${dir}/${name}.jpg`, width);
}

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => a.slice(2).split("=") as [string, string]));
const [game = "monoflop", ...names] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const takes = (game === "monoflop" ? MONOFLOP : JDP) as Record<string, Take<unknown, unknown>>;
const seed = (d: string) => seedTakes(game === "monoflop" ? "monoflop" : "jour-de-paie", d, flags.six ? ["Ana", "Bob", "Cleo", "Dan", "Eve", "Fred"] : undefined);
const dir = flags.out ?? `e2e-out/planches/${game}`;
mkdirSync(dir, { recursive: true });
const code = await withTripot("planches", async ({ browser, base, log }) => {
  const viewport = { width: Number(flags.large ?? 1120), height: Number(flags.haut ?? 700) };
  const page = await openPlateau(browser, base, { viewport, scale: Number(flags.echelle ?? 0.5), query: "debug", faceless: !flags.visages, prefs: { "tripot.qualite": flags.qualite ?? "basse", "tripot.anim": flags.anim ?? "normale" } });
  const start = await page.evaluate(() => (window as unknown as Hook).__plateau.view());
  for (const name of names.length ? names : Object.keys(takes)) {
    const t0 = Date.now();
    await film(browser, page, name, takes[name]!, dir, Number(flags.vignette ?? 320));
    // Retour à la position de départ : une vue sans événement s'applique d'un coup.
    await skip(page, 9000, 90);
    await page.evaluate((v) => (window as unknown as Hook).__plateau.play(v, []), start);
    await skip(page, 4000, 90);
    log(name, `${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
}, { seed, ...(flags.root ? { root: flags.root } : {}) });
process.exit(code);
