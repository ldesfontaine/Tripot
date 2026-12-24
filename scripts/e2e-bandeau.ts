#!/usr/bin/env tsx
/* L'état du réseau, dans la barre, et en partie à côté du logo : il ne déplace rien et ne recouvre rien. tsx scripts/e2e-bandeau.ts [--images=dossier] */
import type { Page } from "playwright-core";
import { BotClient } from "./lib/bot-client.ts";
import { createRoom, start, withTripot } from "./lib/harness.mjs";

const must = (ok: boolean, why: string): void => {
  if (!ok) throw new Error(why);
};

const images = process.argv.find((a) => a.startsWith("--images="))?.slice(9);
const code = await withTripot("bandeau", async ({ join, hostLink, log, invite }) => {
  for (const [game, name] of [["thestick", "ana"], ["monoflop", "bob"], ["theheist", "cleo"]] as const) {
    const host: Page = await join(name, hostLink, { query: "debug", viewport: { width: 1280, height: 720 } });
    const link = await createRoom(host, game);
    // Il faut deux joueurs.
    const mate = { thestick: "Max", monoflop: "Lou", theheist: "Eva" }[game];
    await BotClient.join(await invite(mate), mate, 0, link), await host.waitForTimeout(800);
    if (game === "thestick") must(await host.evaluate(() => document.querySelector(".room-art-text .btn")!.getBoundingClientRect().left > document.querySelector(".chat-toggle")!.getBoundingClientRect().right), "le chat recouvre « S'entraîner en attendant »");
    // Dans la salle : il tient dans la barre, avec les boutons les plus larges.
    for (const width of [1000, 1280]) {
      await host.setViewportSize({ width, height: 720 });
      await host.waitForTimeout(200);
      const seen = await host.evaluate(() => {
        const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        const banner = document.querySelector<HTMLElement>(".banner")!;
        const before = box(".screen").top;
        // Le vrai élément, avec sa phrase la plus longue.
        banner.textContent = "Reconnexion en cours";
        for (const b of document.querySelectorAll(".bar-btn")) if (/^Son /.test(b.textContent!)) b.textContent = "Son coupé";
        document.querySelector(".bar .ping")!.textContent = "1091 ms";
        banner.hidden = false;
        const [b, nav, brand, bar] = [banner.getBoundingClientRect(), box(".bar nav"), box(".brand"), box(".bar")];
        return { moved: box(".screen").top - before, overNav: b.right - nav.left, overBrand: brand.right - b.left, below: b.bottom - bar.bottom, cut: banner.scrollWidth > banner.clientWidth + 1, wide: b.width };
      });
      if (images) await host.screenshot({ path: `${images}/${game}-salle-${width}.png`, timeout: 150_000 });
      await host.evaluate(() => (document.querySelector<HTMLElement>(".banner")!.hidden = true));
      must(seen.moved === 0 && seen.overNav <= 0 && seen.overBrand <= 0 && seen.below <= 0 && !seen.cut, `${game}, salle, ${width} px : ${JSON.stringify(seen)}`);
    }
    await start(host);
    await host.waitForTimeout(1500);
    // En partie, plus de barre : il se pose à côté du logo, sans toucher aux textes du jeu.
    for (const width of [1000, 1280]) {
      await host.setViewportSize({ width, height: 720 });
      await host.waitForTimeout(200);
      const seen = await host.evaluate(() => {
        const el = document.querySelector<HTMLElement>(".corner-alert")!;
        const before = document.querySelector(".screen")!.getBoundingClientRect().top;
        el.textContent = "Reconnexion en cours";
        el.hidden = false;
        const a = el.getBoundingClientRect();
        const over = [...document.querySelectorAll<HTMLElement>(".corner-logo, .turn-title p, .turn-title h2, .seats, .stick-score, .stick-timer:not([hidden]), .heist-role, .heist-top")].filter((e) => {
          const b = e.getBoundingClientRect();
          return e.offsetParent && b.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        }).map((e) => e.className || e.textContent);
        return { moved: document.querySelector(".screen")!.getBoundingClientRect().top - before, top: before, over, cut: el.scrollWidth > el.clientWidth + 1, wide: a.width };
      });
      if (images) await host.screenshot({ path: `${images}/${game}-${width}.png`, timeout: 150_000 });
      await host.evaluate(() => (document.querySelector<HTMLElement>(".corner-alert")!.hidden = true));
      must(seen.moved === 0 && seen.top === 0 && !seen.over.length && !seen.cut && seen.wide > 0, `${game}, en partie, ${width} px : ${JSON.stringify(seen)}`);
    }
    log(`${game} : le bandeau tient dans la barre, puis à côté du logo`);
  }
});
process.exit(code);
