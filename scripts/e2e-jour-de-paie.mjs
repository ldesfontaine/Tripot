#!/usr/bin/env node
/*
 * Parcours réel de Jour de paie : trois joueurs font deux mois complets par l'interface, dont un à 300 ms d'ici. En route, l'un
 * perd le réseau, puis le serveur redémarre : la partie reprend de sa sauvegarde. Jusqu'au classement, puis retour à la salle.
 * Prérequis : pnpm build. Usage : pnpm e2e:jdp [maison]
 */
import { JOUR_DE_PAIE, playMany } from "./lib/bots.mjs";
import { OUT, click, createRoom, ready, setToLimit, start, withTripot } from "./lib/harness.mjs";
import { lagProxy } from "./lib/lag-proxy.ts";
import { installBlinds, installCut } from "./lib/tape.mjs";

const house = process.argv.includes("maison");
const summary = (page) =>
  page.evaluate(() => ({ turn: document.querySelector(".turn-title")?.textContent, cash: [...document.querySelectorAll(".seat")].map((s) => s.querySelector(".pname").textContent + s.querySelector(".cash").textContent) }));

const code = await withTripot(`e2e:jdp${house ? " maison" : ""}`, async ({ join, hostLink, log, base, restartServer }) => {
  const host = await join("Ana", hostLink, { query: "fast" });
  const link = await createRoom(host, "jour-de-paie");
  await setToLimit(host, "Nombre de mois");
  await host.locator(".field", { hasText: "Nombre de mois" }).locator("button[aria-label=plus]").dispatchEvent("click");
  if (house) await host.locator(".field", { hasText: "Règles maison" }).locator("button, input").first().dispatchEvent("click");
  const far = await lagProxy(base, 300);
  const bob = await join("Bob", link, { query: "fast", before: installCut });
  const cleo = await join("Cleo", link, { query: "fast", via: far.base, before: installBlinds });
  const pages = [host, bob, cleo];
  for (const g of [bob, cleo]) await ready(g);
  await start(host);
  for (const p of pages) await p.waitForSelector(".seat:nth-child(3)");
  const played = new Set();
  const onAction = (l) => played.add(l.replace(/\d.*/, "").trim());
  const play = (who, n) => playMany(who, JOUR_DE_PAIE, n, { onAction });

  let n = await play(pages, 25);
  // Coupure de réseau : la table continue tant qu'elle n'attend pas Bob, puis il revient et reprend la main.
  await bob.evaluate(() => window.__net.cut());
  await bob.locator(".banner:not([hidden])").waitFor();
  await host.waitForTimeout(1500);
  await bob.evaluate(() => window.__net.restore());
  await bob.locator(".banner").waitFor({ state: "hidden", timeout: 20_000 });
  n += await play(pages, 25);
  log(`après la coupure de Bob : ${n} actions`);

  // Redémarrage du serveur : même partie, même argent, au même tour.
  await host.waitForTimeout(800);
  const before = await summary(host);
  await restartServer(500);
  await host.locator(".pause-veil button").first().waitFor({ timeout: 30_000 });
  const after = await summary(host);
  if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error(`la reprise change la partie : ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  await click(host, ".pause-veil button");
  log("partie reprise après redémarrage");

  n += await play(pages, 3000);
  for (const p of pages) await p.waitForSelector(".podium:not([hidden])");
  if ((await host.locator(".ranking li").count()) !== 3) throw new Error("classement incomplet");
  await host.screenshot({ path: `${OUT}/jdp-fin.png` });
  log(`${n} actions (${[...played].sort().join(" ; ")}), fin : ${await host.locator(".podium h1").textContent()}`);
  await click(host, ".podium button");
  for (const p of pages) await p.waitForSelector(".room");
  log("retour à la salle");
  far.close();
});
process.exit(code);
