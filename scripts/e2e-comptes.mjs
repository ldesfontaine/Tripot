#!/usr/bin/env node
/*
 * La porte du Tripot, par la vraie page : créer son compte avec une invitation, se connecter au clavier,
 * arriver dans une salle par son lien, retrouver sa partie depuis un autre navigateur, être coupé par
 * l'hôte, choisir un nouveau mot de passe, et passer d'une ancienne invitation à un compte.
 * Prérequis : pnpm build. Usage : pnpm e2e:comptes
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { PASSWORD, click, createRoom, ready, start, withTripot } from "./lib/harness.mjs";
import { installBlinds } from "./lib/tape.mjs";

const VIEW = { width: 1440, height: 900 };
/** Sans dessiner les plateaux : cette machine n'a pas de carte graphique. */
const fast = (url) => url.replace("/#", "/?fast#");
const must = (ok, what) => {
  if (!ok) throw new Error(what);
};
/** Page neuve, navigateur neuf : ni cookie ni mémoire. */
const visit = async ({ browser, errors }, who, url, before) => {
  const page = await (await browser.newContext({ viewport: VIEW })).newPage();
  // Sans carte graphique et machine partagée, ouvrir un plateau prend parfois plus de quinze secondes.
  page.setDefaultTimeout(60_000);
  page.on("pageerror", (e) => errors.push(`[${who}] ${e.message}`));
  // Un refus attendu (401, 410, 429) s'affiche dans la console du navigateur : ce n'est pas une erreur de la page.
  page.on("console", (m) => m.type() === "error" && !/status of 4\d\d/.test(m.text()) && errors.push(`[${who}] ${m.text()}`));
  await installBlinds(page);
  await page.addInitScript(() => localStorage.setItem("tripot.onboarded", "1"));
  await before?.(page);
  await page.goto(fast(url));
  return page;
};
const says = (page, text) => page.locator(".door-form, .note, .toasts", { hasText: text }).first().waitFor({ timeout: 30_000 });
const login = async (page, name, password) => {
  await page.fill("#pseudo", name);
  await page.fill("#mot-de-passe", password);
  await page.keyboard.press("Enter");
};
const adminOf = (page, name) => page.locator(".admin-list li", { hasText: name });

