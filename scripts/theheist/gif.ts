#!/usr/bin/env tsx
/*
 * GIF de TheHeist : le vrai écran du jeu branché sur le vrai moteur, dans la page, à horloge virtuelle. Chaque
 * scène est mise en place, puis jouée par des gestes de joueur ; vigiles et voleurs suivent les vraies règles.
 * Usage : tsx scripts/theheist/gif.ts [aeration|dos|torche|valise|franchir|mur|surgir|enseigne|rame|galerie|lustre|marcher|bondir|baisser|yeux] [--max=2 : Mo au plus] [--w=640 --qualite=basse] [--essai=dossier] [--part=1/3 --images=dossier] [--assemble --images=dossier]
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser } from "playwright-core";
import { launchBrowser } from "../lib/harness.mjs";
import { studio, type Setup } from "./plateau.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const VIEW = { width: 960, height: 540 };
const FPS = 8;
const MAX = Number(process.argv.find((a) => a.startsWith("--max="))?.slice(6) ?? 5) * 1e6;

interface Film extends Setup {
  seconds: number;
  /** Ralenti : 3, trois fois plus d'images, montrées à la même cadence. */
  slow?: number;
  fps?: number;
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
  /** Un voleur part, fait demi-tour, s'arrête, puis file accroupi. Vu de côté, la caméra suit. */
  course: {
    map: "metro", round: 0, seconds: 4.4, fps: 12, calm: true, bright: 1.6, act: (w, B, T) => {
      const K = B.Key;
      const h = (window as any).__heist;
      const me = w.actors[0];
      T.clear(35, 12, 40);
      T.cls(me, B.Cls.Ombre);
      T.put(me, 30, 12.6, 0);
      (document.querySelector(".heist-hud") as HTMLElement).style.display = "none";
      // Rien de ce qui passe devant le personnage n'est dessiné.
      h.stage().camera.near = 2.6;
      h.hold(true);
      h.auto(() => {
        const t = T.t();
        const b = me.body;
        const { x } = b;
        h.stage().shot = { from: [x, b.y - 3.4, 1.55], to: [x, b.y, 1], fov: 62 };
        h.look.pitch = -0.1;
        h.look.yaw = 0;
        const dir = t < 0.4 ? null : t < 1.6 ? 0 : t < 2.6 ? 3.14 : t < 3.2 ? null : t < 4.2 ? 0 : null;
        return T.act((dir === null ? 0 : K.Move) | (t > 3.2 ? K.Duck : 0), dir ?? 0, 0, -0.1);
      });
    },
  },
  /** Un vigile vise devant lui et court de côté, en biais, puis recule. Vu de côté, la caméra suit. */
  cote: {
    map: "metro", round: 1, seconds: 4.2, fps: 12, calm: true, bright: 1.6, act: (w, B, T) => {
      const K = B.Key;
      const h = (window as any).__heist;
      const me = w.actors[0];
      T.clear(35, 12, 40);
      T.cls(me, B.Cls.Tireur);
      T.put(me, 30, 12.6, 0);
      (document.querySelector(".heist-hud") as HTMLElement).style.display = "none";
      // Rien de ce qui passe devant le personnage n'est dessiné.
      h.stage().camera.near = 2.6;
      h.hold(true);
      h.auto(() => {
        const t = T.t();
        const b = me.body;
        const { x } = b;
        h.stage().shot = { from: [x, b.y - 3.4, 1.55], to: [x, b.y, 1], fov: 62 };
        h.look.pitch = -0.1;
        // Il vise d'abord le mur, comme vu de sa caméra, puis le long du quai.
        const yaw = t < 2 ? 1.57 : 0;
        h.look.yaw = yaw;
        const dir = t < 0.4 ? null : t < 1.2 ? 0 : t < 2 ? 3.14 : t < 2.4 ? null : t < 3.4 ? 3.14 : t < 4 ? 0 : null;
        return T.act(dir === null ? 0 : K.Move, dir ?? 0, yaw, -0.1);
      });
    },
  },
  /** Saut sur place, puis en pleine course. Vu de côté, la caméra suit. */
  saut: {
    map: "metro", round: 0, seconds: 3.6, fps: 12, calm: true, bright: 1.6, act: (w, B, T) => {
      const K = B.Key;
      const h = (window as any).__heist;
      const me = w.actors[0];
      T.clear(35, 12, 40);
      T.cls(me, B.Cls.Technicien);
      T.put(me, 30, 12.6, 0);
      (document.querySelector(".heist-hud") as HTMLElement).style.display = "none";
      // Rien de ce qui passe devant le personnage n'est dessiné.
      h.stage().camera.near = 2.6;
      h.hold(true);
      h.auto(() => {
        const t = T.t();
        const b = me.body;
        const { x } = b;
        h.stage().shot = { from: [x, b.y - 3.4, 1.6], to: [x, b.y, 1.4], fov: 76 };
        h.look.pitch = -0.1;
        h.look.yaw = 0;
        const hop = (t > 0.3 && t < 0.4) || (t > 2.2 && t < 2.3);
        return T.act((t > 1.5 && t < 3.4 ? K.Move : 0) | (hop ? K.Jump : 0), 0, 0, -0.1);
      });
    },
  },
  /** Comme le voit le joueur : partir, aller de côté, revenir, reculer, tourner. */
  marcher: {
    map: "metro", round: 0, seconds: 4.6, fps: 15, calm: true, bright: 1.6, act: (w, B, T) => {
      const K = B.Key;
      const h = (window as any).__heist;
      const me = w.actors[0];
      T.clear(35, 12, 40);
      T.cls(me, B.Cls.Ombre);
      T.put(me, 24, 12.6, 0);
      (document.querySelector(".heist-hud") as HTMLElement).style.display = "none";
      h.hold(true);
      h.auto(() => {
        const t = T.t();
        const [yaw, pitch] = [t < 3.4 ? 0 : (t - 3.4) * 1.6, -0.1];
        h.look.yaw = yaw;
        h.look.pitch = pitch;
        const way: number | null = t < 0.4 ? null : t < 1.3 ? 0 : t < 1.9 ? 1.57 : t < 2.5 ? -1.57 : t < 3.1 ? 3.14 : t < 3.4 ? null : t < 4.4 ? 0 : null;
        const keys = 0;
        h.stage().keys = keys;
        return T.act((way === null ? 0 : K.Move) | keys, yaw + (way ?? 0), yaw, pitch);
      });
    },
  },
  /** Comme le voit le joueur : sauter sur place, puis en courant. */
  bondir: {
    map: "metro", round: 0, seconds: 3.4, fps: 15, calm: true, bright: 1.6, act: (w, B, T) => {
      const K = B.Key;
      const h = (window as any).__heist;
      const me = w.actors[0];
      T.clear(35, 12, 40);
      T.cls(me, B.Cls.Technicien);
      T.put(me, 24, 12.6, 0);
      (document.querySelector(".heist-hud") as HTMLElement).style.display = "none";
      h.hold(true);
      h.auto(() => {
        const t = T.t();
        const [yaw, pitch] = [0, -0.1];
        h.look.yaw = yaw;
        h.look.pitch = pitch;
        const way: number | null = t > 1.4 && t < 3.2 ? 0 : null;
        const keys = (t > 0.3 && t < 0.4) || (t > 2 && t < 2.1) ? K.Jump : 0;
        h.stage().keys = keys;
        return T.act((way === null ? 0 : K.Move) | keys, yaw + (way ?? 0), yaw, pitch);
      });
    },
  },
  /** Comme le voit le joueur : s'accroupir, avancer accroupi, se relever en courant. */
  baisser: {
    map: "metro", round: 0, seconds: 3.6, fps: 15, calm: true, bright: 1.6, act: (w, B, T) => {
      const K = B.Key;
      const h = (window as any).__heist;
      const me = w.actors[0];
      T.clear(35, 12, 40);
      T.cls(me, B.Cls.Ombre);
      T.put(me, 24, 12.6, 0);
      (document.querySelector(".heist-hud") as HTMLElement).style.display = "none";
      h.hold(true);
      h.auto(() => {
        const t = T.t();
        const [yaw, pitch] = [0, -0.1];
        h.look.yaw = yaw;
        h.look.pitch = pitch;
        const way: number | null = t > 0.9 && t < 3.3 ? 0 : null;
        const keys = t > 0.3 && t < 2.1 ? K.Duck : 0;
        h.stage().keys = keys;
        return T.act((way === null ? 0 : K.Move) | keys, yaw + (way ?? 0), yaw, pitch);
      });
    },
  },
  /** Première personne : regarder autour, courir, baisser les yeux, sauter, s'accroupir. */
  yeux: {
    map: "metro", round: 1, seconds: 5.4, fps: 15, calm: true, bright: 1.6, act: (w, B, T) => {
      const K = B.Key;
      const h = (window as any).__heist;
      const me = w.actors[0];
      T.clear(35, 12, 40);
      T.cls(me, B.Cls.Tireur);
      T.put(me, 24, 12.6, 0);
      (document.querySelector(".heist-hud") as HTMLElement).style.display = "none";
      h.hold(true);
      h.auto(() => {
        const t = T.t();
        const [yaw, pitch] = [t < 0.4 ? 0 : t < 1.2 ? Math.sin((t - 0.4) * 3.93) * 0.5 : 0, t > 2.4 && t < 3.4 ? -0.1 - Math.sin((t - 2.4) * 3.14) * 0.95 : -0.1];
        h.look.yaw = yaw;
        h.look.pitch = pitch;
        const way: number | null = t > 1.3 && t < 4.3 ? 0 : null;
        const keys = (t > 3.6 && t < 3.7 ? K.Jump : 0) | (t > 4.4 && t < 5.1 ? K.Duck : 0) | K.Eyes;
        h.stage().keys = keys;
        return T.act((way === null ? 0 : K.Move) | keys, yaw + (way ?? 0), yaw, pitch);
      });
    },
  },
  /** Pour comparer deux caméras : un voleur longe les murs et les paravents du salon, le regard suit. Le même chemin que `camera.ts trajet`. */
  mur: {
    map: "casino", round: 0, seconds: 6, fps: 12, calm: true, act: (w, B, T) => {
      const h = (window as any).__heist;
      const me = w.actors[0];
      T.clear(22, 18, 40);
      T.cls(me, B.Cls.Ombre);
      const way = [[18.2, 23.2], [19.8, 19.6], [20, 12.2], [26, 12.2], [26.2, 17.2], [28.6, 18.2], [30.8, 21]];
      T.put(me, 15.4, 24.9, -0.5);
      h.look.yaw = -0.5;
      h.look.pitch = -0.12;
      h.hold(true);
      let leg = 0;
      h.auto(() => {
        const b = me.body;
        const [x, y] = way[Math.min(leg, way.length - 1)]!;
        if (Math.hypot(x! - b.x, y! - b.y) < 0.4) leg++;
        const to = Math.atan2(y! - b.y, x! - b.x);
        const off = Math.atan2(Math.sin(to - h.look.yaw), Math.cos(to - h.look.yaw));
        h.look.yaw += Math.max(-0.075, Math.min(0.075, off * 0.14));
        return T.act(leg < way.length ? B.Key.Move : 0, to, h.look.yaw, -0.12);
      });
    },
  },
  /** Pour comparer deux apparitions, au ralenti : un voleur sort de derrière un paravent, en pleine lumière, devant un vigile qui regarde là. */
  surgir: {
    map: "casino", round: 1, seconds: 0.9, slow: 5, fps: 10, calm: true, act: (w, B, T) => {
      const h = (window as any).__heist;
      const me = w.actors[0];
      const th = w.actors.find((a: any) => a.team === B.Team.Thief);
      T.clear(18, 16, 14);
      T.cls(me, B.Cls.Tireur);
      T.cls(th, B.Cls.Ombre);
      T.put(me, 13.4, 14.8, 0);
      T.put(th, 20.4, 17.6, -1.57);
      const way = [[20.4, 14.8], [16, 14.8]];
      let leg = 0;
      th.bot = { listen() {}, think: () => {
        const b = th.body;
        const [x, y] = way[Math.min(leg, 1)]!;
        if (Math.hypot(x! - b.x, y! - b.y) < 0.3) leg++;
        return T.act(T.t() > 0.4 && leg < 2 ? B.Key.Move : 0, Math.atan2(y! - b.y, x! - b.x));
      } };
      h.look.yaw = 0;
      h.look.pitch = -0.06;
      h.hold(true);
      h.auto(() => T.act(0, 0, 0, -0.06));
    },
  },
  /** Les lampes à soi. Rue : un jeton sur l'enseigne, vingt-cinq secondes de noir, et l'on passe la planche. */
  enseigne: {
    map: "rue", round: 0, seconds: 7, calm: true, act: (w, B, T) => {
      const h = (window as any).__heist;
      const me = w.actors[0];
      T.clear(12, 17, 9);
      T.cls(me, B.Cls.Ombre);
      T.put(me, 9.6, 16.4, -0.3);
      me.body.z = 3.4;
      const o = w.def.own;
      const way = [[11.2, 17.8], [15.6, 17.8], [19.2, 15.6]];
      let leg = 0;
      h.hold(true);
      h.look.yaw = Math.atan2(o.y - 16.4, o.x - 9.6);
      h.look.pitch = -0.02;
      h.auto(() => {
        const b = me.body;
        if (T.t() < 1.9) return T.act(T.t() > 1.1 && T.t() < 1.16 ? B.Key.Drop : 0, h.look.yaw, h.look.yaw, Math.atan2(o.z - 4.95, Math.hypot(o.x - b.x, o.y - b.y)));
        const [x, y] = way[Math.min(leg, 2)]!;
        if (Math.hypot(x! - b.x, y! - b.y) < 0.35) leg++;
        const to = Math.atan2(y! - b.y, x! - b.x);
        h.look.yaw += Math.atan2(Math.sin(to - h.look.yaw), Math.cos(to - h.look.yaw)) * 0.05;
        return T.act(leg < 3 ? B.Key.Move | B.Key.Walk : 0, to, h.look.yaw, -0.06);
      });
    },
  },
  /** Métro : là où est la rame, il fait clair. Vue du bord du quai, dans le noir. */
  rame: {
    map: "metro", round: 0, seconds: 8, calm: true, act: (w, B, T) => {
      const h = (window as any).__heist;
      const me = w.actors[0];
      T.clear(28, 12, 14);
      T.cls(me, B.Cls.Ombre);
      T.put(me, 34.6, 12.9, 2.75);
      me.body.z = 1.1;
      w.eventAt = w.tick + 50;
      h.hold(true);
      h.look.yaw = 2.86;
      h.look.pitch = 0;
      h.auto(() => T.act(0, 2.86, 2.86, 0));
    },
  },
  /** Métro : d'une bouche à l'autre, par-dessus la voie ; la rame passe derrière. */
  galerie: {
    map: "metro", round: 0, seconds: 8, calm: true, act: (w, B, T) => {
      const h = (window as any).__heist;
      const me = w.actors[0];
      T.cls(me, B.Cls.Ombre);
      T.put(me, 22.25, 12.4, 1.57);
      me.body.z = 0;
      w.def.gates.forEach((g: any, i: number) => g.kind === "grille" && Math.abs(g.x - 22.25) < 0.1 && (w.gates[i] = B.Gate.Open));
      w.eventAt = w.tick + 150;
      h.hold(true);
      h.look.yaw = 1.57;
      h.look.pitch = -0.08;
      h.auto(() => T.act(T.t() > 0.4 && me.body.y < 21.4 ? B.Key.Move | (me.body.y > 14.3 && me.body.y < 16.2 ? 0 : B.Key.Duck) : B.Key.Duck, 1.5708, 1.57, -0.08));
    },
  },
  /** Casino : le treuil du balcon, le grand lustre, et le vigile qui était dessous. */
  lustre: {
    map: "casino", round: 0, seconds: 6, calm: true, act: (w, B, T) => {
      const h = (window as any).__heist;
      const me = w.actors[0];
      const g = w.actors.find((a: any) => a.team === B.Team.Guard);
      T.cls(me, B.Cls.Ombre);
      T.cls(g, B.Cls.Costaud);
      T.put(me, 22.7, 6.9, 1.57);
      me.body.z = 3.6;
      T.put(g, 22.4, 15.2, -1.2);
      h.hold(true);
      h.look.yaw = 1.5;
      h.look.pitch = -0.3;
      h.auto(() => T.act(T.t() > 1 && T.t() < 2.6 ? B.Key.Use : 0, 1.57, 1.5, -0.3));
    },
  },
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
      w.prizes[0].work = 0.35;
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
      w.prizes[0].work = 0.45;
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
async function gif(browser: Browser, frames: Buffer[], file: string, width: number, fps = FPS): Promise<number> {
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
      }, [f.toString("base64"), width, 1000 / fps, colors, keep] as const);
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


