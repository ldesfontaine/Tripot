import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CameraRig, type Insets } from "./camera-rig.js";

/* Le plateau doit tenir dans la place que l'interface laisse libre, et l'occuper. */

const SHOT = { target: new THREE.Vector3(0, 0, 0.12), pitch: 1.09, yaw: 0, aperture: 0 };
const BOARD = [-5, 5].flatMap((x) => [-3.2, 3.2].map((z) => new THREE.Vector3(x, 0.2, z)));

function framed(w: number, h: number, inset: Insets) {
  const cam = new THREE.PerspectiveCamera(30, w / h, 1, 90);
  const rig = new CameraRig(cam, { ...SHOT, dist: 24 });
  rig.frame(BOARD, SHOT, w, h, inset, true);
  rig.snap();
  rig.update(0);
  cam.updateMatrixWorld();
  const box = new THREE.Box2();
  for (const p of BOARD) {
    const v = p.clone().project(cam);
    box.expandByPoint(new THREE.Vector2(((v.x + 1) * w) / 2, ((1 - v.y) * h) / 2));
  }
  return box;
}

describe("cadrage du plateau", () => {
  it.each([
    [1366, 716, { left: 188, right: 176, top: 0, bottom: 40 }],
    [1440, 848, { left: 188, right: 348, top: 0, bottom: 40 }],
    [1920, 1028, { left: 188, right: 176, top: 0, bottom: 40 }],
    [1920, 1028, { left: 188, right: 348, top: 0, bottom: 40 }],
  ])("%i × %i : tient dans la place libre, centré, en touchant deux bords", (w, h, inset) => {
    const b = framed(w, h, inset);
    const free = { x0: inset.left, x1: w - inset.right, y0: inset.top, y1: h - inset.bottom };
    expect(b.min.x).toBeGreaterThan(free.x0);
    expect(b.max.x).toBeLessThan(free.x1);
    expect(b.min.y).toBeGreaterThan(free.y0);
    expect(b.max.y).toBeLessThan(free.y1);
    expect((b.min.x + b.max.x) / 2).toBeCloseTo((free.x0 + free.x1) / 2, 0);
    expect((b.min.y + b.max.y) / 2).toBeCloseTo((free.y0 + free.y1) / 2, 0);
    const fill = Math.max((b.max.x - b.min.x) / (free.x1 - free.x0), (b.max.y - b.min.y) / (free.y1 - free.y0));
    expect(fill).toBeGreaterThan(0.97);
  });
});

describe("cadence", () => {
  it("quand la vitesse annoncée passe sous 24 px/s, rien ne glisse d'un pixel en un vingt-quatrième de seconde", () => {
    const [w, h] = [1920, 1080];
    const cam = new THREE.PerspectiveCamera(30, w / h, 1, 90);
    const rig = new CameraRig(cam, { ...SHOT, dist: 24 });
    rig.frame(BOARD, SHOT, w, h, { left: 188, right: 176, top: 0, bottom: 40 }, true);
    rig.snap();
    rig.shoot({ target: new THREE.Vector3(4, 0.1, -2), dist: 8, pitch: 0.76, yaw: 0.1 }, 2.9);
    for (let k = 0; k < 240; k++) rig.update(1 / 60);
    rig.rest();
    const where = () => (cam.updateMatrixWorld(), BOARD.map((p) => p.clone().project(cam)).map((v) => [(v.x * w) / 2, (v.y * h) / 2] as const));
    let [quick, slow, worst] = [0, 0, 0];
    for (let k = 0; !rig.settled && k < 2000; k++) {
      const creeping = rig.glide() < 24;
      const was = where();
      rig.update(creeping ? 1 / 24 : 1 / 60);
      if (!creeping) quick++;
      else if (quick) {
        slow++;
        where().forEach(([x, y], i) => (worst = Math.max(worst, Math.hypot(x - was[i]![0], y - was[i]![1]))));
      }
    }
    expect(rig.settled).toBe(true);
    expect(worst).toBeLessThan(1);
    // Et cela vaut la peine : la fin du retour dure.
    expect(slow / 24).toBeGreaterThan(1);
    expect(quick / 60).toBeLessThan(slow / 24 + 4);
  });

  it("la caméra arrive au même endroit, au même moment, à 30, 60 ou 144 images par seconde", () => {
    const at = (hz: number) => {
      const cam = new THREE.PerspectiveCamera(30, 1.6, 1, 90);
      const rig = new CameraRig(cam, { ...SHOT, dist: 24 });
      rig.snap();
      rig.shoot({ target: new THREE.Vector3(4, 0, -2), dist: 9 }, 3);
      for (let k = 1; k <= hz * 0.8; k++) rig.update(1 / hz);
      return cam.position.clone();
    };
    for (const hz of [30, 144]) expect(at(hz).distanceTo(at(60))).toBeLessThan(0.08);
  });

  it("part doucement, ne dépasse pas son but, et finit immobile", () => {
    const cam = new THREE.PerspectiveCamera(30, 1.6, 1, 90);
    const rig = new CameraRig(cam, { ...SHOT, dist: 24 });
    rig.snap();
    rig.update(0);
    const from = cam.position.x;
    rig.shoot({ target: new THREE.Vector3(4, 0, 0.12) }, 3);
    const path: number[] = [];
    for (let k = 0; k < 360; k++) {
      rig.update(1 / 60);
      path.push(cam.position.x - from);
    }
    // Trois images après l'ordre, à peine un frémissement.
    expect(path[2]!).toBeLessThan(0.03);
    expect(Math.max(...path)).toBeLessThan(4.001);
    expect(path.at(-1)!).toBeCloseTo(4, 1);
    expect(rig.settled).toBe(true);
  });
});
