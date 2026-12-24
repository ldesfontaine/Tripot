#!/usr/bin/env tsx
/* Le chat en partie, le même dans les quatre jeux : rien à l'écran, T l'ouvre, un signe discret dit qui a écrit. tsx scripts/e2e-chat.ts [--images=dossier] */
import type { Page } from "playwright-core";
import { createRoom, ready, start, withTripot } from "./lib/harness.mjs";

const must = (ok: boolean, why: string): void => {
  if (!ok) throw new Error(why);
};
const images = process.argv.find((a) => a.startsWith("--images="))?.slice(9);
const code = await withTripot("chat", async ({ join, hostLink, log }) => {
  for (const [k, game] of (["thestick", "theheist", "monoflop", "jour-de-paie"] as const).entries()) {
    const size = { query: "fast&debug", viewport: { width: 1000, height: 700 } };
    const a: Page = await join(`Ana${k}`, hostLink, size);
    const link = await createRoom(a, game);
    const b: Page = await join(`Bob${k}`, link, size);
    await ready(b);
    must(await a.locator(".chat-toggle").isVisible(), `${game} : dans la salle, le bouton du chat a disparu`);
    await start(a);
    for (const p of [a, b]) await p.waitForFunction(() => document.querySelector("main")?.dataset.screen === "game" || !!document.querySelector(".chat.play"), null, { timeout: 60_000 });
    await a.waitForTimeout(1200);
    const calm = await a.evaluate(() => [".chat-toggle", ".chat-panel"].every((s) => document.querySelector<HTMLElement>(s)!.hidden));
    must(calm, `${game} : le chat se montre sans raison`);
    // Des lettres qui servent aussi au jeu et au son : ici, elles s'écrivent.
    await a.keyboard.press("t");
    await a.waitForFunction(() => document.activeElement?.matches(".chat-panel input"), null, { timeout: 10_000 });
    await a.keyboard.type("test mnt");
    must((await a.inputValue(".chat-panel input")) === "test mnt", `${game} : lu « ${await a.inputValue(".chat-panel input")} »`);
    await a.keyboard.press("Enter");
    await b.waitForFunction(() => /a écrit/.test(document.querySelector(".chat-toggle:not([hidden])")?.textContent ?? ""), null, { timeout: 10_000 });
    must(await a.evaluate(() => document.querySelector<HTMLElement>(".chat-panel")!.hidden && document.activeElement === document.body), `${game} : le message envoyé ne rend pas la main`);
    if (images) await b.screenshot({ path: `${images}/chat-${game}-signe.png`, timeout: 150_000 });
    await b.keyboard.press("t");
    await b.waitForFunction(() => /test mnt/.test(document.querySelector(".chat-panel:not([hidden]) .chat-list")?.textContent ?? ""), null, { timeout: 10_000 });
    await b.keyboard.press("Escape");
    await b.waitForTimeout(200);
    must(await b.evaluate(() => document.querySelector<HTMLElement>(".chat-panel")!.hidden && document.querySelector<HTMLElement>(".chat-toggle")!.hidden && !document.querySelector(".veil")), `${game} : Échap ne ferme pas le chat, ou ouvre le menu`);
    log(`${game} : fermé au départ, ouvert par T, signalé, lu, refermé`);
    await Promise.all([a.context().close(), b.context().close()]);
  }
});
process.exit(code);
