#!/usr/bin/env tsx
/*
 * En partie, plus de barre : le jeu prend toute la hauteur, et le menu Échap range tout, le même dans les quatre jeux. À la souris, au clavier, chaque
 * entrée fait ce qu'elle dit ; une pression suffit, et reprendre rend la souris au jeu sans qu'on attende le navigateur.
 *   pnpm build && pnpm e2e:panneau [jeu] [--images=dossier]
 */
import type { Page } from "playwright-core";
import type { GameId } from "../packages/shared/src/index.ts";
import { BotClient } from "./lib/bot-client.ts";
import { click, closeMenu, createRoom, menu, start, withTripot } from "./lib/harness.mjs";
import { lagProxy } from "./lib/lag-proxy.ts";
import { installCut } from "./lib/tape.mjs";

const must = (ok: unknown, why: string): void => {
  if (!ok) throw new Error(why);
};
/** Ce que le menu montre à qui mène la salle ; un plateau y ajoute son journal. */
const ITEMS = (game: GameId): string[] => ["Reprendre", "Réglages", "Commandes", "Règles", ...(BOARDS.includes(game) ? ["Journal"] : []), "Salle", "Mettre en pause", "Administration", "Quitter la partie"];
const BOARDS: GameId[] = ["monoflop", "jour-de-paie"];
const GAMES: GameId[] = ["monoflop", "jour-de-paie", "thestick", "theheist"];
/** Une ligne de réglage qui n'agit que là. */
const OWN: Record<GameId, string> = { monoflop: "Vitesse des animations", "jour-de-paie": "Vitesse des animations", thestick: "Secousses", theheist: "Champ de vision" };
/** Ce que le coin ne doit jamais recouvrir. */
const HUD = ".turn-title p, .turn-title h2, .seats, .stick-score, .stick-timer:not([hidden]), .heist-role, .heist-top";

const images = process.argv.find((a) => a.startsWith("--images="))?.slice(9);
const only = process.argv.slice(2).find((a) => !a.startsWith("--"));
const open = (p: Page) => p.locator(".veil.menu").isVisible();
const focused = (p: Page) => p.evaluate(() => document.activeElement?.textContent ?? "");
/** Les textes et boutons du jeu que cet élément recouvre. */
const covered = (p: Page, sel: string) =>
  p.evaluate(([sel, hud]) => {
    const a = document.querySelector(sel!)!.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>(hud!)].filter((e) => {
      const b = e.getBoundingClientRect();
      return e.offsetParent && b.width && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    }).map((e) => e.className || e.textContent);
  }, [sel, HUD]);
const page = (p: Page, title: string) => p.locator(".menu-head h1", { hasText: title }).waitFor();
const tab = (p: Page, id: string) => p.locator(`[data-tab="${id}"]`).click();
const lines = (p: Page) => p.locator(".opt").evaluateAll((all) => all.map((x) => (x as HTMLElement).dataset.opt!));

const menuQuit = async (p: Page) => {
  if (!(await p.locator(".menu-list").isVisible())) await click(p, ".corner-logo");
  await click(p, ".menu-item", { hasText: "Quitter la partie" });
};

