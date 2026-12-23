import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { MAP_IDS, PROPS, loadMap, train, type Torch } from "@tripot/shared/theheist";
import type { TorchMaps as Maps } from "./torches.js";

// Les réglages d'affichage lisent la page : un minimum suffit ici.
const kept = new Map<string, string>();
beforeAll(() => {
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) } });
});
const torch = (o: Partial<Torch> = {}): Torch => ({ slot: 0, x: 10, y: 10, z: 1.4, yaw: 0, pitch: 0, range: 14, cos: Math.cos(0.244), power: 1, ...o });
const views = (m: Maps) => (m as unknown as { views: { things: THREE.InstancedMesh[]; scene: THREE.Scene }[] }).views;

describe("cartes d'ombres des torches", () => {
  it("le décor d'un lieu tient en un maillage léger", async () => {
    const { TorchMaps } = await import("./torches.js");
    for (const id of MAP_IDS) {
      const { def } = loadMap(id);
      const m = new TorchMaps(def, train());
      const wall = views(m)[0]!.scene.children[0] as THREE.Mesh;
      expect(wall.geometry.getAttribute("position").count / 3).toBeLessThan(6000);
      m.dispose();
    }
  });

  it("n'y passent que les objets du cône, en deux formes simples au cran bas", async () => {
    const { TorchMaps } = await import("./torches.js");
    const { def } = loadMap("casino");
    const m = new TorchMaps(def, []);
    m.detail(512, true);
    const at = (x: number, y: number) => new THREE.Matrix4().makeTranslation(x, 0, -y);
    const crate = PROPS.findIndex((p) => !p.round);
    const drum = PROPS.findIndex((p) => p.round);
    m.cast(crate, at(15, 10));
    m.cast(crate, at(5, 10));
    m.cast(drum, at(16, 10.4));
    m.cast(drum, at(15, 16));
    (m as unknown as { fill(v: unknown, t: Torch): void }).fill(views(m)[0], torch());
    expect(views(m)[0]!.things.map((o) => o.count)).toEqual([1, 1]);
    m.dispose();
  });
});

describe("réglage de luminosité", () => {
  it("une valeur trafiquée reste dans les bornes", async () => {
    const { BRIGHT, brightness } = await import("./eye.js");
    for (const [v, want] of [["50", BRIGHT.max], ["-3", BRIGHT.min], ["rien", BRIGHT.base], ["1.2", 1.2]] as const) {
      kept.set("tripot.theheist.luminosite", v);
      expect(brightness.get()).toBe(want);
    }
  });
});
