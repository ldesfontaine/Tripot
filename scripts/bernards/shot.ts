#!/usr/bin/env tsx
/*
 * Regarder le jeu surprise : une partie dans Chromium, un robot aux commandes, des captures à intervalle.
 * Usage : pnpm build && tsx scripts/bernards/shot.ts [--n=4] [--every=6] [--q=haute] [--night=1] [--w=1280] [--h=800]
 */
import { mkdirSync } from "node:fs";
import { createRoom, start, withTripot } from "../lib/harness.mjs";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const out = arg("out", "docs/surprise/captures");
mkdirSync(out, { recursive: true });
const code = await withTripot("surprise", async ({ join, hostLink, log }) => {
  const q = arg("q", "haute");
  const page = await join("Ana", hostLink, { query: "debug", viewport: { width: Number(arg("w", "1280")), height: Number(arg("h", "800")) }, before: (p) => p.addInitScript((v) => localStorage.setItem("tripot.qualite", v), q) });
  await createRoom(page, "bernards");
  await start(page);
  await page.waitForFunction(() => !!(window as any).__bernards?.scene(), null, { timeout: 60_000 });
  await page.screenshot({ path: `${out}/0-debut.png` });
  if (arg("auto", "1") === "1") await page.evaluate(() => (window as any).__bernards.autopilot(true));
  for (let k = 1; k <= Number(arg("n", "4")); k++) {
    await page.waitForTimeout(Number(arg("every", "6")) * 1000);
    await page.screenshot({ path: `${out}/${k}.png` });
    log(k, JSON.stringify(await page.evaluate(() => ({ perf: (window as any).tripotPerf(), me: ((l) => l && { x: l.x.toFixed(1), y: l.y.toFixed(1), shell: l.shell })((window as any).__bernards.local()), total: (window as any).__bernards.scene().total }))));
  }
}, { env: process.env.LAG ? { TRIPOT_LAG_MS: process.env.LAG, TRIPOT_JITTER_MS: "15", TRIPOT_LOSS: "0.02" } : {} });
process.exit(code);
