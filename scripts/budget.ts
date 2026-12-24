#!/usr/bin/env tsx
/*
 * Budget par image de chaque jeu, mesuré en pleine action sur la build de production ; les plateaux 3D le
 * sont à chaque cran de qualité, le plus bas visant un laptop à puce graphique intégrée.
 * Les pixels ne sont pas calculés (pas de carte graphique ici) : on mesure ce que le code coûte au
 * processeur et ce qu'il envoie à la carte. Le script échoue si un budget est dépassé.
 * Usage : pnpm build && pnpm budget [jeu] [lieu] [--avant : anciennes matières de TheHeist]
 */
import { cpus, loadavg } from "node:os";
import type { Page } from "playwright-core";
import { GAME_TITLES, type JourDePaie, type MonoFlop } from "../packages/shared/src/index.ts";
import { BotClient } from "./lib/bot-client.ts";
import { pilotFight } from "./lib/bots.mjs";
import { createRoom, start, withTripot } from "./lib/harness.mjs";
import { jourDePaieStep, monoflopStep } from "./lib/robots.ts";
import { beJoueur, writeScene } from "./lib/stage.ts";
import { blind, installBlinds } from "./lib/tape.mjs";
import { autopilot } from "./theheist/pilote.ts";

interface Perf { fps: number; cpu: number; /** Le meilleur des relevés : celui que le reste de la machine a le moins gêné. */ best?: number; cpuMax: number; calls: number; triangles: number; geometries: number; textures: number }
type Quality = "haute" | "moyenne" | "basse";
interface Budget { cpu: number; calls: number; triangles: number }
const BUDGET: Record<"monoflop" | "jour-de-paie" | "theheist", { full: Budget; low: Budget }> & { thestick: Budget } = {
  monoflop: { full: { cpu: 6, calls: 300, triangles: 850_000 }, low: { cpu: 6, calls: 200, triangles: 350_000 } },
  "jour-de-paie": { full: { cpu: 5, calls: 260, triangles: 300_000 }, low: { cpu: 5, calls: 220, triangles: 150_000 } },
  thestick: { cpu: 4, calls: 40, triangles: 20_000 },
  theheist: { full: { cpu: 6, calls: 130, triangles: 280_000 }, low: { cpu: 6, calls: 100, triangles: 200_000 } },
};
/** La grande salle du casino, d'un seul tenant : plus de triangles, pas plus de dessins (docs/surprise/ART.md). */
const CASINO = { full: { cpu: 6, calls: 130, triangles: 400_000 }, low: { cpu: 6, calls: 100, triangles: 260_000 } } satisfies { full: Budget; low: Budget };
const names = ["Ana", "Bob", "Cleo", "Dan"];
const read = (p: Page) => p.evaluate(() => (window as unknown as { tripotPerf(): Perf }).tripotPerf());
const VIEW = { width: 1920, height: 1080 };

/** Relève pendant que la page vit : la médiane des moyennes sur deux secondes, et le pire appel. */
async function sample(page: Page, act: () => Promise<unknown>): Promise<Perf> {
  const all: Perf[] = [];
  for (let k = 0; k < 6; k++) {
    await act();
    await page.waitForTimeout(1600);
    all.push(await read(page));
  }
  const med = (f: (p: Perf) => number) => all.map(f).sort((a, b) => a - b)[3]!;
  const max = (f: (p: Perf) => number) => Math.max(...all.map(f));
  return { fps: med((p) => p.fps), cpu: med((p) => p.cpu), best: Math.min(...all.map((p) => p.cpu)), cpuMax: med((p) => p.cpuMax), calls: max((p) => p.calls), triangles: max((p) => p.triangles), geometries: max((p) => p.geometries), textures: max((p) => p.textures) };
}

async function board(game: "monoflop" | "jour-de-paie", quality: Quality, seed: (dir: string) => unknown): Promise<Perf> {
  let out!: Perf;
  const code = await withTripot("budget", async ({ browser, base }) => {
    const page = await (await browser.newContext({ viewport: VIEW })).newPage();
    await installBlinds(page);
    await beJoueur(page, base, 0, { "tripot.qualite": quality, "tripot.anim": "normale" });
    await page.goto(`${base}/`);
    await page.locator(".face canvas").first().waitFor({ timeout: 60_000 });
    await blind(page, true);
    await page.locator(".pause-veil button").first().dispatchEvent("click");
    await page.waitForTimeout(1500);
    out = await sample(page, () => page.evaluate(() => document.querySelector<HTMLButtonElement>(".actions button.primary:not([disabled])")?.click()));
  }, { seed });
  if (code) throw new Error(`échec : ${game}`);
  return out;
}

async function stick(): Promise<Perf> {
  let out!: Perf;
  const code = await withTripot("budget", async ({ join, invite, hostLink }) => {
    const page = await join("Ana", hostLink, { query: "debug", viewport: VIEW, before: installBlinds });
    const link = await createRoom(page, "thestick");
    const bots = await Promise.all(["Bob", "Cleo", "Dan"].map(async (n) => BotClient.join(await invite(n), n, 0, link)));
    await start(page);
    await page.waitForFunction(() => !!(window as unknown as { __thestick?: { local(): unknown } }).__thestick?.local(), null, { timeout: 30_000 });
    await blind(page, true);
    await pilotFight(page);
    out = await sample(page, async () => {});
    for (const b of bots) b.close();
  });
  if (code) throw new Error("échec : TheStick");
  return out;
}

