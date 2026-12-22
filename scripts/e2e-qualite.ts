#!/usr/bin/env tsx
/*
 * Qualité automatique, dans une vraie page : images ralenties exprès, le plateau descend cran par cran ;
 * ralentissement levé, il remonte après un long moment fluide ; plus rien ne bouge, il cesse de dessiner.
 * Les pixels ne sont pas calculés : on vérifie les décisions, pas la vitesse d'une carte graphique.
 * Usage : pnpm build && pnpm e2e:qualite
 */
import type { MonoFlop } from "../packages/shared/src/index.ts";
import { withTripot } from "./lib/harness.mjs";
import { monoflopStep } from "./lib/robots.ts";
import { beJoueur, writeScene } from "./lib/stage.ts";
import { blind, installBlinds } from "./lib/tape.mjs";

interface Probe { __slow: number; __drawn: number; tripotPerf(): { level?: string; triangles: number } }

const code = await withTripot("e2e:qualite", async ({ browser, base, log, errors }) => {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript("globalThis.__name ??= (f) => f");
  await installBlinds(page);
  await page.addInitScript(() => {
    const w = window as unknown as Probe;
    w.__slow = w.__drawn = 0;
    const clear = WebGL2RenderingContext.prototype.clear;
    WebGL2RenderingContext.prototype.clear = function (m) {
      w.__drawn++;
      clear.call(this, m);
    };
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => raf((t) => {
      const until = performance.now() + w.__slow;
      while (performance.now() < until);
      f(t);
    });
    // Cette machine de test n'a pas de carte graphique : on part du haut, comme si elle en avait une.
    localStorage.setItem("tripot.3d.cran", "0");
  });
  await beJoueur(page, 0, "Ana");
  await page.goto(`${base}/`);
  await page.locator(".pause-veil button").first().waitFor({ state: "attached", timeout: 60_000 });
  await blind(page, true);
  await page.locator(".pause-veil button").first().dispatchEvent("click");
  const level = (name: string, timeout: number) => page.waitForFunction((n) => (window as unknown as Probe).tripotPerf().level === n, name, { timeout, polling: 100 });
  const slow = (ms: number) => page.evaluate((v) => ((window as unknown as Probe).__slow = v), ms);
  await level("haute", 60_000);

  // Glisser tient la scène en mouvement ; relâcher la laisse se reposer.
  await page.mouse.move(700, 400);
  await page.mouse.down();
  await page.mouse.move(720, 400);
  await slow(60);
  await level("moyenne", 30_000);
  await level("basse", 30_000);
  log("images ralenties : haute, moyenne, puis basse");
  await slow(0);
  await page.waitForTimeout(45_000);
  if (await page.evaluate(() => (window as unknown as Probe).tripotPerf().level) !== "basse") throw new Error("la qualité change en plein mouvement");
  // Il a de quoi remonter, mais attend un moment calme pour le faire.
  await page.mouse.up();
  await level("moyenne", 15_000).catch(async () => {
    const { fps } = await page.evaluate(() => (window as unknown as { tripotPerf(): { fps: number } }).tripotPerf());
    throw new Error(`la qualité n'est pas remontée (${fps.toFixed(0)} images/s ici : sous 57, la machine de test est trop chargée pour conclure)`);
  });
  log("machine fluide : remontée d'un cran, une fois le mouvement fini");
  if (await page.evaluate(() => localStorage.getItem("tripot.3d.cran")) !== "1") throw new Error("le cran trouvé n'est pas gardé");

  await page.locator(".bar-btn", { hasText: "Affichage" }).click();
  await page.locator(".field", { hasText: "Qualité 3D" }).getByText("Basse", { exact: true }).click();
  await level("basse", 10_000);
  await page.keyboard.press("Escape");
  await page.mouse.move(5, 760);
  const drawn = () => page.evaluate(() => (window as unknown as Probe).__drawn);
  await page.waitForTimeout(12_000);
  const before = await drawn();
  await page.waitForTimeout(3000);
  if ((await drawn()) !== before) throw new Error("rien ne bouge, mais le plateau dessine encore");
  await page.mouse.move(700, 400);
  await page.waitForTimeout(1000);
  if ((await drawn()) === before) throw new Error("le plateau ne se réveille pas au survol");
  log("choix manuel respecté ; au repos plus aucune image, réveil au survol");
}, { seed: (dir) => writeScene<MonoFlop.MState>(dir, { game: "monoflop", names: ["Ana", "Bob"], seed: 7, settings: { idleSec: 0 }, step: monoflopStep, until: (s) => s.round >= 6 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" }) });
process.exit(code);
