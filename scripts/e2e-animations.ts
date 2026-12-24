#!/usr/bin/env tsx
/*
 * Les animations des plateaux ne gênent jamais le jeu, vérifié dans la vraie page à 300 ms du serveur :
 * une décision possible est offerte tout de suite, mes propres dés se passent d'un geste, un onglet caché ou
 * une rafale rattrape sans rien perdre, « réduire les animations » est respecté, et plus rien ne se dessine
 * quand plus rien ne bouge. Usage : pnpm build && pnpm e2e:animations [monoflop|jour-de-paie]
 */
import type { Page } from "playwright-core";
import type { JourDePaie, MonoFlop } from "../packages/shared/src/index.ts";
import { withTripot } from "./lib/harness.mjs";
import { lagProxy } from "./lib/lag-proxy.ts";
import { jourDePaieStep, monoflopStep } from "./lib/robots.ts";
import { beJoueur, writeScene } from "./lib/stage.ts";
import { blind, installBlinds } from "./lib/tape.mjs";

type Game = "monoflop" | "jour-de-paie";
interface W { __plateau: { board: any; view(): any; play(v: any, e: any[]): void; busy(): boolean }; __drawn: number; __hide(on: boolean): void }

const names = ["Ana", "Bob", "Cleo"];
const SEED: Record<Game, (d: string) => unknown> = {
  monoflop: (d) => writeScene<MonoFlop.MState>(d, { game: "monoflop", names, seed: 7, settings: { idleSec: 0 }, step: monoflopStep, until: (s) => s.round >= 6 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" && !s.players[s.turn]!.held }),
  // La veille de la paie : quel que soit le dé, il mène au 31, donc à une décision d'Ana. Ailleurs, bien des cases finissent le tour toutes seules.
  "jour-de-paie": (d) => writeScene<JourDePaie.JState>(d, { game: "jour-de-paie", names, seed: 3, settings: { idleSec: 0 }, step: jourDePaieStep, until: (s) => s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" && s.players[s.turn]!.pos === 30 }),
};

const button = (page: Page) => page.evaluate(() => document.querySelector<HTMLButtonElement>(".actions button")?.textContent ?? "");
const busy = (page: Page) => page.evaluate(() => (window as unknown as W).__plateau.busy());
function must(ok: boolean, what: string): void {
  if (!ok) throw new Error(what);
}
/** Minuterie plutôt qu'images : elles manquent quand le plateau se repose. */
const until = (page: Page, f: () => boolean, timeout: number, what: string) =>
  page.waitForFunction(f, null, { polling: 50, timeout }).catch(() => {
    throw new Error(what);
  });

/** Un autre joueur lance et avance ; rend la vue d'après et les événements. */
const trip = (page: Page, steps: number) =>
  page.evaluate(
    ([n]) => {
      const { view, play } = (window as unknown as W).__plateau;
      const v = view();
      const p = v.players.find((x: any) => x.name === "Bob");
      const from = p.pos;
      const mono = "tiles" in v;
      p.pos = mono ? (from + n!) % 38 : from + n! > 31 ? from - n! : from + n!;
      play(v, [{ e: "dice", p: p.id, d: mono ? [1, n! - 1] : [n], why: mono ? "move" : "déplacement" }, { e: "move", p: p.id, from, to: p.pos, steps: n }]);
      return p.pos as number;
    },
    [steps] as const,
  );
const whereIsBob = (page: Page) =>
  page.evaluate(() => {
    const { board, view } = (window as unknown as W).__plateau;
    const p = board.pawns.get(view().players.find((x: any) => x.name === "Bob").id);
    return { pos: p.pos as number, moving: p.moving as boolean, off: p.mesh.position.distanceTo(p.goal) as number };
  });

const run = (game: Game) =>
  withTripot(`e2e:animations ${game}`, async ({ browser, base, log, errors }) => {
    const far = await lagProxy(base, 300, 20, 0.02);
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript("globalThis.__name ??= (f) => f");
    await installBlinds(page);
    await page.addInitScript(() => {
      const w = window as unknown as W;
      Object.assign(window, { __blind: true, __drawn: 0 });
      let hidden = false;
      Object.defineProperty(document, "hidden", { get: () => hidden });
      w.__hide = (on) => {
        hidden = on;
        document.dispatchEvent(new Event("visibilitychange"));
      };
    });
    await beJoueur(page, far.base, 0, { "tripot.qualite": "basse", "tripot.anim": "lente" });
    await page.goto(`${far.base}/?debug`);
    await until(page, () => !!(window as unknown as W).__plateau, 60_000, "le plateau ne s'ouvre pas");
    await blind(page, true);
    await page.evaluate(() => {
      const w = window as unknown as W;
      const { board } = w.__plateau;
      const draw = board.draw.bind(board);
      board.draw = () => (w.__drawn++, draw());
    });
    await page.locator(".pause-veil button").first().dispatchEvent("click");
    await until(page, () => !!document.querySelector(".actions .primary:not(:disabled)"), 10_000, "le lancer n'est pas proposé");
    const roll = await button(page);

    // Un autre joue, puis la main me revient : je peux lancer pendant que son pion marche encore.
    const there = await trip(page, 5);
    await page.waitForTimeout(150);
    must((await button(page)) === "Passer l'animation", "les dés d'un autre se dévoilent trop tôt");
    await page.evaluate(() => {
      const { view, play } = (window as unknown as W).__plateau;
      const v = view();
      const p = v.players.find((x: any) => x.name === "Ana");
      const bob = v.players.find((x: any) => x.name === "Bob");
      bob.pos = "tiles" in v ? (bob.pos + 5) % 38 : bob.pos + 5 > 31 ? bob.pos - 5 : bob.pos + 5;
      play(v, [{ e: "turn", p: p.id, round: 1 }]);
    });
    must((await busy(page)) && (await button(page)) === roll, "ma décision attend la fin de l'animation d'un autre");
    // Tout se joue entre deux images, avant que le vrai serveur ne réponde.
    const click = await page.evaluate(async () => {
      const { board, view, busy } = (window as unknown as W).__plateau;
      const at = performance.now();
      document.querySelector<HTMLButtonElement>(".actions button")!.click();
      while ((busy() || !board.dice.shaking) && performance.now() - at < 1000) await new Promise((ok) => setTimeout(ok));
      const p = board.pawns.get(view().players.find((x: any) => x.name === "Bob").id);
      return { ms: performance.now() - at, shaking: board.dice.shaking as boolean, pos: p.pos as number, moving: p.moving as boolean };
    });
    must(click.shaking, "mes dés ne réagissent pas au clic");
    must(click.pos === there && !click.moving, "le trajet interrompu n'est pas arrivé à sa case");
    log(`décision prise pendant l'animation d'un autre ; mes dés en main ${click.ms.toFixed(0)} ms après le clic, à 300 ms du serveur`);

    // La réponse du serveur dévoile la suite : elle se laisse regarder, ou se passe d'un geste.
    await until(page, () => /Passer/.test(document.querySelector(".actions")!.textContent!), 5000, "rien ne permet de passer mes propres dés");
    await page.waitForTimeout(750);
    await page.keyboard.press("Space");
    await until(page, () => !(window as unknown as W).__plateau.busy(), 600, "passer n'arrête pas l'animation");
    must(await page.evaluate(() => !!document.querySelector(".actions button:not(.pass)")), "aucune décision après avoir passé l'animation");
    log("mes dés se passent d'un geste, la décision est là");

    // Onglet caché au milieu d'un trajet, d'autres coups arrivent, puis retour.
    await trip(page, 6);
    await page.waitForTimeout(900);
    await page.evaluate(() => (window as unknown as W).__hide(true));
    let last = 0;
    for (let k = 0; k < 5; k++) {
      await until(page, () => !(window as unknown as W).__plateau.busy(), 1500, "onglet caché : une animation attend encore");
      last = await trip(page, 4);
    }
    await until(page, () => !(window as unknown as W).__plateau.busy(), 1500, "onglet caché : une animation attend encore");
    await page.evaluate(() => (window as unknown as W).__hide(false));
    await page.waitForTimeout(400);
    const back = await whereIsBob(page);
    must(back.pos === last && back.off < 0.02 && !back.moving, "au retour, le pion n'est pas à sa place");
    must((await page.evaluate(() => document.querySelectorAll(".floater, .ghost").length)) === 0, "au retour, de vieux effets s'affichent encore");
    log("onglet caché puis repris : tout est à sa place");

    // Rafale : vingt coups d'un seul coup.
    await page.evaluate(() => {
      const { view, play } = (window as unknown as W).__plateau;
      for (let k = 1; k <= 20; k++) {
        const v = view();
        const p = v.players.find((x: any) => x.name === "Bob");
        const from = p.pos;
        p.pos = from > 2 ? from - 2 : from + 1;
        play(v, [{ e: "move", p: p.id, from, to: p.pos, steps: p.pos - from }]);
      }
    });
    await until(page, () => !(window as unknown as W).__plateau.busy(), 8000, "une rafale de vingt coups n'est pas rattrapée");
    log("rafale de vingt coups rattrapée");

    // Repos : plus une image.
    await page.mouse.move(5, 760);
    await until(page, () => !(window as unknown as W).__plateau.board.looping, 20_000, "le plateau dessine encore, longtemps après la dernière action");
    const drawn = await page.evaluate(() => (window as unknown as W).__drawn);
    await page.waitForTimeout(2500);
    must((await page.evaluate(() => (window as unknown as W).__drawn)) === drawn, "au repos, le plateau dessine encore");
    log("au repos, plus aucune image");

    // Réveils répétés : toujours une seule boucle, jamais deux images dans la même.
    const twice = await page.evaluate(async () => {
      const { board } = (window as unknown as W).__plateau;
      for (let k = 0; k < 4; k++) {
        board.wake();
        await new Promise((ok) => setTimeout(ok, 1500 * (k === 3 ? 0 : 1)));
        while (k < 3 && board.looping) await new Promise((ok) => setTimeout(ok, 100));
      }
      let frames = 0;
      const { frame } = board;
      board.frame = () => (frames++, frame());
      let beats = 0;
      await new Promise<void>((ok) => {
        const count = () => (++beats < 20 ? requestAnimationFrame(count) : ok());
        requestAnimationFrame(count);
      });
      return frames / beats;
    });
    must(twice < 1.3, `après plusieurs réveils, ${twice.toFixed(1)} images calculées à chaque rafraîchissement`);
    log("réveils répétés : une seule boucle");

    // « Réduire les animations » : la caméra ne bouge pas, rien ne vole, le résultat est juste.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => (window as unknown as W).__plateau.board.wake());
    await until(page, () => !(window as unknown as W).__plateau.board.looping, 20_000, "animations réduites : le plateau ne se pose pas");
    // La caméra peut changer de cadre d'un coup quand un panneau s'ouvre ; elle ne doit jamais glisser.
    await page.evaluate(() => {
      const { board } = (window as unknown as W).__plateau;
      const w = window as unknown as { __moves: number };
      let x = 0;
      w.__moves = 0;
      const draw = board.draw.bind(board);
      board.draw = () => {
        const now = board.camera.position.x + board.camera.position.y * 3 + board.camera.position.z * 7;
        if (x && Math.abs(now - x) > 0.02) w.__moves++;
        x = now;
        draw();
      };
    });
    const goal = await trip(page, 6);
    await page.waitForTimeout(300);
    await until(page, () => !(window as unknown as W).__plateau.busy(), 4000, "animations réduites : trop long");
    must((await whereIsBob(page)).pos === goal, "animations réduites : le pion n'est pas arrivé");
    await page.waitForTimeout(600);
    const moves = await page.evaluate(() => (window as unknown as { __moves: number }).__moves);
    must(moves <= 3, `animations réduites, mais la caméra glisse (${moves} images)`);
    log("animations réduites : résultat montré, caméra immobile");
    far.close();
  }, { seed: SEED[game] });

const only = process.argv[2] as Game | undefined;
const codes = await Promise.all((only ? [only] : (["monoflop", "jour-de-paie"] as Game[])).map(run));
process.exit(codes.some(Boolean) ? 1 : 0);
