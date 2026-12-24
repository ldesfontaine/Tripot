#!/usr/bin/env node
/*
 * Parcours réel de TheStick : deux joueurs, 150 ms d'aller-retour simulés avec gigue. Mon bonhomme
 * réagit tout de suite (prédiction), l'adversaire le voit après la latence, les coups portent, et la
 * manche va jusqu'au classement. Les touches sont de vrais événements clavier.
 * Prérequis : pnpm build. Usage : pnpm e2e:thestick
 */
import { pilotFight } from "./lib/bots.mjs";
import { OUT, click, createRoom, closeMenu, menu, ready, setToLimit, start, withTripot } from "./lib/harness.mjs";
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
    await menu(a, "Commandes");
    await a.locator('[data-key="right0"]').click();
    await a.keyboard.press("p");
    await a.locator(".key", { hasText: "P" }).first().waitFor();
    // N et M règlent le son : elles ne se donnent pas à un coup.
    for (const key of ["n", "m"]) {
      const last = a.locator('[data-key="use1"]');
      const before = await last.textContent();
      await last.dispatchEvent("click");
      await a.keyboard.press(key);
      if ((await last.textContent()) !== before) throw new Error(`la touche ${key} sert au son et à un coup`);
      if (!(await a.locator('[data-tab="commandes"][aria-selected="true"]').isVisible())) throw new Error("régler une touche ouvre les réglages du son");
    }
    await a.screenshot({ path: `${OUT}/stick-commandes.png` });
    await closeMenu(a);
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
    await menu(a, "Commandes");
    await a.locator("text=Valeurs par défaut").click();
    await closeMenu(a);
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

    // Au classement, plus rien ne se dessine, et ni le mot de la fin ni la carte des touches ne restent.
    const quiet = async (p, quand) => {
      await p.waitForSelector(".stick-word", { state: "hidden" });
      if (!(await p.evaluate(() => document.querySelector(".stick-keys").classList.contains("gone")))) throw new Error(`${quand} : la carte des touches reste`);
      const drawn = () => p.evaluate(() => window.tripotPerf().drawn);
      const before = await drawn();
      await p.waitForTimeout(3000);
      if ((await drawn()) !== before) throw new Error(`${quand} : ${(await drawn()) - before} images dessinées derrière le classement`);
    };
    for (const p of [a, b]) await quiet(p, "au classement");

    // Rechargée après la fin, la page montre le lieu, pas un écran noir : aucun instantané n'arrive plus.
    await a.reload();
    await a.waitForSelector(".podium:not([hidden])", { timeout: 30_000 });
    await a.waitForTimeout(1500);
    await quiet(a, "après rechargement");
    const png = (await a.locator(".stick-stage canvas").screenshot()).toString("base64");
    const blank = await a.context().newPage();
    // Clarté moyenne du quart haut : le décor, au-dessus de la carte du classement.
    const light = await blank.evaluate(async (data) => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const c = new OffscreenCanvas(img.width, img.height).getContext("2d");
      c.drawImage(img, 0, 0);
      const px = c.getImageData(0, 0, img.width, Math.floor(img.height / 4)).data;
      let sum = 0;
      for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
      return sum / ((px.length / 4) * 3);
    }, png);
    await blank.close();
    if (light < 15) throw new Error(`après rechargement : le lieu est noir (clarté ${light.toFixed(0)} sur 255)`);
    log("classement au repos, et lieu dessiné après rechargement");
    await click(a, ".podium button");
    for (const p of [a, b]) await p.waitForSelector(".room");
    log("retour à la salle");
  },
  { env: { TRIPOT_LAG_MS: "37", TRIPOT_JITTER_MS: "10" } },
);
process.exit(code);
