import * as THREE from "three";
import { GATES, LADDER, PLATFORM, POSTS, TRACK, bacKind, bacTurn, carTurn, type Bac, type MapDef, type Solid } from "@tripot/shared/theheist";
import { assemble, box, rod } from "../common/three/shapes.js";
import { model, part } from "./objects.js";
import { covered, newRoom } from "./salle/plan.js";

/*
 * Mobilier fixe : les pièces de l'atelier posées aux places que fixe la map. Chaque modèle est instancié,
 * un appel de dessin par modèle. Le volume simple qu'il remplace reste affiché tant qu'il n'est pas arrivé.
 */

export interface Piece {
  x: number;
  y: number;
  z: number;
  /** Rotation autour de la verticale : 0 = largeur d'ouest en est, avant vers le sud. */
  rot: number;
  scale?: [number, number, number];
  color?: number;
}
export interface Lot {
  /** Modèle de l'atelier, ou `voiture`, dessinée ici. */
  model: string;
  /** Pièce du modèle ; la première sinon. */
  node?: string;
  /** Pièce allégée du même modèle, pour le cran bas. */
  light?: string;
  /** Volumes de la map que ce lot remplace. */
  look?: string;
  pieces: Piece[];
}

const N = Math.PI;
const E = Math.PI / 2;
const W = -Math.PI / 2;
const long = (s: Solid): boolean => s.hw >= s.hd;

/** Une file de modules de `size` mètres, étirés pour tomber juste. */
function run(s: Solid, size: number, height: number, tall: number): Piece[] {
  const len = Math.max(s.hw, s.hd) * 2;
  const n = Math.max(1, Math.round(len / size));
  return Array.from({ length: n }, (_, i) => {
    const at = -len / 2 + (len * (i + 0.5)) / n;
    return { x: s.x + (long(s) ? at : 0), y: s.y + (long(s) ? 0 : at), z: s.z0, rot: long(s) ? 0 : E, scale: [len / n / size, tall / height, 1] };
  });
}

/** Les gaines et galeries du lieu, en éléments de deux mètres étirés pour tomber juste. */
const ducts = (def: MapDef): Piece[] =>
  (def.ducts ?? []).flatMap(([x0, y0, x1, y1]) => {
    const along = x1 - x0 > y1 - y0;
    const len = along ? x1 - x0 : y1 - y0;
    const n = Math.max(1, Math.round(len / 2));
    return Array.from({ length: n }, (_, i): Piece => {
      const at = (len * (i + 0.5)) / n;
      return { x: along ? x0 + at : (x0 + x1) / 2, y: along ? (y0 + y1) / 2 : y0 + at, z: 0, rot: along ? E : 0, scale: [1, 1, len / n / 2] };
    });
  });

/** Façades de la rue : numéro du modèle, position le long du mur, mur. */
export const FRONTS: { kind: 1 | 2 | 3; x: number; y: number; rot: number }[] = [
  ...([[1, 3], [2, 7], [3, 11], [2, 37], [1, 41], [3, 45]] as const).map(([kind, x]) => ({ kind, x, y: 3.72, rot: N })),
  ...([[3, 7], [1, 11]] as const).map(([kind, y]) => ({ kind, x: 0.32, y, rot: E })),
  ...([[2, 7], [3, 11]] as const).map(([kind, y]) => ({ kind, x: 47.68, y, rot: W })),
];

const CARS = [0x4d7a5e, 0xa8483c, 0xcfa042, 0x5c7f96];

