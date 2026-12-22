#!/usr/bin/env tsx
/*
 * Parcours réels du jeu surprise, par l'interface : seul (touches, menu, premier vol, coupure du serveur),
 * puis à deux avec un joueur loin. Prérequis : pnpm build. Usage : pnpm e2e:bernards [seul|deux]
 */
import type { Page } from "playwright-core";
import { OUT, click, createRoom, ready, start, withTripot } from "./lib/harness.mjs";
import { lagProxy } from "./lib/lag-proxy.ts";
import { installBlinds } from "./lib/tape.mjs";

declare global {
  interface Window {
    __bernards: any;
    __moved: Promise<number>;
  }
}
const inGame = (p: Page) => p.waitForFunction(() => !!window.__bernards?.scene() && !!window.__bernards.local(), null, { timeout: 40_000 });
const key = (p: Page, type: "keydown" | "keyup", code: string) => p.evaluate(([t, c]) => void window.dispatchEvent(new KeyboardEvent(t as string, { code: c as string })), [type, code]);
const pilot = (p: Page, on: boolean) => p.evaluate((v) => void window.__bernards.autopilot(v), on);
const total = (p: Page) => p.evaluate(() => window.__bernards.scene().total as number);

async function alone(): Promise<number> {
  return withTripot("surprise:seul", async ({ join, hostLink, log }) => {
    const a = await join("Ana", hostLink, { query: "debug&fast", before: installBlinds });
    await createRoom(a, "bernards");
    await start(a); // un seul joueur suffit
    await inGame(a);

    // 1. Touches physiques : Z (KeyW) avance tout de suite.
    const y0 = await a.evaluate(() => window.__bernards.local().y as number);
    await key(a, "keydown", "KeyW");
    await a.waitForFunction((y) => window.__bernards.local().y > y + 0.4, y0, { timeout: 5000 });
    await key(a, "keyup", "KeyW");
    log("ZQSD répond");

    // 2. Menu : la nuit se met en pause, une touche se change, elle est gardée.
    await key(a, "keydown", "Escape");
    await a.locator(".bern .keymap").waitFor();
    await a.locator(".pause-veil:not([hidden])").waitFor();
    const duck = a.locator('[data-key="duck0"]');
    await duck.dispatchEvent("click");
    await a.waitForTimeout(150);
    await key(a, "keydown", "KeyR");
    if ((await a.locator('[data-key="duck0"]').textContent()) !== "R") throw new Error("la touche n'a pas changé");
    await key(a, "keydown", "Escape");
    await a.locator(".pause-veil").waitFor({ state: "hidden" });
    await key(a, "keydown", "KeyR");
    await a.waitForFunction(() => window.__bernards.local().duck === 1, null, { timeout: 5000 });
    await key(a, "keyup", "KeyR");
    log("menu, pause et touches modifiables");

    // Manette : elle est reconnue seule, et le stick donne une direction libre.
    await a.evaluate(() => {
      const pad = { id: "Manette d'essai (standard)", connected: true, mapping: "standard", axes: [0.7, -0.7, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
      navigator.getGamepads = () => [pad] as never;
    });
    const p0 = await a.evaluate(() => ({ x: window.__bernards.local().x as number, y: window.__bernards.local().y as number }));
    await a.waitForFunction((p) => window.__bernards.local().x > p.x + 0.4 && window.__bernards.local().y > p.y + 0.3, p0, { timeout: 6000 });
    await a.evaluate(() => void (navigator.getGamepads = () => []));
    log("manette");

    // 3. Un robot joue par l'écran : des familles sont relogées, la prédiction reste fidèle.
    await pilot(a, true);
    await a.waitForFunction(() => window.__bernards.scene().total > 0, null, { timeout: 70_000 });
    const c = ((await a.evaluate(() => window.__bernards.corrections())) as number[]).sort((x, y) => x - y);
    log(`premier objet rapporté, correction médiane ${((c[c.length >> 1] ?? 0) * 100).toFixed(1)} cm`);

    // 4. Rechargement de page en pleine nuit : on retrouve la même partie.
    const before = await total(a);
    await a.reload();
    await inGame(a);
    if ((await total(a)) < before) throw new Error("la partie a été perdue au rechargement");
    const x0 = await a.evaluate(() => window.__bernards.local().x as number);
    await key(a, "keydown", "KeyD");
    await a.waitForFunction((x) => Math.abs(window.__bernards.local().x - x) > 0.4, x0, { timeout: 5000 });
    await key(a, "keyup", "KeyD");
    log("rechargement : même nuit, mêmes commandes");
    await a.screenshot({ path: `${OUT}/surprise-seul.png` });
  });
}

async function pair(): Promise<number> {
  return withTripot("surprise:deux", async ({ join, hostLink, log, base }) => {
    const a = await join("Ana", hostLink, { query: "debug&fast", before: installBlinds });
    const link = await createRoom(a, "bernards");
    // Bob est loin : 300 ms, gigue et pertes. Ana joue chez elle, sans rien.
    const far = await lagProxy(base, 300);
    const b = await join("Bob", link.replace(`${base}/`, `${far.base}/?debug&fast`), { query: "debug&fast", before: installBlinds });
    await ready(b);
    await start(a);
    await inGame(a);
    await inGame(b);

    // Mon crabe bouge chez moi avant de bouger chez l'autre.
    const watch = (p: Page) => p.evaluate(() => {
      const y = () => window.__bernards.scene().crabs[0].y as number;
      const y0 = y();
      window.__moved = new Promise((r) => {
        const t = setInterval(() => Math.abs((window.__bernards.slot() === 0 ? window.__bernards.local().y : y()) - y0) > 0.25 && (clearInterval(t), r(Date.now())), 2);
      });
    });
    await watch(a);
    await watch(b);
    const t0 = Date.now();
    await key(a, "keydown", "KeyW");
    const [mine, theirs] = await Promise.all([a, b].map((p) => p.evaluate(() => window.__moved)));
    await key(a, "keyup", "KeyW");
    log(`mon écran ${mine! - t0} ms, l'autre ${theirs! - t0} ms après l'appui`);
    if (mine! >= theirs!) throw new Error("mon crabe devrait bouger chez moi d'abord");

    await pilot(a, true);
    await pilot(b, true);
    await a.waitForFunction(() => window.__bernards.scene().total > 0, null, { timeout: 90_000 });
    // Bob ferme sa page : Ana continue, sans pause ni attente.
    const tick = () => a.evaluate(() => window.__bernards.scene().tick as number);
    await b.close();
    const from = await tick();
    await a.waitForTimeout(4000);
    if ((await tick()) - from < 180) throw new Error("la nuit s'est arrêtée avec le départ de Bob");
    log("un joueur coupé ne retient personne");
    await a.screenshot({ path: `${OUT}/surprise-deux.png` });
    await click(a, ".bar-btn:has-text('Pause')");
    await a.locator(".pause-veil:not([hidden])").waitFor();
    far.close();
  });
}

const only = process.argv[2];
const codes = await Promise.all([only !== "deux" ? alone() : 0, only !== "seul" ? pair() : 0]);
process.exit(codes.some(Boolean) ? 1 : 0);
