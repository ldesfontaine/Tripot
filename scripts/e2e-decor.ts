#!/usr/bin/env tsx
/*
 * Le décor gardé (backdrop.ts) donne-t-il la même image ? Le même instant de MonoFlop, dessiné en entier puis à partir de la photo, pixels calculés pour de
 * vrai. La photo est prise à un autre moment que l'image comparée : ce qui vit doit avoir bougé, le reste être resté. Aux deux crans extrêmes.
 * Puis, partie en marche : après un achat, un achat dont on passe l'animation, une cagnotte raflée, une carte graphique perdue au repos ou en plein
 * mouvement, la photo dit toujours ce que dit la partie. Jamais une vieille image.
 *   pnpm build && pnpm e2e:decor [haute|basse] [--images=dossier] [--root=dossier]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { TILES, type MonoFlop } from "../packages/shared/src/index.ts";
import { withTripot } from "./lib/harness.mjs";
import { monoflopStep } from "./lib/robots.ts";
import { beJoueur, writeScene } from "./lib/stage.ts";
import { installBlinds } from "./lib/tape.mjs";

/* eslint-disable @typescript-eslint/no-explicit-any */
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const only = process.argv.slice(2).find((a) => !a.startsWith("--"));
const images = arg("images");
const root = arg("root");
/** Écart (sur 255) à partir duquel un pixel se remarque, et la part de l'image qui a le droit d'y arriver : des points isolés, sur des arêtes. */
const SEEN = 12;
const ALLOWED = 0.0006;

/** Les cases qui s'achètent. */
const LAND = TILES.flatMap((t, i) => (t.region === undefined ? [] : [i]));

