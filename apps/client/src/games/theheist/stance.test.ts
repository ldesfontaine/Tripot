import { readFileSync } from "node:fs";
import { join } from "node:path";
import { St, Team } from "@tripot/shared/theheist";
import * as THREE from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Animator, Figures } from "../common/models/figures.js";
import { loadRig, type Rig } from "../common/models/glb.js";
import { Stance } from "./stance.js";

const real = globalThis.fetch;
let rig: Rig;
beforeAll(async () => {
  globalThis.fetch = (async (u: string) => new Response(readFileSync(join(import.meta.dirname, "../../../public", u.split("?")[0]!)))) as typeof fetch;
  rig = await loadRig("theheist/animations_vrai");
});
afterAll(() => void (globalThis.fetch = real));

const DT = 1 / 60;
interface At { x: number; y: number; face: number }
/** Glissement moyen (m/s) de l'avant du pied posé, après une demi-seconde. */
function slip(path: (t: number) => At, seconds = 3, duck = false): number {
  const [stance, a, f, m] = [new Stance(), new Animator(rig), new Figures(rig, 1), new THREE.Matrix4()];
  let was: THREE.Vector3[] = [];
  let [sum, n] = [0, 0];
  for (let t = 0; t < seconds; t += DT) {
    const p = { ...path(t), z: 0, team: Team.Guard, st: St.Free, air: false, duck };
    stance.step(p, DT);
    stance.drive(a, p, DT);
    f.put(0, a);
    const [c, s] = [Math.cos(stance.yaw + Math.PI / 2), Math.sin(stance.yaw + Math.PI / 2)];
    const now = ["orteils_g", "orteils_d"].map((b) => {
      const v = new THREE.Vector3().setFromMatrixPosition(f.bone(0, b, m));
      return new THREE.Vector3(p.x + v.x * c + v.z * s, v.y, p.y + v.x * s - v.z * c);
    });
    const low = now[0]!.y < now[1]!.y ? 0 : 1;
    if (t > 0.5 && was.length && now[low]!.y < 0.05) (sum += Math.hypot(now[low]!.x - was[low]!.x, now[low]!.z - was[low]!.z) / DT), n++;
    was = now;
  }
  expect(n).toBeGreaterThan(20);
  return sum / n;
}
const run = (v: number, dir: number) => (t: number): At => ({ x: Math.cos(dir) * v * t, y: Math.sin(dir) * v * t, face: 0 });

describe("pieds et corps d'un personnage", () => {
  it.each([["devant", 0], ["en biais", Math.PI / 4], ["à gauche", Math.PI / 2], ["à droite", -Math.PI / 2], ["en reculant", Math.PI]] as const)("en course %s, le pied posé ne glisse presque pas", (_, dir) => {
    expect(slip(run(5.1, dir))).toBeLessThan(0.6);
    expect(slip(run(2.3, dir))).toBeLessThan(0.45);
    expect(slip(run(1.8, dir), 3, true)).toBeLessThan(0.45);
  });
  it("à l'arrêt, le buste vise seul ; au-delà, les pieds suivent", () => {
    const s = new Stance();
    const p = { x: 0, y: 0, z: 0, face: 0, team: Team.Guard, st: St.Free, air: false };
    for (let k = 0; k < 10; k++) s.step(p, DT);
    p.face = 0.6;
    for (let k = 0; k < 60; k++) s.step(p, DT);
    expect(s.yaw).toBe(0);
    expect(s.twist(p)).toBeCloseTo(0.6);
    p.face = 1.4;
    for (let k = 0; k < 60; k++) s.step(p, DT);
    expect(Math.abs(s.yaw - 1.4)).toBeLessThan(0.1);
  });
  it("il se penche dans l'accélération, jamais longtemps ; droit si l'on réduit les animations", () => {
    for (const calm of [false, true]) {
      const s = new Stance();
      let most = 0;
      for (let t = 0; t < 1.5; t += DT) s.step({ x: t < 0.5 ? 0 : 5.6 * (t - 0.5), y: 0, z: 0, face: 0, team: Team.Thief, st: St.Free, air: false }, DT, calm), (most = Math.max(most, s.pitch));
      calm ? expect(most).toBe(0) : expect(most).toBeGreaterThan(0.05);
      expect(Math.abs(s.pitch)).toBeLessThan(0.02);
    }
  });
  it("un geste coupé en fond un autre : aucune main ne saute d'une image à l'autre", () => {
    const [a, f, m] = [new Animator(rig), new Figures(rig, 1), new THREE.Matrix4()];
    let was: THREE.Vector3 | null = null;
    let most = 0;
    for (let k = 0; k < 150; k++) {
      if (k === 40) a.play("jump", { fade: 0.07 });
      if (k === 70) a.play("fall", { fade: 0.18 });
      if (k === 84) a.release(0.24), a.land(0.6);
      a.update(DT, 5.6);
      f.put(0, a);
      const now = new THREE.Vector3().setFromMatrixPosition(f.bone(0, "main_g", m));
      
      if (was) most = Math.max(most, now.distanceTo(was));
      was = now;
    }
    expect(most).toBeLessThan(0.2);
  });
});