export function lots(def: MapDef): Lot[] {
  const room = newRoom(def.id);
  const of = (look: string): Solid[] => def.solids.filter((s) => s.look === look && !(room && covered(s, def.id)));
  // Les rideaux de fer, baissés ou à demi : les lames du passe-plat, à la taille du passage.
  const shutters: Lot = { model: "passe_plat", node: "ferme", look: "rideau", pieces: of("rideau").map((s) => ({ x: s.x, y: s.y, z: s.z0, rot: long(s) ? 0 : E, scale: [(Math.max(s.hw, s.hd) * 2) / 1.4, s.z1 - s.z0, 1], color: { rue: 0x6f7a80, casino: 0x9a3441, metro: 0x41729a }[def.id] })) };
  // Une échelle dans chaque trou de plancher, fixée à son bord, l'avant vers celui qui monte. Trop haute de peu, son pied s'enfonce dans le sol.
  const ladders: Lot = {
    model: "echelle", node: "h360", look: "echelle",
    pieces: def.ladders.map((l) => ({ x: l.x + Math.cos(l.dir) * LADDER.edge, y: l.y + Math.sin(l.dir) * LADDER.edge, z: l.z1 - 3.6, rot: l.dir - Math.PI / 2 })),
  };
  if (def.id === "rue") {
    const street: Lot[] = [
      ladders,
      ...(shutters.pieces.length ? [shutters] : []),
      { model: "fourgon", look: "fourgon", pieces: of("fourgon").map((s) => ({ x: s.x, y: s.y, z: 0, rot: 0 })) },
      { model: "voiture", look: "voiture", pieces: of("voiture").map((s, i) => ({ x: s.x, y: s.y, z: 0, rot: carTurn(i) * E, color: CARS[i % CARS.length]! })) },
      { model: "auvent", look: "auvent", pieces: of("auvent").flatMap((s) => run({ ...s, z0: 2.5 }, 3, 1, 1).map((p) => ({ ...p, y: 12.42 }))) },
      ...([["l16", 1.6, 0, 1.9], ["l20", 2, 1.9, 2.3], ["l28", 2.8, 2.3, 9]] as const).map(([node, size, from, to]) => ({
        model: "palissade", node, look: "palissade",
        pieces: of("palissade").filter((s) => Math.max(s.hw, s.hd) * 2 >= from && Math.max(s.hw, s.hd) * 2 < to).map((s, i): Piece => ({ x: s.x, y: s.y, z: 0, rot: (long(s) ? 0 : E) + (i % 2 ? N : 0), scale: [(Math.max(s.hw, s.hd) * 2) / size, 1, 1] })),
      })),
      { model: "planche", look: "planche", pieces: of("planche").map((s) => ({ x: s.x, y: s.y, z: s.z0, rot: 0, scale: [(s.hw * 2) / 3.3, 1, 1] })) },
      { model: "echafaudage", node: "rue", look: "echafaud", pieces: [{ x: 18.175, y: 23.7, z: 0, rot: 0 }] },
      { model: "lampadaire", look: "lampadaire", pieces: POSTS.map(([x, y]) => ({ x, y, z: 0, rot: 0 })) },
      // Les façades refaites n'ont plus besoin de leurs modules.
      ...(room ? [] : ([1, 2, 3] as const)).map((k) => ({ model: `facade_${k}`, look: `front${k}`, pieces: FRONTS.filter((f) => f.kind === k).map((f) => ({ ...f, z: 0 })) })),
    ];
    return room ? street.filter((l) => l.pieces.length) : street;
  }
  if (def.id === "casino")
    return [
      ladders,
      ...(shutters.pieces.length ? [shutters] : []),
      // Dans la salle refaite, un coffrage de boiserie : dedans comme dehors, le modèle le dessine.
      ...(room ? [] : [{ model: "conduit", node: "droit", light: "droit_bas", pieces: ducts(def) }]),
      { model: "table_roulette", look: "roulette", pieces: of("roulette").map((s, i) => ({ x: s.x, y: s.y, z: 0, rot: i * 2.1 })) },
      { model: "table_cartes", look: "tapis", pieces: of("tapis").map((s, i) => ({ x: s.x, y: s.y, z: 0, rot: long(s) ? (i % 2 ? N : 0) : E })) },
      { model: "rampe", node: "rampe", light: "rampe_basse", look: "rail", pieces: of("rail").flatMap((s) => run(s, 2.4, 1, 0.9)) },
      // Deux ordres superposés : une colonne par étage, comme la salle.
      { model: "colonne", look: "colonne", pieces: of("colonne").flatMap((s): Piece[] => (s.z0 > 0 ? [{ x: s.x, y: s.y, z: s.z0, rot: 0, scale: [1.4, (s.z1 - s.z0) / 3.2, 1.4] }] : [0, 3.6].map((z) => ({ x: s.x, y: s.y, z, rot: 0, scale: [0.9, 3.6 / 3.2, 0.9] })))) },
      { model: "lustre", pieces: room ? [] : LUSTRES.map(([x, y, z, k]) => ({ x, y, z, rot: x, scale: [k, k, k] })) },
    ];
  const bacs = of("bac");
  const bacBase: Record<Bac, number> = { banc_plein: 1.6, armoire_quai: 1.4, caisse_chantier: 1.5 };
  const panneaux = of("panneau");
  const caissons = of("caisson");
  const all: Lot[] = [
    ...(shutters.pieces.length ? [shutters] : []),
    ladders,
    // Les galeries sous les quais : de la tôle, tronçon par tronçon ; les coudes restent en béton.
    { model: "conduit", node: "droit", light: "droit_bas", pieces: ducts(def) },
    { model: "portique", look: "portique", pieces: GATES.flatMap((x) => [0, 1, 2].map((k) => ({ x: x + k * 1.6, y: 6.15, z: PLATFORM, rot: 0, scale: [1.46, 1, 1] as [number, number, number] }))) },
    ...(["banc_plein", "armoire_quai", "caisse_chantier"] as const).map((node) => ({
      model: "mobilier_metro", node, look: "bac",
      pieces: bacs.filter((s) => bacKind(s) === node).map((s): Piece => ({ x: s.x, y: s.y, z: s.z0, rot: bacTurn(s) * E, scale: [(Math.max(s.hw, s.hd) * 2) / bacBase[node], s.z1 - s.z0, (Math.min(s.hw, s.hd) * 2) / 0.6] })),
    })),
    {
      model: "mobilier_metro", node: "etabli_tech", look: "caisson",
      pieces: caissons.filter((s) => s.z1 - s.z0 < 1.4).map((s): Piece => ({ x: s.x, y: s.y, z: s.z0, rot: 0, scale: [(s.hw * 2) / 3, (s.z1 - s.z0) / 1.2, (s.hd * 2) / 1.2] })),
    },
    {
      model: "mobilier_metro", node: "armoire_tech", look: "caisson",
      pieces: caissons.filter((s) => s.z1 - s.z0 >= 1.4).flatMap((s) => run(s, 1.8, 1.7, s.z1 - s.z0).map((p): Piece => ({ ...p, scale: [p.scale![0], p.scale![1], (Math.min(s.hw, s.hd) * 2) / 0.8] }))),
    },
    {
      model: "mobilier_metro", node: "panneau_cible", look: "panneau",
      pieces: panneaux.filter((s) => s.z0 > PLATFORM + 0.5).map((s): Piece => ({ x: s.x, y: s.y, z: s.z0, rot: long(s) ? 0 : E, scale: [(Math.max(s.hw, s.hd) * 2) / 1.32, (s.z1 - s.z0) / 0.98, 1] })),
    },
    {
      model: "mobilier_metro", node: "panneau_couloir", look: "panneau",
      pieces: panneaux.filter((s) => s.z0 <= PLATFORM + 0.5 && s.y > 25).map((s): Piece => ({ x: s.x, y: s.y, z: s.z0, rot: long(s) ? 0 : E, scale: [(Math.max(s.hw, s.hd) * 2) / 1.5, (s.z1 - s.z0) / 2.1, 1] })),
    },
    {
      model: "mobilier_metro", node: "panneau_quai_s", look: "panneau",
      pieces: panneaux.filter((s) => s.z0 <= PLATFORM + 0.5 && s.y <= 25 && Math.max(s.hw, s.hd) * 2 < 2.2).map((s): Piece => ({ x: s.x, y: s.y, z: s.z0, rot: long(s) ? 0 : E, scale: [(Math.max(s.hw, s.hd) * 2) / 1.78, (s.z1 - s.z0) / 2.1, 1] })),
    },
    {
      model: "mobilier_metro", node: "panneau_quai", look: "panneau",
      pieces: panneaux.filter((s) => s.z0 <= PLATFORM + 0.5 && s.y <= 25 && Math.max(s.hw, s.hd) * 2 >= 2.2).map((s): Piece => ({ x: s.x, y: s.y, z: s.z0, rot: long(s) ? 0 : E, scale: [(Math.max(s.hw, s.hd) * 2) / 2.8, (s.z1 - s.z0) / 2.1, 1] })),
    },
  ];
  // La station refaite apporte ses galeries, ses portillons et ses meubles.
  return room ? all.filter((l) => l.pieces.length && l.model !== "conduit" && l.model !== "portique") : all;
}
/** Lustres du casino : x, y, bas, taille. */
export const LUSTRES: readonly [number, number, number, number][] = [[23, 14.4, 4.6, 1.5], [23, 21.6, 4.6, 1.5], [17.2, 14.2, 4.4, 1], [29.2, 20.8, 4.4, 1], [17.2, 21, 4.4, 1], [29.2, 14.8, 4.4, 1]];

