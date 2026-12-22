#!/usr/bin/env tsx
/*
 * Parcours réels du jeu surprise, par l'interface : seul (touches, menu, premier vol, coupure du serveur),
 * à deux avec un joueur loin, puis avec les comptes (autre navigateur, lien de salle, expulsion) ; enfin la
 * qualité automatique et la mise au repos.
 * Prérequis : pnpm build. Usage : pnpm e2e:bernards [seul|deux|comptes|qualite]
 */
import type { Page } from "playwright-core";
import { OUT, PASSWORD, click, createRoom, ready, start, withTripot } from "./lib/harness.mjs";
import { lagProxy } from "./lib/lag-proxy.ts";
import { blind, installBlinds } from "./lib/tape.mjs";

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

    // 3. Un robot joue par l'écran : du butin est rapporté, la prédiction reste fidèle.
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
    const b = await join("Bob", link, { query: "debug&fast", via: far.base, before: installBlinds });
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

/** Une place par compte : la partie suit la personne, pas le navigateur. */
async function accounts(): Promise<number> {
  return withTripot("surprise:comptes", async ({ join, hostLink, log, base, browser, errors }) => {
    const view = { width: 1280, height: 800 };
    const a = await join("Ana", hostLink, { query: "debug&fast", viewport: view, before: installBlinds });
    const link = await createRoom(a, "bernards");
    const b = await join("Bob", link, { query: "debug&fast", before: installBlinds });
    await ready(b);
    await start(a);
    await Promise.all([inGame(a), inGame(b)]);
    const slot = (p: Page) => p.evaluate(() => window.__bernards.slot() as number);
    const at = (p: Page) => p.evaluate(() => { const c = window.__bernards.local(); return { x: c.x as number, y: c.y as number, shell: c.shell as number }; });
    const moves = async (p: Page, code: string) => {
      const from = await at(p);
      await key(p, "keydown", code);
      await p.waitForFunction((o) => { const c = window.__bernards.local(); return Math.hypot(c.x - o.x, c.y - o.y) > 0.4; }, from, { timeout: 8000 });
      await key(p, "keyup", code);
    };

    // 1. Bob porte quelque chose, puis arrive depuis un autre navigateur : même crabe, même objet.
    await pilot(b, true);
    await b.waitForFunction(() => window.__bernards.local().shell >= 0, null, { timeout: 60_000 });
    await pilot(b, false);
    const held = await at(b);
    const c = await (await browser.newContext({ viewport: view })).newPage();
    c.on("pageerror", (e) => errors.push(`[Bob ailleurs] ${e.message}`));
    await c.addInitScript("globalThis.__name ??= (f) => f");
    await installBlinds(c);
    await c.goto(`${base}/?debug&fast`);
    await c.fill("#pseudo", "Bob");
    await c.fill("#mot-de-passe", PASSWORD);
    await c.keyboard.press("Enter");
    await click(c, "button:has-text(\"C'est parti\")");
    await inGame(c);
    await b.locator(".note", { hasText: "Tu joues ailleurs" }).waitFor();
    if ((await slot(c)) !== 1) throw new Error("Bob n'a pas retrouvé son crabe");
    await c.waitForFunction((n) => window.__bernards.local().shell === n, held.shell, { timeout: 5000 });
    await moves(c, "KeyD");
    if ((await a.evaluate(() => window.__bernards.view().players.length)) !== 2) throw new Error("un compte a pris deux places");
    log("autre navigateur : même crabe, même objet, une seule place");

    // 2. Retour au premier : la partie revient, et l'autre page rend la main.
    await click(b, "button:has-text('Jouer ici')");
    await inGame(b);
    await c.locator(".note", { hasText: "Tu joues ailleurs" }).waitFor();
    await moves(b, "KeyA");
    log("« Jouer ici » : la partie revient");

    // 3. Le lien de la salle en pleine partie : un autre compte n'y prend pas de place, un administrateur regarde.
    const d = await join("Cleo", link, { query: "debug&fast", before: installBlinds });
    await d.locator(".den .counter").waitFor();
    await d.locator(".toast", { hasText: "commencé" }).waitFor();
    const e = await join("Dan", hostLink, { query: "debug&fast", before: installBlinds });
    await click(e, ".bar-btn:has-text('Administration')");
    await e.locator(".admin button", { hasText: "Observer" }).first().dispatchEvent("click");
    await e.waitForFunction(() => !!window.__bernards?.scene(), null, { timeout: 40_000 });
    if ((await slot(e)) !== -1) throw new Error("un observateur a pris un crabe");
    if (await e.locator(".bern-acts:not([hidden]) .bern-act").count()) throw new Error("un observateur voit des commandes");
    log("lien de salle en pleine partie : refusé avec une explication ; un administrateur observe");

    // 4. L'hôte expulse Bob : il sort tout de suite, la nuit continue, et le lien ne le ramène pas.
    await click(a, ".bar-btn:has-text('Administration')");
    await a.locator(".admin").getByText("Expulser").first().waitFor();
    const out = a.locator(".admin li li", { hasText: "Bob" }).locator("button", { hasText: "Expulser" });
    await out.first().dispatchEvent("click");
    await a.locator(".modal-card button.danger").first().dispatchEvent("click");
    await b.locator(".den .counter").waitFor({ timeout: 15_000 });
    const from = await a.evaluate(() => window.__bernards.scene().tick as number);
    await a.waitForFunction((t) => window.__bernards.scene().tick > t + 120, from, { timeout: 10_000 });
    if (!(await a.evaluate(() => window.__bernards.view().players[1].away))) throw new Error("Bob, expulsé, compte encore dans la partie");
    await b.goto("about:blank");
    await b.goto(link.replace("/#", "/?debug&fast#"));
    await b.locator(".den .counter").waitFor({ timeout: 15_000 });
    await b.waitForTimeout(1500);
    if (await b.evaluate(() => !!window.__bernards)) throw new Error("Bob est revenu malgré l'expulsion");
    log("expulsion : immédiate, la nuit continue, pas de retour par le lien");
  });
}

