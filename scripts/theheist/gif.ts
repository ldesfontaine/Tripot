#!/usr/bin/env tsx
/*
 * GIF de TheHeist : le vrai écran du jeu branché sur le vrai moteur, dans la page, à horloge virtuelle. Chaque
 * scène est mise en place, puis jouée par des gestes de joueur ; vigiles et voleurs suivent les vraies règles.
 * Usage : tsx scripts/theheist/gif.ts [cachette|poursuite|rame] [--essai=dossier]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser } from "playwright-core";
import { studio, type Setup } from "./plateau.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const VIEW = { width: 960, height: 540 };
const FPS = 10;
const MAX = 5_000_000;
const KNOWN = ["objet", "humain", "vitrine", "issue", "leurre", "tourne", "tir", "scanner", "fumee", "glisse", "fuis", "fige"];

interface Film extends Setup {
  seconds: number;
  /** Dans la page : pose la scène, puis donne les gestes du joueur et des autres à chaque instant. */
  act: (w: any, B: any, T: any) => void;
}
/** Outils de scène, envoyés dans la page. */
const TOOLS = `({
  t: () => (w.tick - w.__t0) / 60,
  dir: (a, b) => Math.atan2(b.y - a.y, b.x - a.x),
  put(a, x, y, face, k = -1) { Object.assign(a.body, { x, y, vx: 0, vy: 0, vz: 0, face, pdir: face, k, st: 0, t: 0, cd: 0, cdSlide: 0, cdMain: 0 }); a.safe = 0; },
  prop(i, id, x, y, dir, z = 0) { w.things[i] = { k: B.propIndex(id), x, y, z, dir, fake: 0 }; },
  clear(x, y, r) { for (const t of w.things) if (t.k >= 0 && Math.hypot(t.x - x, t.y - y) < r) t.k = -1; },
  act: (b, dir, yaw = dir, pitch = -0.06) => ({ b, dir: Math.round((dir / 6.283185) * 256) & 255, yaw: B.toTurn(yaw), pitch: B.toTurn(pitch) }),
})`;