const countOf = (f: Film): number => Math.round(f.seconds * (f.fps ?? FPS) * (f.slow ?? 1));
const opt = (k: string): string | undefined => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const trial = opt("essai");
/** `--part=2/3 --images=dossier` : ne dessine qu'un morceau, et saute les images déjà là. La scène se rejoue à l'identique, les morceaux se raccordent. */
const [part, parts] = (opt("part") ?? "1/1").split("/").map(Number) as [number, number];
const store = opt("images");
/** `--sortie=dossier` : range le GIF ailleurs que dans docs/showcase. */
const dest = opt("sortie") ?? "docs/showcase";
const wanted = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const names = wanted.length ? wanted : Object.keys(FILMS).filter((n) => !["franchir", "enseigne", "rame", "galerie", "lustre", "marcher", "bondir", "baisser", "yeux"].includes(n));
const file = (name: string, i: number): string => `${trial ?? store}/${name}-${String(i).padStart(3, "0")}.jpg`;
if (trial ?? store) mkdirSync((trial ?? store)!, { recursive: true });
if (process.argv.includes("--assemble")) {
  // Les images sont là : il ne reste qu'à en faire un GIF.
  const browser = await launchBrowser();
  for (const name of names) {
    const list = readdirSync(store!).filter((f) => f.startsWith(`${name}-`) && f.endsWith(".jpg")).sort();
    const want = countOf(FILMS[name]!);
    if (list.length < want) throw new Error(`${name} : ${list.length} images sur ${want}`);
    await gif(browser, list.map((f) => readFileSync(`${store}/${f}`)), `${dest}/theheist-${name}.gif`, 720, FILMS[name]!.fps);
  }
  await browser.close();
  process.exit(0);
}
const st = await studio();
try {
  await Promise.all(names.map(async (name) => {
    const { seconds: _, act, slow = 1, fps = FPS, ...setup } = FILMS[name]!;
    const wide = Number(opt("w") ?? VIEW.width);
    const s = await st.open({ quality: (opt("qualite") ?? "moyenne") as "moyenne", names: ["Ana"], width: wide, height: Math.round((wide * 9) / 16), ...setup, play: true });
    await s.page.evaluate(([tools, src]) => {
      const w = (window as any).__world;
      const B = (window as any).__B;
      w.__t0 = w.tick;
      const T = new Function("w", "B", `return ${tools}`)(w, B);
      new Function("w", "B", "T", `return (${src})(w, B, T)`)(w, B, T);
    }, [TOOLS, act.toString()] as const);
    await s.run(400, 20);
    const all = countOf(FILMS[name]!);
    const beat = 1000 / (fps * slow);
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
      await s.run(beat, i < from - 2 ? beat / 2 : beat / Math.ceil(beat / 25));
      if (i < from || (trial && i % 6)) continue;
      const jpg = await s.page.screenshot({ type: "jpeg", quality: 93, timeout: 150_000 });
      if (trial ?? store) writeFileSync(file(name, i), jpg);
      // L'heure du moteur, pour rapprocher deux tournages : leur départ n'a pas la même phase.
      if (store) appendFileSync(`${store}/${name}-heures.txt`, `${i} ${await s.page.evaluate(() => (window as any).__world.tick - (window as any).__world.__t0)}\n`);
      else frames.push(jpg);
    }
    if (frames.length) await gif(st.browser, frames, `${dest}/theheist-${name}.gif`, 720, fps);
    console.log(name, "tourné", parts > 1 ? `${part}/${parts}` : "");
  }));
} finally {
  await st.close();
}
