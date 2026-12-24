import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ALLURE } from "./allure.js";
import { Key, St, Team, eyeOf, newBody, stepBody, toTurn, type Body, type Env, type Input } from "./body.js";
import { Chase, throughEyes } from "./camera.js";
import { Cls } from "./classes.js";
import { MAP_IDS, loadMap } from "./maps.js";
import { decodeInput, encodeInput } from "./net.js";
import { Rng } from "./rng.js";
import { hurried } from "./rythme.js";
import { Phase, canSee, createWorld, pointsOfView } from "./sim.js";
import { Space } from "./space.js";

const floor = new Space(80, 80, []);
const env = (team: number, space = floor): Env => ({ space, things: [], team, bag: false, jobs: [], gates: [], gateSt: [], frozen: false, peace: false, emit() {} });
const press = (b: number, dir: number, yaw = dir): Input => ({ b, dir: Math.round((dir / (2 * Math.PI)) * 256) & 255, yaw: toTurn(yaw), pitch: 0 });
const go = (b: Body, i: Input, e: Env, ticks: number): Body => {
  for (let t = 0; t < ticks; t++) stepBody(b, i, e);
  return b;
};
const at = (cls: number): Body => Object.assign(newBody(cls), { x: 40, y: 40, rest: 200 });

describe("où regarde le corps", () => {
  it("vigile ou voleur, il regarde où l'on vise : en courant de côté, en reculant, à l'arrêt", () => {
    for (const [cls, team] of [[Cls.Ombre, Team.Thief], [Cls.Tireur, Team.Guard]] as const)
      for (const dir of [0, Math.PI / 2, Math.PI]) {
        const b = go(at(cls), press(Key.Move, dir, 0.6), env(team), 40);
        expect(b.face).toBeCloseTo(0.6, 1);
        go(b, press(0, 0, 0.6), env(team), 40);
        expect(b.face).toBeCloseTo(0.6, 1);
      }
  });
  it("franchir un rebord de côté ou à reculons : l'élan continue vers là où l'on allait", () => {
    const wall = new Space(80, 80, [{ x: 41.5, y: 40, hw: 1, hd: 3, z0: 0, z1: 1, look: "caisson" }]);
    for (const [cls, team] of [[Cls.Ombre, Team.Thief], [Cls.Tireur, Team.Guard]] as const)
      for (const yaw of [Math.PI / 2, Math.PI]) {
        const b = go(Object.assign(at(cls), { x: 39.6 }), press(Key.Move | Key.Jump, 0, yaw), env(team, wall), 90);
        expect(b.x, `classe ${cls}, regard ${yaw.toFixed(1)}`).toBeGreaterThan(42);
      }
  });
  it("de côté et en reculant, on court moins vite que devant", () => {
    const pace = (dir: number): number => { const b = go(at(Cls.Tireur), press(Key.Move, dir, 0), env(Team.Guard), 60); return Math.hypot(b.vx, b.vy); };
    expect(pace(Math.PI / 2) / pace(0)).toBeCloseTo(ALLURE.cote, 2);
    expect(pace(Math.PI) / pace(0)).toBeCloseTo(ALLURE.recul, 2);
    expect(pace(Math.PI / 4)).toBeCloseTo(pace(0), 1);
  });
  it("au pas comme accroupi, on reste sous l'allure qui s'entend", () => {
    for (const k of [Key.Walk, Key.Duck]) { const b = go(at(Cls.Ombre), press(Key.Move | k, 0), env(Team.Thief), 60); expect(hurried(Math.hypot(b.vx, b.vy))).toBe(false); }
  });
});

