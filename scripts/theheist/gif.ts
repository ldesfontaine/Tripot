#!/usr/bin/env tsx
/*
 * GIF de TheHeist : le vrai écran du jeu branché sur le vrai moteur, dans la page, à horloge virtuelle. Chaque
 * scène est mise en place, puis jouée par des gestes de joueur ; vigiles et voleurs suivent les vraies règles.
 * Usage : tsx scripts/theheist/gif.ts [aeration|dos|torche|valise|franchir] [--essai=dossier] [--part=1/3 --images=dossier] [--assemble --images=dossier]
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser } from "playwright-core";
import { launchBrowser } from "../lib/harness.mjs";
import { studio, type Setup } from "./plateau.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const VIEW = { width: 960, height: 540 };
const FPS = 8;
const MAX = 5_000_000;

interface Film extends Setup {
  seconds: number;
  /** Dans la page : pose la scène, puis donne les gestes du joueur et des autres à chaque instant. */
  act: (w: any, B: any, T: any) => void;
}
/** Outils de scène, envoyés dans la page. */
const TOOLS = `({
  t: () => (w.tick - w.__t0) / 60,
  dir: (a, b) => Math.atan2(b.y - a.y, b.x - a.x),
  put(a, x, y, face, k = -1) { Object.assign(a.body, { x, y, vx: 0, vy: 0, vz: 0, face, pdir: face, k, st: 0, t: 0, cdAlt: 0, cdSlide: 0, cdMain: 0 }); a.safe = 0; },
  cls(a, id) { Object.assign(a.body, B.newBody(id), { x: a.body.x, y: a.body.y, z: a.body.z, prev: a.body.prev, lamp: 1 }); a.hp = B.CLASSES[id].hp; },
  prop(i, id, x, y, dir, z = 0) { w.things[i] = { k: B.propIndex(id), x, y, z, dir }; },
  clear(x, y, r) { for (const t of w.things) if (t.k >= 0 && Math.hypot(t.x - x, t.y - y) < r) t.k = -1; },
  /** Suit les chemins du lieu jusqu'à un point ; accroupi là où il le faut. Rend un geste, ou null une fois arrivé. */
  go(a, to, keys = 0) {
    const b = a.body; const nav = w.nav;
    if (Math.hypot(to.x - b.x, to.y - b.y) < 0.35) return null;
    const p = nav.path(nav.at(b.x, b.y, b.z), nav.at(to.x, to.y, to.z ?? b.z)) ?? [];
    const l = p.map((i) => nav.nodes[i]);
    const far = (q) => Math.hypot(q.x - b.x, q.y - b.y);
    const k = l.reduce((m, q, i) => (far(q) < far(l[m]) ? i : m), 0);
    const n = l.slice(k).find((q) => far(q) > 0.4) ?? to;
    const here = nav.nodes[nav.at(b.x, b.y, b.z)];
    return this.act(B.Key.Move | keys | (n.low || here?.low ? B.Key.Duck : 0), Math.atan2(n.y - b.y, n.x - b.x));
  },
  act: (b, dir, yaw = dir, pitch = -0.06) => ({ b, dir: Math.round((dir / 6.283185) * 256) & 255, yaw: B.toTurn(yaw), pitch: B.toTurn(pitch) }),
})`;

