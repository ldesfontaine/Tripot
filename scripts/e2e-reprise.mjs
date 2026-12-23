#!/usr/bin/env node
/*
 * Un invité coupé en pleine partie, dans chacun des jeux : page rechargée, navigateur fermé puis rouvert, et retour
 * d'un autre navigateur avec l'accord de l'hôte. À chaque fois, la même place, et elle répond vraiment.
 * Prérequis : pnpm build. Usage : pnpm e2e:reprise [jeu…]
 */
import { JOUR_DE_PAIE, MONOFLOP, playMany, playOne } from "./lib/bots.mjs";
import { click, createRoom, ready, setToLimit, start, withTripot } from "./lib/harness.mjs";
import { installBlinds } from "./lib/tape.mjs";

const must = (ok, what) => {
  if (!ok) throw new Error(what);
};
const press = (page, type, code) => page.evaluate(([t, c]) => window.dispatchEvent(new KeyboardEvent(t, { code: c })), [type, code]);

/** Plateaux : l'invité retrouve ses comptes et joue son prochain tour depuis sa page. */
const board = (prefs) => ({
  inGame: async (p) => {
    await p.locator(".seat.me").waitFor();
    must(/Gus/.test(await p.locator(".seat.me").textContent()), "ce n'est pas la place de Gus");
  },
  async acts(guest, host) {
    // L'hôte ne joue que lorsque l'invité n'a rien à faire : au bout du compte, c'est l'invité qui a cliqué.
    for (let k = 0; k < 400; k++) {
      const choices = () => guest.locator(".actions").textContent();
      const before = await choices();
      const label = await playOne([guest], prefs);
      if (label) {
        // Un coup accepté change ce qu'il peut faire ensuite ; refusé, les mêmes boutons restent.
        for (let w = 0; w < 100; w++) {
          await guest.waitForTimeout(100);
          if ((await choices()) !== before) return;
        }
        throw new Error(`le coup de l'invité reste sans effet : ${label}, ${(await guest.locator(".toast").allTextContents()).join(" | ")}`);
      }
      await playOne([host], prefs);
      await guest.waitForTimeout(100);
    }
    throw new Error("l'invité ne peut plus jouer");
  },
  before: (guest, host) => playMany([guest, host], prefs, 6),
});

const GAMES = {
  monoflop: board(MONOFLOP),
  "jour-de-paie": board(JOUR_DE_PAIE),
  thestick: {
    settings: async (host) => {
      // Une seule longue manche : la fin d'une manche fige tout le monde quelques secondes.
      await setToLimit(host, "Vies par manche", "plus");
      await setToLimit(host, "Durée d'une manche, au plus", "plus");
      await host.locator(".field", { hasText: "Événements" }).locator("button", { hasText: "Aucun" }).dispatchEvent("click");
      await click(host, ".seg", { hasText: "Le couloir" });
    },
    inGame: (p) => p.waitForFunction(() => !!window.__thestick?.local?.(), null, { timeout: 40_000 }),
    before: (guest) => guest.waitForTimeout(6000), // assez de gestes envoyés pour que la numérotation compte
    /** Jugé sur l'écran de l'hôte : c'est ce que le serveur a accepté. */
    async acts(guest, host) {
      const slot = await guest.evaluate(() => window.__thestick.slot());
      const at = () => host.evaluate((s) => window.__thestick.fighters().find((f) => f.slot === s)?.x ?? null, slot);
      const seen = [];
      for (const code of ["KeyD", "KeyA", "KeyD", "KeyA"]) {
        const from = await at();
        await press(guest, "keydown", code);
        await guest.waitForTimeout(500);
        await press(guest, "keyup", code);
        await guest.waitForTimeout(400);
        const to = await at();
        if (from !== null && to !== null && Math.abs(to - from) > 40) return;
        seen.push(await guest.evaluate((s) => { const f = window.__thestick.fighters().find((x) => x.slot === s); return f ? { x: Math.round(f.x), y: Math.round(f.y), act: f.act, vies: f.lives, mien: Math.round(window.__thestick.local()?.x ?? -1) } : null; }, slot), from, to);
      }
      throw new Error(`le bonhomme de l'invité ne bouge pas chez l'hôte : ${JSON.stringify(seen)}`);
    },
  },
  theheist: {
    inGame: (p) => p.waitForFunction(() => window.__heist?.scene?.()?.tick > 0 && !!window.__heist.local(), null, { timeout: 60_000 }),
    before: async (guest) => {
      // La manche commence après la présentation des rôles.
      await guest.waitForFunction(() => window.__heist.scene().phase !== 0, null, { timeout: 60_000 });
      await guest.waitForTimeout(1000);
    },
    /** Position après un temps d'arrêt : la prédiction refusée par le serveur serait déjà revenue en arrière. */
    async acts(guest) {
      const at = () => guest.evaluate(() => ({ x: window.__heist.local().x, y: window.__heist.local().y }));
      for (const code of ["KeyW", "KeyS", "KeyA", "KeyD"]) {
        const from = await at();
        await press(guest, "keydown", code);
        await guest.waitForTimeout(700);
        await press(guest, "keyup", code);
        await guest.waitForTimeout(900);
        const to = await at();
        if (Math.hypot(to.x - from.x, to.y - from.y) > 0.5) return;
      }
      throw new Error("le personnage de l'invité ne bouge plus");
    },
  },
};

const wanted = process.argv.slice(2);
let failed = false;
for (const [game, g] of Object.entries(GAMES).filter(([id]) => !wanted.length || wanted.includes(id))) {
  const code = await withTripot(`e2e:reprise ${game}`, async ({ browser, errors, join, hostLink, base, log }) => {
    const query = "debug&fast";
    const open = async (url, context) => {
      const page = await (context ?? (await browser.newContext({ viewport: { width: 1280, height: 800 } }))).newPage();
      page.setDefaultTimeout(40_000);
      page.on("pageerror", (e) => errors.push(`[Gus] ${e.message}`));
      await installBlinds(page);
      await page.goto(url.replace("/#", `/?${query}#`));
      return page;
    };
    const host = await join("Ana", hostLink, { query, before: installBlinds });
    const link = await createRoom(host, game);
    await g.settings?.(host);
    let gus = await open(link);
    await gus.fill("#pseudo", "Gus");
    await gus.keyboard.press("Enter");
    await ready(gus);
    await start(host);
    await g.inGame(gus);
    await g.before(gus, host);
    await g.acts(gus, host);

    await gus.reload();
    await g.inGame(gus);
    await g.acts(gus, host);
    log("page rechargée : même place, elle répond");

    const context = gus.context();
    await gus.close();
    gus = await open(`${base}/?${query}`, context);
    await g.inGame(gus);
    await g.acts(gus, host);
    log("navigateur rouvert sans le lien : même place, elle répond");

    await gus.close();
    const far = await open(link);
    await far.locator("[data-seat=Gus]").click();
    await host.locator(".claim button", { hasText: "Accepter" }).click();
    await g.inGame(far);
    await g.acts(far, host);
    log("autre navigateur, avec l'accord de l'hôte : même place, elle répond");
  });
  failed ||= code !== 0;
}
process.exit(failed ? 1 : 0);
