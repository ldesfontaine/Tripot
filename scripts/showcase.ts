#!/usr/bin/env tsx
/*
 * Captures et films du showcase, pris dans Chromium sur la build de production. Les plateaux sont
 * filmés à horloge virtuelle : la cadence du film est celle du jeu, même si le rendu logiciel de
 * cette machine est lent. Usage : pnpm build && pnpm showcase [lobby|monoflop|jour-de-paie|thestick|admin…]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser, Page } from "playwright-core";
import type { JourDePaie, MonoFlop } from "../packages/shared/src/index.ts";
import { BotClient } from "./lib/bot-client.ts";
import { FIGHT_PILOT } from "./lib/bots.mjs";
import { click, createRoom, ready, setToLimit, start, withTripot } from "./lib/harness.mjs";
import { jourDePaieStep, monoflopStep } from "./lib/robots.ts";
import { SALON, beJoueur, writeScene, type Scene } from "./lib/stage.ts";
import { blind, freeze, installBlinds, installClock, recorder, skip, step } from "./lib/tape.mjs";

const OUT = "docs/showcase";
mkdirSync(OUT, { recursive: true });
const VIEW = { width: 1440, height: 900 };
const NAMES = ["Ana", "Bob", "Cleo", "Dan"];

const GIF_MAX = 5_000_000;

/** Convertit des images JPEG en GIF, dans une page ; trop lourd, il est refait plus petit. */
async function gif(browser: Browser, frames: Buffer[], file: string, width: number, fps: number): Promise<void> {
  const page = await browser.newPage();
  const lib = readFileSync(createRequire(import.meta.url).resolve("gifenc").replace(/gifenc\.js$/, "gifenc.esm.js"), "utf8");
  await page.evaluate(async (src) => void Object.assign(window, { G: await import(`data:text/javascript;base64,${src}`) }), Buffer.from(lib).toString("base64"));
  let out: Buffer;
  do {
    await page.evaluate(() => void Object.assign(window, { enc: (window as unknown as { G: any }).G.GIFEncoder() }));
    for (const f of frames)
      await page.evaluate(async ([b64, w, delay]) => {
        const { G, enc } = window as unknown as { G: any; enc: any };
        const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
        const h = Math.round((bmp.height / bmp.width) * (w as number));
        const g = new OffscreenCanvas(w as number, h).getContext("2d")!;
        g.imageSmoothingQuality = "high";
        g.drawImage(bmp, 0, 0, w as number, h);
        const { data } = g.getImageData(0, 0, w as number, h);
        const palette = G.quantize(data, 128, { format: "rgb565" });
        enc.writeFrame(G.applyPalette(data, palette, "rgb565"), w, h, { palette, delay });
      }, [f.toString("base64"), width, 1000 / fps] as const);
    const b64 = await page.evaluate(() => {
      const { enc } = window as unknown as { enc: any };
      enc.finish();
      const b: Uint8Array = enc.bytes();
      let s = "";
      for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
      return btoa(s);
    });
    out = Buffer.from(b64, "base64");
    width = Math.round((width * 0.92) / 2) * 2;
  } while (out.length > GIF_MAX);
  writeFileSync(file, out);
  await page.close();
}

/** Ouvre une partie mise en scène, dans la peau d'Ana, et fige l'horloge. */
async function openScene(browser: Browser, base: string, viewport = VIEW, speed = "normale"): Promise<Page> {
  const page = await (await browser.newContext({ viewport })).newPage();
  await installBlinds(page);
  await installClock(page);
  await beJoueur(page, 0, "Ana", { "tripot.qualite": "haute", "tripot.anim": speed });
  await page.goto(`${base}/`);
  await page.waitForSelector(".face canvas", { timeout: 60_000 });
  await blind(page, true);
  // Les absents n'ont rien à faire là : les autres joueurs sont connectés.
  await page.locator(".pause-veil button").first().dispatchEvent("click");
  await freeze(page);
  await skip(page, 5000, 90);
  await step(page, 60);
  await step(page, 60);
  return page;
}

