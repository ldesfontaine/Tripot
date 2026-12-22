#!/usr/bin/env node
/*
 * Parcours réel de TheStick : deux joueurs, 150 ms d'aller-retour simulés avec gigue. Mon bonhomme
 * réagit tout de suite (prédiction), l'adversaire le voit après la latence, les coups portent, et la
 * manche va jusqu'au classement. Les touches sont de vrais événements clavier.
 * Prérequis : pnpm build. Usage : pnpm e2e:thestick
 */
import { FIGHT_PILOT } from "./lib/bots.mjs";
import { OUT, click, createRoom, ready, setToLimit, start, withTripot } from "./lib/harness.mjs";
import { installBlinds } from "./lib/tape.mjs";

const code = await withTripot(
  "e2e:stick",
  async ({ join, hostLink, log }) => {
    const a = await join("Ana", hostLink, { query: "debug&fast" });
    const link = await createRoom(a, "thestick");
    await setToLimit(a, "Durée de manche");
    await setToLimit(a, "Vies");
    const b = await join("Bob", link, { query: "debug&fast", before: installBlinds });
    await ready(b);
    await start(a);
    for (const p of [a, b]) await p.waitForFunction(() => window.__thestick?.local?.(), null, { timeout: 20_000 });
    await a.waitForTimeout(2000); // atterrissage

    // 1. Réactivité : mesurée dans chaque page, à l'horloge commune de la machine.
    const slot = await a.evaluate(() => window.__thestick.slot());
    const watch = (p) => p.evaluate((s) => {
      const x = () => window.__thestick.fighters().find((f) => f.slot === s)?.x;
      const x0 = x();
      window.__moved = new Promise((r) => {
        const t = setInterval(() => Math.abs(x() - x0) > 0.5 && (clearInterval(t), r(Date.now())), 2);
      });
    }, slot);
    await watch(a);
    await watch(b);
    const t0 = await a.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD" }));
      return Date.now();
    });
    const [mine, theirs] = await Promise.all([a, b].map((p) => p.evaluate(() => window.__moved)));
    await a.evaluate(() => window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD" })));
    log(`réaction locale ${mine - t0} ms, vue par l'adversaire ${theirs - t0} ms`);
    if (mine >= theirs) throw new Error("la prédiction locale devrait précéder la vue distante");

    // 2. Combat jusqu'au bout : Ana fonce sur Bob, qui se défend.
    for (const p of [a, b]) await p.evaluate(FIGHT_PILOT);
    await a.waitForFunction(() => window.__thestick.fighters().some((f) => f.dmg > 0), null, { timeout: 40_000 });
    await a.screenshot({ path: `${OUT}/stick-combat.png` });
    log("les coups portent");
    for (const p of [a, b]) await p.waitForSelector(".podium:not([hidden])", { timeout: 80_000 });
    const c = (await a.evaluate(() => window.__thestick.corrections())).sort((x, y) => x - y);
    log(`fin : ${await a.locator(".podium h1").textContent()}, correction médiane ${(c[Math.floor(c.length / 2)] ?? 0).toFixed(1)} px`);
    await a.screenshot({ path: `${OUT}/stick-fin.png` });
    await click(a, ".podium button");
    for (const p of [a, b]) await p.waitForSelector(".room");
    log("retour à la salle");
  },
  { env: { TRIPOT_LAG_MS: "37", TRIPOT_JITTER_MS: "10" } },
);
process.exit(code);
