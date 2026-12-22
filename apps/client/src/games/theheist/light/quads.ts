import * as THREE from "three";

/** Géométrie sans sommets propres : le shader les tire de leur numéro. */
export function blank(n: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  return g;
}
export function quads(to: number[] | Float32Array, from: number[] | Float32Array, at: number[] | Float32Array): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(12), 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  for (const [name, list] of [["aTo", to], ["aFrom", from], ["aAt", at]] as const) g.setAttribute(name, new THREE.InstancedBufferAttribute(list instanceof Float32Array ? list : Float32Array.from(list), 4));
  g.instanceCount = to.length / 4;
  return g;
}