/** `--persos=anciens` : les mêmes parties avec les personnages d'avant, pour comparer. */
const BODIES = process.argv.find((a) => a.startsWith("--persos="))?.slice(9) ?? "";
const LEVELS = ["haute", "moyenne", "basse"] as const;
const WHERE = { rue: "Rue", casino: "Casino", metro: "Métro" } as const;
/** Un lieu de TheHeist aux trois crans, à six joueurs, pendant que le personnage parcourt la map. */
async function theheist(map: keyof typeof WHERE): Promise<Perf[]> {
  const out: Perf[] = [];
  const code = await withTripot("budget", async ({ join, invite, hostLink }) => {
    const page = await join("Ana", hostLink, { query: `debug${BODIES ? `&persos=${BODIES}` : ""}`, viewport: VIEW, before: async (p) => { await installBlinds(p); await p.addInitScript((old) => (localStorage.setItem("tripot.qualite", "haute"), old && localStorage.setItem("tripot.theheist.matieres", "avant")), process.argv.includes("--avant")); } });
    const link = await createRoom(page, "theheist");
    await page.locator(`.seg:text-is("${WHERE[map]}")`).first().dispatchEvent("click");
    const bots = await Promise.all(["Bob", "Cleo", "Dan", "Eve", "Fred"].map(async (n) => BotClient.join(await invite(n), n, 0, link)));
    const at = await page.evaluate(() => performance.now());
    await start(page);
    await page.waitForFunction(() => !!(window as unknown as { __heist?: { local(): unknown } }).__heist?.local(), null, { timeout: 60_000 });
    await blind(page, true);
    await page.evaluate(autopilot);
    await page.waitForTimeout(2500);
    weight[map] = await page.evaluate((t) => performance.getEntriesByType("resource").filter((r) => r.startTime >= t).reduce((n, r) => n + (r as PerformanceResourceTiming).encodedBodySize, 0), at);
    for (const q of LEVELS) {
      await page.evaluate((v) => (localStorage.setItem("tripot.qualite", v), (window as unknown as { __heist: { stage(): { applyQuality(): void } } }).__heist.stage().applyQuality()), q);
      out.push(await sample(page, () => page.waitForTimeout(400)));
    }
    for (const b of bots) b.close();
  });
  if (code) throw new Error("échec : TheHeist");
  return out;
}
const weight: Record<string, number> = {};

const SCENES = {
  monoflop: (d: string) => writeScene<MonoFlop.MState>(d, { game: "monoflop", names, seed: 7, settings: { idleSec: 0 }, step: monoflopStep, until: (s) => s.round >= 22 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" }),
  "jour-de-paie": (d: string) => writeScene<JourDePaie.JState>(d, { game: "jour-de-paie", names, seed: 7, settings: { idleSec: 0 }, step: jourDePaieStep, until: (s) => s.month >= 2 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" }),
} as const;
const [only, place] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const wanted = (g: string) => !only || only === g;
const rows: [string, Budget, Perf][] = [];
for (const game of ["monoflop", "jour-de-paie"] as const)
  if (wanted(game)) for (const q of ["haute", "moyenne", "basse"] as const) rows.push([`${GAME_TITLES[game]}, ${q}`, q === "basse" ? BUDGET[game].low : BUDGET[game].full, await board(game, q, SCENES[game])]);
if (wanted("thestick")) rows.push([GAME_TITLES.thestick, BUDGET.thestick, await stick()]);
if (wanted("theheist"))
  for (const map of Object.keys(WHERE) as (keyof typeof WHERE)[]) if (!place || place === map) (await theheist(map)).forEach((p, i) => rows.push([`${GAME_TITLES.theheist}, ${WHERE[map].toLowerCase()}, ${LEVELS[i]}`, (map === "casino" ? CASINO : BUDGET.theheist)[i === 2 ? "low" : "full"], p]));
// Le temps de calcul ne vaut que sur une machine calme : la charge se lit avec lui.
console.log(`Charge de la machine : ${loadavg().map((v) => v.toFixed(1)).join(", ")} pour ${cpus().length} cœurs.`);
let ok = true;
const n = (v: number, d = 0) => v.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
console.log("| Jeu, qualité | CPU par image (budget) | Appels de dessin (budget) | Triangles (budget) | Géométries | Textures |\n|---|---:|---:|---:|---:|---:|");
for (const [name, b, p] of rows) {
  ok &&= p.cpu <= b.cpu && p.calls <= b.calls && p.triangles <= b.triangles;
  console.log(`| ${name} | ${n(p.cpu, 1)} ms (${b.cpu})${p.best === undefined ? "" : `, au mieux ${n(p.best, 1)}`} | ${n(p.calls)} (${b.calls}) | ${n(p.triangles)} (${n(b.triangles)}) | ${n(p.geometries)} | ${n(p.textures)} |`);
}
for (const [map, b] of Object.entries(weight)) console.log(`${GAME_TITLES.theheist}, ${map} : ${n(b / 1024)} Ko à télécharger en entrant en partie.`);
process.exit(ok ? 0 : 1);
