#!/usr/bin/env tsx
/*
 * Combien d'images un plateau dessine après un coup, avant de se taire, et lesquelles : entières, ou à décor gardé (backdrop.ts). Et ce que coûte une
 * souris promenée dessus. Les pixels ne sont pas calculés : on compte, on ne chronomètre pas une carte graphique.
 * Usage : pnpm build && tsx scripts/mesures-decor.ts [monoflop|jour-de-paie] [haute|moyenne|basse] [--root=dossier]
 */
import type { JourDePaie, MonoFlop } from "../packages/shared/src/index.ts";
import { withTripot } from "./lib/harness.mjs";
import { jourDePaieStep, monoflopStep } from "./lib/robots.ts";
import { beJoueur, writeScene } from "./lib/stage.ts";
import { blind, installBlinds } from "./lib/tape.mjs";

/* eslint-disable @typescript-eslint/no-explicit-any */
const [game = "monoflop", quality = "haute"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const root = process.argv.find((a) => a.startsWith("--root="))?.slice(7);
const names = ["Ana", "Bob", "Cleo", "Dan"];
const seed = (d: string) =>
  game === "monoflop"
    ? writeScene<MonoFlop.MState>(d, { game: "monoflop", names, seed: 7, settings: { idleSec: 0 }, step: monoflopStep, until: (s) => s.round >= 14 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" })
    : writeScene<JourDePaie.JState>(d, { game: "jour-de-paie", names, seed: 7, settings: { idleSec: 0 }, step: jourDePaieStep, until: (s) => s.month >= 2 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" });

interface Tally { entières: number; gardées: number; photos: number; triangles: number; appels: number; durée: number }
const code = await withTripot("décor", async ({ browser, base }) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.addInitScript("globalThis.__name ??= (f) => f");
  await installBlinds(page);
  await page.addInitScript(() => void ((window as any).__blind = true));
  await beJoueur(page, base, 0, { "tripot.qualite": quality, "tripot.anim": "normale" });
  await page.goto(`${base}/?debug`);
  await page.waitForFunction(() => !!(window as any).__plateau, null, { timeout: 60_000, polling: 100 });
  await blind(page, true);
  await page.locator(".pause-veil button").first().dispatchEvent("click");
  await page.evaluate(() => {
    const w = window as any;
    const { board } = w.__plateau;
    const zero = (): Tally => ({ entières: 0, gardées: 0, photos: 0, triangles: 0, appels: 0, durée: 0 });
    w.__tally = zero();
    w.__zero = () => (w.__tally = zero());
    const draw = board.draw.bind(board);
    board.draw = () => {
      const was = !!board.kept;
      draw();
      const t = w.__tally as Tally;
      if (board.posed && board.backdrop) t.gardées++, was || t.photos++;
      else t.entières++;
      const { calls, triangles } = board.renderer.info.render;
      t.triangles += triangles;
      t.appels += calls;
    };
  });
  /** Laisse le plateau se taire, puis rend le compte. */
  const until = () =>
    page.evaluate(async () => {
      const w = window as any;
      const t0 = performance.now();
      while ((w.__plateau.busy() || w.__plateau.board.looping) && performance.now() - t0 < 40_000) await new Promise((r) => setTimeout(r, 50));
      return { ...(w.__tally as Tally), durée: (performance.now() - t0) / 1000 };
    });
  await until();
  const rows: [string, Tally][] = [];
  await page.evaluate((game) => {
    const w = window as any;
    w.__zero();
    const v = w.__plateau.view();
    const p = v.players[0];
    const from = p.pos;
    p.pos = game === "monoflop" ? (from + 9) % 38 : from > 18 ? from - 9 : from + 9;
    w.__plateau.play(v, [{ e: "move", p: p.id, from, to: p.pos, steps: 9 }]);
  }, game);
  // D'abord l'action, puis ce qui la suit : la caméra qui rentre, la mer qui s'apaise.
  await page.waitForFunction(() => !(window as any).__plateau.busy(), null, { timeout: 60_000, polling: 20 });
  rows.push(["un trajet de neuf cases", await page.evaluate(() => ({ ...(window as any).__tally }))]);
  await page.evaluate(() => (window as any).__zero());
  rows.push(["après, jusqu'au silence", await until()]);
  await page.evaluate(() => (window as any).__zero());
  // Une souris qui flâne quatre secondes sur le plateau, d'une case à l'autre, puis s'arrête.
  for (let k = 0; k < 40; k++) {
    await page.mouse.move(720 + Math.cos(k / 6) * 430, 430 + Math.sin(k / 6) * 260);
    await page.waitForTimeout(100);
  }
  rows.push(["une souris qui flâne 4 s", await until()]);
  const memory = await page.evaluate(() => {
    const { board } = (window as any).__plateau;
    const bytes = (t: any): number => (t ? t.width * t.height * ((t.texture.type === 1016 ? 8 : 4) * (1 + (t.samples || 0)) + (t.depthTexture ? 4 * (1 + (t.samples || 0)) : 0)) : 0);
    const p = board.post;
    return { pixels: board.quality.pixels, chaîne: p ? [p.scenePass, p.ao, p.aoBlur, p.bloomA, p.bloomB].reduce((n: number, t: any) => n + bytes(t), 0) / 2 ** 20 : 0, photo: bytes(board.backdrop?.photo) / 2 ** 20 };
  });
  const n = (v: number, d = 0) => v.toLocaleString("fr-FR", { maximumFractionDigits: d });
  console.log(`\n${game}, ${quality}${root ? ` (${root})` : ""}`);
  console.log("| Moment | Images entières | À décor gardé (dont photos) | Triangles | Appels |\n|---|---:|---:|---:|---:|");
  for (const [k, t] of rows) console.log(`| ${k} | ${t.entières} | ${t.gardées} (${t.photos}) | ${n(t.triangles / 1e6, 1)} M | ${n(t.appels)} |`);
  console.log(`${n(memory.pixels)} pixels ; cibles de rendu ${n(memory.chaîne, 1)} Mo, photo ${n(memory.photo, 1)} Mo.`);
}, { seed, ...(root ? { root } : {}) });
process.exit(code);
