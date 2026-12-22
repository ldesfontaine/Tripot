#!/usr/bin/env tsx
/*
 * GIF du showcase : le vrai écran du jeu (interface, touches, prédiction) branché sur le vrai moteur, dans la
 * page, à horloge virtuelle. Les scènes sont mises en place, puis jouées au clavier.
 * Usage : tsx scripts/bernards/gif.ts [vol|poursuite|casse] [--essai=dossier]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Browser } from "playwright-core";
import { launchBrowser } from "../lib/harness.mjs";
import { blind, freeze, installBlinds, installClock, step } from "../lib/tape.mjs";

type Beat = [at: number, code: string, down: boolean];
interface Film {
  names: string[];
  night: number;
  level: number;
  learned: string[];
  seconds: number;
  /** Mise en place, dans la page : `w` est le monde, `B` le module du jeu. */
  set: (w: any, B: any) => void;
  keys: Beat[];
  zoom?: number;
  /** Gestes des équipiers, à chaque tick. */
  mate?: (slot: number, t: number, w: any, B: any) => { b: number; dir: number };
}
const hold = (code: string, from: number, to: number): Beat[] => [[from, code, true], [to, code, false]];
const KNOWN = ["objet", "retour", "ombre", "pouvoir", "flair", "cible", "pincer", "egout", "alerte", "porter", "doux"];

const FILMS: Record<string, Film> = {
  vol: {
    names: ["Ana"], night: 0, level: 3, seconds: 8.2, zoom: 0.84, learned: KNOWN,
    set: (w, B) => {
      const put = (i: number, id: string, x: number, y: number) => Object.assign(w.props[i], { k: B.propIndex(id), x, y, st: 0, dir: -1.2, guest: -1, on: 0, cool: 0 });
      Object.assign(w.crabs[0], { x: -2.2, y: 13.2, vx: 0, vy: 0, shell: -1, st: 0 });
      put(0, "tele", 0, 15);
      put(1, "seau", 5.5, 12.5);
      Object.assign(w.humans[0], { k: B.Hk.Passant, x: -4.6, y: 9.6, dir: 0, st: B.Hs.Walk, prop: -1, target: -1, t: 0, until: 9e9, path: [], goal: { x: 11, y: 8.6 } });
      w.whim = B.propIndex("tele");
    },
    keys: [...hold("KeyW", 0.3, 0.75), ...hold("KeyD", 0.3, 0.8), ...hold("KeyE", 0.9, 1.3), ...hold("KeyS", 1.4, 2.5), ...hold("Space", 2.6, 5.2), ...hold("KeyS", 5.3, 8)],
  },
  poursuite: {
    names: ["Ana"], night: 1, level: 3, seconds: 6.4, zoom: 0.85, learned: [...KNOWN, "cacher", "immobile", "fuir"],
    set: (w, B) => {
      Object.assign(w.props[0], { k: B.propIndex("bonbons"), x: -10, y: 7.6, st: 1, dir: 0, guest: -1, on: 0, cool: 0 });
      Object.assign(w.crabs[0], { x: -10, y: 7.6, vx: 0, vy: 0, shell: 0, st: 0, cd: 0 });
      Object.assign(w.humans[0], { k: B.Hk.Vigile, x: -14.2, y: 7.9, dir: 0, st: B.Hs.Chase, prop: -1, target: 0, t: 60, until: 9e9, path: [], last: { x: -10, y: 7.6 } });
    },
    keys: [...hold("KeyD", 0.1, 3.3), ...hold("KeyF", 1.5, 1.7), ...hold("KeyS", 3, 5.6)],
  },
  casse: {
    names: ["Ana", "Bob", "Cleo"], night: 2, level: 5, seconds: 6.6, zoom: 0.8, learned: [...KNOWN, "cacher", "immobile", "fuir"],
    set: (w, B) => {
      Object.assign(w.props[0], { k: B.propIndex("dab"), x: 10.5, y: 8, st: 1, dir: 3.1, guest: -1, on: 0, cool: 0 });
      for (const s of [0, 2]) Object.assign(w.crabs[s], { x: 10.5, y: 8, vx: 0, vy: 0, shell: 0, st: 0, cd: 0 });
      Object.assign(w.crabs[1], { done: false, x: 4.4, y: 9.7, vx: 0, vy: 0, shell: -1, st: 0, cd: 0 });
      Object.assign(w.humans[0], { k: B.Hk.Vigile, x: 1.6, y: 9.5, dir: 0, st: B.Hs.Walk, prop: -1, target: -1, t: 0, until: 9e9, path: [], goal: { x: 9, y: 9.2 } });
      w.whim = B.propIndex("dab");
    },
    // Cleo porte avec moi. Bob attend le vigile, le pince, puis file à la planque.
    mate: (i, t, w, B) => {
      const me = w.crabs[i];
      if (t < 0) return { b: 0, dir: 128 };
      if (i === 2) return (window as any).__walk ?? { b: 0, dir: 0 };
      const h = w.humans[0];
      const d = Math.hypot(h.x - me.x, h.y - me.y);
      if (me.done || h.st === B.Hs.Hop || h.st === B.Hs.Down) return (me.done = true), { b: Math.hypot(me.x, me.y) > 2.6 ? B.Key.Move : 0, dir: Math.round((Math.atan2(-me.y, -me.x) / 6.2832) * 256) & 255 };
      return { b: d < 1.6 && (t * 5) % 1 < 0.5 ? B.Key.Power : 0, dir: 128 };
    },
    keys: [...hold("KeyA", 0.4, 2.7), ...hold("KeyS", 2.5, 6.4)],
  },
};

