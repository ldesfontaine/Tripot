#!/usr/bin/env tsx
/*
 * Ce que chaque jeu consomme quand on joue, quand on regarde ailleurs, quand rien ne bouge. L'écran est simulé à 144 Hz : la page reçoit autant
 * d'appels qu'un écran rapide, et l'on compte les images vraiment dessinées et le temps pris au processeur par la page. Les pixels ne sont pas
 * calculés (pas de carte graphique ici) : ce relevé ne dit rien des images par seconde d'une vraie machine.
 * Usage : pnpm build && tsx scripts/economie.ts [monoflop|jour-de-paie|thestick|theheist] [--hz=144] [--secondes=6] [--econome]
 */
import type { CDPSession, Page } from "playwright-core";
import type { JourDePaie, MonoFlop } from "../packages/shared/src/index.ts";
import { BotClient } from "./lib/bot-client.ts";
import { pilotFight } from "./lib/bots.mjs";
import { createRoom, start, withTripot } from "./lib/harness.mjs";
import { jourDePaieStep, monoflopStep } from "./lib/robots.ts";
import { beJoueur, writeScene } from "./lib/stage.ts";
import { blind, installBlinds } from "./lib/tape.mjs";
import { autopilot } from "./theheist/pilote.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const HZ = Number(arg("hz", "144"));
const SECONDS = Number(arg("secondes", "6"));
const VIEW = { width: 1920, height: 1080 };

/** Avant la page : un écran rapide, un compteur d'images, et de quoi perdre le focus ou cacher l'onglet. */
async function prepare(page: Page): Promise<void> {
  await installBlinds(page);
  await page.addInitScript("globalThis.__name ??= (f) => f");
  await page.addInitScript(([hz, eco]) => {
    const w = window as any;
    if (eco) localStorage.setItem("tripot.econome", "oui");
    localStorage.setItem("tripot.qualite", "moyenne");
    w.__images = 0;
    w.__etat = { focus: true, hidden: false };
    let list: FrameRequestCallback[] = [];
    let id = 0;
    const dead = new Set<number>();
    // Onglet caché : le navigateur n'appelle plus.
    setInterval(() => {
      if (w.__etat.hidden) return;
      const now = performance.now();
      for (const f of list.splice(0) as any[]) dead.delete(f.id) || f(now);
    }, 1000 / (hz as number));
    w.requestAnimationFrame = (f: any) => ((id++, list.push(Object.assign((t: number) => f(t), { id })), id));
    w.cancelAnimationFrame = (k: number) => void dead.add(k);
    document.hasFocus = () => w.__etat.focus;
    Object.defineProperty(document, "hidden", { get: () => w.__etat.hidden });
  }, [HZ, process.argv.includes("--econome")] as const);
}
/** Images dessinées et temps de processeur, par seconde. */
async function measure(page: Page, cdp: CDPSession, act: () => Promise<unknown> = async () => {}): Promise<{ images: number; cpu: number }> {
  const look = async (): Promise<[number, number, number]> => {
    const { metrics } = await cdp.send("Performance.getMetrics");
    const of = (k: string): number => metrics.find((m) => m.name === k)?.value ?? 0;
    return [await page.evaluate(() => (window as any).tripotPerf().drawn ?? (window as any).__images), of("TaskDuration"), of("Timestamp")];
  };
  const a = await look();
  const until = Date.now() + SECONDS * 1000;
  while (Date.now() < until) {
    await act();
    await page.waitForTimeout(500);
  }
  const b = await look();
  const sec = b[2] - a[2];
  return { images: (b[0] - a[0]) / sec, cpu: ((b[1] - a[1]) / sec) * 100 };
}
type Row = [state: string, r: { images: number; cpu: number }];
const set = (page: Page, focus: boolean, hidden: boolean): Promise<void> => page.evaluate(([f, h]) => {
  Object.assign((window as any).__etat, { focus: f, hidden: h });
  window.dispatchEvent(new Event(f ? "focus" : "blur"));
  document.dispatchEvent(new Event("visibilitychange"));
}, [focus, hidden] as const);
/** Les mêmes états pour tous. */
async function states(page: Page, act?: () => Promise<unknown>): Promise<Row[]> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  // Un compteur à nous : l'ancien code ne disait pas combien d'images il dessinait.
  const rows: Row[] = [["on joue", await measure(page, cdp, act)]];
  await set(page, false, false);
  rows.push(["visible, sans focus", await measure(page, cdp, act)]);
  await set(page, false, true);
  await page.waitForTimeout(400);
  rows.push(["onglet caché", await measure(page, cdp)]);
  await set(page, true, false);
  if (act) {
    // Les animations en file vont au bout, puis dix secondes sans rien.
    await page.waitForFunction(() => {
      const w = window as any;
      const now = performance.now();
      if (w.__plateau.busy()) w.__calme = now;
      return now - (w.__calme ??= now) > 10_000;
    }, null, { timeout: 120_000, polling: 200 });
    rows.push(["plateau au repos, 10 s après", await measure(page, cdp)]);
  }
  return rows;
}
/** `reportFrame` est appelé à chaque image dessinée ; dans l'ancien code, on compte les effacements de l'écran. */
const count = (page: Page): Promise<void> => page.evaluate(() => {
  const w = window as any;
  if (w.tripotPerf().drawn !== undefined) return;
  const seen = w.tripotPerf;
  let last = "";
  const raf = w.requestAnimationFrame;
  const tick = (): void => {
    const p = seen();
    const key = `${p.cpu}|${p.fps}`;
    if (key !== last) (last = key), w.__images++;
    raf(tick);
  };
  raf(tick);
});

