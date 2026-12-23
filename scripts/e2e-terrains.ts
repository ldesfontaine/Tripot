/*
 * Terrains à la graine, dans un vrai navigateur : la page, qui ne reçoit qu'un texte, construit au pixel près
 * le terrain du serveur, le dessine dans le budget, et personne n'y meurt au départ.
 * Prérequis : pnpm build. Usage : tsx scripts/e2e-terrains.ts [terrains par famille]
 */
import { mkdirSync } from "node:fs";
import { Act, Drawing, FAMILY_IDS, arenaOf } from "../packages/shared/src/index.ts";
import { OUT, launchBrowser } from "./lib/harness.mjs";
import { stickStage } from "./lib/stick-stage.ts";

const EACH = Number(process.argv[2] ?? 3);
let a = 20261223;
const random = (n: number) => (a = (a * 48271) % 2147483647) % n;
const ids = FAMILY_IDS.flatMap((f) => {
  const d = new Drawing(random, 4, f);
  return Array.from({ length: EACH }, () => d.take());
});
mkdirSync(OUT, { recursive: true });
const browser = await launchBrowser();
const s = await stickStage(browser, ids[0]!, ["Ana", "Bob", "Cleo", "Dan"], { width: 1366, height: 768, robots: false, settings: { events: "aucun", lives: 1 } });
const faults: string[] = [];
let [most, calls] = [0, 0];
for (const [k, id] of ids.entries()) {
  if (k) await s.move(id);
  await s.play(50);
  const [seen, perf] = await s.page.evaluate(() => {
    const w = window as unknown as { __thestick: { terrain(): string }; tripotPerf(): { triangles: number; calls: number } };
    return [w.__thestick.terrain(), w.tripotPerf()] as const;
  });
  if (seen !== JSON.stringify(arenaOf({ arena: id }))) faults.push(`${id} : la page n'a pas le terrain du serveur`);
  if (s.world.fighters.some((f) => f.act === Act.Dead || f.lives < 1)) faults.push(`${id} : mort au départ`);
  most = Math.max(most, perf.triangles);
  calls = Math.max(calls, perf.calls);
  if (k % EACH === 0) await s.page.screenshot({ path: `${OUT}/terrain-${id.split(".")[0]}.png` });
}
await s.close();
await browser.close();
if (most > 20_000 || calls > 40) faults.push(`trop lourd : ${most} triangles, ${calls} appels de dessin`);
console.log(`[e2e:terrains] ${ids.length} terrains identiques des deux côtés, ${most} triangles au plus, ${calls} appel de dessin`);
if (faults.length) console.error(faults.join("\n"));
process.exit(faults.length ? 1 : 0);