describe("où regarde le corps d'un voleur qui se tourne vers sa course (allure.ts, regard à faux)", () => {
  beforeEach(() => void (ALLURE.regard = false));
  afterEach(() => void (ALLURE.regard = true));
  it("arrêté, il reste comme il était au lieu de se retourner vers la caméra", () => {
    const b = go(at(Cls.Ombre), press(Key.Move, Math.PI / 2, 0), env(Team.Thief), 40);
    expect(b.face).toBeCloseTo(Math.PI / 2, 1);
    go(b, press(0, 0, 0), env(Team.Thief), 60);
    expect(b.face).toBeCloseTo(Math.PI / 2, 1);
  });
  it("il se tourne vers ce qu'il vise en tirant, puis de nouveau vers sa course", () => {
    const b = go(at(Cls.Technicien), press(Key.Move, Math.PI / 2, 0), env(Team.Thief), 40);
    go(b, press(Key.Move | Key.Main, Math.PI / 2, 0), env(Team.Thief), 12);
    expect(Math.abs(b.face)).toBeLessThan(0.1);
    go(b, press(Key.Move, Math.PI / 2, 0), env(Team.Thief), 70);
    expect(b.face).toBeCloseTo(Math.PI / 2, 1);
  });
  it("sans avancer, il grimpe le rebord qu'il regarde, même de dos", () => {
    const wall = new Space(80, 80, [{ x: 41, y: 40, hw: 0.5, hd: 3, z0: 0, z1: 1.6, look: "caisson" }]);
    const b = Object.assign(at(Cls.Ombre), { x: 40.1, face: Math.PI });
    const e = env(Team.Thief, wall);
    stepBody(b, press(Key.Jump, 0, 0), e);
    expect(b.lift).toBeCloseTo(1.6);
  });
});

describe("un corps ne saute pas", () => {
  it("lancé à travers une vitrine que le joueur croit encore fermée, il n'est pas renvoyé en arrière", () => {
    const shop = new Space(80, 80, [{ x: 40, y: 42, hw: 3, hd: 0.15, z0: 0, z1: 0.5, look: "boutique" }]);
    const gates = [{ kind: "fenetre", x: 40, y: 42, z0: 0.5, z1: 2.6, w: 6, along: "x" }] as const;
    const b = Object.assign(at(Cls.Ombre), { y: 39.5, face: Math.PI / 2 });
    let last = b.y;
    let pushed = 0;
    // L'état reste « fermée » : c'est ce que sait le joueur pendant un aller-retour.
    for (let t = 0; t < 70; t++) {
      stepBody(b, press(Key.Move, Math.PI / 2), { ...env(Team.Thief, shop), gates, gateSt: [0], emit: (e) => void (pushed += e === "push" ? 1 : 0) });
      expect(b.y, `tick ${t}`).toBeGreaterThanOrEqual(last);
      last = b.y;
    }
    expect(b.y).toBeGreaterThan(42.6);
    expect(pushed).toBeGreaterThan(0);
  });
  it("une vitrine fermée arrête toujours qui marche contre elle", () => {
    const gates = [{ kind: "fenetre", x: 40, y: 42, z0: 0, z1: 2.6, w: 6, along: "x" }] as const;
    const b = go(at(Cls.Ombre), press(Key.Move, Math.PI / 2), { ...env(Team.Thief), gates, gateSt: [0] }, 120);
    expect(b.y).toBeLessThan(41.6);
  });
  it("une glissade arrêtée par un mur reste contre lui, quel que soit son sens", () => {
    const box = new Space(80, 80, [[38, 40, 0.5, 6], [42, 40, 0.5, 6], [40, 38, 6, 0.5], [40, 42, 6, 0.5]].map(([x, y, hw, hd]) => ({ x: x!, y: y!, hw: hw!, hd: hd!, z0: 0, z1: 3, look: "mur" })));
    for (const dir of [0, 1, 2, 3].map((k) => (k * Math.PI) / 2)) {
      const b = Object.assign(at(Cls.Ombre), { face: dir, vx: Math.cos(dir) * 5.4, vy: Math.sin(dir) * 5.4 });
      go(b, press(Key.Move | Key.Duck, dir), env(Team.Thief, box), 25);
      expect(b.st).toBe(St.Slide);
      const from = { x: b.x, y: b.y };
      go(b, press(Key.Move | Key.Duck, dir), env(Team.Thief, box), 10);
      expect(Math.hypot(b.x - from.x, b.y - from.y), `sens ${dir}`).toBeLessThan(0.02);
    }
  });
});

