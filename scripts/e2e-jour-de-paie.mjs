#!/usr/bin/env node
/*
 * Parcours réel de Jour de paie : trois joueurs font un mois complet par l'interface (courrier,
 * affaires, votes, duels), jusqu'au classement, puis relancent depuis la salle.
 * Prérequis : pnpm build. Usage : pnpm e2e:jdp
 */
import { JOUR_DE_PAIE, playMany } from "./lib/bots.mjs";
import { OUT, click, createRoom, ready, setToLimit, start, withTripot } from "./lib/harness.mjs";
import { installBlinds } from "./lib/tape.mjs";

const code = await withTripot("e2e:jdp", async ({ join, hostLink, log }) => {
  const host = await join("Ana", hostLink, { query: "fast" });
  const link = await createRoom(host, "Jour de paie");
  await setToLimit(host, "Nombre de mois");
  const guests = [];
  for (const n of ["Bob", "Cleo"]) guests.push(await join(n, link, { query: "fast", before: installBlinds }));
  for (const g of guests) await ready(g);
  await start(host);
  const pages = [host, ...guests];
  for (const p of pages) await p.waitForSelector(".seat:nth-child(3)");
  const played = new Set();
  const n = await playMany(pages, JOUR_DE_PAIE, 1500, { onAction: (l) => played.add(l.replace(/\d.*/, "").trim()) });
  for (const p of pages) await p.waitForSelector(".podium:not([hidden])");
  if ((await host.locator(".ranking li").count()) !== 3) throw new Error("classement incomplet");
  await host.screenshot({ path: `${OUT}/jdp-fin.png` });
  log(`${n} actions (${played.size} sortes), fin : ${await host.locator(".podium h1").textContent()}`);
  await click(host, ".podium button");
  for (const p of pages) await p.waitForSelector(".room");
  log("retour à la salle");
});
process.exit(code);
