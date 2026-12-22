#!/usr/bin/env tsx
/*
 * Budget par image de chaque jeu, mesuré en pleine action sur la build de production, qualité haute.
 * Les pixels ne sont pas calculés (pas de carte graphique ici) : on mesure ce que le code coûte au
 * processeur et ce qu'il envoie à la carte. Le script échoue si un budget est dépassé.
 * Usage : pnpm build && pnpm budget [jeu]
 */
import type { Page } from "playwright-core";
import { GAME_TITLES, type JourDePaie, type MonoFlop } from "../packages/shared/src/index.ts";
import { BotClient } from "./lib/bot-client.ts";
import { FIGHT_PILOT } from "./lib/bots.mjs";
import { createRoom, start, withTripot } from "./lib/harness.mjs";
import { jourDePaieStep, monoflopStep } from "./lib/robots.ts";
import { beJoueur, writeScene } from "./lib/stage.ts";
import { blind, installBlinds } from "./lib/tape.mjs";

interface Perf { fps: number; cpu: number; cpuMax: number; calls: number; triangles: number; geometries: number; textures: number }
const BUDGET = {
  monoflop: { cpu: 6, calls: 300, triangles: 850_000 },
  "jour-de-paie": { cpu: 5, calls: 260, triangles: 300_000 },
  thestick: { cpu: 4, calls: 40, triangles: 20_000 },
  bernards: { cpu: 6, calls: 260, triangles: 600_000 },
} as const;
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
  return { fps: med((p) => p.fps), cpu: med((p) => p.cpu), cpuMax: med((p) => p.cpuMax), calls: max((p) => p.calls), triangles: max((p) => p.triangles), geometries: max((p) => p.geometries), textures: max((p) => p.textures) };
}

async function board(game: "monoflop" | "jour-de-paie", seed: (dir: string) => unknown): Promise<Perf> {
  let out!: Perf;
  const code = await withTripot("budget", async ({ browser, base }) => {
    const page = await (await browser.newContext({ viewport: VIEW })).newPage();
    await installBlinds(page);
    await beJoueur(page, 0, "Ana", { "tripot.qualite": "haute", "tripot.anim": "normale" });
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
  const code = await withTripot("budget", async ({ join, hostLink }) => {
    const page = await join("Ana", hostLink, { query: "debug", viewport: VIEW, before: installBlinds });
    const link = await createRoom(page, "thestick");
    const bots = await Promise.all(["Bob", "Cleo", "Dan"].map((n) => BotClient.join(link, n)));
    await start(page);
    await page.waitForFunction(() => !!(window as unknown as { __thestick?: { local(): unknown } }).__thestick?.local(), null, { timeout: 30_000 });
    await blind(page, true);
    await page.evaluate(FIGHT_PILOT);
    out = await sample(page, async () => {});
    for (const b of bots) b.close();
  });
  if (code) throw new Error("échec : TheStick");
  return out;
}

async function bernards(): Promise<Perf> {
  let out!: Perf;
  const code = await withTripot("budget", async ({ join, hostLink }) => {
    const page = await join("Ana", hostLink, { query: "debug", viewport: VIEW, before: async (p) => { await installBlinds(p); await p.addInitScript(() => localStorage.setItem("tripot.qualite", "haute")); } });
    const link = await createRoom(page, "bernards");
    const bots = await Promise.all(["Bob", "Cleo", "Dan", "Eve", "Fred"].map((n) => BotClient.join(link, n)));
    await start(page);
    await page.waitForFunction(() => !!(window as unknown as { __bernards?: { local(): unknown } }).__bernards?.local(), null, { timeout: 60_000 });
    await blind(page, true);
    await page.evaluate(() => (window as unknown as { __bernards: { autopilot(on: boolean): void } }).__bernards.autopilot(true));
    out = await sample(page, () => page.waitForTimeout(2000));
    for (const b of bots) b.close();
  });
  if (code) throw new Error("échec : Les Bernards");
  return out;
}

const only = process.argv[2];
const wanted = (g: keyof typeof BUDGET) => !only || only === g;
const rows: [keyof typeof BUDGET, Perf][] = [
  ...(wanted("monoflop") ? [["monoflop", await board("monoflop", (d) => writeScene<MonoFlop.MState>(d, { game: "monoflop", names, seed: 7, settings: { idleSec: 0 }, step: monoflopStep, until: (s) => s.round >= 22 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" }))] as [keyof typeof BUDGET, Perf]] : []),
  ...(wanted("jour-de-paie") ? [["jour-de-paie", await board("jour-de-paie", (d) => writeScene<JourDePaie.JState>(d, { game: "jour-de-paie", names, seed: 7, settings: { idleSec: 0 }, step: jourDePaieStep, until: (s) => s.month >= 2 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" }))] as [keyof typeof BUDGET, Perf]] : []),
  ...(wanted("thestick") ? [["thestick", await stick()] as [keyof typeof BUDGET, Perf]] : []),
  ...(wanted("bernards") ? [["bernards", await bernards()] as [keyof typeof BUDGET, Perf]] : []),
];
let ok = true;
const n = (v: number, d = 0) => v.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
console.log("| Jeu | CPU par image (budget) | Appels de dessin (budget) | Triangles (budget) | Géométries | Textures |\n|---|---:|---:|---:|---:|---:|");
for (const [game, p] of rows) {
  const b = BUDGET[game];
  ok &&= p.cpu <= b.cpu && p.calls <= b.calls && p.triangles <= b.triangles;
  console.log(`| ${GAME_TITLES[game]} | ${n(p.cpu, 1)} ms (${b.cpu}) | ${n(p.calls)} (${b.calls}) | ${n(p.triangles)} (${n(b.triangles)}) | ${n(p.geometries)} | ${n(p.textures)} |`);
}
process.exit(ok ? 0 : 1);
