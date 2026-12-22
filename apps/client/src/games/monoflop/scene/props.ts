import * as THREE from "three";
import { lerp } from "../../common/three/ease.js";
import { assemble, ball, paint, rod, tube, turned } from "../../common/three/shapes.js";

/*
 * Le petit mobilier du pays : chaque modèle est une seule géométrie légère, plantée par dizaines en
 * instances. Un bloc de 1 = la largeur de sept dixièmes de dalle ; un arbre fait 0,3 à 0,5.
 */

/** Boîte sans arrondi : douze triangles, assez pour un meuble vu de loin. */
export const crate = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
const blob = (r: number): THREE.BufferGeometry => new THREE.IcosahedronGeometry(r, 1);
const cone = (r: number, h: number, seg: number): THREE.BufferGeometry => new THREE.ConeGeometry(r, h, seg);

/** Pin colonnaire : la silhouette haute et étroite du Sud et de l'île des Pins. */
function pine(): THREE.BufferGeometry {
  const parts = [paint(rod(0.012, 0.12, 5), 0x5b3a2b, [0, 0.05, 0])];
  for (let k = 0; k < 7; k++) {
    const r = lerp(0.06, 0.02, k / 6) * (k % 2 ? 0.88 : 1);
    parts.push(paint(turned([[0, 0.058], [r, 0], [0, 0.004]], 7, false), k % 2 ? 0x46523a : 0x36432f, [0, 0.09 + k * 0.052, 0]));
  }
  return assemble(parts);
}

/** Niaouli : tronc clair un peu tordu, couronne gris olive en trois masses. */
function niaouli(): THREE.BufferGeometry {
  return assemble([
    paint(tube([[0, 0, 0], [0.018, 0.1, 0.01], [-0.006, 0.2, 0]], (t) => 0.016 - t * 0.006, 4, 5), 0xe6d8c0),
    paint(blob(0.085), 0x7a7d50, [-0.01, 0.26, 0], undefined, [1.05, 0.8, 1]),
    paint(blob(0.062), 0x8b8a58, [0.065, 0.225, 0.03], undefined, [1, 0.75, 1]),
    paint(blob(0.055), 0x686d46, [-0.06, 0.215, -0.025], undefined, [1, 0.75, 1]),
  ]);
}

function palm(): THREE.BufferGeometry {
  const parts = [paint(tube([[0, 0, 0], [0.02, 0.13, 0], [0.06, 0.28, 0.01]], (t) => 0.014 - t * 0.006, 6, 5), 0x9a7452)];
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    const [x, z] = [Math.cos(a), Math.sin(a)];
    const leaf = tube([[0, 0, 0], [x * 0.075, 0.035, z * 0.075], [x * 0.16, -0.03, z * 0.16]], (t) => 0.019 * Math.sin(Math.PI * (0.12 + t * 0.86)), 5, 4);
    parts.push(paint(leaf, k % 2 ? 0x7d8042 : 0x636b38, [0.06, 0.28, 0.01], undefined, [1, 0.6, 1]));
  }
  parts.push(paint(blob(0.014), 0x5b3427, [0.07, 0.262, 0.02]));
  return assemble(parts);
}

const shrub = () => assemble([paint(blob(0.05), 0x6d7044, [0, 0.025, 0], undefined, [1, 0.7, 1]), paint(blob(0.036), 0x83804c, [0.045, 0.018, 0.02], undefined, [1, 0.7, 1])]);
const canopy = () => paint(blob(0.055), 0xffffff, [0, 0.012, 0], undefined, [1, 0.62, 1]);
const tuft = () => assemble([-1, 0, 1].map((k) => paint(cone(0.012, 0.075, 4), k ? 0xd3b365 : 0xb99a4e, [k * 0.016, 0.035, (k % 2) * 0.01], [0, 0, k * -0.35])));
const rock = () => assemble([paint(new THREE.IcosahedronGeometry(0.05, 0), 0xffffff, [0, 0.02, 0], [0.4, 0.3, 0.1], [1.2, 0.7, 1]), paint(new THREE.IcosahedronGeometry(0.03, 0), 0xe6dcd4, [0.06, 0.012, 0.02], [0.2, 1, 0.5], [1, 0.7, 1])]);