const run = (game: GameId) =>
  withTripot(`panneau ${game}`, async ({ join, hostLink, invite, base, log }) => {
    const far = await lagProxy(base, 0, 0, 0);
    const p: Page = await join("Lucio", hostLink, { query: "debug&fast", via: far.base, viewport: { width: 1280, height: 720 }, before: installCut });
    must(await p.locator(".bar").isVisible(), "à l'accueil, la barre a disparu");
    const link = await createRoom(p, game);
    must((await p.locator(".bar").isVisible()) && !(await p.locator(".corner").isVisible()), "dans la salle, la navigation normale manque");
    const max = await BotClient.join(await invite("Max"), "Max", 0, link);
    await start(p);
    await p.locator(".corner-logo").waitFor();
    await p.locator(".turn-title h2, .stick-score, .heist-top").first().waitFor({ timeout: 40_000 });

    // 1. Le jeu a toute la hauteur ; rien d'autre que le logo ne reste dessus.
    for (const [width, height] of [[1000, 640], [1280, 720], [1920, 1080]] as const) {
      await p.setViewportSize({ width, height });
      await p.waitForTimeout(150);
      const box = await p.evaluate(() => { const r = document.querySelector(".table, .stick, .heist")!.getBoundingClientRect(); return [r.top, r.height, innerHeight]; });
      must(box[0] === 0 && box[1] === box[2], `${width} px : le jeu ne prend pas toute la hauteur (${box})`);
      must(!(await p.locator(".bar").isVisible()) && !(await open(p)) && !(await p.locator(".corner-alert").isVisible()), "la barre, le menu ou le ping restent affichés");
      const under = await covered(p, ".corner-logo");
      must(!under.length, `${width} px : le logo recouvre ${under}`);
    }
    await p.setViewportSize({ width: 1280, height: 720 });
    if (images) await p.screenshot({ path: `${images}/${game}.png`, timeout: 100_000 });

    // 2. À la souris : le logo ouvre, un clic sur la partie referme, et la salle est là, avec le ping de chacun.
    await p.locator(".corner-logo").click();
    must(await open(p), "un clic sur le logo n'ouvre pas le menu");
    const labels = await p.locator(".menu-item").allTextContents();
    must(JSON.stringify(labels) === JSON.stringify(ITEMS(game)), `le menu montre : ${labels}`);
    must((await p.locator(".menu-people li").count()) === 2 && (await p.locator(".menu-invite .salon-link").inputValue()) === link, "le menu ne dit pas qui est là, ou n'a pas le lien");
    await p.waitForFunction(() => /^\d+\s?ms$/.test(document.querySelector(".menu-people .ms")!.textContent!), null, { timeout: 15_000 });
    for (const [width, height] of [[1000, 640], [1280, 720]] as const) {
      await p.setViewportSize({ width, height });
      must(await p.evaluate(() => [...document.querySelectorAll(".menu-item")].every((b) => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })), `${width} px : une entrée du menu sort de l'écran`);
    }
    if (images) await p.screenshot({ path: `${images}/${game}-menu.png`, timeout: 100_000 });
    await p.mouse.click(1100, 300);
    must(!(await open(p)), "un clic sur la partie ne referme pas le menu");
    /** Comme Échap : la souris se libère, et si le jeu la tenait, le menu s'ouvre. */
    const free = async () => {
      const held = await p.evaluate(() => { const was = document.pointerLockElement !== null; document.exitPointerLock(); return was; });
      if (held) await p.locator(".menu-item").first().waitFor();
    };
    if (game === "theheist") {
      // La partie reprend la souris : plus de logo, plus de curseur.
      await p.waitForFunction(() => document.pointerLockElement !== null, null, { timeout: 5000 });
      must(!(await p.locator(".corner-logo").isVisible()), "le logo reste à l'écran alors que le jeu tient la souris");
      // Échap libère la souris sans que la page voie la touche : le menu s'ouvre quand même, d'une seule pression.
      await free();
      await p.locator(".menu-item").first().waitFor();
      // Reprendre : le regard suit la souris tout de suite, bien avant que Chrome ne la rende.
      const yaw = () => p.evaluate(() => (window as unknown as { __heist: { look: { yaw: number } } }).__heist.look.yaw);
      await click(p, ".menu-item", { hasText: "Reprendre" });
      const was = await yaw();
      await p.mouse.move(1000, 300);
      await p.mouse.move(1080, 300);
      must(!(await p.evaluate(() => document.pointerLockElement !== null)) && (await yaw()) !== was, "en reprenant, le regard attend le navigateur");
      must(!(await p.locator(".heist-grab").isVisible()), "« Clique pour jouer » s'affiche pendant qu'on reprend déjà");
      await p.waitForFunction(() => document.pointerLockElement !== null, null, { timeout: 5000 });
    } else {
      // Refermé à la souris, le logo ne garde pas la main : la barre d'espace est au jeu.
      await p.locator(".corner-logo").click();
      await p.mouse.click(1100, 300);
      await p.keyboard.press("Space");
      must(!(await open(p)), "la barre d'espace rouvre le menu");
    }

    // 3. Au clavier : la même touche, le même menu, dans les quatre jeux.
    await p.keyboard.press("Escape");
    must((await open(p)) && (await focused(p)) === "Reprendre", "Échap n'ouvre pas le menu sur « Reprendre »");
    await p.keyboard.press("ArrowUp");
    must((await focused(p)) === "Quitter la partie", "les flèches ne font pas le tour du menu");
    await p.keyboard.press("ArrowDown");
    await p.keyboard.press("ArrowDown");
    await p.keyboard.press("Enter");
    await page(p, "Réglages");
    await p.keyboard.press("Escape");
    must((await open(p)) && (await p.locator(".menu-list").isVisible()), "Échap ne revient pas des réglages au menu");
    await p.keyboard.press("Escape");
    must(!(await open(p)), "Échap ne referme pas le menu");
    // Par le logo, atteint avec Tab : la main y revient.
    await free();
    await closeMenu(p);
    if (game !== "theheist") {
      await p.locator(".corner-logo").focus();
      await p.keyboard.press("Tab");
      await p.keyboard.press("Shift+Tab");
      await p.keyboard.press("Enter");
      must((await open(p)) && (await focused(p)) === "Reprendre", "Entrée sur le logo n'ouvre pas le menu");
      await p.keyboard.press("Escape");
      must(await p.evaluate(() => document.activeElement?.className === "corner-logo"), "le clavier perd le logo en refermant");
      await p.evaluate(() => (document.activeElement as HTMLElement).blur());
    }

    // 4. Chaque entrée fait ce qu'elle dit.
    if (BOARDS.includes(game)) {
      await menu(p, "Journal");
      await p.locator(".journal-panel").waitFor();
      await p.keyboard.press("Escape");
      await p.locator(".journal-panel").waitFor({ state: "hidden" });
      must(!(await open(p)), "Échap referme le journal et ouvre le menu d'un coup");
    }
    await menu(p, "Règles");
    await page(p, "Règles");
    must((await p.locator(".menu-body dt").count()) > 2, "les règles sont vides");
    await closeMenu(p);
    await menu(p, "Commandes");
    must(await p.locator('[data-tab="commandes"][aria-selected="true"]').isVisible(), "« Commandes » n'ouvre pas les touches");
    await closeMenu(p);

    // Les réglages : seulement ce qui agit dans ce jeu, pris tout de suite par la partie, et remis d'un bouton.
    await menu(p, "Réglages");
    const seen: string[] = [];
    for (const t of await p.locator(".opt-tab").evaluateAll((all) => all.map((b) => (b as HTMLElement).dataset.tab!))) {
      await tab(p, t);
      seen.push(...(await lines(p)));
    }
    must(new Set(seen).size === seen.length, `un réglage est répété : ${seen}`);
    for (const other of GAMES) must(seen.includes(OWN[other]) === (OWN[other] === OWN[game]), `« ${OWN[other]} » ${OWN[other] === OWN[game] ? "manque" : "n'agit pas ici"}`);
    await tab(p, "video");
    const eco = p.locator('[data-opt="Mode économie"]');
    await eco.getByText("Oui", { exact: true }).click();
    await p.waitForFunction(() => (window as unknown as { tripotPerf(): { why?: string } }).tripotPerf().why === "économe", null, { timeout: 10_000 });
    await p.locator("text=Valeurs par défaut").click();
    must((await eco.locator('[aria-checked="true"]').textContent()) === "Non", "« Valeurs par défaut » ne remet pas la ligne");
    if (game === "theheist") {
      // Chaque réglage agit sur l'image et sur la main, tout de suite, menu encore ouvert.
      const eye = () => p.evaluate(() => (window as unknown as { __heist: { stage(): { camera: { fov: number } } } }).__heist.stage().camera.fov);
      await tab(p, "souris");
      const was = await eye();
      await p.locator('[data-opt="Champ de vision"] .opt-num').fill("105");
      await p.keyboard.press("Enter");
      await p.waitForFunction((f) => (window as unknown as { __heist: { stage(): { camera: { fov: number } } } }).__heist.stage().camera.fov > f + 2, was, { timeout: 15_000 });
      await p.locator('[data-opt="Inverser l\'axe vertical"]').getByText("Oui", { exact: true }).click();
      await closeMenu(p);
      const pitch = () => p.evaluate(() => (window as unknown as { __heist: { look: { pitch: number } } }).__heist.look.pitch);
      const [before] = [await pitch(), await p.mouse.move(1000, 300), await p.mouse.move(1000, 340)];
      must((await pitch()) > before, "axe inversé : baisser la souris ne lève pas le regard");
      await menu(p, "Réglages");
      await tab(p, "souris");
      await p.locator("text=Valeurs par défaut").click();
      must((await p.evaluate(() => [localStorage.getItem("tripot.theheist.champ"), localStorage.getItem("tripot.theheist.souris.inverse")].join())) === "92,", "« Valeurs par défaut » ne remet pas la souris et la caméra");
    }
    // Plein écran : le navigateur en sort sur Échap sans le dire à la page, et le menu s'ouvre quand même.
    await tab(p, "video");
    await p.locator('[data-opt="Mode d\'affichage"]').getByText("Plein écran").click();
    await p.waitForFunction(() => document.fullscreenElement !== null, null, { timeout: 5000 });
    await closeMenu(p);
    await p.evaluate(() => document.exitFullscreen());
    await p.locator(".menu-item").first().waitFor();
    await closeMenu(p);
    await menu(p, "Réglages");
    // Au clavier, sans la souris : haut et bas changent de ligne, gauche et droite la valeur.
    await tab(p, "son");
    await p.keyboard.press("ArrowDown");
    await p.keyboard.press("ArrowLeft");
    must((await p.evaluate(() => JSON.parse(localStorage.getItem("tripot.son")!).master)) === 99, "les flèches ne règlent pas le volume");
    await p.locator(".opt-num").first().fill("40");
    await p.keyboard.press("Enter");
    must((await p.evaluate(() => JSON.parse(localStorage.getItem("tripot.son")!).master)) === 40, "un volume tapé n'est pas pris");
    await p.locator("text=Valeurs par défaut").click();
    // Les mesures, seulement pour qui les demande.
    await tab(p, "interface");
    must(!(await p.locator(".stats").isVisible()), "les mesures s'affichent sans qu'on les demande");
    await p.locator('[data-opt="Ping"]').getByText("Oui", { exact: true }).click();
    await closeMenu(p);
    await p.locator(".stats", { hasText: /\d+ ms/ }).waitFor();
    must(!(await covered(p, ".stats")).length, `le ping recouvre ${await covered(p, ".stats")}`);
    await p.evaluate(() => localStorage.removeItem("tripot.mesure.ping"));

    // Le son, d'une touche.
    await p.keyboard.press("n");
    must(await p.locator('[data-tab="son"][aria-selected="true"]').isVisible(), "N n'ouvre pas les réglages du son");
    await p.keyboard.press("Escape");
    must(!(await open(p)), "Échap ne referme pas les réglages ouverts d'une touche");
    await p.keyboard.press("m");
    await p.locator(".toast", { hasText: "Son coupé" }).waitFor();
    await p.keyboard.press("m");

    await menu(p, "Salle");
    await page(p, "Salle");
    await p.locator(".host-panel .salon-link").waitFor();
    await closeMenu(p);
    await menu(p, "Administration");
    await p.locator(".admin h1").waitFor();
    must(!(await open(p)), "le menu reste ouvert derrière l'administration");
    await p.keyboard.press("Escape");
    await p.locator(".admin").waitFor({ state: "hidden" });
    must(!(await open(p)), "Échap referme l'administration et ouvre le menu d'un coup");
    await menu(p, "Mettre en pause");
    await p.locator(".pause-veil h1").waitFor();
    await menu(p, "Relancer la partie");
    await p.locator(".pause-veil").waitFor({ state: "hidden" });

    // Le chat, d'une touche, même depuis le menu, qui s'efface.
    await free();
    await closeMenu(p);
    await click(p, ".corner-logo");
    await p.keyboard.press("t");
    await p.waitForFunction(() => document.activeElement?.matches(".chat-panel input"), null, { timeout: 10_000 });
    must(!(await open(p)), "le menu reste ouvert derrière le chat");
    await p.keyboard.press("Escape");
    must(!(await open(p)) && !(await p.locator(".chat-panel").isVisible()), "Échap ferme le chat et ouvre autre chose");

    // 5. Le réseau : muet tant qu'il va, puis à côté du logo, sans rien recouvrir.
    const alert = p.locator(".corner-alert");
    // Sans carte graphique, ouvrir des pages en 3D retarde vraiment les réponses : on attend que le ping soit revenu bon, plus le temps de s'en assurer.
    await p.waitForFunction(() => {
      const w = window as unknown as { __calm?: number };
      if (!(parseInt(document.querySelector(".bar .ping")!.textContent!) < 200)) w.__calm = undefined;
      else w.__calm ??= performance.now();
      return w.__calm !== undefined && performance.now() - w.__calm > 8000;
    }, null, { timeout: 60_000 });
    must(!(await alert.isVisible()), "le ping s'affiche alors que tout va bien");
    far.slow(900);
    await alert.filter({ hasText: /^Ping \d+/ }).waitFor({ timeout: 40_000 });
    for (const width of [1000, 1280]) {
      await p.setViewportSize({ width, height: 720 });
      must(!(await covered(p, ".corner-alert")).length, `le ping recouvre ${await covered(p, ".corner-alert")}`);
    }
    if (images) await p.screenshot({ path: `${images}/${game}-ping.png`, timeout: 100_000 });
    far.slow(0);
    await alert.waitFor({ state: "hidden", timeout: 60_000 });
    await p.evaluate(() => (window as unknown as { __net: { cut(): void } }).__net.cut());
    await alert.filter({ hasText: "Reconnexion en cours" }).waitFor({ timeout: 20_000 });
    must(!(await covered(p, ".corner-alert")).length, "la reconnexion recouvre le jeu");
    await p.evaluate(() => (window as unknown as { __net: { restore(): void } }).__net.restore());
    await alert.waitFor({ state: "hidden", timeout: 30_000 });

    // Un joueur coupé se voit sans rien ouvrir, là où se lit la partie ; et dans le menu.
    const gone = p.locator(".seats, .stick-score, .heist-crew", { hasText: "absent" });
    must(!(await gone.count()), "un joueur présent est dit absent");
    max.close();
    await gone.first().waitFor({ timeout: 20_000 });
    if (images) await p.screenshot({ path: `${images}/${game}-absent.png`, timeout: 100_000 });

    // 6. Quitter demande confirmation, puis la barre revient.
    await menuQuit(p);
    await p.locator(".modal-card .btn.danger").waitFor();
    await click(p, ".modal-card .btn.danger");
    await p.locator(".den .counter").waitFor();
    must((await p.locator(".bar").isVisible()) && !(await p.locator(".corner").isVisible()), "de retour à l'accueil, la barre manque");
    log("logo, menu, clavier, réglages, réseau et sortie");
    far.close();
  });

const list = GAMES.filter((g) => !only || g === only);
let failed = 0;
// Deux jeux à la fois : au-delà, une machine partagée et sans carte graphique traîne.
for (let k = 0; k < list.length; k += 2) failed += (await Promise.all(list.slice(k, k + 2).map(run))).filter(Boolean).length;
process.exit(failed ? 1 : 0);