/** Images ralenties exprès : la qualité descend. En pause : plus une image, et le jeu se réveille. */
async function quality(): Promise<number> {
  return withTripot("surprise:qualité", async ({ join, hostLink, log }) => {
    const p = await join("Ana", hostLink, {
      query: "debug",
      viewport: { width: 1366, height: 768 },
      before: async (page) => {
        await installBlinds(page);
        await page.addInitScript(() => {
          const w = window as unknown as { __slow: number; __drawn: number };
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
          // Pas de carte graphique ici : on part du haut, comme si la machine en avait une.
          if (!localStorage.getItem("tripot.bernards.cran")) localStorage.setItem("tripot.bernards.cran", "0");
        });
      },
    });
    await createRoom(p, "bernards");
    await start(p);
    await inGame(p);
    await blind(p, true);
    const level = (name: string) => p.waitForFunction((n) => (window as unknown as { tripotPerf(): { level?: string } }).tripotPerf().level === n, name, { timeout: 40_000, polling: 100 });
    const cost = () => p.evaluate(() => (window as unknown as { tripotPerf(): { triangles: number } }).tripotPerf().triangles);
    await level("haute");
    const full = await cost();
    await p.evaluate(() => ((window as unknown as { __slow: number }).__slow = 60));
    await level("moyenne");
    await level("basse");
    await p.evaluate(() => ((window as unknown as { __slow: number }).__slow = 0));
    if ((await p.evaluate(() => localStorage.getItem("tripot.bernards.cran"))) !== "2") throw new Error("le cran trouvé n'est pas gardé");
    await p.waitForTimeout(500);
    const light = await cost();
    if (light > full * 0.75) throw new Error(`le cran bas n'allège rien : ${light} triangles contre ${full}`);
    log(`images ralenties : haute, moyenne, puis basse ; ${full} puis ${light} triangles`);

    const drawn = () => p.evaluate(() => (window as unknown as { __drawn: number }).__drawn);
    await click(p, ".bar-btn:has-text('Pause')");
    await p.locator(".pause-veil:not([hidden])").waitFor({ state: "attached" });
    await p.waitForTimeout(9000);
    const before = await drawn();
    await p.waitForTimeout(3000);
    if ((await drawn()) !== before) throw new Error("en pause, le jeu dessine encore");
    await click(p, ".pause-veil button");
    await p.waitForTimeout(1500);
    if ((await drawn()) === before) throw new Error("le jeu ne se réveille pas à la reprise");
    log("en pause : plus une image ; à la reprise, tout repart");
  });
}

const only = process.argv[2];
const want = (name: string) => !only || only === name;
const codes = await Promise.all([want("seul") ? alone() : 0, want("deux") ? pair() : 0, want("comptes") ? accounts() : 0, want("qualite") ? quality() : 0]);
process.exit(codes.some(Boolean) ? 1 : 0);
