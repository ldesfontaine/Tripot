/*
 * Un observateur perd sa connexion pendant que la table change de partie : il n'a pas vu le retour à
 * la salle. À son retour, il doit suivre la nouvelle partie, sans rien garder de l'ancienne.
 *   pnpm build && pnpm e2e:relance
 */
import type { Page } from "playwright-core";
import type { GameId } from "../packages/shared/src/index.ts";
import { BotClient } from "./lib/bot-client.ts";
import { click, withTripot } from "./lib/harness.mjs";
import { installBlinds } from "./lib/tape.mjs";

type Settings = Record<string, string | number | boolean>;
type Cut = { cut: () => void; restore: () => void };

/** Coupe et rétablit le réseau de la page : les prises ouvertes tombent, les nouvelles échouent. */
async function installCut(page: Page): Promise<void> {
  await installBlinds(page);
  await page.addInitScript(() => {
    const Real = window.WebSocket;
    const open = new Set<WebSocket>();
    let down = false;
    class Cuttable extends Real {
      constructor(url: string | URL) {
        super(url);
        open.add(this);
        this.addEventListener("close", () => open.delete(this));
        if (down) this.close();
      }
    }
    window.WebSocket = Cuttable;
    Object.assign(window, { __net: { cut: () => ((down = true), open.forEach((ws) => ws.close())), restore: () => (down = false) } });
  });
}

/** Ce que l'observateur voit : les sièges et le journal, ou les combattants et s'ils bougent. */
const seen = (page: Page) =>
  page.evaluate(async () => {
    if (document.querySelector(".seats")) return { screen: "plateau", seats: document.querySelectorAll(".seat").length, log: document.querySelectorAll(".journal li").length };
    const where = () => JSON.stringify((window as unknown as { __thestick?: { fighters: () => { x: number; y: number }[] } }).__thestick?.fighters().map((f) => [f.x, f.y]) ?? []);
    const from = where();
    // Deux robots peuvent s'observer sans bouger une seconde ou deux ; une arène figée, elle, l'est pour de bon.
    for (let k = 0; k < 40 && where() === from; k++) await new Promise((r) => setTimeout(r, 250));
    return { screen: "arène", fighters: (JSON.parse(where()) as unknown[]).length, moving: where() !== from };
  });

const CASES: [GameId, GameId, Settings?][] = [
  ["jour-de-paie", "thestick"],
  ["thestick", "jour-de-paie"],
  ["thestick", "thestick", { arena: "volcan" }],
  ["jour-de-paie", "jour-de-paie"],
];

const codes = await Promise.all(
  CASES.map(([from, to, settings]) =>
    withTripot(`e2e:relance ${from} → ${to}`, async ({ join, invite, hostLink, base, log }) => {
      const host = await BotClient.join(await invite("Ana", { admin: true }), "Ana", Infinity);
      const must = async (a: Parameters<BotClient["act"]>[0]) => {
        const refusal = await host.act(a);
        if (refusal) throw new Error(`${a.t} refusé : ${refusal}`);
      };
      const launch = async (game: GameId, extra?: Settings) => {
        if (host.room!.game !== game) await must({ t: "room.game", game });
        if (extra) await must({ t: "room.settings", settings: extra });
        await host.until(() => host.room!.players.every((p) => p.host || p.ready), 15_000);
        await must({ t: "room.start" });
      };
      await must({ t: "room.create", game: from });
      const guest = await BotClient.join(await invite("Bob"), "Bob", Infinity, `${base}/#salon=${host.room!.salon}`);
      await host.until(() => host.room!.players.length === 2, 15_000);
      await launch(from);
      if (from === "jour-de-paie") for (let k = 0; k < 12; k++) (host.once(), guest.once(), await new Promise((r) => setTimeout(r, 60)));

      const page: Page = await join("Régie", hostLink, { query: "fast&debug", before: installCut });
      await page.locator("button:has-text('Administration')").waitFor();
      await click(page, "button:has-text('Administration')");
      await click(page, "button:has-text('Observer')");
      await page.locator(from === "thestick" ? ".stick" : ".seat:nth-child(2)").first().waitFor();
      // Une manche assez longue : son dernier instantané porte un numéro plus grand que ceux de la suivante.
      await page.waitForTimeout(from === "thestick" ? 8000 : 1000);
      const before = await seen(page);

      await page.evaluate(() => (window as unknown as { __net: Cut }).__net.cut());
      await page.locator(".banner:not([hidden])").waitFor();
      await must({ t: "room.end" });
      await launch(to, settings);
      await page.evaluate(() => (window as unknown as { __net: Cut }).__net.restore());
      await page.locator(".banner").waitFor({ state: "hidden", timeout: 20_000 });
      await page.waitForTimeout(1500);

      const after = await seen(page);
      log(JSON.stringify(before), "→", JSON.stringify(after));
      if (to === "thestick" && (after.screen !== "arène" || after.fighters !== 2 || !after.moving)) throw new Error("l'arène ne suit pas le nouveau match");
      if (to === "jour-de-paie" && (after.screen !== "plateau" || after.seats !== 2 || (after.log ?? 0) > 2)) throw new Error("le plateau garde l'ancienne partie");
      host.close();
      guest.close();
    }),
  ),
);
process.exit(codes.some(Boolean) ? 1 : 0);
