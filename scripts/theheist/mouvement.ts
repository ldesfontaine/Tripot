#!/usr/bin/env tsx
/*
 * Ce que coûtent les déplacements en fluidité, en chiffres et sans rendu : départs, arrêts, demi-tours, pieds qui glissent.
 *   tsx scripts/theheist/mouvement.ts [--lignes=pieds,regles,cout]
 * Les trajets viennent des vraies règles, les pieds du vrai animateur. Un pied « posé » est le plus bas des deux, à moins de 3 cm du sol : sa
 * vitesse au sol devrait être nulle ; l'image où il arrive ne compte pas. « Libres » : les gestes seuls ; « tenus » : avec feet.ts.
 */
import { readFileSync } from "node:fs";
import * as THREE from "../../apps/client/src/games/common/three/tools.ts";
import { Key, TICK_RATE, newBody, stepBody, toTurn, type Body, type Env } from "../../packages/shared/src/games/theheist/body.ts";
import { CLASSES } from "../../packages/shared/src/games/theheist/classes.ts";
import { Space } from "../../packages/shared/src/games/theheist/space.ts";
import { Animator, Figures } from "../../apps/client/src/games/common/models/figures.ts";
import { Feet } from "../../apps/client/src/games/common/models/feet.ts";
import { loadRig } from "../../apps/client/src/games/common/models/glb.ts";

