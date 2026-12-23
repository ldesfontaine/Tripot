#!/usr/bin/env tsx
/*
 * Les vraies règles jouées par l'écran, à 300 ms du serveur : un joueur ruiné par la banque dont les biens partent aux
 * enchères, une mise tapée à la main, « Passer toute la vente », une maison achetée pendant le tour d'un autre, la dernière
 * maison disputée ; puis une coupure de réseau, une page rechargée, et la partie jouée jusqu'au classement.
 * Usage : pnpm build && pnpm e2e:monoflop-regles
 */
import type { Page } from "playwright-core";
import { TILES, type MonoFlop, type MonoFlopMove } from "../packages/shared/src/index.ts";
import { BotClient } from "./lib/bot-client.ts";
import { MONOFLOP, playOne } from "./lib/bots.mjs";
import { withTripot } from "./lib/harness.mjs";
import { lagProxy } from "./lib/lag-proxy.ts";
import { monoflopStep } from "./lib/robots.ts";
import { beJoueur, joueur, writeScene } from "./lib/stage.ts";
import { installBlinds } from "./lib/tape.mjs";

const T = (name: string) => TILES.findIndex((t) => t.name === name);
const names = ["Ana", "Bob", "Cleo", "Dan"];

/** Dan ne peut plus payer la banque ; il reste une maison, qu'Ana et Bob peuvent tous deux poser. */
function prep(s: MonoFlop.MState): void {
  const id = (n: string) => s.players.find((p) => p.name === n)!.id;
  s.players.sort((a, b) => ["Dan", "Bob", "Cleo", "Ana"].indexOf(a.name) - ["Dan", "Bob", "Cleo", "Ana"].indexOf(b.name));
  for (const p of s.players) Object.assign(p, { cash: { Ana: 12_000, Bob: 12_000, Cleo: 900, Dan: 0 }[p.name], held: false, pos: T("Camp Est") });
  s.tiles.forEach((o) => Object.assign(o, { owner: null, level: 0, pledged: false }));
  const give = (n: string, level: number, ...tiles: string[]) => tiles.forEach((t) => Object.assign(s.tiles[T(t)]!, { owner: id(n), level }));
  give("Ana", 0, "Anse Vata", "Baie des Citrons");
  give("Bob", 0, "Pouembout", "Koné", "Voh");
  give("Cleo", 4, "Tomo", "Boulouparis", "Poya Sud", "Poya Nord", "Îlot Canard", "Îlot Maître", "Îlot Amédée");
  give("Cleo", 3, "Port Ouenghi");
  give("Dan", 0, "Goro", "Lifou", "Koutio");
  Object.assign(s, { turn: 0, doubles: 0, again: false, trades: [], stage: { k: "debt", p: id("Dan"), debts: [{ to: null, amount: 90_000 }], reason: "taxe", fine: true, back: { k: "done" } } });
  s.settings.maxRounds = s.round + 5;
}

function must(ok: boolean, what: string): void {
  if (!ok) throw new Error(what);
}

