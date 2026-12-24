import * as THREE from "three";
import { loadModel } from "../common/models/glb.js";
import { modelMaterial } from "../common/models/material.js";
import { buildCasinoLointain, type CasinoLointain } from "./lointain-casino.js";
import { buildMetroLointain, type MetroLointain } from "./lointain-metro.js";
import { buildRueLointain, type RueLointain } from "./lointain-rue.js";
import { newRoom } from "./salle/plan.js";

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

const CASINO: Record<string, Spot[]> = (() => {
  // Un plafond de 8 × 6 caissons sous les poutres du lieu ; la verrière en remplace douze, au-dessus de la grande salle.
  const cells: Spot[] = [];
  for (let i = 0; i < 8; i++) for (let j = 0; j < 6; j++) if (i < 2 || i > 5 || j < 2 || j > 4) cells.push([0.6 + 5.6 * (i + 0.5), 0.6 + 5.06 * (j + 0.5), 6.5, S]);
  const k = 5.06 / 5.6;
  const along = (n: number, f: (i: number) => Spot): Spot[] => Array.from({ length: n }, (_, i) => f(i));
  return {
    fond_caisson: cells,
    fond_verriere: [[23, 0.6 + 5.06 * 3.5, 6.46, S]],
    fond_corniche: [
      ...along(8, (i): Spot => [0.6 + 5.6 * (i + 0.5), 0.81, 5.75, N]), ...along(8, (i): Spot => [0.6 + 5.6 * (i + 0.5), 30.74, 5.75, S]),
      ...along(6, (j): Spot => [0.81, 0.6 + 5.06 * (j + 0.5), 5.75, E, k]), ...along(6, (j): Spot => [45.19, 0.6 + 5.06 * (j + 0.5), 5.75, W, k]),
    ],
    // À l'étage, au-dessus de la hauteur des objets, entre les cloisons et les vitrines.
    fond_baie: [[7, 0.72, 4.5, N], [15, 0.72, 4.5, N], [31, 0.72, 4.5, N], [39, 0.72, 4.5, N], [0.72, 8, 4.5, E], [0.72, 24, 4.5, E], [45.28, 11, 4.5, W], [45.28, 26.4, 4.5, W]],
    fond_nez: [
      ...along(4, (i): Spot => [12 + 5.5 * (i + 0.5), 8.22, 2.99, N]), ...along(4, (i): Spot => [12 + 5.5 * (i + 0.5), 27.78, 2.99, S]),
      ...along(3, (j): Spot => [12.22, 8.15 + 5.8 * (j + 0.5), 2.99, E, 5.8 / 5.5]), ...along(3, (j): Spot => [33.78, 10.5 + 5.8 * (j + 0.5), 2.99, W, 5.8 / 5.5]),
    ],
    fond_bar: [[45.23, 14.4, 1.05, W], [45.23, 18.4, 1.05, W]],
  };
})();

const METRO: Record<string, Spot[]> = {
  // Dix travées de voûte, du mur des billets (y = 6,3) au couloir technique (y = 25). Elle tient sous les poutres, à 8 m.
  fond_voute: Array.from({ length: 10 }, (_, k): Spot => [0.6 + 5.48 * (k + 0.5), 15.65, 4.6, E]),
  fond_tympan: [[0.72, 15.65, 4.6, E], [55.28, 15.65, 4.6, W]],
  fond_chapiteau: [...[6, 14.6, 41.4, 50].map((x): Spot => [x, 9.75, 5.75, E]), ...[8, 15, 41, 49].map((x): Spot => [x, 20.95, 5.75, E])],
  fond_tuyaux: Array.from({ length: 10 }, (_, k): Spot => [0.6 + 5.48 * (k + 0.5), 28.28, 3.62, S]),
  fond_direction: [[11, 11.5, 4.4, E], [45, 11.5, 4.4, E], [11, 19.8, 4.4, E], [45, 19.8, 4.4, E]],
};

/** Tous les modules GLB d'arrière-plan, pour les charger d'avance (la rue utilise son lointain hybride WebP + 3D). */
export const backdropModels = (): string[] => [...Object.keys(CASINO), ...Object.keys(METRO)];
/** Ce que la nouvelle salle apporte avec elle. */
const BUILT_IN = new Set(["fond_caisson", "fond_verriere", "fond_nez", "fond_voute", "fond_tympan", "fond_chapiteau", "fond_tuyaux", "fond_direction"]);
const SPOTS: Record<Exclude<MapId, "rue">, Record<string, Spot[]>> = { casino: CASINO, metro: METRO };
/** Ce qui couvre le lieu : à cacher avec les plafonds pour les vues d'en haut. */
const ROOF = new Set(["fond_caisson", "fond_verriere", "fond_voute"]);

