#!/usr/bin/env tsx
/*
 * La carte graphique perdue puis rendue (pilote relancé, veille, mémoire pleine), dans les trois jeux sans traitement à eux :
 * MonoFlop, Jour de paie et TheStick doivent revenir à la même image, sans qu'on touche à rien. La perte est provoquée par
 * l'extension WEBGL_lose_context, sur la vraie page. Usage : pnpm build && pnpm e2e:contexte [dossier d'images]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import type { Page } from "playwright-core";
import type { JourDePaie, MonoFlop } from "../packages/shared/src/index.ts";
import { BotClient } from "./lib/bot-client.ts";
import { OUT, launchBrowser, withTripot } from "./lib/harness.mjs";
import { openPlateau } from "./lib/plateau.ts";
import { jourDePaieStep, monoflopStep } from "./lib/robots.ts";
import { joueur, writeScene, type Scene } from "./lib/stage.ts";
import { stickStage } from "./lib/stick-stage.ts";
import { blind, step } from "./lib/tape.mjs";

const out = process.argv[2] ?? OUT;
mkdirSync(out, { recursive: true });
const NAMES = ["Ana", "Bob", "Cleo", "Dan"];
/*
 * La mer, les bateaux et le décor du Train bougent d'une image à l'autre : on compare des pavés, et seuls ceux dont la couleur moyenne
 * change vraiment comptent. Un plateau revenu noir en change plus de 80 %, ce qui bouge en change au plus 11 %.
 */
const BLOCK = 40;
const CHANGED = 25;
const MOST = 0.2;
const failures: string[] = [];

/** Part des pavés dont la couleur a changé, calculée dans une page vide : celle du jeu n'a pas le droit de lire ces images. */
async function changedShare(page: Page, a: Buffer, b: Buffer): Promise<number> {
  const blank = await page.context().newPage();
  // tsx nomme les fonctions qu'on envoie dans une page avec cette aide.
  await blank.evaluate("globalThis.__name ??= (f) => f");
  const share = await blank.evaluate(async ([x, y, block, changed]) => {
    /** La couleur moyenne de chaque pavé de l'image. */
    const read = async (data: string): Promise<number[][]> => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const c = new OffscreenCanvas(img.width, img.height).getContext("2d")!;
      c.drawImage(img, 0, 0);
      const out: number[][] = [];
      for (let top = 0; top + block <= img.height; top += block)
        for (let left = 0; left + block <= img.width; left += block) {
          const px = c.getImageData(left, top, block, block).data;
          const sum = [0, 0, 0];
          for (let i = 0; i < px.length; i++) if (i % 4 < 3) sum[i % 4]! += px[i]!;
          out.push(sum.map((v) => v / (block * block)));
        }
      return out;
    };
    const [p, q] = [await read(x), await read(y)];
    return p.filter((colour, k) => colour.reduce((sum, v, i) => sum + Math.abs(v - q[k]![i]!), 0) / 3 > changed).length / p.length;
  }, [a.toString("base64"), b.toString("base64"), BLOCK, CHANGED] as const);
  await blank.close();
  return share;
}

/** Perd le contexte du canvas, le rend, laisse la page vivre, puis compare les images. */
async function loseAndCompare(tag: string, page: Page, canvas: string, live: () => Promise<void>): Promise<void> {
  const shot = async (name: string): Promise<Buffer> => {
    const png = await page.locator(canvas).screenshot({ timeout: 150_000 });
    writeFileSync(`${out}/contexte-${tag}-${name}.png`, png);
    return png;
  };
  await live();
  const before = await shot("avant");
  const lost = await page.evaluate((selector) => {
    const gl = document.querySelector<HTMLCanvasElement>(selector)!.getContext("webgl2")!;
    const ext = gl.getExtension("WEBGL_lose_context")!;
    Object.assign(window, { __ext: ext });
    ext.loseContext();
    return gl.isContextLost();
  }, canvas);
  // Les événements de perte et de retour passent par le navigateur, pas par l'horloge de la page.
  await page.waitForTimeout(500);
  await live();
  await page.evaluate(() => (window as unknown as { __ext: WEBGL_lose_context }).__ext.restoreContext());
  // Un plateau se refait (quelques secondes sur cette machine) : on le laisse arriver, puis vivre jusqu'à ce qu'il soit redessiné.
  await page.waitForTimeout(6000);
  await live();
  await live();
  const restored = await page.evaluate((selector) => !document.querySelector<HTMLCanvasElement>(selector)!.getContext("webgl2")!.isContextLost(), canvas);
  const after = await shot("apres");
  const share = await changedShare(page, before, after);
  const ok = lost && restored && share <= MOST;
  console.log(`[contexte] ${tag} : perdu ${lost}, rendu ${restored}, ${(share * 100).toFixed(1)} % de l'image changée ${ok ? "ok" : "ÉCHEC"}`);
  if (!ok) failures.push(tag);
}

async function board<S>(tag: "monoflop" | "jour-de-paie", scene: Scene<S>): Promise<void> {
  const code = await withTripot(`contexte:${tag}`, async ({ browser, base, errors }) => {
    const bots = await Promise.all(NAMES.slice(1).map((n, k) => BotClient.join(joueur(base, k + 1), n, Infinity)));
    const page = await openPlateau(browser, base);
    page.on("pageerror", (e) => errors.push(e.message));
    // La scène au repos : la partie attend le coup d'Ana. À horloge virtuelle, un pas ne fait qu'une image : il en faut assez pour que
    // la caméra d'un plateau neuf finisse son entrée. Seule la dernière est dessinée.
    const live = async (): Promise<void> => {
      await blind(page, true);
      for (let k = 0; k < 80; k++) await step(page, 50);
      await blind(page, false);
      await step(page, 50);
    };
    await loseAndCompare(tag, page, ".table-stage canvas", live);
    for (const b of bots) b.close();
  }, { seed: (dir: string) => writeScene(dir, scene) });
  if (code) failures.push(`${tag} (erreur)`);
}

await board<MonoFlop.MState>("monoflop", { game: "monoflop", names: NAMES, seed: 11, settings: { idleSec: 0 }, step: monoflopStep, until: (s) => s.round >= 6 && s.stage.k === "roll" && s.players[s.turn]!.name === "Ana" });
await board<JourDePaie.JState>("jour-de-paie", { game: "jour-de-paie", names: NAMES, seed: 7, settings: { idleSec: 0 }, step: jourDePaieStep, until: (s) => s.month >= 1 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" && s.players[s.turn]!.pos >= 6 });

const browser = await launchBrowser();
try {
  const st = await stickStage(browser, "train", NAMES, { width: 1280, height: 720, robots: false });
  await loseAndCompare("thestick", st.page, ".stick-stage canvas", () => st.play(90));
  await st.close();
} finally {
  await browser.close();
}
console.log(failures.length ? `ÉCHEC : ${failures.join(", ")}` : "les trois jeux survivent à la perte du contexte");
process.exit(failures.length ? 1 : 0);
