#!/usr/bin/env tsx
/* Atelier : ouvre une partie avancée et photographie. usage : shot.ts <sortie> <tours> [instants après le lancer, ms] */
import { beJoueur, writeScene } from "./lib/stage.ts";
import { jourDePaieStep, monoflopStep } from "./lib/robots.ts";
import { withTripot } from "./lib/harness.mjs";
import { blind, freeze, installBlinds, installClock, skip, step } from "./lib/tape.mjs";
import type { JourDePaie, MonoFlop } from "../packages/shared/src/index.ts";

const [out = "shot", rounds = "9", times = ""] = process.argv.slice(2);
const names = ["Ana", "Bob", "Cleo", "Dan"];
process.exit(
  await withTripot(
    "shot",
    async ({ base, browser, log }) => {
      const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
      page.on("pageerror", (e) => log(e.message));
      await installBlinds(page);
      await installClock(page);
      await beJoueur(page, 0, "Ana", { "tripot.qualite": process.env.Q ?? "haute", "tripot.anim": "normale" });
      await page.goto(`${base}/`);
      await page.waitForSelector(".face canvas");
      await blind(page, true);
      await page.locator("button:has-text(\"Reprendre\")").first().dispatchEvent("click", undefined, { timeout: 9000 });
      await freeze(page);
      await skip(page, 4500, 90);
      await step(page, 60);
      await step(page, 60);
      await page.screenshot({ path: `e2e-out/${out}.png` });
      let at = 0;
      if (times) await page.locator(".actions .primary").dispatchEvent("click");
      if (times) await page.waitForTimeout(250);
      for (const t of times.split(",").filter(Boolean).map(Number)) {
        await skip(page, t - at, 50);
        at = t;
        await step(page, 45);
        await page.screenshot({ path: `e2e-out/${out}-${t}.png` });
      }
    },
    {
      seed: (dir) =>
        process.env.GAME === "jdp"
          ? writeScene<JourDePaie.JState>(dir, { game: "jour-de-paie", names, seed: Number(process.env.SEED ?? 7), step: jourDePaieStep, until: (s) => s.month >= 2 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" && s.players[s.turn]!.pos >= Number(rounds) })
          : writeScene<MonoFlop.MState>(dir, { game: "monoflop", names, seed: Number(process.env.SEED ?? 7), step: monoflopStep, until: (s) => s.round >= Number(rounds) && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" && !s.players[s.turn]!.held }),
    },
  ),
);
