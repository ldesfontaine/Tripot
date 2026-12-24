#!/usr/bin/env node
/*
 * Jouer avec un simple lien, sans compte, par la vraie page : entrer avec un pseudo, être coupé, recharger, fermer
 * le navigateur, revenir d'un autre avec l'accord de l'hôte, arriver en pleine partie, traverser un redémarrage du
 * serveur, être expulsé, trouver un vieux lien.
 * Prérequis : pnpm build. Usage : pnpm e2e:invites [dossier des captures]
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { PASSWORD, click, createRoom, closeMenu, menu, ready, start, withTripot } from "./lib/harness.mjs";
import { installBlinds } from "./lib/tape.mjs";

const OUT = process.argv[2];
if (OUT) mkdirSync(OUT, { recursive: true });
const VIEW = { width: 1440, height: 900 };
const must = (ok, what) => {
  if (!ok) throw new Error(what);
};

const code = await withTripot("e2e:invites", async ({ browser, errors, hostLink, invite, restartServer, base, log }) => {
  const shot = async (page, name) => {
    if (!OUT) return;
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(OUT, `${name}.png`) });
  };
  /** Un navigateur neuf, ou une page de plus dans celui de quelqu'un. */
  const open = async (who, url, context) => {
    const page = await (context ?? (await browser.newContext({ viewport: VIEW }))).newPage();
    page.setDefaultTimeout(40_000);
    page.on("pageerror", (e) => errors.push(`[${who}] ${e.message}`));
    // Un refus attendu (409, 410) et une coupure voulue s'affichent dans la console : la page, elle, va bien.
    page.on("console", (m) => m.type() === "error" && !/status of 4\d\d|WebSocket connection|ERR_CONNECTION_REFUSED/.test(m.text()) && errors.push(`[${who}] ${m.text()}`));
    await installBlinds(page);
    await page.addInitScript(() => localStorage.setItem("tripot.onboarded", "1"));
    await page.goto(url.replace("/#", "/?fast#"));
    return page;
  };
  const says = (page, text) => page.locator(".door-form, .note, .toasts, .pause-veil, .room, .claims", { hasText: text }).first().waitFor();
  const enter = async (page, name) => {
    await page.fill("#pseudo", name);
    await page.keyboard.press("Enter");
  };
  const seat = (page) => page.locator(".seat.me").waitFor();
  const confirm = (page, label) => page.locator(".modal-card .btn.danger", { hasText: label }).last().click();

  const lucio = await open("Lucio", hostLink);
  await enter(lucio, "Lucio");
  await lucio.fill("#mot-de-passe", PASSWORD);
  await lucio.keyboard.press("Enter");
  await lucio.locator(".den .counter").waitFor();
  const table = await createRoom(lucio, "monoflop", "Chez Lucio");

  // 1. Le lien, un pseudo, la salle.
  const bob = await open("Bob", table);
  await says(bob, "« Chez Lucio » t'attend pour MonoFlop".replace("« ", "«\u00a0").replace(" »", "\u00a0»"));
  must((await bob.locator(".door-form input").count()) === 1, "il y a autre chose à remplir que le pseudo");
  must(!(await bob.evaluate(() => location.href)).includes("salon"), "le jeton reste dans l'adresse");
  await shot(bob, "1-lien");
  await enter(bob, "Lucio");
  await bob.locator("button", { hasText: "Lucio 2" }).waitFor();
  await enter(bob, "Bob");
  await bob.locator(".room").waitFor();
  must(!(await bob.evaluate(() => document.cookie)), "la page lit un cookie");
  must((await bob.locator(".room-invite, .door-tools, button:has-text('Expulser'), button:has-text('Lancer la partie')").evaluateAll((l) => l.filter((e) => e.checkVisibility()).length)) === 0, "l'invité voit des commandes d'hôte");
  const violet = bob.locator(".room .colors input[aria-label=Violet]");
  // La teinte telle que Bob la voit : la palette peut changer, l'hôte doit voir la même.
  const shade = await violet.evaluate((e) => getComputedStyle(e.nextElementSibling).backgroundColor);
  must(!(await lucio.locator(".players .swatch").evaluateAll((all, c) => all.some((e) => getComputedStyle(e).backgroundColor === c), shade)), "Bob avait déjà cette couleur, l'essai ne prouve rien");
  await violet.check({ force: true });
  await lucio.locator(".players li", { hasText: "Bob" }).locator(".tag", { hasText: "invité" }).waitFor();
  await lucio.waitForFunction((c) => [...document.querySelectorAll(".players .swatch")].some((e) => getComputedStyle(e).backgroundColor === c), shade);
  await shot(lucio, "2-salle-hote");
  await lucio.setViewportSize({ width: 1280, height: 720 });
  must(await lucio.evaluate(() => [...document.querySelectorAll(".players .pname")].every((e) => e.scrollWidth <= e.clientWidth)), "à 1280 px, un nom de joueur est coupé dans la salle");
  await lucio.setViewportSize(VIEW);
  await bob.reload();
  await bob.locator(".room").waitFor();
  const cleo = await open("Cleo", table);
  await enter(cleo, "Cleo");
  await cleo.locator(".room").waitFor();
  log("lien, pseudo, salle ; pseudo de compte refusé ; rechargement sans rien demander");

  // 2. En partie : page rechargée, puis fermée et rouverte sans le lien.
  await ready(bob);
  await ready(cleo);
  await start(lucio);
  await seat(bob);
  await bob.reload();
  await seat(bob);
  const pc = bob.context();
  await bob.close();
  const bob2 = await open("Bob", `${base}/?fast`, pc);
  await seat(bob2);
  log("rechargé, puis fermé et rouvert : la même place, sans lien ni pseudo");

  // 3. Un retardataire attend dans la salle.
  const dan = await open("Dan", table);
  await says(dan, "tu joueras la suivante");
  await enter(dan, "Dan");
  await says(dan, "Une partie est en cours");
  must(!(await dan.locator(".seat").count()), "le retardataire voit la partie");
  await shot(dan, "3-attente");

  // 4. Bob revient d'un autre navigateur : l'hôte décide.
  await bob2.close();
  const far = await open("Bob ailleurs", table);
  const back = far.locator("[data-seat=Bob]");
  await back.waitFor();
  await enter(far, "Bob");
  await says(far, "a déjà sa place ici");
  await shot(far, "4-reprendre");
  await back.click();
  await says(far, "Lucio doit accepter");
  await says(lucio, "demande la place de Bob");
  await shot(lucio, "5-demande-hote");
  // Réglages du son ouverts, les deux réponses restent sous la souris, même sur un petit écran.
  await lucio.keyboard.press("n");
  for (const width of [1000, 1440]) {
    await lucio.setViewportSize({ width, height: 900 });
    const free = () => [...document.querySelectorAll(".claim button")].every((b) => {
      const r = b.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b;
    });
    must(await lucio.locator('[data-tab="son"][aria-selected="true"]').isVisible(), "la touche N n'ouvre pas les réglages du son");
    must(await lucio.evaluate(free), `à ${width} px, les réglages recouvrent la demande de place`);
  }
  await closeMenu(lucio);
  await shot(far, "6-demande-invite");
  await click(lucio, ".claim button:has-text('Refuser')");
  await says(far, "n'a pas accepté");
  await back.click();
  await click(lucio, ".claim button:has-text('Accepter')");
  await seat(far);
  const stale = await open("Bob, ancien navigateur", `${base}/?fast`, pc);
  await says(stale, "Mot de passe");
  log("autre navigateur : refusé puis accepté par l'hôte ; l'ancien cookie ne vaut plus rien");

  // 5. Le serveur redémarre en pleine partie.
  await restartServer(500);
  await seat(far);
  await says(far, "Partie en pause");
  await seat(lucio);
  await click(lucio, "button:has-text('Reprendre la partie')");
  await far.locator(".pause-veil").waitFor({ state: "hidden" });
  await menu(lucio, "Pause");
  const host = lucio.context();
  await lucio.close();
  await says(far, "Lucio est absent");
  await shot(far, "7-hote-absent");
  const lucio2 = await open("Lucio", `${base}/?fast`, host);
  await click(lucio2, "button:has-text('Reprendre la partie')");
  log("redémarrage en pleine partie, puis hôte absent pendant une pause : chacun retrouve sa place et sait quoi attendre");

  // 6. Expulser, changer le lien, fermer la porte, depuis la partie.
  await menu(lucio2, "Salle");
  await shot(lucio2, "8-panneau-hote");
  await lucio2.locator(".host-panel li", { hasText: "Cleo" }).locator("button", { hasText: "Expulser" }).click();
  await confirm(lucio2, "Expulser");
  await says(cleo, "Tu as été retiré de la salle");
  await cleo.goto(table.replace("/#", "/?encore#"));
  await says(cleo, "Tu as été retiré de la salle");
  await lucio2.locator(".host-panel .switch").click();
  const eve = await open("Eve", table);
  await says(eve, "ne laisse plus entrer");
  must(!(await eve.locator("#pseudo").isVisible()), "la porte fermée propose encore d'entrer");
  await lucio2.locator(".host-panel button", { hasText: "Changer de lien" }).click();
  await confirm(lucio2, "Changer");
  await says(eve, "Cette salle est fermée");
  await dan.reload();
  await says(dan, "Une partie est en cours");
  await lucio2.locator(".host-panel button", { hasText: "Arrêter la partie" }).click();
  await confirm(lucio2, "Arrêter");
  await dan.locator(".room button", { hasText: "Je suis prêt" }).waitFor();
  log("expulsé et coupé, porte fermée, lien changé ; le retardataire est assis à la fin de la partie");

  // 7. Fermer la salle ; un compte ordinaire n'ouvre rien.
  await click(lucio2, ".room .door-tools button:has-text('Fermer la salle')");
  await confirm(lucio2, "Fermer la salle");
  await says(dan, "Cette salle est fermée");
  await says(far, "Cette salle est fermée");
  await shot(dan, "9-fermee");
  await lucio2.locator(".den .counter").waitFor();
  const paul = await open("Paul", await invite("Paul"));
  await paul.fill("#mot-de-passe", PASSWORD);
  await paul.keyboard.press("Enter");
  await says(paul, "Demande un lien à un admin");
  must(!(await paul.locator(".poster").count()), "un compte ordinaire voit de quoi ouvrir une salle");
  await click(lucio2, ".bar-btn:has-text('Administration')");
  await lucio2.fill(".admin form input", "Max");
  await lucio2.keyboard.press("Enter");
  await lucio2.locator(".modal-card", { hasText: "Donner l'administration à Max" }).waitFor();
  await shot(lucio2, "10-inviter-admin");
  await confirm(lucio2, "Créer le lien");
  await lucio2.locator(".admin-link", { hasText: "administrateur" }).waitFor();
  log("salle fermée pour tous ; compte ordinaire sans création ; invitation d'administrateur confirmée");
});
process.exit(code);
