/*
 * Prise de vue à horloge virtuelle : la page n'avance que lorsqu'on le demande, image par image. Le
 * rendu logiciel de cette machine est lent, mais le film garde sa vraie cadence (canvas, minuteries
 * et animations CSS avancent du même pas).
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Coupe (ou rétablit) les appels de dessin : tout vit, rien n'est rendu. Allège les pages de figuration. */
export const installBlinds = (page) =>
  page.addInitScript(() => {
    window.__blind = location.search.includes("fast");
    for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced", "clear", "blitFramebuffer", "invalidateFramebuffer"]) {
      const real = WebGL2RenderingContext.prototype[name];
      WebGL2RenderingContext.prototype[name] = function (...a) {
        if (!window.__blind) real.apply(this, a);
      };
    }
    // Les objets regroupés passent par une extension, qui a ses propres appels de dessin.
    const extension = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (name) {
      const ext = extension.call(this, name);
      if (name === "WEBGL_multi_draw" && ext && !ext.__blinds) {
        ext.__blinds = true;
        for (const k of ["multiDrawArraysWEBGL", "multiDrawElementsWEBGL"]) {
          const real = ext[k].bind(ext);
          ext[k] = (...a) => void (window.__blind || real(...a));
        }
      }
      return ext;
    };
  });

/** Allège la page, et permet de lui couper le réseau : `__net.cut()` fait tomber les prises, `__net.restore()` les laisse revenir. */
export async function installCut(page) {
  await installBlinds(page);
  await page.addInitScript(() => {
    const Real = window.WebSocket;
    const open = new Set();
    let down = false;
    class Cuttable extends Real {
      constructor(url) {
        super(url);
        open.add(this);
        this.addEventListener("close", () => open.delete(this));
        if (down) this.close();
      }
    }
    window.WebSocket = Cuttable;
    Object.assign(window, { __net: { cut: () => ((down = true), open.forEach((ws) => ws.close())), restore: () => (down = false) } });
  });
}

export const blind = (page, on) =>
  page.evaluate((v) => {
    window.__blind = v;
    // Un plateau au repos ne redessine plus : on le réveille, sinon il garde l'image d'avant.
    if (!v) window.__plateau?.board.wake();
  }, on);

/** À appeler avant d'ouvrir la page (option `before` du banc). */
export const installClock = (page) => page.clock.install({ time: Date.now() });

/** Fige l'horloge : à partir d'ici, seul `step` fait avancer la page. */
export async function freeze(page) {
  await blind(page, true);
  // Machine chargée : l'horloge peut dépasser le rendez-vous avant qu'on l'arrête. On en reprend un, plus loin.
  for (let wait = 2500; ; wait *= 2) {
    const now = await page.evaluate(() => Date.now());
    try {
      await page.clock.pauseAt(new Date(now + wait));
      break;
    } catch (e) {
      if (wait > 30_000) throw e;
    }
  }
  await blind(page, false);
  await page.evaluate(() => {
    window.__css = new Map();
    window.__cssNow = 0;
  });
}

export async function step(page, ms) {
  await page.clock.fastForward(ms);
  await page.evaluate((dt) => {
    window.__cssNow += dt;
    for (const a of document.getAnimations()) {
      // Finie et déjà soldée (elle garde sa dernière image) : la reprendre la rejouerait depuis le début.
      if (!window.__css.has(a) && a.playState === "finished") continue;
      if (!window.__css.has(a)) {
        a.pause();
        window.__css.set(a, window.__cssNow - dt);
      }
      const t = window.__cssNow - window.__css.get(a);
      const end = a.effect?.getComputedTiming().endTime ?? 0;
      if (t >= end) {
        a.finish();
        window.__css.delete(a);
      } else a.currentTime = t;
    }
  }, ms);
}

/** Avance de `ms` par grands pas, sans photographier. */
export async function skip(page, ms, by = 100) {
  await blind(page, true);
  for (let t = 0; t < ms; t += by) await step(page, by);
  await blind(page, false);
}

function findFfmpeg() {
  const root = join(homedir(), ".cache", "ms-playwright");
  for (const d of existsSync(root) ? readdirSync(root) : []) if (d.startsWith("ffmpeg")) return join(root, d, "ffmpeg-linux");
  return "ffmpeg";
}

/**
 * Caméra WebM.
 * @param {import("playwright-core").Page} page
 * @param {string} file
 * @param {{ fps?: number, clip?: { x: number, y: number, width: number, height: number }, bitrate?: string }} [options]
 */
// `frame()` à chaque image, `end()` pour fermer le fichier.
export function recorder(page, file, { fps = 25, clip, bitrate = "3M" } = {}) {
  const ff = spawn(findFfmpeg(), ["-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-r", String(fps), "-i", "pipe:0", "-an", "-c:v", "libvpx-vp9", "-b:v", bitrate, "-crf", "30", "-deadline", "good", "-cpu-used", "4", "-threads", "4", "-y", file], { stdio: ["pipe", "inherit", "inherit"] });
  let count = 0;
  return {
    /** Chaque image filmée, pour en tirer aussi un GIF. @type {(jpg: Buffer, k: number) => void} */
    onFrame: () => {},
    /** @param {Buffer} jpg */
    async push(jpg) {
      this.onFrame(jpg, count++);
      if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once("drain", r));
    },
    async frame() {
      await this.push(await page.screenshot({ type: "jpeg", quality: 93, ...(clip ? { clip } : {}) }));
    },
    /** Filme `ms` millisecondes de jeu. */
    async roll(ms) {
      const dt = 1000 / fps;
      for (let t = 0; t < ms; t += dt) {
        await step(page, dt);
        await this.frame();
      }
    },
    end: () => new Promise((ok, ko) => {
      ff.once("exit", (c) => (c === 0 ? ok() : ko(new Error(`ffmpeg : ${c}`))));
      ff.stdin.end();
    }),
  };
}
