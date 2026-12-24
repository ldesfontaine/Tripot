#!/usr/bin/env tsx
/*
 * Regarder TheHeist dans la vraie page : une partie à deux, l'autre immobile, des captures à la demande.
 *   pnpm build && tsx scripts/theheist/voir.ts [--map=rue] [--q=moyenne] [--out=/tmp/th] [--w=1280 --h=720] [--at="x,y,yaw,pitch[,objet]" …] [--dessus]
 * `--at` pose le joueur (le serveur de cet essai obéit à une aide de mise en place, absente du jeu).
 */
import { mkdirSync } from "node:fs";
import { BotClient } from "../lib/bot-client.ts";
import { click, createRoom, start, withTripot } from "../lib/harness.mjs";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const out = arg("out", "/tmp/th");
mkdirSync(out, { recursive: true });
const code = await withTripot("theheist", async ({ join, invite, hostLink, log }) => {
  const page = await join("Ana", hostLink, { query: "debug", viewport: { width: Number(arg("w", "1280")), height: Number(arg("h", "720")) }, before: (p) => p.addInitScript((v) => localStorage.setItem("tripot.qualite", v), arg("q", "moyenne")) });
  const link = await createRoom(page, "theheist");
  const names = { rue: "Rue", casino: "Casino", metro: "Métro", hasard: "Au hasard" } as Record<string, string>;
  await click(page, `.seg:text-is("${names[arg("map", "rue")]}")`);
  (await BotClient.join(await invite("Max"), "Max", 0, link)).still = true;
  await start(page);
  await page.waitForFunction(() => !!(window as any).__heist?.local(), null, { timeout: 60_000 });
  await page.waitForTimeout(3500);
  let n = 0;
  const shot = async (name: string) => {
    await page.screenshot({ path: `${out}/${name}.png` });
    log(name, JSON.stringify(await page.evaluate(() => { const s = (window as any).__heist.scene(); const me = (window as any).__heist.local(); const p = (window as any).tripotPerf(); return { phase: s.phase, me: [me.x, me.y, me.z].map((v: number) => +v.toFixed(1)), k: me.k, seen: s.actors.filter((a: any) => a.seen).length, objets: s.things.length, appels: p.calls, triangles: p.triangles, cpu: +p.cpu.toFixed(1) }; })));
  };
  await shot(`${arg("map", "rue")}-0`);
  for (const step of arg("gestes", "").split(";").filter(Boolean)) {
    const [what, ms = "300", b = "0"] = step.trim().split(/\s+/);
    if (what === "photo") await shot(`${arg("map", "rue")}-${++n}`);
    else if (what === "regarde") await page.evaluate(([y, p]) => (window as any).__heist.turn(y, p), [Number(ms), Number(b)] as const);
    else if (what === "attends") await page.waitForTimeout(Number(ms));
    else if (what === "dessus") await page.evaluate(() => ((window as any).__heist.stage().above = true));
    else {
      await page.evaluate((a) => (window as any).__heist.press(a, true), what!);
      await page.waitForTimeout(Number(ms));
      await page.evaluate((a) => (window as any).__heist.press(a, false), what!);
    }
  }
});
process.exit(code);