/** Travée de clôture de station : trois piquets, deux fils. */
const fence = () => assemble([...[-0.15, 0, 0.15].map((x) => paint(crate(0.012, 0.1, 0.012), 0x7a5a40, [x, 0.045, 0])), ...[0.045, 0.08].map((y) => paint(crate(0.32, 0.005, 0.005), 0xd8cbb6, [0, y, 0]))]);

function cow(): THREE.BufferGeometry {
  return assemble([
    paint(crate(0.062, 0.05, 0.115), 0xffffff, [0, 0.062, 0]),
    paint(crate(0.036, 0.036, 0.045), 0xffffff, [0, 0.082, 0.075]),
    paint(crate(0.06, 0.008, 0.01), 0xe9dcc4, [0, 0.102, 0.068]),
    ...[-1, 1].flatMap((x) => [-1, 1].map((z) => paint(crate(0.013, 0.04, 0.013), 0xd9c9b4, [x * 0.022, 0.02, z * 0.042]))),
  ]);
}

/** Éolienne de pompage : pylône treillis, roue à pales, citerne. */
function windpump(): THREE.BufferGeometry {
  const parts = [paint(rod(0.07, 0.09, 12), 0xa9b0bd, [0.14, 0.045, 0.02]), paint(crate(0.004, 0.05, 0.09), 0xd96542, [0, 0.46, -0.07])];
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) parts.push(paint(tube([[x * 0.05, 0, z * 0.05], [0, 0.45, 0]], () => 0.006, 1, 4), 0xcfc6bb));
  for (let k = 0; k < 9; k++) parts.push(paint(crate(0.03, 0.085, 0.004).translate(0, 0.06, 0), 0xe9e2d6, [0, 0.46, 0.03], [0, 0, (k / 9) * Math.PI * 2]));
  return assemble(parts);
}

/** Camion de mine : benne pleine de minerai rouge. */
function truck(): THREE.BufferGeometry {
  return assemble([
    paint(crate(0.09, 0.03, 0.2), 0x3a2b30, [0, 0.04, 0]),
    paint(crate(0.09, 0.07, 0.055), 0xeab040, [0, 0.085, 0.075]),
    paint(crate(0.08, 0.03, 0.006), 0x2c3563, [0, 0.1, 0.104]),
    paint(crate(0.105, 0.05, 0.125), 0xeab040, [0, 0.085, -0.03]),
    paint(blob(0.05), 0xa0452b, [0, 0.105, -0.03], undefined, [0.95, 0.5, 1.15]),
    ...[-1, 1].flatMap((x) => [-0.07, 0, 0.07].map((z) => paint(rod(0.024, 0.02, 8), 0x241a20, [x * 0.045, 0.024, z], [0, 0, Math.PI / 2]))),
  ]);
}

/** Immeuble de ville : murs clairs (teintés par instance), bandeaux de fenêtres, toit plat. */
function block(): THREE.BufferGeometry {
  const parts = [paint(crate(0.2, 0.3, 0.16), 0xffffff, [0, 0.15, 0]), paint(crate(0.215, 0.014, 0.175), 0xf7efe2, [0, 0.305, 0]), paint(crate(0.06, 0.03, 0.05), 0xe2d6c6, [0.04, 0.325, -0.02])];
  for (let k = 0; k < 4; k++) parts.push(paint(crate(0.165, 0.028, 0.164), 0x39406c, [0, 0.055 + k * 0.066, 0]), paint(crate(0.204, 0.024, 0.12), 0x39406c, [0, 0.055 + k * 0.066, 0]));
  return assemble(parts);
}

