import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { buildingGeometries } from "./buildings.js";

vi.stubGlobal("location", { search: "" });
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {} }));

it("un bâtiment de l'atelier entre dans le même lot que ceux dessinés ici, quoi que son fichier porte de plus", async () => {
  const { plainPaint } = await import("./tiles.js");
  const drawn = plainPaint(buildingGeometries()[0]!);
  const model = buildingGeometries()[1]!;
  const n = model.attributes.position!.count;
  for (const extra of ["tint", "kind", "de-demain"]) model.setAttribute(extra, new THREE.BufferAttribute(new Float32Array(n), 1));
  expect(Object.keys(plainPaint(model).attributes).sort()).toEqual(Object.keys(drawn.attributes).sort());
});
