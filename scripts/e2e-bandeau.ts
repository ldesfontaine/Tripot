#!/usr/bin/env tsx
/* L'état du réseau, dans la barre : il ne déplace rien et ne recouvre rien. tsx scripts/e2e-bandeau.ts [--images=dossier] */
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
    // Il faut deux joueurs, sauf à TheHeist.
    const mate = { thestick: "Max", monoflop: "Lou", theheist: "" }[game];
    if (mate) await BotClient.join(await invite(mate), mate, 0, link), await host.waitForTimeout(800);
    if (game === "thestick") must(await host.evaluate(() => document.querySelector(".room-art-text .btn")!.getBoundingClientRect().left > document.querySelector(".chat-toggle")!.getBoundingClientRect().right), "le chat recouvre « S'entraîner en attendant »");
    await start(host);
    await host.waitForTimeout(1500);
    for (const width of [1000, 1280]) {
      await host.setViewportSize({ width, height: 720 });
      await host.waitForTimeout(200);
      const seen = await host.evaluate(() => {
        const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        const banner = document.querySelector<HTMLElement>(".banner")!;
        const before = box(".screen").top;
        // Le vrai élément, avec sa phrase la plus longue.
        banner.textContent = "Reconnexion en cours";
        // Les libellés les plus longs que la barre puisse montrer.
        const label = (from: RegExp, to: string) => [...document.querySelectorAll(".bar-btn")].filter((b) => from.test(b.textContent!)).forEach((b) => (b.textContent = to));
        label(/^Pause$/, "Reprendre");
        label(/^Son /, "Son coupé");
        document.querySelector(".ping")!.textContent = "1091 ms";
        banner.hidden = false;
        const [b, nav, brand, bar] = [banner.getBoundingClientRect(), box(".bar nav"), box(".brand"), box(".bar")];
        return { moved: box(".screen").top - before, overNav: b.right - nav.left, overBrand: brand.right - b.left, below: b.bottom - bar.bottom, cut: banner.scrollWidth > banner.clientWidth + 1, wide: b.width };
      });
      if (images) await host.screenshot({ path: `${images}/${game}-${width}.png`, timeout: 150_000 });
      await host.evaluate(() => (document.querySelector<HTMLElement>(".banner")!.hidden = true));
      must(seen.moved === 0 && seen.overNav <= 0 && seen.overBrand <= 0 && seen.below <= 0 && !seen.cut, `${game}, ${width} px : ${JSON.stringify(seen)}`);
    }
    log(`${game} : le bandeau tient dans la barre`);
  }
});
process.exit(code);
