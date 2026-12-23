#!/usr/bin/env tsx
/* Étude 3D : ouvre la page d'essai comme le fera le propriétaire (fichier local, sans serveur) et vérifie qu'elle dessine. tsx scripts/etude/verifie-page.ts <fichier.html> [image.png] */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../lib/harness.mjs";

const [file, image = "e2e-out/etude/page.png"] = process.argv.slice(2);
const browser = await launchBrowser();
const errors: string[] = [];
try {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 1000 } })).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 300)));
  await page.goto(pathToFileURL(resolve(file!)).href);
  await page.waitForFunction(() => /images\/s/.test(document.body.innerText), null, { timeout: 90_000 });
  await page.screenshot({ path: image, timeout: 90_000 });
  // Sans carte graphique, la page dessine sans répit : un clic de souris attendrait son tour trop longtemps.
  await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => /PlayCanvas/.test(b.textContent!))!.click());
  await page.waitForFunction(() => /PlayCanvas[^]*images\/s/.test(document.querySelector("canvas")?.parentElement?.innerText ?? ""), null, { timeout: 60_000 }).then(() => console.log("PlayCanvas : dessine"), () => console.log("PlayCanvas : absent"));
  console.log("boutons :", (await page.getByRole("button").allInnerTexts()).join(" | "));
} finally {
  await browser.close();
}
console.log(errors.length ? `${errors.length} erreurs :\n${[...new Set(errors)].slice(0, 6).join("\n")}` : "aucune erreur");
process.exit(errors.length ? 1 : 0);