const seed = (d: string) => writeScene<MonoFlop.MState>(d, { game: "monoflop", names: ["Ana", "Bob", "Cleo", "Dan"], seed: 7, settings: { idleSec: 0 }, step: monoflopStep, until: (s) => s.round >= 14 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" });

/** La lumière du lieu se calcule à l'ouverture, en dessinant ; ensuite, sans carte graphique, chaque image prend des secondes : on ne dessine que les nôtres. */
const lit = (): void => {
  const watch = new MutationObserver(() => {
    if (!document.querySelector(".table-stage canvas")) return;
    (window as any).__blind = true;
    watch.disconnect();
  });
  watch.observe(document, { childList: true, subtree: true });
};

/** Partie en marche : chaque changement, puis la photo qui suit, comparée à une image entière du même instant. */
const changes = (quality: string) =>
  withTripot(`décor ${quality}, en jeu`, async ({ browser, base, log }) => {
    const page = await (await browser.newContext({ viewport: { width: 960, height: 600 } })).newPage();
    await page.addInitScript("globalThis.__name ??= (f) => f");
    await installBlinds(page);
    await page.addInitScript(lit);
    await beJoueur(page, base, 0, { "tripot.qualite": quality, "tripot.anim": "rapide" });
    await page.goto(`${base}/?debug`);
    await page.waitForFunction(() => !!(window as any).__plateau, null, { timeout: 100_000, polling: 100 });
    await page.locator(".pause-veil button").first().dispatchEvent("click");
    // Tout se joue sans dessiner, sauf les photos et ce qu'on leur compare.
    await page.evaluate(() => {
      const w = window as any;
      w.__arm = () => {
        const { board } = w.__plateau;
        if (board.__armed) return;
        board.__armed = true;
        const { shadows } = board;
        // Avec post-traitement, l'occlusion fait partie de la photo, et se calcule après elle : on enveloppe les deux.
        const camera = board.post ?? board.backdrop;
        const capture = camera.capture.bind(camera);
        camera.capture = (...a: any[]) => {
          w.__blind = false;
          w.__photos = (w.__photos ?? 0) + 1;
          shadows.redo();
          shadows.prepare();
          capture(...a);
          w.__blind = true;
        };
      };
      w.__blind = true;
      w.__arm();
    });
    /** Attend une nouvelle photo, puis la compare à une image entière ; `was` : la part de l'image changée depuis la précédente. */
    const check = async (what: string, changed: number) => {
      const from = await page.evaluate(() => (window as any).__photos ?? 0);
      const done = page.waitForFunction((n) => { const w = window as any; w.__arm(); return !w.__plateau.busy() && w.__plateau.board.kept && (w.__photos ?? 0) > n; }, from, { timeout: 60_000, polling: 50 });
      return async () => {
        await done;
        const r = await page.evaluate((SEEN) => {
          const w = window as any;
          const b = w.__plateau.board;
          const gl = b.renderer.getContext();
          const [W, H] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
          const paint = (posed: boolean) => {
            b.posed = b.kept = posed;
            b.paint();
            b.renderer.setRenderTarget(null);
            const d = new Uint8Array(W * H * 4);
            gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, d);
            return d;
          };
          w.__blind = false;
          const kept = paint(true);
          const whole = paint(false);
          b.posed = b.kept = true;
          w.__blind = true;
          const gap = (a: Uint8Array, z: Uint8Array | undefined) => {
            if (!z || z.length !== a.length) return 1;
            let n = 0;
            for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i]! - z[i]!), Math.abs(a[i + 1]! - z[i + 1]!), Math.abs(a[i + 2]! - z[i + 2]!)) > SEEN) n++;
            return n / (a.length / 4);
          };
          const light = (d: Uint8Array) => d.reduce((n, v) => n + v, 0) / d.length;
          const out = { gap: gap(whole, kept), changed: gap(whole, w.__last), light: light(whole), was: w.__last ? light(w.__last) : 0 };
          w.__last = whole;
          return out;
        }, SEEN);
        if (r.gap > ALLOWED) throw new Error(`${what} : la photo montre une vieille image (${(r.gap * 100).toFixed(2)} % des pixels)`);
        if (r.changed < changed) throw new Error(`${what} : rien n'a changé à l'écran, l'essai ne prouve rien (${(r.changed * 100).toFixed(2)} %)`);
        if (r.was && Math.abs(r.light / r.was - 1) > 0.1) throw new Error(`${what} : le plateau revient à ${r.light.toFixed(0)} de clarté au lieu de ${r.was.toFixed(0)}`);
        log(`${what} : la photo est à jour, à ${(r.gap * 100).toFixed(3)} % près`);
      };
    };
    const play = (kind: "achat" | "cagnotte pleine" | "cagnotte raflée", skip = false) =>
      page.evaluate(async ([kind, skip, land]) => {
        const w = window as any;
        const v = w.__plateau.view();
        const me = v.players[0].id;
        if (kind === "achat") {
          // Un terrain encore libre, sinon à un autre : son anneau change de couleur.
          const free = land.find((k) => !v.tiles[k].owner);
          const at = free ?? land.find((k) => v.tiles[k].owner !== me && !v.tiles[k].level)!;
          v.tiles[at].owner = me;
          w.__plateau.play(v, [{ e: "buy", p: me, tile: at, price: 1000 }]);
        } else {
          const full = kind === "cagnotte pleine";
          v.pot = full ? 6000 : 0;
          w.__plateau.play(v, [{ e: "pay", from: full ? me : null, to: full ? null : me, amount: 6000, why: "", pot: true }]);
        }
        if (!skip) return;
        await new Promise((r) => setTimeout(r, 900));
        const pass = document.querySelector<HTMLButtonElement>(".btn.pass");
        if (!pass) throw new Error("« Passer l'animation » n'est pas là");
        pass.click();
      }, [kind, skip, LAND] as const);
    const lose = () =>
      page.evaluate(async () => {
        const w = window as any;
        const old = w.__plateau.board;
        const ext = old.renderer.getContext().getExtension("WEBGL_lose_context");
        ext.loseContext();
        await new Promise((r) => setTimeout(r, 400));
        // Le plateau refait calcule sa lumière en dessinant.
        w.__blind = false;
        ext.restoreContext();
        const t0 = performance.now();
        while (w.__plateau.board === old && performance.now() - t0 < 60_000) await new Promise((r) => setTimeout(r, 20));
        if (w.__plateau.board === old) throw new Error("le plateau n'a pas été refait");
        w.__blind = true;
        w.__arm();
      });

    await (await check("au départ", 0))();
    for (const [what, act, changed] of [
      ["un achat", () => play("achat"), 0.0005],
      ["un achat, animation passée", () => play("achat", true), 0.0005],
      ["la cagnotte se remplit", () => play("cagnotte pleine"), 0.0002],
      ["la cagnotte est raflée", () => play("cagnotte raflée"), 0.0002],
      ["carte graphique perdue, au repos", lose, 0],
      ["carte graphique perdue, en plein achat", async () => (await play("achat"), await lose()), 0.0005],
    ] as [string, () => Promise<unknown>, number][]) {
      const fresh = await check(what, changed);
      await act();
      await fresh();
    }
  }, { seed, ...(root ? { root } : {}) });

