#!/usr/bin/env tsx
/*
 * Parcours réels de TheHeist, par l'interface : seul (touches, menu, classes, vol, rechargement), à deux avec un
 * joueur loin (secret de la lumière compris), les comptes (autre navigateur, lien de salle, observateur, expulsion),
 * deux manches à deux rôles échangés, une partie entière jusqu'à « Rejouer », et la qualité automatique avec la mise au repos.
 * Prérequis : pnpm build. Usage : pnpm e2e:theheist [seul|deux|manche|comptes|partie|qualite]
 */
import type { Page } from "playwright-core";
import { OUT, PASSWORD, click, createRoom, ready, start, withTripot } from "./lib/harness.mjs";
import { lagProxy } from "./lib/lag-proxy.ts";
import { blind, installBlinds } from "./lib/tape.mjs";
import { autopilot } from "./theheist/pilote.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    __heist: any;
    __moved: Promise<number>;
  }
}
/** PERSOS=anciens : le même parcours avec les personnages d'avant. */
const QUERY = `debug&fast${process.env.PERSOS ? `&persos=${process.env.PERSOS}` : ""}`;
const inGame = (p: Page) => p.waitForFunction(() => !!window.__heist?.scene() && !!window.__heist.local(), null, { timeout: 40_000 });
const key = (p: Page, type: "keydown" | "keyup", code: string) => p.evaluate(([t, c]) => void window.dispatchEvent(new KeyboardEvent(t as string, { code: c as string })), [type, code]);
const pilot = (p: Page, on: boolean) => (on ? p.evaluate(autopilot) : p.evaluate(() => void window.__heist.auto(null)));
const at = (p: Page) => p.evaluate(() => { const c = window.__heist.local(); return { x: c.x as number, y: c.y as number, k: c.k as number }; });
const moves = async (p: Page, code: string) => {
  const from = await at(p);
  await key(p, "keydown", code);
  await p.waitForFunction((o) => { const c = window.__heist.local(); return Math.hypot(c.x - o.x, c.y - o.y) > 0.4; }, from, { timeout: 8000 });
  await key(p, "keyup", code);
};
const pick = (p: Page, option: string) => click(p, `.seg:text-is("${option}")`);
const sane = async (p: Page) => {
  if (await p.locator(".modal-card", { hasText: "Bienvenue" }).count()) throw new Error("le mot de bienvenue s'ouvre par-dessus la partie");
};

