/*
 * Qui héberge la partie, dans de vraies pages : l'hôte de la salle le voit dans chaque jeu, même quand le site ne le permet pas encore, l'autorise
 * d'un clic, lit le ping de chacun, choisit un joueur, puis reprend la main en pleine partie.
 * Lancer après `pnpm build` : pnpm e2e:hebergement
 */
import { GAME_IDS } from "../packages/shared/src/index.ts";
import type { Page } from "playwright-core";
import { OUT, click, closeMenu, createRoom, menu, ready, start, withTripot } from "./lib/harness.mjs";

const must = (ok: unknown, what: string) => {
  if (!ok) throw new Error(what);
};
const table = (p: Page) => p.locator(".carrier");
const row = (p: Page, who: string) => table(p).locator(".host-row", { hasText: who });
const chosen = (p: Page, who: string) => table(p).locator('.host-row[aria-checked="true"]', { hasText: who }).waitFor({ timeout: 20_000 });
const accept = (p: Page, label: RegExp) => click(p, ".carrier-ask .btn", { hasText: label });

process.exit(
  await withTripot("e2e:hebergement", async ({ join, hostLink, log }) => {
    const ana = await join("Ana", hostLink);
    const link = await createRoom(ana, "thestick");
    const [bob, cleo] = await Promise.all([join("Bob", link), join("Cleo", link)]);

    // 1. Site fermé : l'hôte sait que cela existe, et où l'ouvrir. Les autres n'ont rien à choisir.
    for (const id of GAME_IDS) {
      await click(ana, `button[data-game="${id}"]`);
      await ana.locator(`button.seg.active[data-game="${id}"]`).waitFor();
      await table(ana).locator("h2", { hasText: "Qui héberge la partie" }).waitFor();
      await table(ana).locator("button", { hasText: "Laisser un joueur héberger" }).waitFor();
      must(!(await row(ana, "Bob").count()), `${id} : on peut choisir Bob alors que le site ne le permet pas`);
    }
    await ana.screenshot({ path: `${OUT}/hebergement-1-ferme.png` });
    must(!(await table(bob).isVisible()), "un joueur ordinaire voit le choix de l'hôte");
    await click(ana, ".carrier > .link");
    await click(ana, ".modal-card button", { hasText: "Autoriser" });
    log("fermé : visible dans les quatre jeux, et ouvert d'un clic");

    // 2. Ouvert : le ping de chacun, puis celui du groupe pour chaque choix.
    await ana.waitForFunction(() => [...document.querySelectorAll(".carrier .host-row:not(.host-head)")].filter((r) => /\d+ ms/.test(r.children[1]?.textContent ?? "")).length === 3, null, { timeout: 20_000 });
    for (const id of GAME_IDS) {
      await click(ana, `button[data-game="${id}"]`);
      await ana.locator(`button.seg.active[data-game="${id}"]`).waitFor();
      must(await row(ana, "Bob").isEnabled(), `${id} : on ne peut pas choisir Bob`);
    }
    await click(ana, 'button[data-game="thestick"]');
    await click(ana, ".carrier > .link", { hasText: "Mesurer" });
    for (const p of [ana, bob, cleo]) await accept(p, /je peux héberger/);
    await ana.waitForFunction(() => [...document.querySelectorAll(".carrier .host-row:not(.host-head)")].every((r) => /\d+ ms/.test(r.children[2]?.textContent ?? "")), null, { timeout: 30_000 });
    await ana.screenshot({ path: `${OUT}/hebergement-2-pings.png` });
    log("pings :", (await table(ana).innerText()).replace(/\s+/g, " "));

    // 3. Bob héberge, la partie se lance chez lui ; en jeu, Ana la reprend au serveur.
    await row(ana, "Bob").click();
    await chosen(ana, "Bob");
    await Promise.all([ready(bob), ready(cleo)]);
    await start(ana);
    await ana.locator(".stick-score").first().waitFor();
    await menu(ana, "Salle");
    await chosen(ana, "Bob");
    await ana.screenshot({ path: `${OUT}/hebergement-3-en-partie.png` });
    await row(ana, "Serveur").click();
    await chosen(ana, "Serveur");
    log("choisi dans la salle, changé en pleine partie");

    // 4. L'interrupteur général dit ce qu'il permet, et où choisir ensuite.
    await closeMenu(ana);
    await menu(ana, "Administration");
    await ana.locator(".admin .field", { hasText: "Laisser les joueurs héberger" }).locator('.switch[aria-checked="true"]').waitFor();
    must(await ana.locator(".admin", { hasText: "« Qui héberge la partie »" }).count(), "l'administration ne dit pas où choisir");
    await ana.locator(".admin .field", { hasText: "Laisser les joueurs héberger" }).scrollIntoViewIfNeeded();
    await ana.screenshot({ path: `${OUT}/hebergement-4-administration.png` });
  }),
);
