import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Backdrop, bedDepth, planeDepth } from "./backdrop.js";

const camera = (pitch: number, dist: number, pan = 0): THREE.PerspectiveCamera => {
  const c = new THREE.PerspectiveCamera(30, 1.6, 1, 90);
  c.position.set(0.8, Math.sin(pitch) * dist, Math.cos(pitch) * dist);
  c.lookAt(0, 0, 0.12);
  if (pan) c.setViewOffset(1600, 1000, pan, -pan / 2, 1600, 1000);
  c.updateMatrixWorld();
  return c;
};

describe("le décor gardé en image", () => {
  it("retrouve la profondeur de l'eau partout à l'écran", () => {
    for (const c of [camera(1.09, 31), camera(0.76, 24, 84), camera(1.3, 18, -40)])
      for (const height of [0, 0.05])
        for (const [x, z] of [[0, 0], [5, -3], [-6, 4], [2.2, 3.9]] as const) {
          const p = new THREE.Vector3(x, height, z).project(c);
          const k = planeDepth(c, height);
          expect(k.x * (p.x / 2 + 0.5) + k.y * (p.y / 2 + 0.5) + k.z).toBeCloseTo(p.z / 2 + 0.5, 6);
        }
  });

  it("l'eau passe devant la photo partout dans le pixel, même quand l'image en a peu ; ce qui est à cinq centimètres dessous reste derrière elle", () => {
    for (const c of [camera(1.09, 31), camera(0.76, 24, 84), camera(1.3, 18, -40)])
      for (const [w, h] of [[424, 265], [849, 530], [1442, 901], [2880, 1800]] as const) {
        const water = planeDepth(c, 0);
        const bed = bedDepth(c, 0, w, h);
        const at = (k: THREE.Vector3, x: number, y: number): number => (k.x * x) / w + (k.y * y) / h + k.z;
        for (const [px, py] of [[0.2, 0.3], [0.5, 0.5], [0.8, 0.7]] as const) {
          const [x, y] = [Math.floor(w * px) + 0.5, Math.floor(h * py) + 0.5];
          // Les quatre essais du lissage, autour du centre où la photo a pris sa profondeur.
          for (const [dx, dy] of [[-0.125, -0.375], [0.375, -0.125], [-0.375, 0.125], [0.125, 0.375]] as const) expect(at(bed, x, y), `${w} × ${h}`).toBeGreaterThan(at(water, x + dx, y + dy) + 1e-7);
          if (w > 800) expect(at(bed, x, y)).toBeLessThan(at(planeDepth(c, -0.05), x, y));
        }
      }
  });

  it("rien ne se perd : la caméra du plateau voit encore ce qui vit, et les lampes éclairent les deux", () => {
    const scene = new THREE.Scene();
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial());
    const fleet = new THREE.Group().add(new THREE.Mesh(), new THREE.Mesh());
    const lamp = new THREE.PointLight();
    const land = new THREE.Mesh();
    scene.add(sea, fleet, lamp, land);
    const b = new Backdrop(scene, { surface: sea, things: [fleet] });
    const c = camera(1, 20);
    Backdrop.open(c);
    const seen = (): string[] => {
      const out: string[] = [];
      scene.traverse((o) => o.visible && o.layers.test(c.layers) && out.push(o === sea ? "eau" : o === land ? "terre" : o === lamp ? "lampe" : fleet.children.includes(o) ? "bateau" : ""));
      return out.filter(Boolean).sort();
    };
    expect(seen()).toEqual(["bateau", "bateau", "eau", "lampe", "terre"]);
    const own = sea.material;
    b.capture(c, 64, 40, false, () => {
      expect(seen()).toEqual(["eau", "lampe", "terre"]);
      // À la place de l'eau, un trou : la photo sait où elle passera.
      expect(sea.material).not.toBe(own);
    });
    expect(sea.material).toBe(own);
    // La zone à refaire contient toute l'eau, et tient dans l'image.
    const { x, y, z, w } = b.area;
    for (const at of [[-0.5, -0.5], [0.5, 0.5], [0.5, -0.5]] as const) {
      const v = new THREE.Vector3(at[0], at[1], 0).project(c);
      expect(v.x / 2 + 0.5 > x && v.x / 2 + 0.5 < x + z && v.y / 2 + 0.5 > y && v.y / 2 + 0.5 < y + w).toBe(true);
    }
    expect(Math.min(x, y, 1 - x - z, 1 - y - w)).toBeGreaterThanOrEqual(0);
    expect(z * w).toBeLessThan(0.5);
    b.live(c, () => {
      expect(seen()).toEqual(["bateau", "bateau", "eau", "lampe"]);
      expect(own.blending).toBe(THREE.CustomBlending);
    });
    expect(own.blending).toBe(THREE.NormalBlending);
    expect(seen()).toEqual(["bateau", "bateau", "eau", "lampe", "terre"]);
    b.dispose();
    expect(scene.children).toHaveLength(4);
  });
});
