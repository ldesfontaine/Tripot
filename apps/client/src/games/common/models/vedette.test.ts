import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import * as THREE from "three";
import { loadHero } from "./vedette.js";

/* La table de roulette garde sa taille une fois chargée, et ses normales restent des directions. */

const DIR = join(import.meta.dirname, "../../../../public");
it.each(["haut", "bas"] as const)("la table vedette a sa taille : %s", async (cran) => {
  vi.stubGlobal("ProgressEvent", class {});
  vi.stubGlobal("fetch", async (u: string | Request) => {
    const f = join(DIR, new URL(typeof u === "string" ? u : u.url, "http://x").pathname);
    return existsSync(f) ? new Response(readFileSync(f)) : new Response(null, { status: 404 });
  });
  vi.spyOn(THREE.TextureLoader.prototype, "loadAsync").mockResolvedValue(new THREE.Texture() as never);
  vi.spyOn(THREE.FileLoader.prototype, "load").mockImplementation(((u: string, done: (x: ArrayBuffer) => void) => {
    const b = readFileSync(join(DIR, u.split("?")[0]!));
    done(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  }) as never);
  const h = await loadHero("roulette", cran, "laptop");
  const box = new THREE.Box3().setFromBufferAttribute(h.fixe.geometry.attributes.position as THREE.BufferAttribute);
  const size = box.getSize(new THREE.Vector3());
  expect(size.x).toBeGreaterThan(1.5);
  expect(size.x).toBeLessThan(2.6);
  expect(Math.abs(box.min.y)).toBeLessThan(0.02);
  const n = new THREE.Vector3().fromBufferAttribute(h.fixe.geometry.attributes.normal as THREE.BufferAttribute, 5);
  expect(n.length()).toBeCloseTo(1, 1);
  // Relief cuit dans Blender, UV de glTF : le vert se lit à l'envers, sinon le bord du drap part dans le noir.
  for (const m of [h.fixe.material].flat() as THREE.MeshStandardMaterial[]) expect(m.normalScale.y).toBe(-1);
  expect(h.rotor!.geometry.index!.count).toBeGreaterThan(1000);
});