const run = (quality: string) =>
  withTripot(`décor ${quality}`, async ({ browser, base, log }) => {
    const page = await (await browser.newContext({ viewport: { width: 960, height: 600 } })).newPage();
    const refused: string[] = [];
    page.on("console", (m) => /GL_INVALID|not renderable|incomplete/i.test(m.text()) && refused.push(m.text()));
    await page.addInitScript("globalThis.__name ??= (f) => f");
    await installBlinds(page);
    await page.addInitScript(lit);
    await beJoueur(page, base, 0, { "tripot.qualite": quality });
    await page.goto(`${base}/?debug`);
    await page.waitForFunction(() => !!(window as any).__plateau, null, { timeout: 100_000, polling: 100 });
    const r = await page.evaluate(async (SEEN) => {
      const b = (window as any).__plateau.board;
      // On tient l'horloge : la boucle s'arrête, la caméra se pose.
      b.looping = b.begun = false;
      cancelAnimationFrame(b.ticket);
      (window as any).__blind = false;
      b.reshade();
      b.rig.snap();
      b.rig.update(0.016, 0);
      const gl = b.renderer.getContext();
      let [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
      const at = (t: number) => (b.island.live(t, 1), b.pawns.update(0, t, 1));
      const paint = (posed: boolean, kept: boolean) => {
        b.posed = posed;
        b.kept = kept;
        b.renderer.info.reset();
        b.paint();
        b.renderer.setRenderTarget(null);
        const d = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, d);
        const { calls, triangles } = b.renderer.info.render;
        return { d, calls: calls as number, triangles: triangles as number };
      };
      const png = (d: Uint8Array) => {
        const c = document.createElement("canvas");
        [c.width, c.height] = [w, h];
        const g = c.getContext("2d")!;
        const i = g.createImageData(w, h);
        for (let y = 0; y < h; y++) i.data.set(d.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
        g.putImageData(i, 0, 0);
        return c.toDataURL("image/png");
      };
      const gap = (a: Uint8Array, z: Uint8Array) => {
        let n = 0;
        for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i]! - z[i]!), Math.abs(a[i + 1]! - z[i + 1]!), Math.abs(a[i + 2]! - z[i + 2]!)) > SEEN) n++;
        return n / (a.length / 4);
      };
      at(6400);
      const early = paint(true, false);
      at(9000);
      const kept = paint(true, true);
      const whole = paint(false, false);
      const pngs = { entière: png(whole.d), gardée: png(kept.d) };
      // Moins de pixels, comme la qualité automatique en choisit : agrandis au cran haut, étirés par le navigateur au cran bas.
      b.setQuality(b.level, (w * h) / 2, b.level < 2);
      [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
      b.reshade();
      paint(true, false);
      const small = gap(paint(true, true).d, paint(false, false).d);
      return { small, gap: gap(whole.d, kept.d), moved: gap(early.d, kept.d), kept: [kept.calls, kept.triangles], whole: [whole.calls, whole.triangles], pngs };
    }, SEEN);
    if (images) {
      mkdirSync(images, { recursive: true });
      for (const [k, v] of Object.entries(r.pngs)) writeFileSync(`${images}/decor-${quality}-${k}.png`, Buffer.from(v.split(",")[1]!, "base64"));
    }
    if (refused.length) throw new Error(`la carte graphique refuse : ${refused[0]}`);
    if (r.gap > ALLOWED) throw new Error(`l'image gardée diffère sur ${(r.gap * 100).toFixed(2)} % des pixels`);
    if (r.small > ALLOWED * 2) throw new Error(`avec deux fois moins de pixels, l'image gardée diffère sur ${(r.small * 100).toFixed(2)} % des pixels`);
    // Garde-fou : si rien n'avait bougé entre les deux instants, l'essai ne prouverait rien.
    if (r.moved < r.gap * 4) throw new Error("la mer n'a pas bougé entre la photo et l'image");
    if (r.kept[0]! > r.whole[0]! / 3 || r.kept[1]! > r.whole[1]! / 10) throw new Error(`décor gardé, on redessine encore ${r.kept[0]} appels et ${r.kept[1]} triangles`);
    log(`même image à ${(r.gap * 100).toFixed(3)} % près, ${(r.small * 100).toFixed(3)} % avec deux fois moins de pixels ; ${r.kept[0]} appels au lieu de ${r.whole[0]}, ${r.kept[1]} triangles au lieu de ${r.whole[1]}`);
  }, { seed, ...(root ? { root } : {}) });

let failed = 0;
for (const q of ["haute", "basse"]) if (!only || only === q) for (const check of [run, changes]) failed += (await check(q)) ? 1 : 0;
process.exit(failed ? 1 : 0);