/** Les trois voitures de la rame, dans le repère de la station. */
export const WAGONS: Piece[] = [0, 1, 2].map((k) => ({ x: TRACK.x0 + 9 + k * 16, y: 15.5, z: PLATFORM - 0.42, rot: k === 2 ? 0 : N }));

/** Berline compacte : 4,20 × 1,80 × 1,40 m, avant vers +X. La carrosserie prend la couleur de l'instance. */
export function car(): THREE.BufferGeometry {
  const body = new THREE.Shape();
  body.moveTo(-2.06, 0.34).lineTo(-2.08, 0.74).quadraticCurveTo(-2.06, 0.86, -1.9, 0.88).lineTo(0.96, 0.88).quadraticCurveTo(1.9, 0.82, 2.04, 0.66).lineTo(2.07, 0.34);
  // Passages de roues.
  body.lineTo(1.72, 0.3).absarc(1.32, 0.32, 0.4, 0, Math.PI, false).lineTo(-0.9, 0.3).absarc(-1.3, 0.32, 0.4, 0, Math.PI, false).lineTo(-2.06, 0.34);
  const cabin = new THREE.Shape();
  cabin.moveTo(-1.72, 0.84).lineTo(-1.36, 1.28).quadraticCurveTo(-1.28, 1.36, -1.1, 1.37).lineTo(0.1, 1.37).quadraticCurveTo(0.28, 1.36, 0.4, 1.26).lineTo(1.02, 0.84).lineTo(-1.72, 0.84);
  const pull = (s: THREE.Shape, w: number, bevel: number): THREE.BufferGeometry => new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: true, bevelSize: bevel * 0.6, bevelOffset: -bevel * 0.6, bevelThickness: bevel, bevelSegments: 2, curveSegments: 7 }).translate(0, 0, -w / 2 + bevel);
  const own = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
    (g.attributes.tint!.array as Float32Array).fill(1);
    return g;
  };
  const glassSide = new THREE.Shape();
  glassSide.moveTo(-1.42, 0.9).lineTo(-1.16, 1.24).lineTo(0.12, 1.24).lineTo(0.26, 1.18).lineTo(0.72, 0.9).lineTo(-1.42, 0.9);
  const wheel = (x: number, z: number): THREE.BufferGeometry[] => [part(rod(0.31, 0.2, 18).rotateX(Math.PI / 2), 0x222428, [x, 0.31, z]), part(rod(0.18, 0.22, 12).rotateX(Math.PI / 2), 0xb9bec2, [x, 0.31, z])];
  const tilt = (g: THREE.BufferGeometry, a: number): THREE.BufferGeometry => g.rotateZ(a);
  return assemble(
    [
      own(part(pull(body, 1.78, 0.08), 0xffffff)),
      own(part(pull(cabin, 1.5, 0.07), 0xf4f4f4)),
      part(pull(glassSide, 1.53, 0.01), 0x25323c),
      own(part(box(0.07, 0.42, 1.55, 0.01), 0xf4f4f4, [-0.42, 1.06, 0])),
      part(tilt(box(0.72, 0.02, 1.3, 0.008), -0.6), 0x25323c, [0.735, 1.075, 0]),
      part(tilt(box(0.5, 0.02, 1.26, 0.008), 0.885), 0x25323c, [-1.57, 1.075, 0]),
      part(box(0.1, 0.13, 1.7, 0.03), 0x34383d, [2.05, 0.4, 0]),
      part(box(0.1, 0.13, 1.7, 0.03), 0x34383d, [-2.05, 0.42, 0]),
      ...[-0.62, 0.62].flatMap((z) => [part(box(0.06, 0.12, 0.3, 0.02), 0xfff0cc, [2.02, 0.62, z], 0.55), part(box(0.05, 0.14, 0.24, 0.02), 0xa8241c, [-2.07, 0.68, z], 0.35), part(box(0.16, 0.1, 0.09, 0.02), 0x34383d, [0.72, 0.96, z * 1.5])]),
      ...[1.32, -1.3].flatMap((x) => [-0.78, 0.78].flatMap((z) => wheel(x, z))),
    ].map((g) => (g.index ? g.toNonIndexed() : g)),
  );
}