const friends = (base: string) => Promise.all(NAMES.slice(1).map((n, k) => BotClient.join(`${base}/#salon=${SALON}`, n, Infinity, `jeton-de-reprise-de-mise-en-scene-${k + 1}`)));

async function shootBoard<S>(tag: "monoflop" | "jour-de-paie", scene: Scene<S>, extra: (p: Page, shot: (name: string) => Promise<void>) => Promise<void>): Promise<void> {
  // Deux passages en parallèle : les photos en grand, le film en plus petit.
  const seed = (dir: string) => writeScene(dir, scene);
  const photos = withTripot(tag, async ({ browser, base, log }) => {
    const bots = await friends(base);
    const page = await openScene(browser, base);
    const shot = async (name: string) => {
      await page.screenshot({ path: `${OUT}/${name}.png` });
      log(name);
    };
    await shot(tag);
    await extra(page, shot);
    for (const b of bots) b.close();
  }, { seed });
  const film = withTripot(`${tag}:film`, async ({ browser, base, log }) => {
    const bots = await friends(base);
    const page = await openScene(browser, base, { width: 1120, height: 700 });
    const FPS = 16;
    const rec = recorder(page, `${OUT}/${tag}.webm`, { fps: FPS, bitrate: "4M" });
    const kept: Buffer[] = [];
    rec.onFrame = (jpg, k) => void (k % 2 === 0 && kept.push(jpg));
    await rec.roll(500);
    // La partie avance au pas de la caméra : un coup (d'Ana, sinon d'un autre) dès que l'écran a fini le précédent.
    for (let k = 0; k < 34; k++) {
      const played = await page.evaluate(() => {
        if (document.querySelector(".table")!.getAttribute("aria-busy") === "true") return "occupé";
        // Le bouton principal, sinon le premier choix proposé (un vote, un adversaire).
        const b = document.querySelector<HTMLButtonElement>(".actions button.primary:not([disabled]), .actions > .btn:not([disabled])");
        b?.click();
        return b ? "Ana" : null;
      });
      if (played === null) for (const b of bots) b.once();
      if (played !== "occupé") await page.waitForTimeout(200);
      await rec.roll(500);
    }
    await rec.end();
    await gif(browser, kept.slice(0, 80), `${OUT}/${tag}.gif`, 560, FPS / 2);
    log("film");
    for (const b of bots) b.close();
  }, { seed });
  if ((await photos) || (await film)) throw new Error(`échec : ${tag}`);
}