const lamp = () => assemble([paint(rod(0.006, 0.24, 5), 0x4a3f4c, [0, 0.12, 0]), paint(crate(0.07, 0.008, 0.012), 0x4a3f4c, [0.03, 0.238, 0]), paint(blob(0.016), 0xffe2a0, [0.062, 0.228, 0])]);

function car(): THREE.BufferGeometry {
  return assemble([
    paint(crate(0.062, 0.03, 0.13), 0xffffff, [0, 0.03, 0]),
    paint(crate(0.052, 0.026, 0.066), 0x39406c, [0, 0.056, -0.006]),
    paint(crate(0.054, 0.006, 0.06), 0xffffff, [0, 0.071, -0.006]),
    ...[-1, 1].flatMap((x) => [-0.042, 0.042].map((z) => paint(rod(0.014, 0.012, 7), 0x241a20, [x * 0.03, 0.014, z], [0, 0, Math.PI / 2]))),
  ]);
}

/** Parasol et serviette ; la toile prend la teinte de l'instance. */
function parasol(): THREE.BufferGeometry {
  return assemble([
    paint(rod(0.005, 0.17, 5), 0xd9c9b4, [0, 0.08, 0]),
    paint(cone(0.095, 0.05, 8), 0xffffff, [0, 0.175, 0]),
    paint(crate(0.06, 0.006, 0.13), 0xfff3dc, [0.085, 0.004, 0.02], [0, 0.3, 0]),
  ]);
}

function boat(): THREE.BufferGeometry {
  const sail = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.15, 0), new THREE.Vector2(0, 0.27)]);
  return assemble([
    paint(ball(0.08, 10), 0xffffff, [0, 0.012, 0], undefined, [0.5, 0.35, 1.35]),
    paint(rod(0.005, 0.3, 5), 0x5b3427, [0, 0.17, 0.01]),
    paint(new THREE.ExtrudeGeometry(sail, { depth: 0.004, bevelEnabled: false }), 0xfff6e6, [0.002, 0.05, 0.005], [0, Math.PI / 2, 0]),
  ]);
}

/** Barque à moteur, coque peinte. */
const dinghy = () => assemble([paint(ball(0.06, 10), 0xffffff, [0, 0.012, 0], undefined, [0.55, 0.4, 1.4]), paint(ball(0.048, 8), 0x7a4a34, [0, 0.024, 0], undefined, [0.55, 0.25, 1.4]), paint(crate(0.024, 0.045, 0.02), 0x3a2b30, [0, 0.035, -0.09])]);
const buoy = () => assemble([paint(ball(0.03, 8), 0xffffff, [0, 0.008, 0]), paint(rod(0.005, 0.07, 5), 0xfff3dc, [0, 0.055, 0])]);
/** Pieu de ponton. */
const pile = () => paint(rod(0.026, 0.3, 7), 0x5b3427, [0, 0.03, 0]);

export const PROPS = { pine, niaouli, palm, shrub, canopy, tuft, rock, fence, cow, windpump, truck, block, lamp, car, parasol, boat, dinghy, buoy, pile } as const;
export type PropName = keyof typeof PROPS;
/** Encombrement : rayon au sol et hauteur, pour ne jamais cacher une dalle ni une parcelle. */
export const BULK: Record<PropName, [r: number, h: number]> = {
  pine: [0.06, 0.45], niaouli: [0.12, 0.34], palm: [0.14, 0.32], shrub: [0.07, 0.07], canopy: [0.05, 0.05], tuft: [0.03, 0.07], rock: [0.08, 0.06], fence: [0.16, 0.1], cow: [0.08, 0.1],
  windpump: [0.16, 0.56], truck: [0.11, 0.13], block: [0.13, 0.34], lamp: [0.05, 0.24], car: [0.08, 0.08], parasol: [0.12, 0.2], boat: [0.12, 0.32], dinghy: [0.09, 0.06], buoy: [0.03, 0.09], pile: [0.03, 0.1],
};
