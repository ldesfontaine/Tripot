import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { DIE, FACE_NORMALS, bestThrow, poseDie, simulateDie, type DieRun } from "./dice.js";

const end = (run: DieRun) => {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  poseDie(run, run.steps - 1, p, q);
  return { p, q };
};
const zone = { top: 0, bound: 1.2, center: { x: 0, z: 0 }, start: new THREE.Vector3(1.8, 1.5, 1), vel: new THREE.Vector3(-4, 1.4, -2) };

describe("lancer de dé", () => {
  it("s'arrête toujours à plat, face visible = valeur tirée par le serveur", () => {
    for (let k = 0; k < 20; k++)
      for (let v = 1; v <= 6; v++) {
        const run = simulateDie(v, zone);
        const last = end(run);
        const up = FACE_NORMALS[v]!.clone().applyQuaternion(run.fix).applyQuaternion(last.q);
        expect(up.y).toBeGreaterThan(0.999);
        expect(last.p.y).toBeCloseTo(DIE / 2, 3);
      }
  });

  it("deux dés ne finissent jamais l'un dans l'autre", () => {
    for (let k = 0; k < 2000; k++) {
      const runs: DieRun[] = [];
      for (const v of [3, 5]) runs.push(simulateDie(v, zone, runs));
      expect(end(runs[0]!).p.distanceTo(end(runs[1]!).p)).toBeGreaterThan(DIE);
    }
  });

  it("part exactement de la main, sans saut d'un pas à l'autre", () => {
    const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 1.1, -0.7));
    const run = bestThrow(4, { ...zone, turn });
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    poseDie(run, 0, p, q);
    expect(p.distanceTo(zone.start)).toBeLessThan(0.06);
    expect(q.angleTo(turn)).toBeLessThan(0.2);
    const was = p.clone();
    for (let at = 0; at < run.steps; at += 0.5) {
      poseDie(run, at, p, q);
      expect(p.distanceTo(was)).toBeLessThan(0.2);
      was.copy(p);
    }
  });

  it("parmi quelques lancers, garde une pose naturelle et une durée raisonnable", () => {
    let tilt = 0;
    for (let k = 0; k < 60; k++) {
      const run = bestThrow(1 + (k % 6), zone);
      tilt += run.tilt / 60;
      expect(run.steps / 120).toBeLessThan(3.6);
    }
    expect(tilt).toBeLessThan(0.12);
  });
});