const names = ["Ana", "Bob", "Cleo", "Dan"];
async function board(game: "monoflop" | "jour-de-paie"): Promise<Row[]> {
  let out: Row[] = [];
  const seed = game === "monoflop"
    ? (d: string) => writeScene<MonoFlop.MState>(d, { game: "monoflop", names, seed: 7, settings: { idleSec: 0 }, step: monoflopStep, until: (s) => s.round >= 12 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" })
    : (d: string) => writeScene<JourDePaie.JState>(d, { game: "jour-de-paie", names, seed: 7, settings: { idleSec: 0 }, step: jourDePaieStep, until: (s) => s.month >= 2 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" });
  await withTripot("economie", async ({ browser, base }) => {
    const page = await (await browser.newContext({ viewport: VIEW })).newPage();
    await prepare(page);
    await beJoueur(page, base, 0, { "tripot.anim": "normale" });
    await page.goto(`${base}/?debug`);
    await page.locator(".face canvas").first().waitFor({ timeout: 60_000 });
    await blind(page, true);
    await page.locator(".pause-veil button").first().dispatchEvent("click");
    await page.waitForTimeout(1500);
    await count(page);
    out = await states(page, () => page.evaluate(() => document.querySelector<HTMLButtonElement>(".actions button.primary:not([disabled])")?.click()));
  }, { seed });
  return out;
}
async function live(game: "thestick" | "theheist"): Promise<Row[]> {
  let out: Row[] = [];
  await withTripot("economie", async ({ join, invite, hostLink }) => {
    const page = await join("Ana", hostLink, { query: "debug", viewport: VIEW, before: prepare });
    const link = await createRoom(page, game);
    const bots = await Promise.all(["Bob", "Cleo", "Dan"].map(async (n) => BotClient.join(await invite(n), n, 0, link)));
    await start(page);
    await page.waitForFunction((g) => !!(window as any)[g]?.local(), game === "thestick" ? "__thestick" : "__heist", { timeout: 60_000 });
    await blind(page, true);
    if (game === "thestick") await pilotFight(page);
    else await page.evaluate(autopilot);
    await page.waitForTimeout(2500);
    await count(page);
    out = await states(page);
    for (const b of bots) b.close();
  });
  return out;
}
const n = (v: number, d = 0): string => v.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
const only = process.argv.slice(2).find((a) => !a.startsWith("--"));
console.log(`| Jeu, écran simulé à ${HZ} Hz | État | Images dessinées par seconde | Processeur occupé par la page |\n|---|---|---:|---:|`);
for (const game of ["monoflop", "jour-de-paie", "thestick", "theheist"] as const) {
  if (only && only !== game) continue;
  const rows = game === "monoflop" || game === "jour-de-paie" ? await board(game) : await live(game);
  for (const [state, r] of rows) console.log(`| ${game} | ${state} | ${n(r.images)} | ${n(r.cpu)} % |`);
}
process.exit(0);
