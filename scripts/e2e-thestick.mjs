#!/usr/bin/env node
/*
 * Parcours réel de TheStick : deux joueurs, 150 ms d'aller-retour simulés avec gigue. Mon bonhomme
 * réagit tout de suite (prédiction), l'adversaire le voit après la latence, les coups portent, et la
 * manche va jusqu'au classement. Les touches sont de vrais événements clavier.
 * Prérequis : pnpm build. Usage : pnpm e2e:thestick
 */
import { pilotFight } from "./lib/bots.mjs";
import { OUT, click, createRoom, ready, setToLimit, start, withTripot } from "./lib/harness.mjs";
import { installBlinds } from "./lib/tape.mjs";

const code = await withTripot(
  "e2e:stick",
  async ({ join, hostLink, log }) => {
    const a = await join("Ana", hostLink, { query: "debug&fast" });
    const link = await createRoom(a, "thestick");
    await setToLimit(a, "Manches à gagner");
    await setToLimit(a, "Durée d'une manche, au plus");
    // Plusieurs vies : un robot qui tombe tout seul ne finit pas le match avant le premier coup.
    await setToLimit(a, "Vies par manche", "plus");
    await click(a, ".seg", { hasText: "La Grande Roue" }); // un lieu fixe, au sol dégagé autour des départs
    const b = await join("Bob", link, { query: "debug&fast", before: installBlinds });
    await ready(b);
    await start(a);
    for (const p of [a, b]) await p.waitForFunction(() => window.__thestick?.local?.(), null, { timeout: 20_000 });
    await a.waitForTimeout(2000); // atterrissage

    // Le côté de départ est tiré au sort. À droite, il manque de place pour courir à droite : on recule d'abord.
    if ((await a.evaluate(() => window.__thestick.local().x)) > 800) {
      await a.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyA" })));
      await a.waitForTimeout(380);
      await a.evaluate(() => window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyA" })));
      await a.waitForTimeout(400);
    }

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

    // 2. Commandes : une touche changée sert tout de suite, l'ancienne ne fait plus rien, la manette marche.
    await a.locator(".bar-tools button", { hasText: "Commandes" }).click();
    await a.locator("button[aria-label='Changer la touche, Aller à droite']").first().click();
    await a.keyboard.press("p");
    await a.locator(".key", { hasText: "P" }).first().waitFor();
    // N et M règlent le son : elles ne se donnent pas à un coup.
    for (const key of ["n", "m"]) {
      const last = a.locator(".keymap .key").last();
      const before = await last.textContent();
      await last.dispatchEvent("click");
      await a.keyboard.press(key);
      if ((await last.textContent()) !== before) throw new Error(`la touche ${key} sert au son et à un coup`);
      if (await a.locator(".son").isVisible()) throw new Error("régler une touche ouvre le volet du son");
    }
    await a.screenshot({ path: `${OUT}/stick-commandes.png` });
    await a.locator("button:has-text(\"C'est bon\")").click();
    const buttons = async (act) => {
      const x = () => a.evaluate(() => window.__thestick.local()?.x ?? 0);
      const before = await x();
      await act();
      return (await x()) - before;
    };
    const hold = (code) => async () => {
      await a.evaluate((c) => window.dispatchEvent(new KeyboardEvent("keydown", { code: c })), code);
      await a.waitForTimeout(130);
      await a.evaluate((c) => window.dispatchEvent(new KeyboardEvent("keyup", { code: c })), code);
    };
    if (Math.abs(await buttons(hold("KeyD"))) > 6) throw new Error("l'ancienne touche agit encore");
    if ((await buttons(hold("KeyP"))) < 10) throw new Error("la nouvelle touche n'agit pas");
    const pad = await buttons(async () => {
      await a.evaluate(() => {
        const pressed = (on) => ({ pressed: on, touched: on, value: on ? 1 : 0 });
        window.__pad = { id: "Manette d'essai", connected: true, mapping: "standard", axes: [-1, 0, 0, 0], buttons: Array.from({ length: 17 }, () => pressed(false)) };
        navigator.getGamepads = () => [window.__pad];
      });
      await a.waitForTimeout(130);
      await a.evaluate(() => (navigator.getGamepads = () => []));
    });
    if (pad > -10) throw new Error("la manette n'agit pas");
    await a.evaluate(() => localStorage.removeItem("tripot.stick.touches"));
    await a.locator(".bar-tools button", { hasText: "Commandes" }).click();
    await a.locator("text=Remettre les touches d'origine").click();
    await a.locator("button:has-text(\"C'est bon\")").click();
    log("touches modifiables et manette");

    // 3. Combat jusqu'au bout : deux robots, au clavier.
    for (const p of [a, b]) await pilotFight(p);
    await a.waitForFunction(() => window.__thestick.fighters().some((f) => f.dmg > 0), null, { timeout: 40_000 });
    await a.screenshot({ path: `${OUT}/stick-combat.png` });
    log("les coups portent");
    for (const p of [a, b]) if (await p.evaluate(() => window.__thestick.swapped())) throw new Error("la page n'a pas construit le terrain du serveur");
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