globalThis.fetch = (async (url: string) => ({ ok: true, status: 200, arrayBuffer: async () => { const b = readFileSync(`apps/client/public${String(url).split("?")[0]}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } })) as unknown as typeof fetch;
const rig = await loadRig("theheist/animations_vrai");
const lines = (process.argv.find((a) => a.startsWith("--lignes="))?.slice(9) ?? "regles,pieds,cout").split(",");

const space = new Space(200, 200, []);
const env = (team: number): Env => ({ space, things: [], team, bag: false, jobs: [], gates: [], gateSt: [], frozen: false, peace: false, emit() {} });
interface Order { move: number | null; look: number; keys?: number }
/** Un trajet : ce que demandent les mains à chaque instant (s). */
type Path = (t: number) => Order;
const deg = Math.PI / 180;
function walk(cls: number, path: Path, seconds: number): Body[] {
  const b = Object.assign(newBody(cls), { x: 100, y: 100 });
  const e = env(CLASSES[cls]!.team);
  const out: Body[] = [];
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    const o = path(i / TICK_RATE);
    stepBody(b, { b: (o.move === null ? 0 : Key.Move) | (o.keys ?? 0), dir: o.move === null ? 0 : Math.round((o.move / (2 * Math.PI)) * 256) & 255, yaw: toTurn(o.look), pitch: 0 }, e);
    out.push({ ...b });
  }
  return out;
}
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const speed = (b: Body): number => Math.hypot(b.vx, b.vy);

if (lines.includes("regles")) {
  console.log("| Classe | Vitesse | Départ, 90 % | Arrêt | Distance d'arrêt | Quart de tour en course | Demi-tour | Le corps rejoint la course (quart de tour) | Tour sur soi à l'arrêt, sans l'avoir demandé |\n|---|---|---|---|---|---|---|---|---|");
  for (const c of CLASSES) {
    const ms = (n: number): string => `${Math.round((n * 1000) / TICK_RATE)} ms`;
    const go = walk(c.id, (t) => ({ move: t < 1 ? 0 : null, look: 0 }), 2);
    const up = go.findIndex((b) => speed(b) > c.run * 0.9) + 1;
    const stop = go.findIndex((b, i) => i >= TICK_RATE && speed(b) < 0.05) - TICK_RATE + 1;
    const way = go.at(-1)!.x - go[TICK_RATE - 1]!.x;
    const turn = (a: number): [number, number] => {
      const w = walk(c.id, (t) => ({ move: t < 1 ? 0 : a, look: 0 }), 2).slice(TICK_RATE);
      return [w.findIndex((b) => speed(b) > c.run * 0.9 && Math.abs(wrap(Math.atan2(b.vy, b.vx) - a)) < 5 * deg) + 1, w.findIndex((b) => Math.abs(wrap(b.face - a)) < 5 * deg) + 1];
    };
    // Courir vers la gauche de l'image, puis lâcher les touches : le regard, lui, n'a pas bougé.
    const left = walk(c.id, (t) => ({ move: t < 1 ? Math.PI / 2 : null, look: 0 }), 2);
    const spin = Math.abs(wrap(left.at(-1)!.face - left[TICK_RATE - 1]!.face)) / deg;
    const at = left.slice(TICK_RATE).findIndex((b) => Math.abs(b.face - left.at(-1)!.face) < 3 * deg);
    const [q, qf] = turn(Math.PI / 2);
    console.log(`| ${c.name} | ${c.run} m/s | ${ms(up)} | ${ms(stop)} | ${way.toFixed(2)} m | ${ms(q)} | ${ms(turn(Math.PI)[0])} | ${c.team ? "regarde où il vise" : ms(qf)} | ${Math.round(spin)}°${spin > 5 ? `, fini ${ms(at)} après` : ""} |`);
  }
}

if (lines.includes("pieds")) {
  const FPS = 60;
  const at = new THREE.Vector3();
  const m = new THREE.Matrix4();
  // Talon, et articulation des orteils, ramenée à la semelle.
  const SOLE = [["pied_g", 0, -0.098, -0.05, 0], ["orteils_g", 0, 0, 0, 0.037], ["pied_d", 0, -0.098, -0.05, 0], ["orteils_d", 0, 0, 0, 0.037]] as const;
  // Absent avant la refonte : le même script mesure les deux.
  const { Stance } = (await import("../../apps/client/src/games/theheist/stance.ts").catch(() => ({ Stance: null }))) as { Stance: (new () => { yaw: number; step(p: object, dt: number): void; drive(a: Animator, p: object, dt: number): void }) | null };
  const slip = (cls: number, path: Path, from: number, to: number, held: boolean): [mean: number, worst: number] => {
    const run = walk(cls, path, to);
    const a = new Animator(rig);
    const f = new Figures(rig, 1);
    const stance = Stance && new Stance();
    const feet = new Feet();
    let was: THREE.Vector3[] = [];
    let sum = 0;
    let n = 0;
    const all: number[] = [];
    run.forEach((b, i) => {
      const s = speed(b);
      let yaw = b.face;
      const seen = { x: b.x, y: b.y, z: b.z, face: b.face, team: CLASSES[cls]!.team, st: b.st, duck: b.duck === 1, air: !b.ground };
      if (stance) stance.step(seen, 1 / FPS), stance.drive(a, seen, 1 / FPS), (yaw = stance.yaw);
      else (a.update as (dt: number, v: number, c: boolean) => void)(1 / FPS, s, b.duck === 1);
      if (!held) void 0;
      else if (b.ground) feet.hold(a, b.x, b.y, yaw, stance ? (stance as unknown as { speed: number }).speed : s, 1 / FPS);
      else feet.free();
      f.put(0, a);
      const q = yaw + Math.PI / 2;
      const now = SOLE.map(([bone, x, y, z, thick]) => {
        at.set(x, y, z).applyMatrix4(f.bone(0, bone, m));
        return new THREE.Vector3(b.x + at.x * Math.cos(q) + at.z * Math.sin(q), at.y - thick, -b.y - at.x * Math.sin(q) + at.z * Math.cos(q));
      });
      if (was.length && i / TICK_RATE >= from) {
        const low = now.reduce((k, p, j) => (p.y < now[k]!.y ? j : k), 0);
        if (now[low]!.y < 0.03 && was[low]!.y < 0.03) {
          const v = Math.hypot(now[low]!.x - was[low]!.x, now[low]!.z - was[low]!.z) * FPS;
          (sum += v), n++, all.push(v);
        }
      }
      was = now;
    });
    all.sort((p, q) => p - q);
    return [sum / Math.max(1, n), all[Math.floor(all.length * 0.95)] ?? 0];
  };
  const cases: [string, number, Path, number, number][] = [
    ["Vigile, course en avant", 0, () => ({ move: 0, look: 0 }), 1, 4],
    ["Vigile, course de côté (Q ou D)", 0, () => ({ move: Math.PI / 2, look: 0 }), 1, 4],
    ["Vigile, course en reculant (S)", 0, () => ({ move: Math.PI, look: 0 }), 1, 4],
    ["Vigile, course en biais", 0, () => ({ move: Math.PI / 4, look: 0 }), 1, 4],
    ["Vigile, marche de côté", 0, () => ({ move: Math.PI / 2, look: 0, keys: Key.Walk }), 1, 4],
    ["Vigile, tour sur place à la souris", 0, (t) => ({ move: null, look: t * 2.5 }), 1, 4],
    ["Vigile, accroupi en avant", 0, () => ({ move: 0, look: 0, keys: Key.Duck }), 1, 4],
    ["Voleur, course en avant", 2, () => ({ move: 0, look: 0 }), 1, 4],
    ["Voleur, marche", 2, () => ({ move: 0, look: 0, keys: Key.Walk }), 1, 4],
    ["Voleur, départ", 2, (t) => ({ move: t > 1 ? 0 : null, look: 0 }), 1, 1.4],
    ["Voleur, arrêt", 2, (t) => ({ move: t < 1 ? 0 : null, look: 0 }), 1, 1.5],
    ["Voleur, zigzag (Q puis D)", 2, (t) => ({ move: Math.floor(t / 0.5) % 2 ? -Math.PI / 4 : Math.PI / 4, look: 0 }), 1, 4],
    ["Voleur, demi-tour en course", 2, (t) => ({ move: t < 1.2 ? 0 : Math.PI, look: 0 }), 1.1, 1.8],
    ["Voleur, tour sur place à la souris", 2, (t) => ({ move: null, look: t * 2.5 }), 1, 4],
  ];
  console.log("\n| Mouvement | Pied posé, gestes libres : en moyenne | au pire (5 % des images) | Pieds tenus : en moyenne | au pire |\n|---|---:|---:|---:|---:|");
  for (const [name, cls, path, from, to] of cases) {
    const say = (held: boolean): string => slip(cls, path, from, to, held).map((v) => `${Math.round(v * 100)} cm/s`).join(" | ");
    console.log(`| ${name} | ${say(false)} | ${say(true)} |`);
  }
}

if (lines.includes("cout")) {
  const { Stance } = (await import("../../apps/client/src/games/theheist/stance.ts").catch(() => ({ Stance: null }))) as { Stance: (new () => { step(p: object, dt: number): void; drive(a: Animator, p: object, dt: number): void }) | null };
  const f = new Figures(rig, 10);
  const all = Array.from({ length: 10 }, () => ({ a: new Animator(rig), s: Stance && new Stance(), feet: new Feet() }));
  const p = { x: 0, y: 0, z: 0, face: 0, team: 1, st: 0, duck: false, air: false };
  const one = (n: number, held: boolean): number => {
    const start = performance.now();
    for (let k = 0; k < n; k++)
      all.forEach(({ a, s, feet }, i) => {
        // Le plus cher : en biais, entre deux allures, une arme en main.
        p.x = p.y = k * 0.052 + i;
        a.upper("long_course");
        if (s) s.step(p, 1 / 60), s.drive(a, p, 1 / 60);
        else (a.update as (dt: number, v: number) => void)(1 / 60, 4.4);
        if (held) feet.hold(a, p.x, p.y, 0, 4.4, 1 / 60);
        f.put(i, a);
      });
    return ((performance.now() - start) * 1000) / n;
  };
  one(3000, true);
  console.log(`\nDix personnages : ${[false, true].map((held) => Math.min(...Array.from({ length: 5 }, () => one(2000, held))).toFixed(0)).join(", puis pieds tenus ")} µs de processeur par image`);
}
