/*
 * Jour de paie, le mauvais 31 : par la vraie page, un joueur à court vend une transaction aux enchères, puis une assurance dont
 * personne ne veut, et doit se retirer. Il regarde, il s'en va, et les deux autres finissent la partie.
 *   pnpm build && pnpm e2e:faillite
 */
import type { Page } from "playwright-core";
import { DEALS, MAIL, type JourDePaie } from "../packages/shared/src/index.ts";
import { JOUR_DE_PAIE, playMany } from "./lib/bots.mjs";
import { OUT, click, withTripot } from "./lib/harness.mjs";
import { jourDePaieStep } from "./lib/robots.ts";
import { beJoueur, writeScene } from "./lib/stage.ts";
import { installBlinds } from "./lib/tape.mjs";

const NAMES = ["Ana", "Bob", "Cleo"];

/** Dernier mois : Bob est la veille du 31, avec deux prêts échus, une transaction et une assurance pour tout bien. */
const seed = (dir: string) =>
  writeScene<JourDePaie.JState>(dir, {
    game: "jour-de-paie", names: NAMES, seed: 5, settings: { idleSec: 0 }, step: jourDePaieStep, until: (s) => s.stage.k === "roll",
    prep: (s) => {
      const take = (pile: number[], i: number) => pile.splice(pile.indexOf(i), 1)[0]!;
      for (const p of s.players) {
        s.decks.affaires.push(...p.deals.splice(0));
        s.decks.courrier.push(...p.mail.splice(0));
        Object.assign(p, { cash: 4000, savings: 0, loans: [], premiums: [], month: 3, pos: 20 });
      }
      const bob = s.players.find((p) => p.name === "Bob")!;
      const lamp = take(s.decks.affaires, DEALS.findIndex((d) => d.titre.startsWith("Lampe")));
      const cover = take(s.decks.courrier, MAIL.findIndex((c) => c.type === "assurance-medecin"));
      Object.assign(bob, { cash: 0, loans: [1, 1], pos: 30, deals: [lamp], mail: [cover] });
      s.month = 3;
      s.turn = s.players.indexOf(bob);
    },
  });

const code = await withTripot("e2e:faillite", async ({ browser, base, errors, log }) => {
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

  await act(bob, "Lancer le dé");
  await bob.locator(".debt", { hasText: "les prêts à échéance" }).waitFor();
  must(!(await bob.locator(".actions .btn", { hasText: "Emprunter" }).count()), "la banque prête le jour d'une échéance");
  must(!(await bob.locator(".actions .btn", { hasText: "Me retirer" }).count()), "il peut se retirer avant d'avoir tout vendu");

  // La lampe part au plus offrant : Ana monte, Cleo renchérit, Ana passe.
  await act(bob, "Lampe lava");
  await act(ana, "500");
  await cleo.locator(".actions", { hasText: "Ana tient à 500" }).waitFor();
  await act(cleo, "600");
  await act(ana, "Je passe");
  await bob.locator(".actions .btn", { hasText: "Assurance maladie" }).waitFor();
  // Sur l'écran d'Ana, l'argent change une fois l'animation passée.
  for (let k = 0; k < 40 && (await cash(ana, "Cleo")) !== 3400; k++) await ana.waitForTimeout(250);
  const [paid, kept] = [await cash(ana, "Cleo"), await cash(ana, "Ana")];
  must(paid === 3400 && kept === 4000, `l'enchère n'a pas pris l'argent au bon joueur : Cleo ${paid}, Ana ${kept}`);
  log("lampe vendue à Cleo, 600");

  // Personne ne veut de l'assurance : la banque la paie, et cela ne suffit pas.
  await act(bob, "Assurance maladie");
  await act(ana, "Je passe");
  await act(cleo, "Je passe");
  await bob.locator(".actions", { hasText: "Tu t'es retiré du jeu" }).waitFor();
  await ana.locator(".seat.out .pname", { hasText: "Bob" }).waitFor({ state: "attached" });
  await bob.screenshot({ path: `${OUT}/jdp-retire.png` });
  log("Bob se retire");

  // La table joue sans lui, qu'il regarde ou qu'il parte.
  await playMany([ana, cleo], JOUR_DE_PAIE, 4);
  await click(bob, ".bar-btn:has-text('Quitter')");
  await bob.locator(".modal-card, dialog, .modal", { hasText: "la partie continue sans toi" }).first().waitFor();
  await click(bob, ".btn.danger:has-text('Quitter')");
  // Un compte sans administration n'a pas d'accueil : il attend un lien.
  await bob.locator(".note", { hasText: "Demande un lien à un admin" }).waitFor();
  await playMany([ana, cleo], JOUR_DE_PAIE, 200);
  for (const p of [ana, cleo]) await p.locator(".podium:not([hidden])").waitFor();
  const last = await ana.locator(".ranking li").last().textContent();
  must(/Bob.*insolvable/.test(last ?? ""), `dernier du classement : ${last}`);
  log(`fin : ${await ana.locator(".podium h1").textContent()}`);
}, { seed });
process.exit(code);
