#!/usr/bin/env tsx
/*
 * Qualité automatique, dans une vraie page : images ralenties exprès, le plateau descend cran par cran ;
 * ralentissement levé, il remonte après un long moment fluide ; plus rien ne bouge, il cesse de dessiner.
 * Puis une fausse carte graphique qui dit son temps : partie du plus léger, l'image s'affine jusqu'à l'occuper à moitié, à la pleine finesse de l'écran ; le
 * réglage dit ce qui a été choisi, et la page rechargée le retrouve d'emblée.
 * Les pixels ne sont pas calculés : on vérifie les décisions, pas la vitesse d'une carte graphique.
 * Usage : pnpm build && pnpm e2e:qualite [lente|rapide]
 */
import type { MonoFlop } from "../packages/shared/src/index.ts";
import { closeMenu, menu, withTripot } from "./lib/harness.mjs";
import { monoflopStep } from "./lib/robots.ts";
import { beJoueur, writeScene } from "./lib/stage.ts";
import { blind, installBlinds } from "./lib/tape.mjs";

interface Probe { __slow: number; __drawn: number; tripotPerf(): { level?: string; triangles: number; pixels?: number; gpu?: number; scale?: number } }

const only = process.argv[2];
const seed = (dir: string) => writeScene<MonoFlop.MState>(dir, { game: "monoflop", names: ["Ana", "Bob"], seed: 7, settings: { idleSec: 0 }, step: monoflopStep, until: (s) => s.round >= 6 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" });

const slow = only !== "rapide" && await withTripot("e2e:qualite, machine lente", async ({ browser, base, log, errors }) => {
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
  await beJoueur(page, base, 0);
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

  await menu(page, "Réglages");
  await page.locator('[data-opt="Qualité"] .opt-arrow').last().click();
  await page.locator('[data-opt="Qualité"] .opt-value', { hasText: "Basse" }).waitFor();
  await level("basse", 10_000);
  await closeMenu(page);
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
}, { seed });

const quick = only !== "lente" && await withTripot("e2e:qualite, carte à l'aise", async ({ browser, base, log, errors }) => {
  // Une carte qui met 1 ms, plus 2,7 ms par million de pixels : la moitié du temps à 60 images par seconde, ce sont 2,7 millions de pixels.
  const fine = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 2 })).newPage();
  fine.on("pageerror", (e) => errors.push(e.message));
  await fine.addInitScript("globalThis.__name ??= (f) => f");
  await installBlinds(fine);
  await fine.addInitScript(() => {
    const w = window as unknown as Probe;
    const gl = WebGL2RenderingContext.prototype;
    const { getExtension, getParameter, beginQuery, endQuery, getQueryParameter } = gl;
    const [TIME, DISJOINT, CARD] = [0x88bf, 0x8fbb, 0x9246];
    const told = new WeakMap<WebGLQuery, number>();
    Object.assign(gl, {
      getExtension(this: WebGL2RenderingContext, name: string) {
        return name === "EXT_disjoint_timer_query_webgl2" ? { TIME_ELAPSED_EXT: TIME, GPU_DISJOINT_EXT: DISJOINT } : getExtension.call(this, name as "OCULUS_multiview");
      },
      getParameter(this: WebGL2RenderingContext, k: number) {
        return k === DISJOINT ? false : k === CARD ? "ANGLE (AMD, AMD Radeon Graphics, OpenGL 4.6)" : getParameter.call(this, k);
      },
      beginQuery(this: WebGL2RenderingContext, kind: number, q: WebGLQuery) {
        if (kind === TIME) told.set(q, 1 + (2.7 * (w.tripotPerf().pixels ?? 0)) / 1e6);
        else beginQuery.call(this, kind, q);
      },
      endQuery(this: WebGL2RenderingContext, kind: number) {
        if (kind !== TIME) endQuery.call(this, kind);
      },
      getQueryParameter(this: WebGL2RenderingContext, q: WebGLQuery, k: number) {
        return !told.has(q) ? getQueryParameter.call(this, q, k) : k === this.QUERY_RESULT_AVAILABLE ? true : told.get(q)! * 1e6;
      },
    });
  });
  await beJoueur(fine, base, 0);
  const ready = async (): Promise<void> => {
    await fine.goto(`${base}/`);
    await fine.locator(".table-stage canvas").waitFor({ state: "attached", timeout: 60_000 });
    await blind(fine, true);
    await fine.waitForFunction(() => !!(window as unknown as Probe).tripotPerf().level, null, { timeout: 60_000 });
    // Au premier passage, la partie attend qu'on la reprenne.
    await fine.evaluate(() => document.querySelector<HTMLElement>(".pause-veil:not([hidden]) button")?.click());
  };
  const seen = () => fine.evaluate(() => (({ level, pixels = 0, scale = 0 }) => ({ level, pixels, scale }))((window as unknown as Probe).tripotPerf()));
  await ready();
  const start = await seen();
  if (start.level !== "basse") throw new Error(`une carte inconnue part de « ${start.level} »`);
  // Glisser la mesure, relâcher la laisse changer.
  const aim = 2_700_000;
  let got = start;
  for (let i = 0; i < 8 && Math.abs(got.pixels / aim - 1) > 0.15; i++) {
    await fine.mouse.move(700, 400);
    await fine.mouse.down();
    for (let k = 0; k < 16; k++) await fine.mouse.move(700 + 20 * Math.sin(k), 400), await fine.waitForTimeout(100);
    await fine.mouse.up();
    // Un changement qui se voit attend que la caméra soit posée.
    await fine.waitForFunction((n) => (window as unknown as Probe).tripotPerf().pixels !== n, got.pixels, { timeout: 6000, polling: 100 }).catch(() => {});
    got = await seen();
  }
  if (got.level !== "haute" || Math.abs(got.pixels / aim - 1) > 0.15) throw new Error(`la carte a de la marge, mais l'image reste en « ${got.level} », ${got.pixels} pixels`);
  log(`carte à l'aise : de « basse » ${(start.pixels / 1e6).toFixed(1)} à « haute » ${(got.pixels / 1e6).toFixed(1)} millions de pixels, la moitié du temps disponible`);
  const canvas = await fine.evaluate(() => (({ width, height, clientWidth, clientHeight }) => ({ width, height, clientWidth, clientHeight }))(document.querySelector<HTMLCanvasElement>(".table-stage canvas")!));
  if (canvas.width !== canvas.clientWidth * 2 || canvas.height !== canvas.clientHeight * 2) throw new Error(`l'image n'arrive pas à la pleine finesse de l'écran : ${JSON.stringify(canvas)}`);
  await menu(fine, "Réglages");
  await fine.locator('[data-opt="Qualité"] .opt-value', { hasText: /^Automatique \(haute, \d+\s%\)$/ }).waitFor({ timeout: 5000 });
  await ready();
  const again = await seen();
  if (again.level !== "haute" || Math.abs(again.pixels / got.pixels - 1) > 0.1) throw new Error(`la page rechargée repart de « ${again.level} », ${again.pixels} pixels`);
  log("le réglage dit ce qui a été choisi ; la page rechargée le retrouve d'emblée");
}, { seed });
process.exit(slow || quick ? 1 : 0);