const door = withTripot("e2e:comptes", async (bench) => {
  const { hostLink, invite, base, log } = bench;

  // 1. L'hôte, au clavier seulement.
  const lucio = await visit(bench, "Lucio", hostLink);
  await says(lucio, "À toi d'ouvrir");
  must(!(await lucio.evaluate(() => location.href)).includes("invite"), "le jeton reste dans l'adresse");
  await lucio.keyboard.type("Lucio");
  await lucio.keyboard.press("Tab");
  await lucio.keyboard.type("motdepasse123");
  must(await lucio.locator(".judas.shut").count(), "le judas regarde pendant qu'on tape le mot de passe");
  await lucio.keyboard.press("Enter");
  await says(lucio, "Trop facile à deviner");
  must(await lucio.evaluate(() => document.activeElement.id === "mot-de-passe"), "le champ fautif n'a pas le focus");
  await lucio.keyboard.type(PASSWORD);
  await lucio.keyboard.press("Enter");
  await lucio.locator(".den .counter").waitFor();
  const token = /invite=([\w-]+)/.exec(hostLink)[1];
  const kept = await lucio.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]));
  must(!kept.includes(token) && kept.endsWith(',""]'), `la page garde un secret : ${kept}`);
  await lucio.reload();
  await lucio.locator(".den .counter").waitFor();
  log("compte d'hôte créé au clavier, et retrouvé après un rechargement");

  // 2. Un lien de salle sans compte (la place d'invité est dans e2e:invites), puis l'invitation dans le même onglet : on arrive à table.
  const table = await createRoom(lucio, "monoflop", "Chez Lucio");
  const bob = await visit(bench, "Bob", table);
  await says(bob, "t'attend pour MonoFlop");
  const once = await invite("Bob");
  await bob.goto(fast(once));
  await says(bob, "On t'attendait");
  must((await bob.inputValue("#pseudo")) === "Bob", "le pseudo de l'invitation n'est pas proposé");
  await bob.fill("#mot-de-passe", PASSWORD);
  await bob.keyboard.press("Enter");
  await bob.locator(".room").waitFor();
  const late = await visit(bench, "Intrus", once);
  await says(late, "Ce lien a déjà servi");
  await login(late, "Bob", "pas le bon mot");
  await says(late, "Pseudo ou mot de passe incorrect.");
  await login(late, "Personne", "pas le bon mot");
  await says(late, "Pseudo ou mot de passe incorrect.");
  log("lien de salle, puis invitation : assis à table ; le lien ne sert plus");

  // 3. En partie, depuis un autre navigateur : pseudo, mot de passe, et la même place.
  await ready(bob);
  await start(lucio);
  await bob.locator(".seat").nth(1).waitFor();
  const elsewhere = await visit(bench, "Bob ailleurs", `${base}/?fast`);
  await says(elsewhere, "Qui va là ?");
  await login(elsewhere, "bob", PASSWORD);
  await elsewhere.locator(".seat.me").waitFor();
  await says(bob, "Tu joues ailleurs");
  await click(bob, "button:has-text('Jouer ici')");
  await bob.locator(".seat.me").waitFor();
  await says(elsewhere, "Tu joues ailleurs");
  log("la partie en cours suit le compte d'un navigateur à l'autre");

  // 4. L'hôte coupe Bob : ses deux pages reviennent à la porte sans attendre.
  await click(lucio, ".bar-btn:has-text('Administration')");
  await adminOf(lucio, "Bob").locator("button", { hasText: "Déconnecter" }).click();
  await lucio.locator(".modal-card button", { hasText: "Déconnecter" }).click();
  await says(bob, "Tu as été déconnecté.");
  must(!(await bob.locator(".seat").count()), "la partie reste affichée après la coupure");

  // 5. Mot de passe oublié : un lien, un nouveau mot de passe, et la partie est toujours là.
  await adminOf(lucio, "Bob").locator("button", { hasText: "Mot de passe" }).click();
  const link = await lucio.locator(".admin-link input").inputValue();
  await bob.goto(fast(link));
  await says(bob, "Pour le compte de Bob");
  must(await bob.evaluate(() => document.querySelector("form input[autocomplete=username]").value === "Bob"), "le gestionnaire de mots de passe ne sait pas pour qui");
  await bob.fill("#mot-de-passe", "quatre grands notous");
  await bob.keyboard.press("Enter");
  await bob.locator(".seat.me").waitFor();
  await adminOf(lucio, "Bob").locator("button", { hasText: "Désactiver" }).click();
  await lucio.locator(".modal-card button", { hasText: "Désactiver" }).click();
  await says(bob, "Tu as été déconnecté.");
  await login(bob, "Bob", "quatre grands notous");
  await says(bob, "Ce compte est désactivé");
  log("déconnexion, nouveau mot de passe et désactivation : immédiats");

  // Suppression : la confirmation dit que c'est définitif, et il ne reste rien de lui à l'écran. L'hôte ne se supprime pas lui-même.
  must(!(await adminOf(lucio, "Lucio").locator("button", { hasText: "Supprimer" }).count()), "l'hôte peut supprimer son propre compte");
  await adminOf(lucio, "Bob").locator("button", { hasText: "Supprimer" }).click();
  await lucio.locator(".modal-card", { hasText: "C'est définitif." }).waitFor();
  await lucio.waitForTimeout(400);
  await lucio.screenshot({ path: "e2e-out/comptes-supprimer.png" });
  await lucio.locator(".modal-card button", { hasText: "Supprimer définitivement" }).click();
  await adminOf(lucio, "Bob").first().waitFor({ state: "detached" });
  await lucio.locator(".admin-audit li", { hasText: "compte supprimé" }).first().waitFor();
  must(!(await lucio.locator(".admin").innerText()).includes("Bob"), "l'administration parle encore de Bob");
  await login(bob, "Bob", "quatre grands notous");
  await says(bob, "Pseudo ou mot de passe incorrect.");
  log("compte supprimé : plus de trace, plus d'entrée");

  // 6. Le réseau tombe pile quand le serveur répond « compte créé » : la personne entre quand même.
  const unlucky = await visit(bench, "Dan", await invite("Dan"));
  let lost = 0;
  await unlucky.route("**/api/signup", async (route) => {
    if (lost++) return route.continue();
    await route.fetch();
    await route.abort();
  });
  await unlucky.fill("#mot-de-passe", PASSWORD);
  await unlucky.keyboard.press("Enter");
  // Un compte ordinaire n'ouvre pas de salle : son accueil le lui dit.
  await says(unlucky, "Demande un lien à un admin");
  must(lost === 2, `${lost} demandes au lieu de deux`);
  bench.errors.splice(0, bench.errors.length, ...bench.errors.filter((e) => !/\[Dan\] Failed to load resource: net::ERR_FAILED/.test(e)));
  log("réponse perdue à la création du compte : entrée quand même");

  // 7. Mon compte, puis la sortie.
  await click(lucio, ".admin header button");
  const cleo = await visit(bench, "Cleo", await invite("Cleo", { admin: true }));
  await cleo.fill("#mot-de-passe", PASSWORD);
  await cleo.keyboard.press("Enter");
  await cleo.locator(".bar-btn", { hasText: "Cleo" }).click();
  await cleo.locator(".colors input[aria-label=Violet]").check();
  await cleo.fill("#actuel", PASSWORD);
  await cleo.fill("#nouveau", "quatre grands notous");
  await cleo.keyboard.press("Enter");
  await says(cleo, "Mot de passe changé");
  await createRoom(cleo, "jour-de-paie");
  must((await cleo.locator(".players .swatch").first().evaluate((e) => getComputedStyle(e).backgroundColor)) === "rgb(165, 140, 251)", "la couleur préférée n'est pas prise");
  await cleo.locator(".bar-btn", { hasText: "Cleo" }).click();
  await cleo.locator("button", { hasText: "Se déconnecter partout" }).click();
  await says(cleo, "Qui va là ?");
  must(!(await cleo.context().cookies()).some((c) => /^tripot-\d+$/.test(c.name)), "le cookie de session reste après la sortie");
  log("mon compte : couleur, mot de passe, sortie");
});