const FILMS: Record<string, Film> = {
  /** Voleur : par l'aération, sous la scène, et la cible par derrière pendant que le vigile garde l'autre face. */
  aeration: {
    map: "casino", round: 0, seconds: 13.5, calm: true, act: (w, B, T) => {
      const K = B.Key;
      const h = (window as any).__heist;
      const me = w.actors[0];
      const g = w.actors.find((a: any) => a.team === B.Team.Guard);
      T.clear(18, 16, 10);
      T.cls(me, B.Cls.Ombre);
      T.cls(g, B.Cls.Tireur);
      T.put(me, 10.9, 17.75, 0);
      T.put(g, 25.2, 12.5, 3.14);
      w.prize.work = 0.35;
      const gate = w.def.gates.findIndex((q: any) => q.kind === "grille" && q.x === 12 && q.along === "y");
      g.bot = { listen() {}, think: () => {
        const t = T.t();
        // Il va et vient devant la cible, de l'autre côté de la cloison.
        const east = Math.floor(t / 3.4) % 2 === 1;
        const x = east ? 25.4 : 20.9;
        const there = Math.abs(g.body.x - x) < 0.3;
        return T.act(there ? 0 : K.Move | K.Walk, east ? 0 : Math.PI, there ? (east ? 0.5 : 2.7) + Math.sin(t * 2) * 0.5 : east ? 0 : Math.PI, -0.12);
      } };
      const way = [{ x: 13.1, y: 17.75 }, { x: 13.1, y: 20.4 }, { x: 18, y: 19.6 }, { x: 20.2, y: 18 }, { x: 22.2, y: 17 }, { x: 22.6, y: 15.3 }, { x: 23, y: 14.5 }];
      let leg = 0;
      let out: any = null;
      h.hold(true);
      h.look.yaw = 0;
      h.auto(() => {
        const b = me.body;
        const look = (yaw: number, k = 0.06) => void (h.look.yaw += Math.atan2(Math.sin(yaw - h.look.yaw), Math.cos(yaw - h.look.yaw)) * k);
        if (w.gates[gate] === 0) return T.act(T.t() > 0.4 ? K.Use : 0, 0);
        if (me.bag) {
          // Repartir par où l'on est venu, sans se retourner.
          out ??= [{ x: 22.2, y: 17 }, { x: 20.2, y: 18 }, { x: 17, y: 19.8 }];
          const i = T.go(me, out[0]);
          if (!i && out.length > 1) out.shift();
          if (i) look(b.face, 0.05);
          return i ?? T.act(0, b.face);
        }
        if (leg < way.length) {
          // Accroupi avant la scène : en courant, on monterait dessus.
          const i = T.go(me, way[leg], leg === 3 ? K.Duck : 0);
          if (!i) leg++;
          else return look(b.face, 0.05), i;
        }
        look(-1.45, 0.06);
        return T.act(K.Use, -1.57);
      });
    },
  },
  /** Voleur : arriver dans le dos du vigile, l'assommer, prendre la cible. */
  dos: {
    map: "casino", round: 0, seconds: 8.2, calm: true, act: (w, B, T) => {
      const K = B.Key;
      const h = (window as any).__heist;
      const me = w.actors[0];
      const g = w.actors.find((a: any) => a.team === B.Team.Guard);
      T.clear(24, 12, 9);
      T.cls(me, B.Cls.Ombre);
      T.cls(g, B.Cls.Tireur);
      T.put(g, 29.5, 13.1, 3.14);
      T.put(me, 33, 9.9, 2.4);
      w.prize.work = 0.45;
      g.bot = { listen() {}, think: () => T.act(T.t() < 0.4 ? 0 : K.Move | K.Walk, 3.14, 3.14 + Math.sin(T.t() * 1.7) * 0.35, -0.14) };
      h.hold(true);
      h.auto(() => {
        const b = me.body;
        const o = g.body;
        const look = (yaw: number, k = 0.07) => void (h.look.yaw += Math.atan2(Math.sin(yaw - h.look.yaw), Math.cos(yaw - h.look.yaw)) * k);
        if (o.st !== B.St.Down) {
          const yaw = T.dir(b, o);
          const d = Math.hypot(o.x - b.x, o.y - b.y);
          look(yaw);
          return T.act(d < 1.5 ? (w.tick % 10 < 5 ? K.Main : 0) : K.Move, yaw);
        }
        const l = w.def.target;
        const f = { x: l.x, y: l.y - 0.85 };
        if (me.bag) {
          const e = w.def.exits[w.exit];
          const to = { x: e.x < 23 ? 8 : 38, y: 13.7 };
          look(T.dir(b, to), 0.05);
          return T.act(K.Move, T.dir(b, to));
        }
        look(1.35, 0.05);
        if (Math.hypot(f.x - b.x, f.y - b.y) > 0.4) return T.act(K.Move, T.dir(b, f));
        return T.act(K.Use, 1.57);
      });
    },
  },
  /** Pour la revue des personnages : un vigile enjambe un bac devant moi, puis je me hisse sur un caisson. */
  franchir: {
    map: "metro", round: 0, seconds: 6.5, calm: true, act: (w, B, T) => {
      const K = B.Key;
      const h = (window as any).__heist;
      const me = w.actors[0];
      const g = w.actors.find((a: any) => a.team === B.Team.Guard);
      T.clear(7.3, 5, 6);
      T.clear(32.8, 31.7, 5);
      T.cls(g, B.Cls.Costaud);
      T.cls(me, B.Cls.Technicien);
      T.put(g, 3.9, 4, 0);
      T.put(me, 7.6, 7.4, -1.57);
      h.look.yaw = -1.57;
      g.bot = { listen() {}, think: () => T.act(T.t() < 0.5 || g.body.x > 11.5 ? 0 : K.Move, 0) };
      h.hold(true);
      let there = false;
      h.auto(() => {
        if (T.t() < 3.2) return T.act(0, -1.57);
        if (!there) (there = true), T.put(me, 30.1, 31.7, 0), (h.look.yaw = 0.35);
        const x = me.body.x;
        return T.act(x > 33 ? 0 : K.Move | (x > 31.2 && w.tick % 20 < 6 ? K.Jump : 0), 0, 0.35);
      });
    },
  },
  /** Vigile : la torche balaie la ruelle, trouve le porteur, trois tirs. */
  torche: {
    map: "rue", round: 1, seconds: 5.4, calm: true, act: (w, B, T) => {
      const K = B.Key;
      const h = (window as any).__heist;
      const me = w.actors[0];
      const th = w.actors.find((a: any) => a.team === B.Team.Thief);
      T.clear(14, 25.5, 14);
      T.cls(me, B.Cls.Tireur);
      T.cls(th, B.Cls.Ombre);
      T.put(me, 5.2, 25.7, 0.5);
      T.put(th, 15.6, 26.2, 0);
      w.zoneOn[4] = 0;
      w.def.lamps.forEach((l: any, i: number) => l.zone === 4 && l.mains && (w.light.lamps[i] = 0));
      h.look.yaw = 0.75;
      th.bot = { listen() {}, think: () => {
        const run = T.t() > 1.5;
        return T.act(run ? K.Move : 0, run ? Math.sin(T.t() * 5) * 0.35 : 0, run ? 0 : Math.PI);
      } };
      h.hold(true);
      h.auto(() => {
        const t = T.t();
        const b = me.body;
        const o = th.body;
        const yaw = T.dir(b, o);
        const to = t < 1.4 ? 0.75 - t * 0.35 : yaw;
        h.look.yaw += Math.atan2(Math.sin(to - h.look.yaw), Math.cos(to - h.look.yaw)) * (t < 1.4 ? 0.2 : 0.16);
        if (o.st === B.St.Down) return T.act(K.Move | (t > 6.4 ? K.Walk : 0), yaw, yaw, -0.12);
        const d = Math.hypot(o.x - b.x, o.y - b.y);
        return T.act((t > 1.7 ? K.Move : 0) | (t > 2.3 && w.tick % 12 < 6 ? K.Main : 0), 0, t < 1.4 ? h.look.yaw : yaw, Math.atan2(o.z + 1 - b.z - 1.5, d));
      });
    },
  },
  /** Voleur : le faisceau approche, une valise de plus parmi les valises, il passe. */
  valise: {
    map: "metro", round: 0, seconds: 8.8, calm: true, act: (w, B, T) => {
      const K = B.Key;
      const h = (window as any).__heist;
      const me = w.actors[0];
      const g = w.actors.find((a: any) => a.team === B.Team.Guard);
      T.clear(38, 11, 11);
      T.cls(me, B.Cls.Ombre);
      T.cls(g, B.Cls.Tireur);
      T.prop(100, "valise", 34.9, 11.3, 0.3, 1.1);
      T.prop(101, "valise", 35.7, 11.1, -0.2, 1.1);
      T.prop(102, "banc", 38.6, 10.6, 1.57, 1.1);
      T.put(me, 33.2, 12.3, 0);
      T.put(g, 47, 12.6, 3.14);
      me.body.z = g.body.z = 1.1;
      g.bot = { listen() {}, think: () => {
        const t = T.t();
        const b = g.body;
        // Il s'arrête devant les valises, les éclaire, et repart.
        if (b.x < 38 && t < 6) return T.act(0, 0, T.dir(b, { x: 35.4, y: 11.5 }) + Math.sin(t * 2.4) * 0.16, -0.3);
        return T.act(b.st === B.St.Free ? K.Move : 0, b.x > 38 ? 3.14 : T.dir(b, { x: 30, y: 13.2 }), 3.14 + Math.sin(t * 2) * 0.12, -0.14);
      } };
      h.hold(true);
      h.auto(() => {
        const t = T.t();
        const b = me.body;
        const o = g.body;
        const look = (yaw: number, k = 0.05) => void (h.look.yaw += Math.atan2(Math.sin(yaw - h.look.yaw), Math.cos(yaw - h.look.yaw)) * k);
        const spot = { x: 34.2, y: 11.7 };
        if (t < 2.2) {
          look(0);
          if (Math.hypot(spot.x - b.x, spot.y - b.y) > 0.25) return T.act(K.Move | K.Walk, T.dir(b, spot), 0);
          return T.act(b.k < 0 && t > 1 && w.tick % 12 < 6 ? K.Alt : 0, 0, T.dir(b, w.things[100]), -0.5);
        }
        const yaw = T.dir(b, o);
        const past = o.x < b.x - 0.4;
        look(yaw, 0.04);
        if (!past || o.st === B.St.Down) return T.act(0, 0, yaw);
        return T.act(K.Move | (Math.hypot(o.x - b.x, o.y - b.y) < 1.7 && w.tick % 10 < 5 ? K.Main : 0), yaw);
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


const opt = (k: string): string | undefined => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const trial = opt("essai");
/** `--part=2/3 --images=dossier` : ne dessine qu'un morceau, et saute les images déjà là. La scène se rejoue à l'identique, les morceaux se raccordent. */
const [part, parts] = (opt("part") ?? "1/1").split("/").map(Number) as [number, number];
const store = opt("images");
/** `--sortie=dossier` : range le GIF ailleurs que dans docs/showcase. */
const dest = opt("sortie") ?? "docs/showcase";
const wanted = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const names = wanted.length ? wanted : Object.keys(FILMS).filter((n) => n !== "franchir");
const file = (name: string, i: number): string => `${trial ?? store}/${name}-${String(i).padStart(3, "0")}.jpg`;
if (trial ?? store) mkdirSync((trial ?? store)!, { recursive: true });
if (process.argv.includes("--assemble")) {
  // Les images sont là : il ne reste qu'à en faire un GIF.
  const browser = await launchBrowser();
  for (const name of names) {
    const list = readdirSync(store!).filter((f) => f.startsWith(`${name}-`)).sort();
    const want = Math.round(FILMS[name]!.seconds * FPS);
    if (list.length < want) throw new Error(`${name} : ${list.length} images sur ${want}`);
    await gif(browser, list.map((f) => readFileSync(`${store}/${f}`)), `${dest}/theheist-${name}.gif`, 720);
  }
  await browser.close();
  process.exit(0);
}
const st = await studio();
try {
  await Promise.all(names.map(async (name) => {
    const { seconds, act, ...setup } = FILMS[name]!;
    const s = await st.open({ quality: "moyenne", names: ["Ana"], ...VIEW, ...setup, play: true });
    await s.page.evaluate(([tools, src]) => {
      const w = (window as any).__world;
      const B = (window as any).__B;
      w.__t0 = w.tick;
      const T = new Function("w", "B", `return ${tools}`)(w, B);
      new Function("w", "B", "T", `return (${src})(w, B, T)`)(w, B, T);
    }, [TOOLS, act.toString()] as const);
    await s.run(400, 20);
    const all = Math.round(seconds * FPS);
    let from = Math.floor(((part - 1) * all) / parts);
    const to = Math.floor((part * all) / parts);
    // Une prise interrompue reprend à la première image qui manque.
    while (store && from < to && existsSync(file(name, from))) from++;
    if (from === to) return;
    const frames: Buffer[] = [];
    // Pendant le rejeu, l'écran ne prépare rien : seuls comptent les gestes. Il reprend une seconde avant la première prise.
    const asleep = (on: boolean): Promise<void> => s.page.evaluate((v) => {
      const st = (window as any).__heist.stage();
      st.__frame ??= st.frame.bind(st);
      st.frame = v ? () => {} : st.__frame;
    }, on);
    if (from > 9) await asleep(true);
    for (let i = 0; i < to; i++) {
      if (from > 9 && i === from - 8) await asleep(false);
      // Hors du morceau, on ne fait qu'avancer : à plus grands pas, sans rien dessiner.
      await s.run(1000 / FPS, i < from - 2 ? 62.5 : 25);
      if (i < from || (trial && i % 6)) continue;
      const jpg = await s.page.screenshot({ type: "jpeg", quality: 93, timeout: 150_000 });
      if (trial ?? store) writeFileSync(file(name, i), jpg);
      else frames.push(jpg);
    }
    if (frames.length) await gif(st.browser, frames, `${dest}/theheist-${name}.gif`, 720);
    console.log(name, "tourné", parts > 1 ? `${part}/${parts}` : "");
  }));
} finally {
  await st.close();
}