describe("première personne", () => {
  it("le geste qui la demande passe sur le réseau, sans rien changer au corps", () => {
    const i = press(Key.Move | Key.Eyes, 1);
    expect(decodeInput(encodeInput({ page: 1, ack: 0xffff, view: 3, seq: 4, input: i }))!.input).toEqual(i);
    const [a, b] = [at(Cls.Ombre), at(Cls.Ombre)];
    go(a, i, env(Team.Thief), 30), go(b, press(Key.Move, 1), env(Team.Thief), 30);
    expect({ ...a, prev: 0 }).toEqual({ ...b, prev: 0 });
  });
  it("déguisé, sonné ou assommé, on se voit de l'épaule", () => {
    expect(throughEyes(Key.Eyes, { k: -1, st: St.Free })).toBe(true);
    for (const b of [{ k: 2, st: St.Free }, { k: -1, st: St.Down }, { k: -1, st: St.Stun }]) expect(throughEyes(Key.Eyes, b)).toBe(false);
    expect(throughEyes(Key.Move, { k: -1, st: St.Free })).toBe(false);
  });
  it("l'écran et le serveur posent les yeux au même endroit", () => {
    const chase = new Chase();
    const b = { x: 40, y: 40, z: 1, k: -1, duck: true, st: 0 };
    for (let t = 0; t < 60; t++) chase.eyes(b, 1 / 60);
    const p = chase.eyes(b, 1 / 60);
    expect([p.x, p.y]).toEqual([40, 40]);
    expect(p.z).toBeCloseTo(eyeOf(Object.assign(newBody(0), { z: 1, duck: 1 })), 3);
  });
  it("elle ne révèle rien de plus que l'épaule, dans les trois lieux", () => {
    const rng = new Rng(5);
    let [eyes, shoulder] = [0, 0];
    for (const map of MAP_IDS) {
      const w = createWorld([{ id: "a", name: "A", color: 0 }, { id: "b", name: "B", color: 0 }], { maxPlayers: 6, map, rounds: 1, roundSec: 180 }, 3);
      w.phase = Phase.Play;
      const { nav } = loadMap(map, w.small);
      const [g, t] = [w.actors.find((a) => a.team === Team.Guard)!, w.actors.find((a) => a.team === Team.Thief)!];
      g.bot = t.bot = null;
      t.lit = 1;
      for (let n = 0; n < 1500; n++) {
        const p = nav.nodes[rng.pick(nav.open)]!;
        const q = nav.nodes[rng.pick(nav.open)]!;
        if (Math.hypot(p.x - q.x, p.y - q.y) > 14) continue;
        Object.assign(g.body, { x: p.x, y: p.y, z: p.z, duck: rng.chance(0.3) ? 1 : 0, st: 0, k: -1 });
        Object.assign(t.body, { x: q.x, y: q.y, z: q.z, duck: rng.chance(0.3) ? 1 : 0, st: 0, k: -1 });
        const yaw = Math.atan2(q.y - p.y, q.x - p.x) + rng.range(-0.8, 0.8);
        g.aim = press(Key.Eyes, 0, yaw);
        const near = canSee(w, g, t);
        expect(pointsOfView(w, g).length).toBeLessThanOrEqual(4);
        g.aim = press(0, 0, yaw);
        const far = canSee(w, g, t);
        if (near) eyes++, expect(far).toBe(true);
        if (far) shoulder++;
      }
    }
    expect(eyes).toBeGreaterThan(200);
    expect(shoulder).toBeGreaterThan(eyes);
  });
});