const VIEW = { width: 920, height: 575 };
const FPS = 10;
const SUB = 5;
const MAX = 5_000_000;

/** GIF par différences : ce qui n'a pas bougé reste transparent, le fichier est bien plus léger. */
async function gif(browser: Browser, frames: Buffer[], file: string, width: number): Promise<number> {
  const page = await browser.newPage();
  const lib = readFileSync(createRequire(import.meta.url).resolve("gifenc").replace(/gifenc\.js$/, "gifenc.esm.js"), "utf8");
  await page.evaluate(async (src) => void Object.assign(window, { G: await import(`data:text/javascript;base64,${src}`) }), Buffer.from(lib).toString("base64"));
  let out: Buffer;
  for (let colors = 96, keep = 9; ; ) {
    await page.evaluate(() => void Object.assign(window, { enc: (window as any).G.GIFEncoder(), shown: null }));
    for (const f of frames)
      await page.evaluate(async ([b64, w, delay, colors, keep]) => {
        const win = window as any;
        const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
        const h = Math.round((bmp.height / bmp.width) * (w as number));
        const g = new OffscreenCanvas(w as number, h).getContext("2d")!;
        g.imageSmoothingQuality = "high";
        g.drawImage(bmp, 0, 0, w as number, h);
        const { data } = g.getImageData(0, 0, w as number, h);
        const palette = win.G.quantize(data, colors as number, { format: "rgb565" }) as number[][];
        const index = win.G.applyPalette(data, palette, "rgb565") as Uint8Array;
        const none = palette.length;
        palette.push([0, 0, 0]);
        const shown: Uint8Array | null = win.shown;
        const next = new Uint8Array(index.length * 3);
        for (let i = 0; i < index.length; i++) {
          const c = palette[index[i]!]!;
          const k = i * 3;
          if (shown && Math.abs(shown[k]! - data[i * 4]!) < (keep as number) && Math.abs(shown[k + 1]! - data[i * 4 + 1]!) < (keep as number) && Math.abs(shown[k + 2]! - data[i * 4 + 2]!) < (keep as number)) {
            index[i] = none;
            for (let j = 0; j < 3; j++) next[k + j] = shown[k + j]!;
          } else for (let j = 0; j < 3; j++) next[k + j] = c[j]!;
        }
        win.shown = next;
        win.enc.writeFrame(index, w, h, { palette, delay, transparent: true, transparentIndex: none, dispose: 1 });
      }, [f.toString("base64"), width, 1000 / FPS, colors, keep] as const);
    const b64 = await page.evaluate(() => {
      const enc = (window as any).enc;
      enc.finish();
      const b: Uint8Array = enc.bytes();
      let s = "";
      for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
      return btoa(s);
    });
    out = Buffer.from(b64, "base64");
    console.log(`${file} : ${width} px, ${colors} couleurs, ${(out.length / 1e6).toFixed(1)} Mo`);
    if (out.length <= MAX) break;
    // D'abord moins de couleurs, ensuite seulement moins large.
    if (colors > 48) (colors = Math.round(colors * 0.7)), (keep += 3);
    else width = Math.round((width * 0.93) / 2) * 2;
  }
  writeFileSync(file, out);
  await page.close();
  return width;
}