const PARTS: Record<string, () => Promise<void>> = {
  async lobby() {
    const code = await withTripot("lobby", async ({ join, hostLink, log }) => {
      const a = await join("Ana", hostLink, { viewport: VIEW });
      await a.waitForFunction(() => [...document.images].every((i) => i.complete));
      await a.waitForTimeout(900);
      await a.screenshot({ path: `${OUT}/lobby.png` });
      const link = await createRoom(a, "monoflop", "Chez Ana");
      const b = await join("Bob", link, { query: "fast" });
      const c = await join("Cleo", link, { query: "fast" });
      for (const g of [b, c]) await ready(g);
      await click(b, ".chat-toggle");
      await b.fill(".chat-panel input", "Le perdant fait la vaisselle");
      await b.keyboard.press("Enter");
      await click(a, ".chat-toggle");
      await a.waitForTimeout(900);
      await a.screenshot({ path: `${OUT}/salle.png` });
      await click(a, ".chat-toggle");
      await start(a);
      await click(a, ".bar-btn:has-text('Administration')");
      await a.waitForSelector(".admin-rooms li");
      await a.waitForTimeout(3500);
      await a.screenshot({ path: `${OUT}/admin.png` });
      log("lobby, salle, administration");
    });
    if (code) throw new Error("échec : lobby");
  },

  monoflop: () =>
    shootBoard<MonoFlop.MState>(
      "monoflop",
      { game: "monoflop", names: NAMES, seed: 7, settings: { idleSec: 0 }, step: monoflopStep, until: (s) => s.round >= 16 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" && !s.players[s.turn]!.held },
      async (page, shot) => {
        await page.locator(".seat .chip").nth(1).dispatchEvent("click");
        await skip(page, 400, 90);
        await step(page, 60);
        await shot("monoflop-dossier");
        // La fiche d'un terrain, ouverte depuis ce dossier.
        await page.locator(".seat.pinned .estate").first().dispatchEvent("click");
        await skip(page, 900, 90);
        await step(page, 60);
        await step(page, 60);
        await shot("monoflop-fiche");
        await page.keyboard.press("Escape");
        await page.locator(".actions .primary").dispatchEvent("click");
        await page.waitForTimeout(250);
        await skip(page, 2300, 50);
        await step(page, 45);
        await shot("monoflop-des");
        await skip(page, 1900, 50);
        await step(page, 45);
        await shot("monoflop-pion");
      },
    ),

  "jour-de-paie": () =>
    shootBoard<JourDePaie.JState>(
      "jour-de-paie",
      { game: "jour-de-paie", names: NAMES, seed: 7, settings: { idleSec: 0 }, step: jourDePaieStep, until: (s) => s.month >= 2 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" && s.players[s.turn]!.pos >= 8, prep: (s) => void (s.pot = 180) },
      async (page, shot) => {
        await page.locator(".seat.me .chip").dispatchEvent("click");
        await skip(page, 400, 90);
        await step(page, 60);
        await shot("jour-de-paie-dossier");
      },
    ),

  /** Temps réel : le serveur mène la danse, on filme l'écran tel qu'il s'affiche. */
  async thestick() {
    const arenas = ["Les Toits", "L'Usine", "Le Volcan"];
    const codes = await Promise.all(
      arenas.map((arena, k) =>
        withTripot(`thestick:${k}`, async ({ join, hostLink, log, browser }) => {
          const a = await join("Ana", hostLink, { viewport: { width: 1120, height: 700 }, query: "debug" });
          const link = await createRoom(a, "thestick");
          await click(a, ".seg", { hasText: arena });
          await setToLimit(a, "Durée de manche");
          const bots = await Promise.all(["Bob", "Cleo"].map((n) => BotClient.join(link, n)));
          await start(a);
          await a.waitForFunction(() => (window as unknown as { __thestick?: { local(): unknown } }).__thestick?.local(), null, { timeout: 30_000 });
          await a.evaluate(() => (document.querySelector<HTMLElement>(".stick-help")!.hidden = true));
          await a.evaluate(FIGHT_PILOT);
          await a.waitForTimeout(6000);
          const name = `thestick-${["toits", "usine", "volcan"][k]}`;
          await a.screenshot({ path: `${OUT}/${name}.png` });
          if (k === 0) {
            const cdp = await a.context().newCDPSession(a);
            const frames: { at: number; jpg: Buffer }[] = [];
            cdp.on("Page.screencastFrame", (f) => {
              frames.push({ at: f.metadata.timestamp ?? 0, jpg: Buffer.from(f.data, "base64") });
              void cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId });
            });
            await cdp.send("Page.startScreencast", { format: "jpeg", quality: 88 });
            await a.waitForTimeout(11_000);
            await cdp.send("Page.stopScreencast");
            // Cadence variable du rendu logiciel : on rééchantillonne à pas fixe, sans tricher sur la durée.
            const FPS = 15;
            const t0 = frames[0]!.at;
            const even = Array.from({ length: Math.floor((frames.at(-1)!.at - t0) * FPS) }, (_, i) => frames.findLast((f) => f.at - t0 <= i / FPS)!.jpg);
            const rec = recorder(a, `${OUT}/thestick.webm`, { fps: FPS, bitrate: "4M" });
            for (const jpg of even) await rec.push(jpg);
            await rec.end();
            await gif(browser, even.slice(0, 105), `${OUT}/thestick.gif`, 640, FPS);
            log(`${frames.length} images réelles en 11 s`);
          }
          for (const b of bots) b.close();
          log(name);
        }),
      ),
    );
    if (codes.some(Boolean)) throw new Error("échec : thestick");
  },
};

const wanted = process.argv.slice(2);
for (const [name, run] of Object.entries(PARTS)) if (!wanted.length || wanted.includes(name)) await run();
process.exit(0);