async function alone(): Promise<number> {
  return withTripot("theheist:seul", async ({ join, hostLink, log }) => {
    const a = await join("Ana", hostLink, { query: QUERY, before: installBlinds });
    await createRoom(a, "theheist");
    await pick(a, "Casino");
    await start(a); // un seul joueur suffit : un robot tient l'autre camp
    await inGame(a);
    const teams = (await a.evaluate(() => window.__heist.view().players.map((p: any) => p.team))) as number[];
    if (teams.length !== 2 || teams[0] === teams[1]) throw new Error(`équipes : ${teams}`);
    // Classe : la touche 2 change de personnage pendant la préparation.
    const cls = () => a.evaluate(() => window.__heist.local().cls as number);
    const first = await cls();
    await key(a, "keydown", first === 2 ? "Digit2" : "Digit1");
    await a.waitForFunction((n) => window.__heist.local().cls !== n, first, { timeout: 5000 });
    log("classe changée pendant la préparation");

    // 1. Touches physiques : Z (KeyW) avance tout de suite.
    await moves(a, "KeyW");
    log("ZQSD répond");

    // 2. Menu : la partie se met en pause, une touche se change, elle est gardée.
    await key(a, "keydown", "Escape");
    await a.locator(".heist .keymap").waitFor();
    await a.locator(".pause-veil:not([hidden])").waitFor();
    await a.locator('[data-key="duck0"]').dispatchEvent("click");
    await a.waitForTimeout(150);
    await key(a, "keydown", "KeyR");
    if ((await a.locator('[data-key="duck0"]').textContent()) !== "R") throw new Error("la touche n'a pas changé");
    // N et M règlent le son : elles ne se donnent pas à un geste.
    for (const letter of ["n", "m"]) {
      await a.locator('[data-key="duck0"]').dispatchEvent("click");
      await a.keyboard.press(letter);
      if ((await a.locator('[data-key="duck0"]').textContent()) !== "R") throw new Error(`la touche ${letter} sert au son et à un geste`);
    }
    await key(a, "keydown", "Escape");
    await a.locator(".pause-veil").waitFor({ state: "hidden" });
    await key(a, "keydown", "KeyR");
    await a.waitForFunction(() => window.__heist.local().duck === 1, null, { timeout: 5000 });
    await key(a, "keyup", "KeyR");
    log("menu, pause et touches modifiables");

    // Manette : reconnue seule, le stick donne une direction libre et le second tourne le regard.
    await a.evaluate(() => {
      const pad = { id: "Manette d'essai (standard)", connected: true, mapping: "standard", axes: [0.7, -0.7, 0.8, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
      navigator.getGamepads = () => [pad] as never;
    });
    const p0 = { ...(await at(a)), yaw: await a.evaluate(() => window.__heist.look.yaw as number) };
    await a.waitForFunction((p) => Math.hypot(window.__heist.local().x - p.x, window.__heist.local().y - p.y) > 0.4 && Math.abs(window.__heist.look.yaw - p.yaw) > 0.2, p0, { timeout: 6000 });
    await a.evaluate(() => void (navigator.getGamepads = () => []));
    log("manette");

    // 3. Un robot joue par l'écran : il vole la cible, une sortie s'ouvre et s'annonce.
    await pilot(a, true);
    await a.waitForFunction(() => window.__heist.scene().exit >= 0 || window.__heist.view().results.length > 0, null, { timeout: 120_000 });
    const c = ((await a.evaluate(() => window.__heist.corrections())) as number[]).sort((x, y) => x - y);
    log(`cible volée, correction médiane ${((c[c.length >> 1] ?? 0) * 100).toFixed(1)} cm`);
    await pilot(a, false);

    // 4. Rechargement de page en pleine manche : on retrouve la même partie, sans fenêtre par-dessus.
    const before = await a.evaluate(() => ({ round: window.__heist.scene().round as number, points: window.__heist.view().players[0].points as number }));
    await a.evaluate(() => localStorage.removeItem("tripot.onboarded"));
    await a.reload();
    await inGame(a);
    const after = await a.evaluate(() => ({ round: window.__heist.scene().round as number, points: window.__heist.view().players[0].points as number }));
    if (after.round < before.round || after.points < before.points) throw new Error("la partie a été perdue au rechargement");
    await sane(a);
    log("rechargement : même partie, rien par-dessus");
    await a.screenshot({ path: `${OUT}/theheist-seul.png` });
  });
}

async function pair(): Promise<number> {
  return withTripot("theheist:deux", async ({ join, hostLink, log, base }) => {
    const a = await join("Ana", hostLink, { query: QUERY, before: installBlinds });
    const link = await createRoom(a, "theheist");
    await pick(a, "Casino");
    // Bob est loin : 300 ms, gigue et pertes. Ana joue chez elle, sans rien.
    const far = await lagProxy(base, 300);
    const b = await join("Bob", link, { query: QUERY, via: far.base, before: installBlinds });
    await ready(b);
    await start(a);
    await Promise.all([inGame(a), inGame(b)]);
    await sane(b);
    const roles = await Promise.all([a, b].map((p) => p.evaluate(() => window.__heist.net().team as number)));
    if (roles[0] === roles[1]) throw new Error("à deux, un joueur doit être vigile et l'autre voleur");
    const thief = roles[0] === 0 ? a : b;
    const guard = roles[0] === 0 ? b : a;

    // Mon geste se voit chez moi sans attendre l'aller-retour, même à 300 ms.
    // Personne ne bouge pendant la préparation : on attend le jeu.
    await thief.waitForFunction(() => window.__heist.scene().phase === 1, null, { timeout: 40_000, polling: 50 });
    const reaction = await thief.evaluate(async () => {
      const h = window.__heist;
      const x0 = h.local().x;
      const y0 = h.local().y;
      const t0 = performance.now();
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" }));
      while (Math.hypot(h.local().x - x0, h.local().y - y0) < 0.02 && performance.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 2));
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW" }));
      return performance.now() - t0;
    });
    log(`voleur : premier mouvement ${reaction.toFixed(0)} ms après l'appui`);
    if (reaction > 200) throw new Error("mon personnage attend le réseau");

    // Dans le noir, le vigile ne reçoit rien du voleur : sa place n'est pas dans la mémoire de sa page.
    const leak = await guard.evaluate(async () => {
      const h = window.__heist;
      let hidden = 0;
      for (let k = 0; k < 60; k++) {
        const o = h.scene().actors.find((x: any) => x.team === 0);
        const row = h.rows(o.slot) as number[];
        if (!(row[0]! & 4)) hidden++, row.slice(1).some((x) => x !== 0) && (hidden = -999);
        await new Promise((r) => setTimeout(r, 50));
      }
      return hidden;
    });
    if (leak < 0) throw new Error("l'écran du vigile connaît un voleur qu'il ne voit pas");
    log(`voleur hors de vue ${leak} fois sur 60 : rien dans les messages`);

    // Bob ferme sa page : Ana continue, un robot prend le relais.
    const tick = () => a.evaluate(() => window.__heist.scene().tick as number);
    await b.close();
    const from = await tick();
    await a.waitForTimeout(4000);
    if ((await tick()) - from < 160) throw new Error("la partie s'est arrêtée avec le départ de Bob");
    log("un joueur coupé ne retient personne");
    await a.screenshot({ path: `${OUT}/theheist-deux.png` });
    await click(a, ".bar-btn:has-text('Pause')");
    await a.locator(".pause-veil:not([hidden])").waitFor();
    far.close();
  });
}

/** Une place par compte : la partie suit la personne, pas le navigateur. */
async function accounts(): Promise<number> {
  return withTripot("theheist:comptes", async ({ join, hostLink, log, base, browser, errors }) => {
    const view = { width: 1280, height: 800 };
    const a = await join("Ana", hostLink, { query: QUERY, viewport: view, before: installBlinds });
    const link = await createRoom(a, "theheist");
    const b = await join("Bob", link, { query: QUERY, before: installBlinds });
    await ready(b);
    await start(a);
    await Promise.all([inGame(a), inGame(b)]);
    const slot = (p: Page) => p.evaluate(() => window.__heist.slot() as number);
    await a.waitForFunction(() => window.__heist.scene().phase === 1, null, { timeout: 30_000 });

    // 1. Bob arrive depuis un autre navigateur, neuf : même personnage, une seule place, aucun message par-dessus.
    const c = await (await browser.newContext({ viewport: view })).newPage();
    c.on("pageerror", (e) => errors.push(`[Bob ailleurs] ${e.message}`));
    await c.addInitScript("globalThis.__name ??= (f) => f");
    await installBlinds(c);
    await c.goto(`${base}/?${QUERY}`);
    await c.fill("#pseudo", "Bob");
    await c.fill("#mot-de-passe", PASSWORD);
    await c.keyboard.press("Enter");
    await inGame(c);
    await c.waitForTimeout(800);
    await sane(c);
    await b.locator(".note", { hasText: "Tu joues ailleurs" }).waitFor();
    if ((await slot(c)) !== 1) throw new Error("Bob n'a pas retrouvé son personnage");
    await moves(c, "KeyD");
    if ((await a.evaluate(() => window.__heist.view().players.filter((p: any) => !p.bot).length)) !== 2) throw new Error("un compte a pris deux places");
    log("autre navigateur : même personnage, une seule place, partie dégagée");

    // 2. Retour au premier : la partie revient, et l'autre page rend la main.
    await click(b, "button:has-text('Jouer ici')");
    await inGame(b);
    await c.locator(".note", { hasText: "Tu joues ailleurs" }).waitFor();
    await moves(b, "KeyA");
    log("« Jouer ici » : la partie revient");

    // 3. Le lien de la salle en pleine partie : un autre compte attend la suivante sans prendre de place, un administrateur regarde.
    const d = await join("Cleo", link, { query: QUERY, before: installBlinds });
    await d.locator(".room-side.wait", { hasText: "Une partie est en cours" }).waitFor();
    if (await d.evaluate(() => !!window.__heist)) throw new Error("Cleo est entrée dans la partie en cours");
    if ((await a.evaluate(() => window.__heist.view().players.filter((p: any) => !p.bot).length)) !== 2) throw new Error("Cleo a pris une place dans la partie en cours");
    const e = await join("Dan", hostLink, { query: QUERY, before: installBlinds });
    await click(e, ".bar-btn:has-text('Administration')");
    await e.locator(".admin button", { hasText: "Observer" }).first().dispatchEvent("click");
    await e.waitForFunction(() => !!window.__heist?.scene(), null, { timeout: 40_000 });
    if ((await slot(e)) !== -1) throw new Error("un observateur a pris une place");
    if (await e.locator(".heist-acts:not([hidden]) .heist-act").count()) throw new Error("un observateur voit des commandes");
    log("lien de salle en pleine partie : on attend la suivante ; un administrateur observe");

    // 4. L'hôte expulse Bob : il sort tout de suite, la partie continue, et le lien ne le ramène pas.
    await click(a, ".bar-btn:has-text('Administration')");
    await a.locator(".admin").getByText("Expulser").first().waitFor();
    const out = a.locator(".admin li li", { hasText: "Bob" }).locator("button", { hasText: "Expulser" });
    await out.first().dispatchEvent("click");
    await a.locator(".modal-card button.danger").first().dispatchEvent("click");
    await b.locator(".note", { hasText: "Demande un lien à un admin" }).waitFor({ timeout: 15_000 });
    const from = await a.evaluate(() => window.__heist.scene().tick as number);
    await a.waitForFunction((t) => window.__heist.scene().tick > t + 120, from, { timeout: 10_000 });
    if (!(await a.evaluate(() => window.__heist.view().players[1].away))) throw new Error("Bob, expulsé, compte encore dans la partie");
    await b.goto("about:blank");
    await b.goto(link.replace("/#", `/?${QUERY}#`));
    await b.locator(".note", { hasText: "Demande un lien à un admin" }).waitFor({ timeout: 15_000 });
    await b.waitForTimeout(1500);
    if (await b.evaluate(() => !!window.__heist)) throw new Error("Bob est revenu malgré l'expulsion");
    log("expulsion : immédiate, la partie continue, pas de retour par le lien");
  });
}

/** Une partie courte, jusqu'au tableau de fin, puis on rejoue. */
async function whole(): Promise<number> {
  return withTripot("theheist:partie", async ({ join, hostLink, log }) => {
    const a = await join("Ana", hostLink, { query: QUERY, before: installBlinds });
    await createRoom(a, "theheist");
    await pick(a, "Métro");
    for (const [label, n] of [["Manches", 2], ["Durée", 4]] as const) for (let i = 0; i < n; i++) await a.locator(".field", { hasText: label }).locator("button[aria-label=moins]").first().dispatchEvent("click"), await a.waitForTimeout(60);
    await start(a);
    await inGame(a);
    await pilot(a, true);
    await a.waitForFunction(() => window.__heist.view().results.length > 0, null, { timeout: 130_000 });
    log("première manche jouée");
    await a.locator(".heist-board.podium .heist-card").waitFor({ timeout: 150_000 });
    await a.screenshot({ path: `${OUT}/theheist-fin.png` });
    await click(a, "[data-again]");
    await a.waitForFunction(() => window.__heist?.scene() && !window.__heist.view().ended && window.__heist.scene().phase === 0, null, { timeout: 30_000 });
    log("tableau de fin, puis « Rejouer »");
  });
}

/**
 * Deux manches à deux, dans deux navigateurs, les rôles échangés. Première : le vigile ne bouge pas, le voleur vole et
 * sort. Seconde : on en vient aux mains, le vaincu revient. Chacun lit à l'écran ce qui le concerne.
 */
async function rounds(): Promise<number> {
  return withTripot("theheist:manche", async ({ join, hostLink, log }) => {
    const size = { viewport: { width: 1280, height: 720 } };
    const a = await join("Ana", hostLink, { query: QUERY, before: installBlinds, ...size });
    const link = await createRoom(a, "theheist");
    await pick(a, "Casino");
    const b = await join("Bob", link, { query: QUERY, before: installBlinds, ...size });
    await ready(b);
    await start(a);
    await Promise.all([inGame(a), inGame(b)]);
    const both = [a, b];
    // Tout ce que l'écran annonce, noté au passage.
    for (const p of both) await p.evaluate(() => {
      const seen: string[] = ((window as any).__said = []);
      const note = (): void => document.querySelectorAll(".heist-role, .heist-tip:not([hidden]), .heist-big:not([hidden])").forEach((e) => {
        const text = (e as HTMLElement).innerText.replace(/\s+/g, " ").trim();
        if (text && !seen.includes(text)) seen.push(text);
      });
      setInterval(note, 60);
    });
    const said = (p: Page) => p.evaluate(() => (window as any).__said as string[]);
    const reads = (p: Page, what: RegExp, ms = 20_000) => p.waitForFunction((src) => ((window as any).__said as string[]).some((t) => new RegExp(src).test(t)), what.source, { timeout: ms, polling: 100 }).catch(async () => { throw new Error(`jamais lu : ${what} ; lu : ${(await said(p)).join(" / ")}`); });
    const shot = async (name: string): Promise<void> => {
      await Promise.all(both.map((p) => blind(p, false)));
      await a.waitForTimeout(500);
      await Promise.all(both.map((p, i) => p.screenshot({ path: `${OUT}/theheist-manche-${name}-${i ? "bob" : "ana"}.png` })));
      await Promise.all(both.map((p) => blind(p, true)));
    };
    const cast = async () => {
      const team = (await a.evaluate(() => window.__heist.net().team)) as number;
      return team === 0 ? { thief: a, guard: b } : { thief: b, guard: a };
    };
    const phase = (n: number, ms: number) => a.waitForFunction((k) => window.__heist.scene().phase === k, n, { timeout: ms, polling: 100 });

    const one = await cast();
    await reads(one.thief, /Vole la caisse/);
    await reads(one.guard, /Protège la caisse/);
    await shot("1-choix");
    await phase(1, 15_000);
    await pilot(one.thief, true);
    await reads(one.thief, /Tu as .*Sortie ouverte/, 60_000);
    await reads(one.guard, /est volée ! Sortie ouverte/, 5_000);
    await shot("2-vol");
    await phase(2, 60_000);
    const first = (await a.evaluate(() => window.__heist.view().results)) as { won: number; how: number }[];
    if (first[0]?.won !== 0 || first[0]?.how !== 0) throw new Error(`la cible est sortie, résultat : ${JSON.stringify(first)}`);
    await shot("3-fin");
    log("première manche : volée, annoncée aux deux, sortie, gagnée");

    await a.waitForFunction(() => window.__heist.scene().round === 1, null, { timeout: 20_000 });
    const two = await cast();
    if (two.thief === one.thief) throw new Error("les rôles ne s'échangent pas");
    await phase(1, 20_000);
    await pilot(two.thief, true);
    await pilot(two.guard, true);
    // Quelqu'un tombe, et revient en moins de quinze secondes.
    const down = async (): Promise<Page> => {
      for (const until = Date.now() + 120_000; Date.now() < until; ) {
        for (const p of both) if (await p.evaluate(() => window.__heist.local().st === 4)) return p;
        await a.waitForTimeout(100);
      }
      throw new Error("deux minutes de poursuite, personne n'est tombé");
    };
    const loser = await down();
    await shot("4-chute");
    const from = Date.now();
    await loser.waitForFunction(() => window.__heist.local().st !== 4 || window.__heist.scene().phase > 1, null, { timeout: 17_000, polling: 100 });
    log(`seconde manche : rôles échangés, le ${loser === two.thief ? "voleur" : "vigile"} tombe et revient ${((Date.now() - from) / 1000).toFixed(0)} s après la capture`);
    await shot("5-retour");
    for (const p of both) await sane(p);
  });
}

/** Images ralenties exprès : la qualité descend. En pause : plus une image, et le jeu se réveille. */
async function quality(): Promise<number> {
  return withTripot("theheist:qualité", async ({ join, hostLink, log }) => {
    const p = await join("Ana", hostLink, {
      query: QUERY.replace("&fast", ""),
      viewport: { width: 1366, height: 768 },
      // Un écran de portable : à densité 1, les deux crans dessinent autant de pixels.
      density: 1.5,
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
          if (!localStorage.getItem("tripot.theheist.cran")) localStorage.setItem("tripot.theheist.cran", "0");
        });
      },
    });
    await createRoom(p, "theheist");
    await pick(p, "Casino");
    await start(p);
    await inGame(p);
    await blind(p, true);
    type Perf = { level?: string; triangles: number };
    const level = (name: string) => p.waitForFunction((n) => (window as unknown as { tripotPerf(): Perf }).tripotPerf().level === n, name, { timeout: 60_000, polling: 100 });
    const cost = () => p.evaluate(() => (window as unknown as { tripotPerf(): Perf }).tripotPerf().triangles);
    await level("haute");
    // On compare des lieux complets : les modèles arrivent pendant les premières secondes.
    const settled = async (): Promise<number> => {
      const seen: number[] = [];
      for (let k = 0; k < 20; k++) {
        seen.push(await cost());
        if (k > 3 && Math.max(...seen.slice(-4)) - Math.min(...seen.slice(-4)) < seen.at(-1)! * 0.01) break;
        await p.waitForTimeout(700);
      }
      log(`triangles : ${seen.join(", ")}`);
      return seen.at(-1)!;
    };
    const pixels = () => p.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>(".heist-stage canvas")!; return c.width * c.height; });
    // Tout de suite : sans carte graphique, la qualité peut descendre pendant qu'on attend les modèles.
    const big = await pixels();
    const full = await settled();
    await p.evaluate(() => ((window as unknown as { __slow: number }).__slow = 60));
    await level("moyenne");
    await level("basse");
    await p.evaluate(() => ((window as unknown as { __slow: number }).__slow = 0));
    if ((await p.evaluate(() => localStorage.getItem("tripot.theheist.cran"))) !== "2") throw new Error("le cran trouvé n'est pas gardé");
    const light = await settled();
    // Tous les crans sont légers maintenant : le bas tient son budget, et dessine surtout moins de pixels.
    const small = await pixels();
    if (light > 200_000 || light >= full || small > big * 0.8) throw new Error(`le cran bas n'allège rien : ${light} triangles contre ${full}, ${small} pixels contre ${big}`);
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
// Deux par deux : chaque parcours a son serveur et ses navigateurs.
const first = await Promise.all([want("seul") ? alone() : 0, want("deux") ? pair() : 0]);
const second = await Promise.all([want("comptes") ? accounts() : 0, want("partie") ? whole() : 0]);
const third = await Promise.all([want("manche") ? rounds() : 0, want("qualite") ? quality() : 0]);
process.exit([...first, ...second, ...third].some(Boolean) ? 1 : 0);
