#!/usr/bin/env node
/*
 * Parcours réel de MonoFlop : trois joueurs passent par l'accueil, la salle et l'écran de jeu,
 * jusqu'au classement final. En route : le serveur est coupé cinq secondes puis relancé (les
 * navigateurs reviennent seuls), un échange est proposé et accepté, puis on retourne à la salle.
 * Prérequis : pnpm build. Usage : pnpm e2e
 */
import { MONOFLOP, playMany } from "./lib/bots.mjs";
import { click, createRoom, OUT, ready, reconnecting, setToLimit, start, withTripot } from "./lib/harness.mjs";
import { installBlinds } from "./lib/tape.mjs";

const code = await withTripot("e2e", async ({ join, hostLink, log, restartServer }) => {
  // Ana voit vraiment le plateau ; Bob et Cleo jouent sans dessiner, pour ménager la machine.
  const host = await join("Ana", hostLink, { query: "fast" });
  const link = await createRoom(host, "monoflop", "Table du soir");
  await host.waitForFunction(() => document.querySelector(".room-name").value === "Table du soir");
  await setToLimit(host, "Argent de départ");
  await setToLimit(host, "Limite de tours");
  for (let i = 0; i < 2; i++) await click(host.locator(".field", { hasText: "Limite de tours" }), "button[aria-label=plus]");
  await host.waitForFunction(() => [...document.querySelectorAll(".field")].some((f) => /Limite de tours/.test(f.textContent) && /10/.test(f.textContent)));
  const guests = [];
  for (const n of ["Bob", "Cleo"]) guests.push(await join(n, link, { query: "fast", before: installBlinds }));
  for (const g of guests) await ready(g);
  await start(host);
  const pages = [host, ...guests];
  for (const p of pages) await p.waitForSelector(".seat:nth-child(3)");
  log("partie lancée");

  // Un quatrième écran observe la partie depuis l'administration.
  const watcher = await join("Régie", hostLink, { query: "fast", before: installBlinds });
  await watcher.locator("button:has-text('Administration')").waitFor();
  await click(watcher, "button:has-text('Administration')");
  await click(watcher, "button:has-text('Observer')");
  await watcher.locator(".seat").nth(2).waitFor();

  let n = await playMany(pages, MONOFLOP, 30);
  // Coupure du serveur : cinq secondes, puis retour. Personne ne recharge sa page.
  await restartServer(5000);
  await host.waitForSelector(".pause-veil:not([hidden]) button", { timeout: 20_000 });
  for (const p of pages) await reconnecting(p).waitFor({ state: "hidden", timeout: 20_000 });
  await click(host, ".pause-veil button");
  log("serveur coupé 5 s : tout le monde est revenu à sa place");

  n += await playMany(pages, MONOFLOP, 10);
  const last = (p) => p.evaluate(() => [...document.querySelectorAll(".journal li")].slice(0, 5).map((x) => x.textContent).join("|"));
  await host.waitForFunction(() => document.querySelector(".table").getAttribute("aria-busy") === "false");
  const seen = await last(host);
  for (let k = 0; (await last(watcher)) !== seen; k++) {
    if (k > 40) throw new Error(`l'observateur est resté figé : ${await last(watcher)}`);
    await watcher.waitForTimeout(250);
  }
  log("après la coupure, l'observateur suit toujours la partie");
  // Hors enchère (l'argent y est engagé), Ana peut négocier.
  while (await host.evaluate(() => /Enchère/.test(document.querySelector(".turn-hint").textContent))) n += await playMany(pages, MONOFLOP, 1);
  // Un échange : 100 F contre un terrain, dans un sens ou dans l'autre. Bob accepte. Sans terrain ni chez l'un ni chez l'autre, rien à échanger.
  const trade = host.locator('.seat:has(.pname:text-is("Bob")) .propose');
  if (await trade.count()) {
    await click(host, '.seat:has(.pname:text-is("Bob")) .propose');
    const chip = (side) => host.locator(".trade-side").nth(side).locator(".chip-btn:not(:disabled)").first();
    const mine = (await chip(0).count()) > 0;
    if (!mine && !(await chip(1).count())) throw new Error("aucun terrain à échanger");
    // Une contrepartie est obligatoire : tant qu'il en manque une, « Proposer » reste éteint.
    await host.locator(".trade-side").nth(mine ? 1 : 0).locator("input[type=number]").first().fill("100");
    if (!(await host.locator(".modal-card button:has-text('Proposer')").isDisabled())) throw new Error("un don d'argent a pu être proposé");
    await chip(mine ? 0 : 1).dispatchEvent("click");
    await click(host, ".modal-card button:has-text('Proposer')");
    await guests[0].waitForSelector(".offer button:has-text('Accepter')");
    await click(guests[0], ".offer button:has-text('Accepter')");
    await host.locator(".journal li", { hasText: "Échange conclu" }).first().waitFor({ state: "attached" });
    log("échange conclu");
  } else {
    const out = await host.locator(".seat.out .pname").allTextContents();
    if (!out.some((x) => x === "Ana" || x === "Bob")) throw new Error("aucun moyen de proposer un échange à Bob");
    log(`pas d'échange : ${out.join(", ")} en faillite`);
  }
  n += await playMany(pages, MONOFLOP, 4000);
  for (const p of pages) await p.waitForSelector(".podium:not([hidden])");
  const rows = await host.locator(".ranking li").allTextContents();
  if (rows.length !== 3) throw new Error(`classement incomplet : ${rows.join(" | ")}`);
  await host.screenshot({ path: `${OUT}/monoflop-fin.png` });
  log(`${n} actions, fin : ${await host.locator(".podium h1").textContent()}`);
  await click(host, ".podium button");
  for (const p of pages) await p.waitForSelector(".room");
  log("retour à la salle");
});
process.exit(code);
