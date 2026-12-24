/* Ce que voient l'hôte et les joueurs : la ligne de choix, les demandes, l'essai, le panneau en partie. Images dans e2e-out/ami-photos/. */
import { mkdirSync } from "node:fs";
import { click, closeMenu, menu } from "../lib/harness.mjs";
import { accept, choose, inside, readyAll, sleep, withFriends, type Friend } from "./banc.ts";

await inside(import.meta.url);
const OUT = "e2e-out/ami-photos";
mkdirSync(OUT, { recursive: true });
await withFriends({ draw: true, names: ["Ana", "Bob", "Cléo"], server: (n) => (n === "Ana" ? 10 : 300), between: (a, b) => (a === "Ana" || b === "Ana" ? 300 : 20) }, async ({ friends }) => {
  const [ana, bob, cleo] = friends as [Friend, Friend, Friend];
  const shot = async (f: Friend, name: string) => void (await f.page.setViewportSize({ width: 1280, height: 800 }), await sleep(500), await f.page.screenshot({ path: `${OUT}/${name}.png` }));
  // L'entraînement s'ouvre tout seul la première fois : il cache l'affiche.
  await shot(ana, "1-salle-avant");
  await choose(ana, "Bob");
  await bob.page.locator(".carrier-ask .claim").waitFor();
  await shot(ana, "2-en-attente");
  await shot(bob, "3-demande-au-porteur");
  await shot(cleo, "4-demande-aux-autres");
  await Promise.all(friends.map((f) => accept(f)));
  await ana.page.locator('.host-row[aria-checked="true"]', { hasText: "Bob" }).waitFor();
  await sleep(4000);
  await shot(ana, "5-valide-avec-pings");
  await readyAll(friends);
  await click(ana.page, "button:has-text('Lancer la partie'):not([disabled])");
  await ana.page.waitForFunction(() => !!(window as unknown as { __thestick?: { local(): unknown } }).__thestick?.local(), null, { timeout: 40_000 });
  await sleep(2000);
  await menu(ana.page, "Salle");
  await shot(ana, "6-en-partie");
  await choose(ana, "Serveur");
  await sleep(2500);
  await shot(ana, "7-revenu-au-serveur");
  await closeMenu(ana.page);
  // Administration : l'option du site.
  await menu(ana.page, "Administration");
  await shot(ana, "8-administration");
});
process.exit(0);