const p3 = new THREE.Vector3();
const q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const k3 = new THREE.Vector3();
const m = new THREE.Matrix4();
const tone = new THREE.Color();

export function place(geo: THREE.BufferGeometry, mat: THREE.Material, pieces: Piece[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, pieces.length);
  pieces.forEach((p, i) => {
    mesh.setMatrixAt(i, m.compose(p3.set(p.x, p.z, -p.y), q.setFromAxisAngle(UP, p.rot), k3.set(...(p.scale ?? [1, 1, 1]))));
    if (p.color !== undefined) mesh.setColorAt(i, tone.setHex(p.color));
  });
  mesh.computeBoundingSphere();
  mesh.receiveShadow = true;
  return mesh;
}

/** Pose tout le mobilier. `ready(look)` : ce volume simple peut disparaître. */
export async function furnish(def: MapDef, mat: THREE.Material, add: (o: THREE.Object3D) => void, ready: (look: string) => void): Promise<void> {
  await Promise.all(
    lots(def).map(async (l) => {
      if (!l.pieces.length) return;
      const parts = l.model === "voiture" ? null : await model(l.model);
      const geo = l.model === "voiture" ? car() : l.node ? parts?.get(l.node) : parts?.values().next().value;
      if (!geo) return;
      const mesh = place(geo, mat, l.pieces);
      mesh.name = l.model;
      if (l.look?.startsWith("front")) mesh.userData.flush = 0.45;
      const light = l.light && parts?.get(l.light);
      if (light) mesh.userData.light = light;
      add(mesh);
      if (l.look) ready(l.look);
    }),
  );
}
