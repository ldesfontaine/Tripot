import { describe, expect, it } from "vitest";
import { ALLURE } from "./allure.js";
import { Team } from "./body.js";
import { Chase, cameraOf, type CamBody } from "./camera.js";
import { MAP_IDS, loadMap } from "./maps.js";
import { Rng } from "./rng.js";
import { Space } from "./space.js";

/** Des places où l'on se tient vraiment, et des regards de tous côtés. */
function poses(n: number, see: (at: { id: string; space: ReturnType<typeof loadMap>["space"]; ceiling: number; b: CamBody; team: number; yaw: number; pitch: number }) => void): void {
  const rng = new Rng(11);
  for (const id of MAP_IDS) {
    const { def, space, nav } = loadMap(id);
    for (let i = 0; i < n; i++) {
      const p = nav.nodes[rng.pick(nav.open)]!;
      see({ id, space, ceiling: def.ceiling, b: { x: p.x, y: p.y, z: p.z, k: -1, duck: rng.chance(0.2), st: 0 }, team: rng.chance(0.5) ? Team.Guard : Team.Thief, yaw: rng.range(0, 6.28), pitch: rng.range(-1, 0.6) });
    }
  }
}
const apart = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe("la caméra d'épaule", () => {
  it("une fois calme, l'écran et le serveur la posent au même endroit", () => {
    const off: string[] = [];
    poses(330, ({ id, space, ceiling, b, team, yaw, pitch }) => {
      const chase = new Chase();
      let at = chase.step(space, ceiling, b, team, yaw, pitch, 1 / 60);
      for (let t = 0; t < 360; t++) at = chase.step(space, ceiling, b, team, yaw, pitch, 1 / 60);
      const d = apart(at, cameraOf(space, ceiling, b, team, yaw, pitch));
      if (d > 0.05) off.push(`${id} ${b.x.toFixed(1)}, ${b.y.toFixed(1)}, ${b.z.toFixed(1)}, cap ${yaw.toFixed(2)}, site ${pitch.toFixed(2)} : ${d.toFixed(2)} m`);
    });
    expect(off).toEqual([]);
    // Six secondes simulées par place : près de quatre secondes de calcul, plus sur une machine chargée.
  }, 20_000);
  it("immobile au ras d'un meuble, elle ne monte et ne descend pas sans fin", () => {
    const { def, space } = loadMap("rue");
    const chase = new Chase();
    const b = { x: 30.8, y: 18.8, z: 3.4, k: -1, duck: false, st: 0 };
    const z = Array.from({ length: 900 }, () => chase.step(space, def.ceiling, b, Team.Thief, 4.25, -0.99, 1 / 60).z).slice(480);
    expect(Math.max(...z) - Math.min(...z)).toBeLessThan(0.02);
  });
  it("elle n'entre jamais dans un mur, même en tournant vite", () => {
    const inside: string[] = [];
    const chase = new Chase();
    poses(120, ({ id, space, ceiling, b, team, yaw, pitch }) => {
      for (let t = 0; t < 30; t++) {
        const c = chase.step(space, ceiling, b, team, yaw + t * 0.12, pitch, 1 / 60);
        space.near(c.x, c.y, 0, (s) => void (!s.ramp && !s.soft && c.z > s.z0 && c.z < s.z1 && inside.push(`${id} ${s.look} ${c.x.toFixed(1)}, ${c.y.toFixed(1)}, ${c.z.toFixed(1)}`)));
      }
    });
    expect(inside).toEqual([]);
  });

  /** Deux secondes de course vers l'est, caméra déjà posée. */
  const dash = (space: Space, body: (t: number) => object = () => ({}), v = 5): { x: number; y: number; z: number; dist: number }[] => {
    const chase = new Chase();
    const b = { x: 6, y: 4, z: 0, k: -1, duck: false, st: 0, air: false };
    for (let t = 0; t < 300; t++) chase.step(space, Infinity, b, Team.Thief, 0, 0, 1 / 60);
    return Array.from({ length: 120 }, (_, t) => {
      Object.assign(b, { x: 6 + (v * t) / 60, z: 0, ...body(t) });
      return { ...chase.step(space, Infinity, b, Team.Thief, 0, 0, 1 / 60), dist: chase.dist };
    });
  };
  it("un poteau frôlé en courant ne la fait pas bouger", () => {
    // Juste à droite de l'épaule, là où passe le regard d'à côté.
    const post = new Space(60, 12, [{ x: 9, y: 3.06, hw: 0.06, hd: 0.06, z0: 0, z1: 3, look: "" }]);
    const far = dash(post).map((c) => c.dist);
    expect(Math.max(...far) - Math.min(...far)).toBeLessThan(0.1);
  });
  it("un montant de porte frôlé ne la colle pas à la nuque", () => {
    // Une cloison dont le bout arrive entre le corps et l'épaule.
    const wall = new Space(60, 12, [{ x: 9, y: 1.6, hw: 0.1, hd: 2, z0: 0, z1: 3, look: "" }]);
    const far = dash(wall).map((c) => c.dist);
    let turns = 0;
    let way = 0;
    let from = far[0]!;
    for (const d of far) if (Math.abs(d - from) > 0.3) {
      if (way && Math.sign(d - from) !== way) turns++;
      (way = Math.sign(d - from)), (from = d);
    }
    expect(Math.min(...far)).toBeGreaterThan(2);
    expect(turns).toBeLessThanOrEqual(1);
  });
  it("d'un saut, elle suit la part réglée dans allure.ts, sans traîner derrière", () => {
    const open = new Space(60, 12, []);
    const all = ALLURE.camera.suitSaut;
    const hop = dash(open, (t) => ({ z: Math.max(0, 5.5 * (t / 60) - 7.5 * (t / 60) ** 2), air: t > 0 && t < 44 }), 0);
    const up = Math.max(...hop.map((c) => c.z)) - hop[0]!.z;
    const body = 5.5 ** 2 / 30;
    expect(up).toBeGreaterThan(body * all * 0.85);
    expect(up).toBeLessThanOrEqual(body * all + 0.01);
    // Son sommet vient au plus trois images après le mien.
    expect(hop.findIndex((c) => c.z - hop[0]!.z > up - 1e-4) - 22).toBeLessThanOrEqual(3);
  });
  it("en levant les yeux, elle se rapproche au lieu de descendre au sol", () => {
    const open = new Space(60, 12, []);
    const b = { x: 20, y: 6, z: 0, k: -1, duck: false, st: 0 };
    for (const pitch of [0.1, 0.2, 0.3, 0.4]) expect(cameraOf(open, Infinity, b, Team.Guard, 0, pitch).z, String(pitch)).toBeGreaterThan(1.05);
    expect(cameraOf(open, Infinity, b, Team.Guard, 0, 0.8).z).toBeGreaterThan(0.5);
  });
});
