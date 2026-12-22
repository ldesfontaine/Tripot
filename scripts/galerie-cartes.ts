#!/usr/bin/env tsx
/*
 * Toutes les cartes de MonoFlop et de Jour de paie sur une planche, avec la vraie feuille de style : pour relire les textes et
 * les dessins d'un coup. Usage : tsx scripts/galerie-cartes.ts [fichier]
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { launchBrowser } from "./lib/harness.mjs";

const out = process.argv[2] ?? "e2e-out/cartes.png";
const { buildSync } = createRequire(resolve("apps/server/package.json"))("esbuild") as { buildSync(o: object): { outputFiles: { text: string }[] } };
const js = buildSync({
  stdin: {
    contents: `import { MAIL, DEALS, MALUS, BONUS, mailRule, luckRule } from "./packages/shared/src/index.ts";
      import { JourDePaie } from "./packages/shared/src/index.ts";
      import { MonoFlop } from "./packages/shared/src/index.ts";
      import { drawing } from "./apps/client/src/games/common/card-art.ts";
      import { faceOf } from "./apps/client/src/games/jour-de-paie/card-art.ts";
      import { faceOf as flop } from "./apps/client/src/games/monoflop/card-art.ts";
      const TONE = { courrier: "blue", affaires: "amber", malus: "rose", bonus: "blue", event: "amber", custom: "mauve" };
      const el = (t, c, ...k) => { const e = document.createElement(t); e.className = c; e.append(...k); return e; };
      const all = [...MAIL.map((c) => ["courrier", c, JourDePaie.mailRule(c)]), ...DEALS.map((c) => ["affaires", c, c.notes]), ...MALUS.map((c) => ["malus", c, JourDePaie.luckRule(c.effet)]), ...BONUS.map((c) => ["bonus", c, JourDePaie.luckRule(c.effet)])];
      for (const deck of ["event", "custom"]) MonoFlop.CARDS[deck].forEach((c, i) => all.push([deck, { titre: c.title, texte: c.text }, c.rule, flop(deck, i)]));
      for (const [deck, c, rule, face] of all) {
        const f = face ?? faceOf(deck, c.titre);
        const frame = el("div", "card-frame", drawing(f.art));
        const kids = [el("p", "card-over", (f.sort ?? JourDePaie.DECK_NAMES[deck] ?? MonoFlop.DECK_NAMES[deck]) + ", pour Maximilienne-Ana"), el("h2", "", c.titre), frame, el("p", "card-text", c.texte)];
        if (f.amount) kids.push(el("p", "card-amount " + (f.amount.good ? "good" : "bad"), el("strong", "", f.amount.text), el("span", "", f.amount.note)));
        if (!f.plain) kids.push(el("p", "card-rule", rule ?? ""));
        document.body.append(el("article", "card-face dealt " + TONE[deck], ...kids));
      }`.replace("MAIL, DEALS, MALUS, BONUS, mailRule, luckRule", "MAIL, DEALS, MALUS, BONUS"),
    resolveDir: ".", loader: "ts",
  },
  bundle: true, write: false, format: "iife", alias: { "@tripot/shared": resolve("packages/shared/src/index.ts") }, loader: { ".json": "json" },
}).outputFiles[0]!.text;
const css = ["base", "table"].map((f) => readFileSync(`apps/client/src/styles/${f}.css`, "utf8")).join("\n");
const font = createRequire(resolve("apps/client/package.json"));
const faces = [["Bricolage Grotesque Variable", "bricolage-grotesque"], ["DM Sans Variable", "dm-sans"]].map(([name, id]) => {
  const file = font.resolve(`@fontsource-variable/${id}/files/${id}-latin-wght-normal.woff2`);
  return `@font-face { font-family: "${name}"; font-weight: 100 1000; src: url(data:font/woff2;base64,${readFileSync(file).toString("base64")}); }`;
}).join("\n");
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 2480, height: 900 }, deviceScaleFactor: 0.75 });
page.on("pageerror", (e) => console.error(e.message));
await page.setContent(`<style>${faces}\n${css} body{display:grid;grid-template-columns:repeat(7,330px);gap:14px;padding:14px;background:#1b1420;height:auto;width:max-content}</style><body></body>`);
await page.addScriptTag({ content: js });
await page.evaluate(() => document.fonts.ready);
// Une carte plus haute que les autres a trop de texte : on la nomme.
const tall = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".card-face")].filter((e) => e.scrollHeight > e.clientHeight + 1).map((e) => `${e.querySelector("h2")!.textContent} : ${e.scrollHeight - e.clientHeight} px de trop, dessin de ${(e.querySelector(".card-frame") as HTMLElement).offsetHeight} px`));
console.log(tall.length ? `trop hautes :\n${tall.join("\n")}` : "toutes les cartes tiennent");
await page.screenshot({ path: out, fullPage: true });
await browser.close();