const FILMS: Record<string, Film> = {
  cachette: {
    map: "rue", round: 0, seconds: 9.2, learned: KNOWN, calm: true, act: (w, B, T) => {
      const K = B.Key;
      const h = (window as any).__heist;
      const me = w.actors[0];
      const [g, other] = w.actors.filter((a: any) => a.team === B.Team.Guard);
      w.actors.forEach((a: any, i: number) => i && T.put(a, 3 + i, 31.5, 0));
      T.put(other, 4, 25.5, 0);
      T.clear(18, 8, 9);
      T.prop(100, "frigo", 20.1, 11.2, -1.57);
      T.prop(101, "borne", 17.4, 11.6, 0);
      T.prop(102, "chevalet", 22.4, 11.3, -1.4);
      T.put(me, 12.6, 8.7, 0.1);
      T.put(g, 32.5, 7.2, 3.14);
      const way = [[27.2, 7], [20.9, 8.7]];
      let leg = 0;
      g.bot = { heard() {}, listen() {}, think: () => {
        const t = T.t();
        if (leg < way.length) {
          const to = { x: way[leg]![0]!, y: way[leg]![1]! };
          if (Math.hypot(to.x - g.body.x, to.y - g.body.y) < 0.4) leg++;
          return T.act(leg ? K.Move | K.Walk : K.Move, T.dir(g.body, to));
        }
        // Il s'arrête, éclaire le frigo, hésite, et repart par où il est venu.
        if (t < 6.3) return T.act(0, 0, T.dir(g.body, me.body) + Math.sin(t * 3) * 0.12, -0.2);
        return T.act(K.Move | K.Walk, T.dir(g.body, { x: 27.2, y: 7 }));
      } };
      h.hold(true);
      h.auto(() => {
        const t = T.t();
        const b = me.body;
        const turnTo = (yaw: number, k = 0.05) => void (h.look.yaw += Math.atan2(Math.sin(yaw - h.look.yaw), Math.cos(yaw - h.look.yaw)) * k);
        if (b.k < 0) {
          turnTo(0.02);
          const to = { x: 18.7, y: 9.6 };
          if (Math.hypot(to.x - b.x, to.y - b.y) > 0.35) return T.act(K.Move, T.dir(b, to));
          const f = { x: 20.1, y: 11.2 };
          return T.act(w.tick % 8 < 4 ? K.Use : 0, 0, T.dir(b, f), -0.25);
        }
        // Caché : on suit le vigile des yeux, sans bouger d'un centimètre.
        turnTo(Math.max(-0.5, Math.min(0.1, T.dir(b, g.body) * 0.6)), 0.03);
        if (t > 7.6) return T.act(K.Move, -0.25);
        return T.act(0, 0);
      });
    },
  },
  poursuite: {
    map: "rue", round: 1, seconds: 7.6, learned: KNOWN, calm: true, act: (w, B, T) => {
      const K = B.Key;
      const h = (window as any).__heist;
      const me = w.actors[0];
      const [th] = w.actors.filter((a: any) => a.team === B.Team.Thief);
      w.actors.forEach((a: any, i: number) => i && T.put(a, 3 + i, 31.5, 0));
      T.clear(24.2, 16, 12);
      T.prop(100, "poubelle", 23.5, 14.9, 0);
      T.prop(101, "borne", 25, 14.6, 0);
      T.prop(102, "carton", 23.4, 13.7, 0.2);
      T.prop(103, "caisse", 27.6, 26.9, 0);
      T.put(me, 19.4, 11.7, 0.35);
      T.put(th, 24.5, 13.5, -1.5, B.propIndex("poubelle"));
      let out = -1;
      th.bot = { heard() {}, listen() {}, think: () => {
        const b = th.body;
        if (b.k >= 0) return T.act(0, 0);
        if (out < 0) out = T.t();
        const way = b.y < 24.6 && b.x < 25.6 ? { x: 24.2, y: 25.4 } : { x: 40, y: 25.7 };
        const slide = b.y > 14.3 && b.y < 16.2 ? K.Duck : 0;
        // Il se retourne une fois de trop.
        const slow = T.t() > 5.1 ? K.Walk : 0;
        return T.act(K.Move | slide | slow, T.dir(b, way));
      } };
      h.hold(false);
      h.auto(() => {
        const t = T.t();
        const b = me.body;
        const o = th.body;
        const yaw = T.dir(b, o);
        const d = Math.hypot(o.x - b.x, o.y - b.y);
        const pitch = Math.atan2(o.z + 0.45 - b.z - 1.55, d);
        if (o.k >= 0) return T.act(t < 0.7 ? K.Move | K.Walk : t > 1.1 && w.tick % 10 < 5 ? K.Main : 0, 0.1, yaw, pitch);
        if (o.st === B.St.Caught) return T.act(0, yaw);
        const under = b.y > 14.2 && b.y < 16.6;
        const dir = b.y < 13 && b.x < 23.8 ? T.dir(b, { x: 24.1, y: 12.6 }) : b.y < 16.8 ? T.dir(b, { x: 24.2, y: 17.4 }) : b.y < 24.4 && o.x > 25.4 ? T.dir(b, { x: 24.6, y: 25.2 }) : yaw;
        return T.act(K.Move | (under ? K.Duck : 0) | (d < 2.1 && w.tick % 10 < 5 ? K.Use : 0), dir);
      });
    },
  },
  rame: {
    map: "metro", round: 0, seconds: 7.8, learned: KNOWN, calm: true, act: (w, B, T) => {
      const K = B.Key;
      const h = (window as any).__heist;
      const me = w.actors[0];
      const [g] = w.actors.filter((a: any) => a.team === B.Team.Guard);
      w.actors.forEach((a: any, i: number) => i && T.put(a, 6 + i, 30.6, 0));
      T.clear(39.8, 14, 7);
      T.prop(100, "valise", 42.6, 11.8, 0.4, 1.1);
      T.prop(101, "banc", 36.4, 19.6, -1.57, 1.1);
      T.put(me, 39.6, 9.6, 1.57);
      T.put(g, 43.2, 3.2, 1.57);
      me.bag = 0;
      w.eventOn = 1;
      w.eventEnd = w.tick + 42;
      let cut = false;
      g.bot = { heard() {}, listen() {}, think: () => {
        const t = T.t();
        const b = g.body;
        if (t < 2.2) return T.act(0, 1.57);
        if (b.y < 7) return T.act(K.Move, T.dir(b, { x: 43.1, y: 7.4 }));
        const to = { x: 39.9, y: 13.2 };
        return Math.hypot(to.x - b.x, to.y - b.y) < 0.35 ? T.act(0, 1.57, T.dir(b, me.body)) : T.act(K.Move, T.dir(b, to));
      } };
      h.hold(true);
      h.auto(() => {
        const t = T.t();
        const b = me.body;
        if (w.eventOn === 3 && !cut) (cut = true), (w.eventEnd = w.tick + 130);
        const turnTo = (yaw: number, k = 0.05) => void (h.look.yaw += Math.atan2(Math.sin(yaw - h.look.yaw), Math.cos(yaw - h.look.yaw)) * k);
        if (b.y > 18.9) {
          turnTo(-1.57, 0.07);
          return T.act(0, -1.57);
        }
        turnTo(1.62);
        if (w.eventOn < 3) return T.act(b.y < 11.2 && t > 0.3 ? K.Move | K.Walk : 0, 1.57);
        return T.act(K.Move, T.dir(b, { x: 39.82, y: b.y < 13 ? 13.4 : 20 }));
      });
    },
  },
};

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
if (trial) mkdirSync(trial, { recursive: true });
const st = await studio();
try {
  await Promise.all((wanted.length ? wanted : Object.keys(FILMS)).map(async (name) => {
    const { seconds, act, ...setup } = FILMS[name]!;
    const s = await st.open({ quality: "haute", names: ["Ana"], ...VIEW, ...setup, play: true });
    await s.page.evaluate(([tools, src]) => {
      const w = (window as any).__world;
      const B = (window as any).__B;
      w.__t0 = w.tick;
      const T = new Function("w", "B", `return ${tools}`)(w, B);
      new Function("w", "B", "T", `return (${src})(w, B, T)`)(w, B, T);
    }, [TOOLS, act.toString()] as const);
    await s.run(400, 20);
    const frames: Buffer[] = [];
    for (let i = 0; i < seconds * FPS; i++) {
      await s.run(1000 / FPS, 20);
      if (trial && i % 6) continue;
      const jpg = await s.page.screenshot({ type: "jpeg", quality: 93 });
      if (trial) writeFileSync(`${trial}/${name}-${String(i).padStart(3, "0")}.jpg`, jpg);
      frames.push(jpg);
    }
    if (!trial) await gif(st.browser, frames, `docs/showcase/theheist-${name}.gif`, 720);
    console.log(name, "tourné");
  }));
} finally {
  await st.close();
}