/** Navigateur d'avant les comptes : une invitation et un pseudo dans sa mémoire, rien d'autre. */
const old = "ancienne-invitation-de-lucio-0001";
const migration = withTripot(
  "e2e:migration",
  async (bench) => {
    const page = await visit(bench, "Lucio", `${bench.base}/`, (p) =>
      p.addInitScript((t) => {
        if (sessionStorage.getItem("vu")) return;
        sessionStorage.setItem("vu", "1");
        localStorage.setItem("tripot.invite", t);
        localStorage.setItem("tripot.name", "Lucio");
      }, old),
    );
    await says(page, "Le Tripot a maintenant des comptes");
    must((await page.inputValue("#pseudo")) === "Lucio", "l'ancien pseudo n'est pas proposé");
    await page.fill("#mot-de-passe", PASSWORD);
    await page.keyboard.press("Enter");
    await page.locator(".bar-btn", { hasText: "Administration" }).waitFor();
    must(!(await page.evaluate(() => localStorage.getItem("tripot.invite"))), "l'ancienne invitation reste dans le navigateur");
    bench.log("l'ancienne invitation d'hôte est devenue un compte administrateur");
  },
  { seed: (dir) => writeFileSync(join(dir, "invites.json"), JSON.stringify({ invites: [{ id: "vieux", label: "hôte", hash: createHash("sha256").update(old).digest("hex"), createdAt: "2026-01-01T00:00:00.000Z", revoked: false }] })) },
);

const codes = await Promise.all([door, migration]);
process.exit(codes.some(Boolean) ? 1 : 0);
