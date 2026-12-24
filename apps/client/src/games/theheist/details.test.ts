import { describe, expect, it, vi } from "vitest";
import { loadMap } from "@tripot/shared/theheist";
import * as THREE from "three";

/* Une affiche, une tache, des briques abîmées : sans mur derrière, cela flotte dans le vide. */

/** Un dessin qui accepte tout et ne dessine rien : seules les places comptent ici. */
const blank: unknown = new Proxy(() => {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : blank), set: () => true, apply: () => blank });
vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => blank }) });
vi.stubGlobal("location", { search: "" });
vi.stubGlobal("localStorage", { getItem: () => null });
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {} }));
const { buildRueDetails } = await import("./details-rue.js");
const { buildCasinoDetails } = await import("./details-casino.js");

describe("les images collées au décor", () => {
  it.each([["rue", buildRueDetails], ["casino", buildCasinoDetails]] as const)("%s : chacune a un mur derrière elle, d'un bord à l'autre", (id, build) => {
    const { space } = loadMap(id);
    const floating = new Set<string>();
    let n = 0;
    build(new THREE.MeshBasicMaterial()).group.traverse((o) => {
      const mesh = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
      // Les images collées sont les seules peintes d'une planche et tirées vers l'avant.
      if (!mesh.isMesh || !mesh.material.polygonOffset || !mesh.material.map) return;
      const [p, q] = [mesh.geometry.attributes.position!, mesh.geometry.attributes.normal!];
      for (let i = 0; i < p.count; i += 6) {
        const [nx, ny] = [q.getX(i), -q.getZ(i)];
        if (Math.abs(nx) + Math.abs(ny) < 0.5) continue; // au sol
        const [a, b] = [new THREE.Vector3().fromBufferAttribute(p, i), new THREE.Vector3().fromBufferAttribute(p, i + 2)];
        // L'étiquette d'un sac ou d'un chariot tient à ce qui la porte, dessiné sans volume.
        if (Math.hypot(a.x - b.x, a.z - b.z) < 0.5) continue;
        n++;
        const [x, y, z] = [(a.x + b.x) / 2, -(a.z + b.z) / 2, (a.y + b.y) / 2];
        for (const k of [-0.45, 0, 0.45]) {
          const [px, py] = [x + (b.x - a.x) * k, y - (b.z - a.z) * k];
          const gap = space.ray(px + nx * 0.02, py + ny * 0.02, z, px - nx * 0.6, py - ny * 0.6, z, false);
          if (gap > 0.5) floating.add(`${x.toFixed(2)} ; ${y.toFixed(2)} ; ${z.toFixed(2)}`);
        }
      }
    });
    expect(n).toBeGreaterThan(20);
    expect([...floating]).toEqual([]);
  });
});
