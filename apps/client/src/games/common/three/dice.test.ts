import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { DIE, FACE_NORMALS, simulateDie, type DieRun } from "./dice.js";

const zone = { top: 0, bound: 1.2, center: { x: 0, z: 0 }, start: new THREE.Vector3(1.8, 1.5, 1), vel: new THREE.Vector3(-4, 1.4, -2) };

describe("lancer de dé", () => {
  it("s'arrête toujours à plat, face visible = valeur tirée par le serveur", () => {
    for (let k = 0; k < 20; k++)
      for (let v = 1; v <= 6; v++) {
        const run = simulateDie(v, zone);
        const end = run.frames.at(-1)!;
        const up = FACE_NORMALS[v]!.clone().applyQuaternion(run.fix).applyQuaternion(end.q);
        expect(up.y).toBeGreaterThan(0.999);
        expect(end.p.y).toBeCloseTo(DIE / 2, 3);
      }
  });

  it("deux dés ne finissent jamais l'un dans l'autre", () => {
    for (let k = 0; k < 2000; k++) {
      const runs: DieRun[] = [];
      for (const v of [3, 5]) runs.push(simulateDie(v, zone, runs));
      expect(runs[0]!.frames.at(-1)!.p.distanceTo(runs[1]!.frames.at(-1)!.p)).toBeGreaterThan(DIE);
    }
  });
});