const trial = process.argv.find((a) => a.startsWith("--essai="))?.slice(8);
const wanted = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false, watch: null, fs: { allow: ["../.."] } }, cacheDir: `/tmp/vite-gif-${process.pid}`, logLevel: "error" });
await vite.listen();
const browser = await launchBrowser();
if (trial) mkdirSync(trial, { recursive: true });
try {
  await Promise.all((wanted.length ? wanted : Object.keys(FILMS)).map(async (name) => {
    const film = FILMS[name]!;
    const page = await (await browser.newContext({ viewport: VIEW })).newPage();
    page.on("pageerror", (e) => console.error(name, e.message));
    await installBlinds(page);
    await installClock(page);
    await page.addInitScript(([learned, zoom]) => {
      (globalThis as any).__name ??= (f: unknown) => f;
      localStorage.setItem("tripot.qualite", "moyenne");
      localStorage.setItem("tripot.bernards.appris", JSON.stringify(learned));
      localStorage.setItem("tripot.bernards.zoom", zoom);
      Object.defineProperty(navigator, "language", { get: () => "fr-FR" });
      Object.defineProperty(navigator, "keyboard", { get: () => undefined });
    }, [film.learned, String(film.zoom ?? 0.72)] as const);
    await page.goto(`${vite.resolvedUrls!.local[0]}art.html?debug`);
    await page.waitForFunction(() => (window as any).__ready, null, { timeout: 60_000 });
    await page.evaluate(async ([names, night, level, root, set, mate]) => {
      const load = (p: string) => import(/* @vite-ignore */ p);
      for (const css of ["base", "platform"]) await load(`/src/styles/${css}.css`);
      const B = await load(`/@fs${root}/packages/shared/src/games/bernards/index.ts`);
      const D = await load(`/@fs${root}/packages/shared/src/games/bernards/definition.ts`);
      const { BernardsScreen } = await load("/src/games/bernards/screen.ts");
      const ids = names.map((_, i) => `p${i}`);
      const seed = 7;
      const host = new B.BernardsHost(ids.map((id, i) => ({ id, name: names[i], color: [0xd96542, 0xb999c7, 0xe8b04a][i] })), { maxPlayers: 6, nights: 3, nightSec: 300, crowd: "normaux" }, seed);
      const w = host.world;
      w.level = level;
      w.total = [0, 8, 26, 68, 150][level - 1];
      if (night) B.startNight(w, night);
      w.event = "calme";
      w.sight = 1;
      w.humans.forEach((h: any) => Object.assign(h, { st: B.Hs.Gone, prop: -1 }));
      new Function("w", "B", `(${set})(w, B)`)(w, B);
      // Personne ne bouge avant le clap.
      w.humans.forEach((h: any) => (h.st = B.Hs.Gone));
      const view = () => D.bernardsGame.realtime.view(host, "p0");
      const onGame = new Set<(v: unknown) => void>();
      const onBinary = new Set<(d: Uint8Array) => void>();
      const on = (set: Set<any>) => (fn: any) => (set.add(fn), () => set.delete(fn));
      const client = { state: { playerId: "p0", room: { paused: false }, game: { view: view() } }, onGame: on(onGame), onBinary: on(onBinary), sendBinary: (d: Uint8Array) => host.input("p0", d), act: () => {} };
      const screen = new BernardsScreen({ client, isHost: () => true, toast: () => {} });
      const stage = document.getElementById("stage")!;
      document.documentElement.style.setProperty("--bar", "0px");
      stage.replaceChildren(screen.el);
      // Les équipiers portent dans le même sens que moi.
      const mates = ids.slice(1).map((id, i) => ({ id, net: new B.BernardsClient(i + 1, seed) }));
      const lead = mate ? (new Function(`return (${mate})`)() as (i: number, t: number, w: any, B: any) => { b: number; dir: number }) : null;
      let last = performance.now();
      let owed = 0;
      setInterval(() => {
        const now = performance.now();
        owed += now - last;
        last = now;
        for (; owed >= 1000 / 60; owed -= 1000 / 60) {
          for (const m of mates) {
            const g = lead?.(m.net.slot, (window as any).__zero === undefined ? -1 : (now - (window as any).__zero) / 1000, w, B) ?? { b: 0, dir: 0 };
            host.input(m.id, m.net.tickInput({ ...g, aim: g.dir, choice: 0 }, now));
          }
          const changed = host.step();
          if (host.fresh) {
            for (const f of onBinary) f(host.snapshotFor("p0"));
            for (const m of mates) m.net.onSnapshot(host.snapshotFor(m.id), now);
          }
          if (changed) for (const f of onGame) f(view());
        }
      }, 8);
      // Ma marche, pour l'équipier qui porte avec moi.
      const down = new Set<string>();
      const walk = () => {
        const x = Number(down.has("KeyD")) - Number(down.has("KeyA"));
        const y = Number(down.has("KeyW")) - Number(down.has("KeyS"));
        (window as any).__walk = x || y ? { b: B.Key.Move, dir: Math.round((Math.atan2(y, x) / (2 * Math.PI)) * 256) & 255 } : null;
      };
      addEventListener("keydown", (e) => (down.add(e.code), walk()));
      addEventListener("keyup", (e) => (down.delete(e.code), walk()));
      (window as any).__world = w;
    }, [film.names, film.night, film.level, resolve("."), film.set.toString(), film.mate?.toString() ?? ""] as const);
    await page.waitForFunction(() => !!(window as any).__bernards?.scene(), null, { timeout: 60_000 });
    await freeze(page);
    await blind(page, true);
    // Le gel a laissé filer deux secondes : on remet tout en place.
    await page.evaluate(([set, root]) => import(/* @vite-ignore */ `/@fs${root}/packages/shared/src/games/bernards/index.ts`).then((B) => new Function("w", "B", `(${set})(w, B)`)((window as any).__world, B)), [film.set.toString(), resolve(".")] as const);
    for (let k = 0; k < 14; k++) await step(page, 20);
    await page.evaluate(() => void ((window as any).__zero = performance.now()));
    const frames: Buffer[] = [];
    const beats = [...film.keys].sort((a, b) => a[0] - b[0]);
    for (let f = 0; f < film.seconds * FPS; f++) {
      for (let s = 0; s < SUB; s++) {
        const t = (f + s / SUB) / FPS;
        while (beats.length && beats[0]![0] <= t) {
          const [, code, down] = beats.shift()!;
          await page.evaluate(([c, d]) => void window.dispatchEvent(new KeyboardEvent(d ? "keydown" : "keyup", { code: c as string })), [code, down] as const);
        }
        await blind(page, s < SUB - 1);
        await step(page, 1000 / FPS / SUB);
      }
      const jpg = await page.screenshot({ type: "jpeg", quality: 92 });
      frames.push(jpg);
      if (trial && f % 8 === 4) writeFileSync(`${trial}/${name}-${String(f).padStart(3, "0")}.jpg`, jpg);
    }
    await page.close();
    if (!process.argv.includes("--images")) await gif(browser, frames, trial ? `${trial}/${name}.gif` : `docs/showcase/shell-heist-${name}.gif`, 800);
  }));
} finally {
  await browser.close();
  await vite.close();
}
