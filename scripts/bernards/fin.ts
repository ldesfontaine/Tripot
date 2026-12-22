#!/usr/bin/env tsx
/* Une partie express (deux nuits d'une minute) par l'interface : captures de la salle, du jeu, de l'amélioration et de la fin. */
import { mkdirSync } from "node:fs";
import { click, createRoom, setToLimit, start, withTripot } from "../lib/harness.mjs";
import { blind, installBlinds } from "../lib/tape.mjs";

const out = process.argv.find((a) => a.startsWith("--out="))?.slice(6) ?? "/tmp/fin";
mkdirSync(out, { recursive: true });
const code = await withTripot("surprise:fin", async ({ join, hostLink, log }) => {
  const a = await join("Ana", hostLink, { query: "debug", viewport: { width: 1440, height: 900 }, before: async (p) => { await installBlinds(p); await p.addInitScript(() => localStorage.setItem("tripot.qualite", "moyenne")); } });
  await a.waitForTimeout(800);
  await a.screenshot({ path: `${out}/lobby.png` });
  await createRoom(a, "bernards");
  await setToLimit(a, "Nuits");
  await setToLimit(a, "Durée d'une nuit");
  await a.screenshot({ path: `${out}/salle.png` });
  await start(a);
  await a.waitForFunction(() => !!(window as any).__bernards?.local?.(), null, { timeout: 40_000 });
  await blind(a, true);
  await a.evaluate(() => (window as any).__bernards.autopilot(true));
  const shot = async (name: string) => {
    await blind(a, false);
    await a.waitForTimeout(1800);
    await a.screenshot({ path: `${out}/${name}.png` });
    await blind(a, true);
    log(name);
  };
  await a.waitForTimeout(28_000);
  await shot("jeu");
  await a.evaluate(() => (window as any).__bernards.autopilot(false));
  await a.locator(".bern-card").first().waitFor({ timeout: 60_000 });
  await shot("mue");
  const offered = await a.evaluate(() => (window as any).__bernards.view().offers[0] as number);
  await click(a, ".bern-card");
  await a.waitForTimeout(400);
  if (!(await a.locator(".bern-card.picked").count())) throw new Error("l'amélioration choisie n'est pas marquée");
  await a.waitForFunction(() => (window as any).__bernards.scene().night === 1, null, { timeout: 40_000 });
  const got = await a.evaluate(() => (window as any).__bernards.view().players[0].mues as number[]);
  if (got.length !== 1 || got[0] !== offered) throw new Error(`amélioration choisie : ${offered}, reçue : ${got}`);
  log("amélioration choisie et reçue");
  await a.evaluate(() => (window as any).__bernards.autopilot(true));
  await a.waitForTimeout(3000);
  await shot("nuit2");
  await a.locator(".podium:not([hidden])").waitFor({ timeout: 90_000 });
  await shot("fin");
  await a.locator(".podium button.primary").dispatchEvent("click");
  await a.waitForFunction(() => { const s = (window as any).__bernards?.scene?.(); return s && s.night === 0 && s.phase === 0; }, null, { timeout: 30_000 });
  log("rejouer : une nouvelle ville en un clic");
});
process.exit(code);
