#!/usr/bin/env tsx
/*
 * Lisibilité des deux plateaux, mesurée à l'écran : six joueurs aux noms longs, plateau bien rempli, deux tailles
 * d'écran, crans haut et bas. Contraste de chaque texte d'interface avec son vrai fond (4,5 au moins, 3 pour les
 * grandes lettres), hauteur des lettres imprimées sur les cases, et rien de coupé ni de superposé.
 * Usage : pnpm build && tsx scripts/lisibilite.ts [monoflop|jour-de-paie] [largeur]
 */
import { mkdirSync } from "node:fs";
import { TILES, type JourDePaie, type MonoFlop } from "../packages/shared/src/index.ts";
import { withTripot } from "./lib/harness.mjs";
import { contrasts, faults } from "./lib/lisible.ts";
import { openPlateau } from "./lib/plateau.ts";
import { jourDePaieStep, monoflopStep } from "./lib/robots.ts";
import { writeScene } from "./lib/stage.ts";
import { skip, step } from "./lib/tape.mjs";

const NAMES = ["Maximilienne-Ana", "Bob", "Jean-Christophe2", "Wolfgang Mozart.", "Eve", "Frederic le Gran"];
const [only, wide] = process.argv.slice(2);
const SIZES = ([[1366, 768], [1920, 1080]] as const).filter(([w]) => !wide || w === Number(wide));
const OUT = "e2e-out/lisibilite";
mkdirSync(OUT, { recursive: true });

const SCENES = {
  monoflop: (d: string) =>
    writeScene<MonoFlop.MState>(d, {
      game: "monoflop", names: NAMES, seed: 7, settings: { idleSec: 0 }, step: monoflopStep,
      until: (s) => s.round >= 18 && s.players[s.turn]!.name === NAMES[0] && s.stage.k === "roll",
      // Tout est pris, des régions sont bâties, d'autres en gage.
      prep: (s) => s.tiles.forEach((t, i) => {
        const { region, price } = TILES[i]!;
        if (price === undefined) return;
        t.owner = s.players[region === undefined ? i % 6 : region % 2 ? region % 6 : (i * 7) % 6]!.id;
        t.level = region !== undefined && region % 2 ? 1 + (region % 5) : 0;
        t.pledged = !t.level && i % 9 === 0;
      }),
    }),
  "jour-de-paie": (d: string) =>
    writeScene<JourDePaie.JState>(d, { game: "jour-de-paie", names: NAMES, seed: 7, settings: { idleSec: 0 }, step: jourDePaieStep, until: (s) => s.month >= 2 && s.players[s.turn]!.name === NAMES[0] && s.stage.k === "roll" && s.players[s.turn]!.pos >= 5, prep: (s) => void (s.pot = 180) }),
};

let bad = 0;
/** Une scène neuve par essai : la partie s'ouvre en pause, comme au retour d'un soir à l'autre. */
const look = async (game: keyof typeof SCENES, [width, height]: readonly [number, number], quality: string) => {
  const code = await withTripot("lisibilité", async ({ browser, base, log }) => {
    const page = await openPlateau(browser, base, { viewport: { width, height }, prefs: { "tripot.qualite": quality } });
    const tag = `${game} ${width} × ${height}, ${quality}`;
    const check = async (what: string) => {
      await step(page, 60);
      for (const f of await faults(page)) (bad++, log(`${tag}, ${what} : ${f}`));
      await page.screenshot({ path: `${OUT}/${game}-${width}-${quality}-${what}.png` });
      const all = await contrasts(page);
      // Lettres grandes (24 px, ou 19 px en gras) : 3 suffit ; sinon 4,5.
      for (const r of all) if (r.ratio < (r.size >= 24 ? 3 : 4.5)) (bad++, log(`${tag}, ${what} : contraste ${r.ratio.toFixed(1)} pour « ${r.text} » (${r.where}, ${r.size} px)`));
      log(`${tag}, ${what} : ${all.length} textes, le plus faible à ${Math.min(...all.map((r) => r.ratio)).toFixed(1)}`);
    };
    await check("ensemble");
    if (quality === "haute") {
      await page.locator(".seat .chip").nth(2).dispatchEvent("click");
      await skip(page, 700, 90);
      await check("dossier");
      const estate = page.locator(".seat.pinned .estate").first();
      if (await estate.count()) {
        await estate.dispatchEvent("click");
        await skip(page, 900, 90);
        await check("fiche");
      }
    }
    // Hauteur à l'écran d'une case, prise au milieu du haut et du bas du plateau.
    const px = await page.evaluate((g) => {
      const { board } = (window as unknown as { __plateau: { board: any } }).__plateau;
      const { camera } = board;
      const V = camera.position.constructor;
      const at = (x: number, y: number, z: number) => ((1 - new V(x, y, z).project(camera).y) / 2) * innerHeight;
      const spots = g === "monoflop" ? [{ z: -4.2, h: 1.1 }, { z: 4.2, h: 1.1 }] : [{ z: -2.1, h: 1.24 }, { z: 3.4, h: 1.24 }];
      return spots.map(({ z, h }) => at(0, 0.2, z + h / 2) - at(0, 0.2, z - h / 2));
    }, game);
    log(`${tag} : une case fait ${px.map((v) => v.toFixed(0)).join(" à ")} px de haut`);
  }, { seed: SCENES[game] });
  if (code) bad++;
};
const all = (["monoflop", "jour-de-paie"] as const).filter((g) => !only || g === only).flatMap((g) => SIZES.flatMap((s) => (["haute", "basse"] as const).map((q) => [g, s, q] as const)));
// Deux à la fois : au-delà, le rendu logiciel dépasse les délais.
for (let k = 0; k < all.length; k += 2) await Promise.all(all.slice(k, k + 2).map((x) => look(...x)));
console.log(bad ? `${bad} défauts` : "tout se lit");
process.exit(bad ? 1 : 0);
