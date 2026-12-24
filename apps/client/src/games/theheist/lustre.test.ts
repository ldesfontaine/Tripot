import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { FALL, loadMap } from "@tripot/shared/theheist";
import { Lustre } from "./lustre.js";

describe("le grand lustre", () => {
  const { own } = loadMap("casino").def;
  const hung = (): { lustre: Lustre; high: () => number } => {
    const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), 2);
    mesh.name = "lustre";
    [[own!.x, own!.y], [30, 20]].forEach(([x, y], i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(1.5, 1.5, 1.5).setPosition(x!, own!.z, -y!)));
    const at = new THREE.Matrix4();
    return { lustre: new Lustre(own!, new THREE.Group().add(mesh)), high: () => (mesh.getMatrixAt(0, at), at.elements[13]!) };
  };

  it("touche le sol au moment où les règles le brisent, pas après", () => {
    const { lustre, high } = hung();
    lustre.frame(false, 1 / 60);
    expect(high()).toBeCloseTo(own!.z, 5);
    lustre.drop();
    for (let t = 1; t < FALL; t++) lustre.frame(false, 1 / 60);
    expect(high()).toBeGreaterThan(0.2);
    expect(high()).toBeLessThan(0.8);
    lustre.frame(true, 1 / 60);
    expect(high()).toBeLessThan(0.15);
  });

  it("une manche neuve le raccroche ; qui arrive en cours le trouve par terre", () => {
    const { lustre, high } = hung();
    lustre.frame(true, 1 / 60);
    expect(high()).toBeLessThan(0.15);
    lustre.frame(false, 1 / 60);
    expect(high()).toBeCloseTo(own!.z, 5);
  });
});