const code = await withTripot("e2e:monoflop règles", async ({ browser, base, log, errors }) => {
  const far = await lagProxy(base, 300, 20, 0.02);
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page: Page = await context.newPage();
  page.setDefaultTimeout(30_000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript("globalThis.__name ??= (f) => f");
  await installBlinds(page);
  await page.addInitScript(() => void Object.assign(window, { __blind: true }));
  await beJoueur(page, far.base, 0, { "tripot.qualite": "basse" });
  await page.goto(`${far.base}/?debug`);
  const bots = await Promise.all([1, 2, 3].map((k) => BotClient.join(joueur(base, k), names[k]!, Infinity)));
  const [bob, cleo, dan] = bots as [BotClient, BotClient, BotClient];
  // La vue de Bob, reçue du serveur : elle fait foi pour tout le parcours.
  const game = () => (bob as unknown as { game: MonoFlop.MView }).game;
  const act = async (b: BotClient, move: MonoFlopMove) => must((await b.act({ t: "game.move", move })) === null, `${JSON.stringify(move)} refusé`);
  const owner = (t: string) => game().players.find((p) => p.id === game().tiles[T(t)]!.owner)?.name ?? null;
  /** Attend que le serveur en soit là ; rend le temps passé. */
  const server = async (test: () => boolean, what: string) => {
    const t0 = Date.now();
    while (!test()) {
      if (Date.now() - t0 > 15_000) throw new Error(what);
      await new Promise((r) => setTimeout(r, 30));
    }
    return Date.now() - t0;
  };
  const press = async (label: string) => {
    const b = page.locator(".actions button", { hasText: label }).first();
    await b.waitFor({ state: "attached" });
    await b.dispatchEvent("click");
  };

  await page.locator(".pause-veil:not([hidden]) button").first().dispatchEvent("click");
  await server(() => !!game() && !bob.room!.paused, "la partie ne reprend pas");

  // Dan est ruiné par la banque : ses trois biens se vendent un par un, dans l'ordre du plateau.
  await act(dan, { k: "bankrupt" });
  await page.locator(".turn-hint", { hasText: "La banque vend Lifou, puis 2 autres" }).waitFor({ state: "attached" });
  const field = page.locator(".own-bid input");
  await field.fill("150");
  await act(bob, { k: "bid", amount: 100 });
  // Bob a surenchéri pendant qu'Ana tapait : sa mise est toujours là.
  await page.locator(".actions strong", { hasText: "Bob tient à 100" }).waitFor({ state: "attached" });
  must((await field.inputValue()) === "150", "la mise tapée a été perdue");
  await press("Miser");
  await server(() => game().stage.k === "auction" && (game().stage as MonoFlop.Auction).bid === 150, "la mise d'Ana n'arrive pas");
  for (const b of [bob, cleo]) await act(b, { k: "pass" });
  await server(() => owner("Lifou") === "Ana", "Lifou devait aller à Ana");
  log("biens d'un joueur ruiné : mise à la main, adjugé");
  await press("Passer toute la vente");
  await server(() => game().sitOut.length === 1, "« Passer toute la vente » n'arrive pas");
  for (let k = 0; k < 4 && game().stage.k === "auction"; k++) for (const b of [bob, cleo]) if (game().stage.k === "auction") await b.act({ t: "game.move", move: { k: "pass", all: true } });
  await server(() => game().stage.k === "roll" && owner("Goro") === null && owner("Koutio") === null, "la vente devait finir sans preneur");
  log("le reste de la vente passé d'un clic, le tour reprend");

  // Au tour de Bob, Ana achète la dernière maison ; Bob la veut aussi, et l'emporte.
  must(game().players[game().turn]!.name === "Bob", "ce devait être au tour de Bob");
  await press("Construire à Anse Vata");
  const wait = await server(() => game().stage.k === "auction", "la dernière maison devait partir aux enchères");
  await page.locator(".turn-hint", { hasText: "La dernière maison de la banque" }).waitFor({ state: "attached" });
  await act(bob, { k: "bid", amount: 2600, tile: T("Koné") });
  await press("Je la laisse");
  await server(() => game().stage.k !== "auction", "la vente de la maison ne finit pas");
  must(game().tiles[T("Koné")]!.level === 1 && game().tiles[T("Anse Vata")]!.level === 0, "la maison devait aller à Koné");
  must(game().players[game().turn]!.name === "Bob" && game().stage.k === "roll", "le tour de Bob devait reprendre");
  log(`maison demandée pendant le tour d'un autre (${wait} ms jusqu'au serveur), disputée, posée chez Bob`);

  // Réseau coupé trois secondes, puis page rechargée : on retrouve la même partie.
  await context.setOffline(true);
  await new Promise((r) => setTimeout(r, 3000));
  await context.setOffline(false);
  await page.reload();
  await page.waitForFunction(() => !!(window as any).__plateau?.view(), null, { polling: 100, timeout: 60_000 });
  const seen = await page.evaluate(() => (window as any).__plateau.view().tiles.map((o: any) => [o.owner, o.level]));
  must(JSON.stringify(seen) === JSON.stringify(game().tiles.map((o) => [o.owner, o.level])), "l'écran rechargé ne montre pas la même partie");
  log("réseau coupé, page rechargée : même partie");

  // Jusqu'au classement, avec les vrais dés du serveur.
  const clicks: Record<string, number> = {};
  const t0 = Date.now();
  while (!game().ended) {
    if (Date.now() - t0 > 170_000) throw new Error(`partie bloquée : ${game().stage.k} au tour ${game().round}`);
    const label = await playOne([page], MONOFLOP);
    if (label) clicks[label.replace(/[\d\s\u202f\u00a0]+F.*| à .*/, "").trim()] = (clicks[label.replace(/[\d\s\u202f\u00a0]+F.*| à .*/, "").trim()] ?? 0) + 1;
    for (const b of [bob, cleo]) b.once();
    await new Promise((r) => setTimeout(r, 120));
  }
  await page.locator(".podium:not([hidden])").waitFor({ state: "attached", timeout: 60_000 });
  const rows = await page.locator(".ranking li").allTextContents();
  must(rows.length === 4, `classement incomplet : ${rows.join(" | ")}`);
  const journal = await page.locator(".journal li").allTextContents();
  must(!journal.some((x) => /undefined|NaN/.test(x)), "le journal dit n'importe quoi");
  log(`partie finie : ${rows.join(" | ")} ; clics d'Ana : ${Object.entries(clicks).map(([k, n]) => `${k} ×${n}`).join(", ")}`);
  for (const b of bots) b.close();
}, { seed: (d) => writeScene<MonoFlop.MState>(d, { game: "monoflop", names, seed: 7, settings: { idleSec: 0 }, step: monoflopStep, until: (s) => s.round >= 12 && s.stage.k === "roll" && s.players.every((p) => !p.bankrupt), prep }) });
process.exit(code);
