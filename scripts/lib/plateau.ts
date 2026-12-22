/*
 * Un plateau mis en scène à horloge virtuelle, dans la peau du premier joueur : showcase, planches
 * d'animation. La page n'avance que lorsqu'on le demande.
 */
import type { Browser, Page } from "playwright-core";
import { beJoueur } from "./stage.ts";
import { blind, freeze, installBlinds, installClock, skip, step } from "./tape.mjs";

export interface PlateauOptions {
  viewport?: { width: number; height: number };
  /** Moins de pixels calculés pour une même mise en page (0,5 : quatre fois moins). */
  scale?: number;
  /** Préférences locales, par-dessus : qualité haute, animations normales. */
  prefs?: Record<string, string>;
  /** Ajout à l'adresse ; « debug » donne la main sur le plateau. */
  query?: string;
  /** N'attend pas les portraits (rendu logiciel lent) : les visages restent vides. */
  faceless?: boolean;
}

export async function openPlateau(browser: Browser, base: string, { viewport = { width: 1440, height: 900 }, scale = 1, prefs = {}, query = "debug", faceless = false }: PlateauOptions = {}): Promise<Page> {
  const page = await (await browser.newContext({ viewport, deviceScaleFactor: scale })).newPage();
  page.on("pageerror", (e) => console.error(`[page] ${e.stack ?? e.message}`));
  // tsx nomme les fonctions qu'on envoie dans la page avec cette aide.
  await page.addInitScript("globalThis.__name ??= (f) => f");
  await installBlinds(page);
  // La lumière de la scène se calcule à l'ouverture, en dessinant : on ne coupe qu'ensuite.
  if (faceless)
    await page.addInitScript(() => {
      const w = window as unknown as { __blind: boolean };
      const watch = new MutationObserver(() => {
        if (!document.querySelector(".table-stage canvas")) return;
        w.__blind = true;
        watch.disconnect();
      });
      watch.observe(document, { childList: true, subtree: true });
    });
  await installClock(page);
  await beJoueur(page, base, 0, { "tripot.qualite": "haute", "tripot.anim": "normale", ...prefs });
  await page.goto(`${base}/${query ? `?${query}` : ""}`);
  await page.waitForSelector(".face canvas", { timeout: 180_000 });
  await blind(page, true);
  // Les absents n'ont rien à faire là : les autres joueurs sont connectés.
  await page.locator(".pause-veil button").first().dispatchEvent("click");
  await freeze(page);
  await skip(page, 5000, 90);
  await step(page, 60);
  await step(page, 60);
  return page;
}
