import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Feet } from "./feet.js";
import { Animator } from "./figures.js";
import { loadRig, type Rig } from "./glb.js";

let rig: Rig;
beforeAll(async () => {
  vi.stubGlobal("fetch", async (url: string) => {
    const b = readFileSync(`apps/client/public${url.split("?")[0]}`);
    return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  });
  rig = await loadRig("theheist/animations_vrai");
});

const DT = 1 / 60;
/** Vitesse voulue à chaque instant (m/s) ; rend le glissement moyen du pied qui porte, et où finissent les pieds (m). */
function walk(speedAt: (t: number) => number, seconds: number, held: boolean): { slip: number; apart: number } {
  const a = new Animator(rig);
  const feet = new Feet();
  const p = { x: 0, y: 0, z: 0 };
  let [x, sum, n] = [0, 0, 0];
  const was: Record<string, { x: number; y: number }> = {};
  let apart = 0;
  for (let t = 0; t < seconds; t += DT) {
    const v = speedAt(t);
    x += v * DT;
    a.update(DT, v);
    if (held) feet.hold(a, x, 0, 0, v, DT);
    apart = 0;
    for (const limb of ["pied_g", "pied_d"] as const) {
      a.ball(limb, p);
      expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
      const now = { x: x + p.z, y: p.y };
      const w = was[limb];
      if (w && w.y < 0.03 && now.y < 0.03) (sum += Math.abs(now.x - w.x) / DT), n++;
      was[limb] = now;
      apart = Math.max(apart, Math.abs(p.z));
    }
  }
  return { slip: sum / Math.max(1, n), apart };
}

describe("des pieds qui tiennent au sol", () => {
  it("départ et arrêt : le pied qui porte glisse au moins deux fois moins que le geste seul", () => {
    const go = (t: number): number => (t < 0.5 ? 0 : t < 1.5 ? Math.min(5.35, (t - 0.5) * 56) : Math.max(0, 5.35 - (t - 1.5) * 62));
    const [free, held] = [walk(go, 2, false), walk(go, 2, true)];
    expect(held.slip).toBeLessThan(free.slip / 2);
  });
  it("une fois arrêté, un petit pas ramène les pieds où le geste les veut", () => {
    const go = (t: number): number => (t < 1 ? 5.35 : 0);
    const [free, held] = [walk(go, 2.2, false), walk(go, 2.2, true)];
    expect(Math.abs(held.apart - free.apart)).toBeLessThan(0.06);
  });
  it("immobile, rien ne bouge", () => {
    expect(walk(() => 0, 2, true).slip).toBeLessThan(0.01);
  });
  it("lâchés, ils rendent la pose du geste telle quelle", () => {
    const [a, b] = [new Animator(rig), new Animator(rig)];
    const feet = new Feet();
    for (let i = 0; i < 30; i++) a.update(DT, 3), b.update(DT, 3), feet.hold(a, i * 0.05, 0, 0, 3, DT);
    feet.free();
    a.update(DT, 3);
    b.update(DT, 3);
    expect([...a.pose]).toEqual([...b.pose]);
  });
});
