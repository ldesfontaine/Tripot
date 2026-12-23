/*
 * Jour de paie, un 31 plein de dettes et un 30 de loterie : par la vraie page, un joueur endetté vend une acquisition aux enchères,
 * puis une assurance dont personne ne veut, paie ses factures avec un prêt, et la partie se joue jusqu'au classement.
 *   pnpm build && pnpm e2e:dettes
 */
import type { Page } from "playwright-core";
import { DEALS, MAIL, type JourDePaie } from "../packages/shared/src/index.ts";
import { JOUR_DE_PAIE, playMany } from "./lib/bots.mjs";
import { OUT, withTripot } from "./lib/harness.mjs";
import { jourDePaieStep } from "./lib/robots.ts";
import { beJoueur, writeScene } from "./lib/stage.ts";
import { installBlinds } from "./lib/tape.mjs";

const NAMES = ["Ana", "Bob", "Cleo"];

/** Dernier mois : Bob est la veille du 31, endetté, avec une acquisition et une assurance ; Ana est la veille de la loterie. */
const seed = (dir: string) =>
  writeScene<JourDePaie.JState>(dir, {
    game: "jour-de-paie", names: NAMES, seed: 5, settings: { idleSec: 0 }, step: jourDePaieStep, until: (s) => s.stage.k === "roll",
    prep: (s) => {
      const take = (pile: number[], i: number) => pile.splice(pile.indexOf(i), 1)[0]!;
      for (const p of s.players) {
        s.decks.affaires.push(...p.deals.splice(0));
        s.decks.courrier.push(...p.mail.splice(0));
        Object.assign(p, { cash: 4000, savings: 0, loans: [], premiums: [], arrears: 0, month: 3, pos: 24 });
      }
      const card = (type: string) => take(s.decks.courrier, s.decks.courrier.find((i) => MAIL[i]!.type === type)!);
      const by = (name: string) => s.players.find((p) => p.name === name)!;
      Object.assign(by("Bob"), { cash: 0, loans: [1, 1, 1], pos: 30, deals: [take(s.decks.affaires, DEALS.findIndex((d) => d.titre.startsWith("Lampe")))], mail: [card("assurance-medecin"), ...Array.from({ length: 9 }, () => card("facture"))] });
      s.month = 3;
      s.turn = s.players.indexOf(by("Bob"));
    },
  });

const code = await withTripot("e2e:dettes", async ({ browser, base, errors, log }) => {
  const open = async (k: number): Promise<Page> => {
    const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
    page.setDefaultTimeout(30_000);
    page.on("pageerror", (e) => errors.push(`[${NAMES[k]}] ${e.message}`));
    await installBlinds(page);
    await beJoueur(page, base, k);
    await page.goto(`${base}/?fast`);
    return page;
  };
  const [ana, bob, cleo] = (await Promise.all([0, 1, 2].map(open))) as [Page, Page, Page];
  await ana.locator(".pause-veil button").first().click();
  for (const p of [ana, bob, cleo]) await p.locator(".seat:nth-child(3)").waitFor();
  const act = (p: Page, text: string | RegExp) => p.locator(".actions .btn:not([disabled])", { hasText: text }).first().click();
  const cash = async (p: Page, name: string) => Number((await p.locator(`.seat:has(.pname:text-is("${name}")) .cash`).textContent())!.replace(/\D/g, ""));
  const must = (ok: boolean, what: string) => {
    if (!ok) throw new Error(what);
  };

  const settle = async (p: Page, name: string, want: number) => {
    // L'argent change une fois l'animation passée.
    for (let k = 0; k < 40 && (await cash(p, name)) !== want; k++) await p.waitForTimeout(250);
    const got = await cash(p, name);
    must(got === want, `${name} devrait avoir ${want}, l'écran dit ${got}`);
  };

  await act(bob, "Lancer le dé");
  await bob.locator(".actions", { hasText: "Trop de dettes" }).waitFor();
  // 1 500 de paye, moins 450 d'intérêts.
  await settle(bob, "Bob", 1050);

  // La lampe part au plus offrant : Ana monte, Cleo renchérit, Ana passe.
  await act(bob, "Lampe lava");
  await act(ana, "500");
  await cleo.locator(".actions", { hasText: "Ana tient à 500" }).waitFor();
  await act(cleo, "600");
  await act(ana, "Je passe");
  await settle(ana, "Cleo", 3400);
  await settle(ana, "Bob", 1650);
  log("lampe vendue à Cleo, 600 €");

  // Personne ne veut de l'assurance : la banque la reprend à moitié prix.
  await act(bob, "Assurance maladie");
  await act(ana, "Je passe");
  await act(cleo, "Je passe");
  await settle(bob, "Bob", 1650 + 225);

  // Ses factures dépassent ce qu'il a : un prêt les paie, et personne n'est éliminé.
  await act(bob, /^Payer/);
  await bob.locator(".debt", { hasText: "les factures" }).waitFor();
  await bob.screenshot({ path: `${OUT}/jdp-dettes.png` });
  await act(bob, "Emprunter 1");
  await ana.locator('.seat:has(.pname:text-is("Bob"))', { hasText: "a fini" }).waitFor();
  log("Bob finit endetté");

  await playMany([ana, bob, cleo], JOUR_DE_PAIE, 300);
  for (const p of [ana, bob, cleo]) await p.locator(".podium:not([hidden])").waitFor();
  const last = await ana.locator(".ranking li").last().textContent();
  must(/Bob.*[-−]/.test(last ?? ""), `dernier du classement : ${last}`);
  log(`fin : ${await ana.locator(".podium h1").textContent()} ; dernier : ${last}`);
}, { seed });
process.exit(code);
