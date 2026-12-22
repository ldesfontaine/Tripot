#!/usr/bin/env tsx
/*
 * GIF de TheHeist : le vrai écran du jeu branché sur le vrai moteur, dans la page, à horloge virtuelle. Chaque
 * scène est mise en place, puis jouée par des gestes de joueur ; vigiles et voleurs suivent les vraies règles.
 * Usage : tsx scripts/theheist/gif.ts [dos|torche|valise] [--essai=dossier]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { gif } from "../lib/gif.ts";
import { studio, type Setup } from "./plateau.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const VIEW = { width: 960, height: 540 };
const FPS = 10;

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
  act: (b, dir, yaw = dir, pitch = -0.06) => ({ b, dir: Math.round((dir / 6.283185) * 256) & 255, yaw: B.toTurn(yaw), pitch: B.toTurn(pitch) }),
})`;

const FILMS: Record<string, Film> = {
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
  /** Vigile : la torche balaie la ruelle, trouve le porteur, trois tirs. */
  torche: {
    map: "rue", round: 1, seconds: 7.6, calm: true, act: (w, B, T) => {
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
