/** Ouvre la page dans un vrai Chromium, attend, et écrit ses notes. Usage : navigateur.mjs <durée ms> <fichier> */
import { writeFileSync } from "node:fs";
import { launchBrowser } from "../lib/harness.mjs";

const [ms, out] = process.argv.slice(2);
// Pas de bac à sable : l'espace réseau isolé se fait déjà passer pour root, et la page est la nôtre.
const browser = await launchBrowser({ args: ["--no-sandbox"] });
const page = await browser.newPage();
page.on("pageerror", (e) => console.error("page :", e.message));
// Le serveur démarre en même temps que nous.
for (let k = 0; ; k++) {
  const ok = await page.goto("http://10.9.0.1:8080/").catch((e) => (k < 20 ? null : Promise.reject(e)));
  if (ok) break;
  await page.waitForTimeout(250);
}
await page.waitForTimeout(Number(ms));
writeFileSync(out, JSON.stringify(await page.evaluate(() => window.notes)));
await browser.close();