export interface Backdrop {
  group: THREE.Group;
  roofs: THREE.Group;
  setLow?(low: boolean): void;
  update?(sec: number): void;
  dispose?(): void;
}

const q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Charge et pose l'arrière-plan d'un lieu. `inside` : la matière du lieu, pour les intérieurs.
 * La rue utilise le lointain hybride chaud (cran haut/moyen) et les cartes Blender (cran bas),
 * avec bascule à la volée via `setLow`.
 */
export async function loadBackdrop(id: MapId, inside?: THREE.Material, low = false): Promise<Backdrop> {
  if (id === "rue") {
    const group = new THREE.Group();
    const roofs = new THREE.Group();
    let curLow = low;
    let disposed = false;
    let active: RueLointain | null = await buildRueLointain("hybride_chaud", low);
    group.add(active.group);
    let switching = 0;
    return {
      group,
      roofs,
      setLow(next: boolean): void {
        if (next === curLow || disposed) return;
        curLow = next;
        const seq = ++switching;
        void buildRueLointain("hybride_chaud", next).then((built) => {
          if (disposed || seq !== switching) return built.dispose();
          if (active) {
            group.remove(active.group);
            active.dispose();
          }
          active = built;
          group.add(built.group);
        });
      },
      update(sec: number): void {
        active?.update(sec);
      },
      dispose(): void {
        disposed = true;
        switching++;
        if (active) {
          group.remove(active.group);
          active.dispose();
          active = null;
        }
      },
    };
  }
  const out: Backdrop = { group: new THREE.Group(), roofs: new THREE.Group() };
  const mat = inside ?? modelMaterial();
  const glbMeshes: THREE.InstancedMesh[] = [];
  let extra: CasinoLointain | MetroLointain | null = null;
  await Promise.all([
    ...Object.entries(SPOTS[id]).filter(([name]) => !(newRoom(id) && BUILT_IN.has(name))).map(async ([name, spots]) => {
      const model = await loadModel(`theheist/${name}`).catch(() => null);
      const geo = model?.parts.get(name);
      if (!geo) return;
      const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
      const m = new THREE.Matrix4();
      spots.forEach(([x, y, z, dir, sx = 1, sy = 1, sz = 1], k) => mesh.setMatrixAt(k, m.compose(new THREE.Vector3(x, z, -y), q.setFromAxisAngle(UP, dir + Math.PI / 2), new THREE.Vector3(sx, sy, sz))));
      mesh.computeBoundingSphere();
      mesh.matrixAutoUpdate = false;
      mesh.name = name;
      mesh.userData.fixed = true;
      mesh.userData.flush = 0.4;
      glbMeshes.push(mesh);
      (ROOF.has(name) ? out.roofs : out.group).add(mesh);
    }),
    id === "casino"
      ? buildCasinoLointain(low)
          .then((far) => {
            extra = far;
            out.group.add(far.group);
            out.roofs.add(far.roofs);
          })
          .catch(() => null)
      : buildMetroLointain(mat, low)
          .then((far) => {
            extra = far;
            out.group.add(far.group);
          })
          .catch(() => null),
  ]);
  out.setLow = (next: boolean): void => extra?.setLow(next);
  out.update = (sec: number): void => extra?.update(sec);
  out.dispose = (): void => {
    for (const o of glbMeshes) {
      o.geometry.dispose();
      if (o.material !== inside) (o.material as THREE.Material).dispose();
      o.dispose();
    }
    extra?.dispose();
    extra = null;
  };
  return out;
}

/** Rend les géométries ; la matière du lieu reste à son propriétaire. */
export function disposeBackdrop(b: Backdrop, inside?: THREE.Material): void {
  if (b.dispose) return b.dispose();
  for (const o of [...b.group.children, ...b.roofs.children] as THREE.InstancedMesh[]) {
    o.geometry.dispose();
    if (o.material !== inside) (o.material as THREE.Material).dispose();
    o.dispose();
  }
}
