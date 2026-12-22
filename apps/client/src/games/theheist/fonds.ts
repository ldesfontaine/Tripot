import * as THREE from "three";
import { loadModel } from "../common/models/glb.js";
import { modelMaterial } from "../common/models/material.js";

/*
 * Arrière-plans des trois lieux : hors du jeu, sans collision, un appel de dessin par module. Repère des maps :
 * x est, y nord, z haut ; `dir` est la direction que regarde la façade du module.
 */

type MapId = "rue" | "casino" | "metro";
/** x, y, z, dir, et l'échelle si le module s'étire (largeur, hauteur, profondeur). */
type Spot = readonly [x: number, y: number, z: number, dir: number, sx?: number, sy?: number, sz?: number];

const E = 0;
const N = Math.PI / 2;
const W = Math.PI;
const S = -Math.PI / 2;

const RUE: Record<string, Spot[]> = (() => {
  // Trois façades en alternance au-dessus des murs : 6,5 m au sud, à l'est et à l'ouest, 5 m au nord.
  const out: Record<string, Spot[]> = { fond_immeuble_a: [], fond_immeuble_b: [], fond_immeuble_c: [] };
  const put = (kinds: string, f: (k: number) => Spot) => [...kinds].forEach((k, i) => out[`fond_immeuble_${k}`]!.push(f(i)));
  put("abcabc", (k) => [4 + k * 8, -0.4, 6.4, N]);
  put("cabab", (k) => [-3, 4 + k * 8, 6.4, E]);
  put("bcaba", (k) => [51, 4 + k * 8, 6.4, W]);
  put("ba", (k) => [4 + k * 8, 37, 4.9, S]);
  put("ca", (k) => [36 + k * 8, 37, 4.9, S]);
  return {
    ...out,
    // Au nord, une trouée : le square, puis la tour et les toits du quartier.
    fond_arbre: [[19, 39, 0, S], [24.5, 41.5, 0, E, 1.15, 1.1, 1.15], [29.5, 39.5, 0, N], [22, 47, 0, W, 1.2, 1.25, 1.2], [30.5, 48, 0, S, 1.25, 1.2, 1.25]],
    fond_horloge: [[27, 66, 0, S]],
    fond_toits: [[8, 76, 0, S], [42, 72, 0, S]],
  };
})();

const SPOTS: Record<MapId, Record<string, Spot[]>> = { rue: RUE, casino: {}, metro: {} };
/** Ce qui couvre le lieu : à cacher avec les plafonds pour les vues d'en haut. */
const ROOF = new Set(["fond_caisson", "fond_verriere", "fond_voute"]);

export interface Backdrop {
  group: THREE.Group;
  roofs: THREE.Group;
}

const q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Charge et pose l'arrière-plan d'un lieu. `inside` : la matière du lieu, pour les intérieurs, dont les lampes sont
 * peintes ; dehors, le soleil de la scène suffit. Un module absent est sauté, jamais bloquant.
 */
export async function loadBackdrop(id: MapId, inside?: THREE.Material): Promise<Backdrop> {
  const out: Backdrop = { group: new THREE.Group(), roofs: new THREE.Group() };
  const own = id === "rue" || !inside;
  const mat = own ? modelMaterial() : inside;
  await Promise.all(
    Object.entries(SPOTS[id]).map(async ([name, spots]) => {
      const model = await loadModel(`theheist/${name}`).catch(() => null);
      const geo = model?.parts.get(name);
      if (!geo) return;
      const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
      const m = new THREE.Matrix4();
      spots.forEach(([x, y, z, dir, sx = 1, sy = 1, sz = 1], k) => mesh.setMatrixAt(k, m.compose(new THREE.Vector3(x, z, -y), q.setFromAxisAngle(UP, dir + Math.PI / 2), new THREE.Vector3(sx, sy, sz))));
      mesh.computeBoundingSphere();
      mesh.matrixAutoUpdate = false;
      mesh.name = name;
      (ROOF.has(name) ? out.roofs : out.group).add(mesh);
    }),
  );
  return out;
}

/** Rend les géométries ; la matière du lieu reste à son propriétaire. */
export function disposeBackdrop(b: Backdrop, inside?: THREE.Material): void {
  for (const o of [...b.group.children, ...b.roofs.children] as THREE.InstancedMesh[]) {
    o.geometry.dispose();
    if (o.material !== inside) (o.material as THREE.Material).dispose();
    o.dispose();
  }
}
