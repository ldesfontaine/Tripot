#!/usr/bin/env tsx
/*
 * Endurance : une même page enchaîne des parties complètes des trois jeux et les allers-retours par
 * la salle, sans jamais être rechargée. Après chaque partie, de retour dans la salle, on force le
 * ramasse-miettes et on relève la mémoire. (Attentes par `locator` : un `waitForSelector` garderait
 * une poignée sur l'élément et l'empêcherait d'être libéré.) Le test échoue si une valeur monte sans se stabiliser.
 *
 *   pnpm soak              l'équivalent de 3 h de jeu (temps accéléré, une quinzaine de minutes)
 *   pnpm soak --hours=0.5  version courte
 *   pnpm soak --jeux=theheist,thestick   seulement ces jeux
 *   pnpm soak --real       en durée réelle ; pour la nuit, voir scripts/soak/detached.sh
 */
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { CDPSession } from "playwright-core";
import { GAME_TITLES } from "../../packages/shared/src/index.ts";
import { BotClient } from "../lib/bot-client.ts";
import { JOUR_DE_PAIE, MONOFLOP, autoplay, pilotFight } from "../lib/bots.mjs";
import { click, createRoom, setToLimit, start, withTripot } from "../lib/harness.mjs";
import { installTurbo } from "./turbo.mjs";
import { report, type Sample, type ServerSample } from "./verdict.ts";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}`))?.split("=")[1];
const real = process.argv.includes("--real");
const hours = Number(arg("hours") ?? 3);
const out = arg("out") ?? (real ? "soak-reel" : "soak");
/** Le ping (toutes les 2 s virtuelles) et les coups restent sous les limites de débit du serveur. */
const FACTOR = real ? 1 : 24;
/** Les jeux en temps réel sont menés par le serveur : leur page ne peut pas aller plus vite que lui. */
const STICK_FACTOR = 1;

const ALL = ["monoflop", "jour-de-paie", "thestick", "theheist"] as const;
const GAMES = ALL.filter((g) => !arg("jeux") || arg("jeux")!.split(",").includes(g));
const PREFS = { monoflop: MONOFLOP, "jour-de-paie": JOUR_DE_PAIE } as const;

mkdirSync("e2e-out", { recursive: true });
const samples: Sample[] = [];
const began = new Date();
/** Relevé du serveur par la sonde, ligne à ligne : une par minute en durée réelle. */
const probe = resolve(`e2e-out/${out}-serveur.jsonl`);
rmSync(probe, { force: true });
const serverSamples = (): ServerSample[] => (existsSync(probe) ? readFileSync(probe, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as ServerSample) : []);
/** Le relevé dit toujours où on en est : « En cours », « Terminé » ou « Planté ». */
const write = (end?: { error?: unknown }): boolean => {
  const { ok, text } = report(samples, { began, hours, real, ...(end ? { end: { at: new Date(), ...end } } : {}) }, serverSamples());
  writeFileSync(`e2e-out/${out}.md`, text);
  return ok;
};
let failure: unknown;
write();
let dataDir = "";
const rss = (pid: number) => Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))![1]) / 1024;

/** Photo du tas (SOAK_HEAP=3,12) : à comparer dans les outils de Chromium pour trouver ce qui reste. */
async function heapSnapshot(cdp: CDPSession, file: string): Promise<void> {
  const chunks: string[] = [];
  const add = (e: { chunk: string }) => void chunks.push(e.chunk);
  cdp.on("HeapProfiler.addHeapSnapshotChunk", add);
  await cdp.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false });
  cdp.off("HeapProfiler.addHeapSnapshotChunk", add);
  writeFileSync(file, chunks.join(""));
}

const code = await withTripot(
  "soak",
  async ({ join: enter, invite, hostLink, log, errors, pid }) => {
    const page = await enter("Ana", hostLink, { viewport: { width: 1440, height: 900 }, query: "debug", before: (p) => installTurbo(p, FACTOR) });
    await page.evaluate(() => {
      localStorage.setItem("tripot.qualite", "haute");
      localStorage.setItem("tripot.anim", "lente");
    });
    const link = await createRoom(page, GAMES[0], "Endurance");
    const bots = [await BotClient.join(await invite("Bob"), "Bob", real ? 900 : 20, link), await BotClient.join(await invite("Cleo"), "Cleo", real ? 900 : 20, link)];
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const started = Date.now();
    const virtualHours = () => page.evaluate(() => (window as any).__turbo.virtual() / 3_600_000) as Promise<number>;

    if (process.env.SOAK_DEBUG) setInterval(() => void page.evaluate(() => [(window as any).__turbo.virtual() / 1000 | 0, (window as any).__turbo.frames(), document.querySelector("main")?.dataset.screen, document.querySelector(".turn")?.textContent?.slice(0, 80)]).then((x: unknown) => log("…", JSON.stringify(x))), 5000).unref();
    for (let k = 0; ; k++) {
      const game = GAMES[k % GAMES.length]!;
      await click(page, `[data-game="${game}"]`);
      await page.locator(`[data-game="${game}"].active`).waitFor();
      if (game === "monoflop") await setToLimit(page, "Limite de tours");
      if (game === "monoflop") for (let i = 0; i < 2; i++) await click(page.locator(".field", { hasText: "Limite de tours" }), "button[aria-label=plus]");
      if (game === "jour-de-paie") await setToLimit(page, "Nombre de mois");
      if (game === "thestick") for (const label of ["Durée d'une manche, au plus", "Manches à gagner"]) await setToLimit(page, label);
      if (game === "theheist") for (const label of ["Manches", "Durée d'une manche"]) await setToLimit(page, label);
      if (game === "thestick" || game === "theheist") await page.evaluate((f: number) => (window as any).__turbo.setFactor(f), STICK_FACTOR);
      await start(page);
      if (game === "thestick") {
        await page.waitForFunction(() => !!(window as any).__thestick?.local?.(), null, { timeout: 60_000 });
        await pilotFight(page);
      } else if (game === "theheist") {
        await page.waitForFunction(() => !!(window as any).__heist?.local?.(), null, { timeout: 60_000 });
        await page.evaluate(() => (window as any).__heist.press("up", true));
      } else {
        await page.locator(".seat:nth-child(3)").first().waitFor({ timeout: 60_000 });
        await page.evaluate(autoplay, PREFS[game].map((r: RegExp) => [r.source, r.flags]));
      }
      await page.locator(".podium:not([hidden])").first().waitFor({ timeout: real ? 3_600_000 : 300_000 });
      const gpu = await page.evaluate(() => (window as any).tripotPerf());
      await page.evaluate((f: number) => (window as any).__turbo.setFactor(f), FACTOR);
      await click(page, game === "theheist" ? ".podium [data-back]" : ".podium button");
      await page.locator(".room").first().waitFor();
      await page.waitForTimeout(400);

      for (let i = 0; i < 3; i++) await cdp.send("HeapProfiler.collectGarbage");
      if (process.env.SOAK_HEAP?.split(",").includes(String(k + 1))) await heapSnapshot(cdp, `e2e-out/tas-${k + 1}.heapsnapshot`);
      const { metrics } = await cdp.send("Performance.getMetrics");
      const m = Object.fromEntries(metrics.map((x: { name: string; value: number }) => [x.name, x.value]));
      const alive = await page.evaluate(() => (window as any).__turbo.alive());
      const s: Sample = {
        game: GAME_TITLES[game],
        round: k + 1,
        realMin: (Date.now() - started) / 60_000,
        virtualH: await virtualHours(),
        heapMo: m.JSHeapUsedSize! / 1_048_576,
        nodes: m.Nodes!,
        listeners: m.JSEventListeners!,
        ...alive,
        geometries: gpu.geometries,
        textures: gpu.textures,
        calls: gpu.calls,
        triangles: gpu.triangles,
        cpuMs: gpu.cpu,
        serverMo: rss(pid()),
        stateKo: statSync(join(dataDir, "state.json")).size / 1024,
      };
      samples.push(s);
      // Réécrit à chaque partie : une coupure ne fait perdre que la partie en cours.
      writeFileSync(`e2e-out/${out}.json`, JSON.stringify(samples, null, 1));
      write();
      log(`${String(s.round).padStart(3)} ${s.game.padEnd(12)} ${s.virtualH.toFixed(2)} h jouées (${s.realMin.toFixed(1)} min), tas ${s.heapMo.toFixed(1)} Mo, DOM ${s.nodes}, écouteurs ${s.listeners}, minuteries ${s.timers}, WebGL ${s.contexts}, géométries ${s.geometries}, textures ${s.textures}, serveur ${s.serverMo.toFixed(0)} Mo`);
      if (errors.length) throw new Error("erreur dans la page");
      if (s.virtualH >= hours && k % GAMES.length === GAMES.length - 1) break;
    }
    for (const b of bots) b.close();
  },
  { seed: (d: string) => (dataDir = d), needLink: true, nodeArgs: ["-r", resolve("scripts/soak/probe.cjs")], env: { SOAK_PROBE: probe, SOAK_PROBE_MS: real ? "60000" : "5000" }, root: process.env.SOAK_ROOT ?? ".", failed: (e: unknown) => (failure = e) },
);
const ok = write(code ? { error: failure ?? "cause inconnue" } : {});
console.log(readFileSync(`e2e-out/${out}.md`, "utf8"));
process.exit(ok ? 0 : 1);
