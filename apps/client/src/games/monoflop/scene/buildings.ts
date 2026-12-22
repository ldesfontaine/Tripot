import * as THREE from "three";
import { assemble, ball, box, paint, rod, slab, superellipse, turned } from "../../common/three/shapes.js";

/* Les quatre niveaux d'un terrain : la case, la maison, la villa, l'hôtel. Un volume par niveau. */

const WALL = 0xfaf0df;
const WOOD = 0x6e3f2c;
const GLASS = 0x2c3563;
const LIT = 0xffd27a;

/** Case ronde : mur bas, grand toit de paille. */
function hut(): THREE.BufferGeometry {
  return assemble([
    paint(rod(0.15, 0.1, 20, 0.145), 0xd9b98a, [0, 0.05, 0]),
    paint(turned([[0.205, 0], [0.19, 0.022], [0.12, 0.13], [0.05, 0.27], [0.012, 0.34], [0, 0.345]], 20), 0xcf9448, [0, 0.09, 0]),
    paint(turned([[0.207, 0], [0.212, 0.012], [0.2, 0.024]], 20, false), 0x9b622c, [0, 0.086, 0]),
    paint(box(0.075, 0.085, 0.02, 0.006), 0x3a1f22, [0, 0.045, 0.145]),
  ]);
}

/** Maison à véranda : toit de tôle à quatre pans, poteaux, perron. */
function house(): THREE.BufferGeometry {
  const parts = [
    paint(box(0.42, 0.025, 0.36, 0.008), WOOD, [0, 0.014, 0]),
    paint(box(0.32, 0.17, 0.24, 0.012), WALL, [0, 0.105, -0.02]),
    paint(new THREE.CylinderGeometry(0.075, 0.3, 0.14, 4, 1), 0xb8412c, [0, 0.27, 0], [0, Math.PI / 4, 0], [1.02, 1, 0.9]),
    paint(box(0.44, 0.018, 0.38, 0.006), 0x8e2f22, [0, 0.198, 0]),
    paint(box(0.055, 0.11, 0.012, 0.004), 0x69407b, [0, 0.085, 0.102]),
  ];
  for (const x of [-0.19, -0.065, 0.065, 0.19]) parts.push(paint(rod(0.008, 0.17, 8), 0xfff6e6, [x, 0.11, 0.165]));
  for (const x of [-0.1, 0.1]) parts.push(paint(box(0.06, 0.06, 0.012, 0.004), LIT, [x, 0.115, 0.102]));
  return assemble(parts);
}

/** Villa : deux plateaux décalés, baies vitrées, bassin. */
function villa(): THREE.BufferGeometry {
  return assemble([
    paint(box(0.5, 0.022, 0.42, 0.008), 0xe2c9a0, [0, 0.012, 0]),
    paint(box(0.3, 0.13, 0.2, 0.012), WALL, [-0.07, 0.085, -0.07]),
    paint(box(0.22, 0.09, 0.012, 0.003), GLASS, [-0.07, 0.085, 0.032]),
    paint(box(0.36, 0.02, 0.27, 0.007), WOOD, [-0.06, 0.158, -0.06]),
    paint(box(0.23, 0.11, 0.17, 0.012), WALL, [0.03, 0.222, -0.08]),
    paint(box(0.17, 0.07, 0.012, 0.003), LIT, [0.03, 0.222, 0.006]),
    paint(box(0.3, 0.02, 0.24, 0.007), 0xe0568a, [0.03, 0.286, -0.07]),
    paint(box(0.17, 0.014, 0.12, 0.005), 0x5f7bea, [0.14, 0.024, 0.13]),
    paint(box(0.05, 0.018, 0.1, 0.006), 0xfff6e6, [-0.02, 0.032, 0.14]),
    paint(rod(0.007, 0.13, 8), WOOD, [-0.17, 0.08, 0.14]),
    paint(turned([[0.075, 0], [0.04, 0.022], [0, 0.035]], 16), 0xd96542, [-0.17, 0.13, 0.14]),
  ]);
}

/** Hôtel : une lame courbe d'étages à balcons, marquise et enseigne. */
function hotel(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const floor = (a: number, b: number) => new THREE.Shape(superellipse(a, b, 3.2, 22));
  parts.push(paint(slab(floor(0.27, 0.2), 0.03, 0.008, 1), 0xe2c9a0));
  for (let k = 0; k < 6; k++) {
    const y = 0.03 + k * 0.088;
    const s = 1 - k * 0.035;
    parts.push(paint(slab(floor(0.19 * s, 0.115 * s), 0.07, 0.004, 1), k % 2 ? LIT : GLASS, [0, y, 0]));
    parts.push(paint(slab(floor(0.225 * s, 0.15 * s), 0.02, 0.007, 1), WALL, [0, y + 0.068, 0]));
  }
  for (const x of [-0.12, 0, 0.12]) parts.push(paint(box(0.012, 0.5, 0.02, 0.004), WALL, [x, 0.29, 0.118]));
  parts.push(
    paint(slab(floor(0.12, 0.08), 0.05, 0.01, 1), 0xd96542, [0, 0.555, 0]),
    paint(box(0.2, 0.05, 0.016, 0.006), 0xd96542, [0, 0.635, 0.02]),
    paint(ball(0.02, 12), LIT, [0, 0.675, 0.02]),
    paint(box(0.16, 0.012, 0.09, 0.004), 0xd96542, [0, 0.09, 0.17]),
  );
  return assemble(parts);
}

/** Ponton sur pilotis qui porte le bâtiment à côté de sa dalle. */
export function pontoonGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 7; k++) parts.push(paint(new THREE.BoxGeometry(0.095, 0.028, 0.6), k % 2 ? 0x9a6040 : 0x86512f, [(k - 3) * 0.1, 0.075, 0]));
  for (const x of [-0.25, 0.25]) for (const z of [-0.19, 0.19]) parts.push(paint(rod(0.02, 0.16, 8), 0x5b3427, [x, 0, z]));
  return assemble(parts);
}

/** Parcelle à terre : sol battu (teinté par quartier) et quatre bornes. */
export function gardenGeometry(): THREE.BufferGeometry {
  const parts = [paint(slab(new THREE.Shape(superellipse(0.34, 0.31, 5, 24)), 0.03, 0.008, 1), 0xffffff, [0, 0.092, 0])];
  for (const x of [-0.31, 0.31]) for (const z of [-0.28, 0.28]) parts.push(paint(new THREE.BoxGeometry(0.03, 0.06, 0.03), 0xfff3dc, [x, 0.135, z]));
  return assemble(parts);
}

/** Les quatre niveaux, de la case à l'hôtel. */
export function buildingGeometries(): THREE.BufferGeometry[] {
  // Légèrement de trois quarts : la façade reste lisible depuis la vue d'ensemble.
  return [hut(), house(), villa(), hotel()].map((g) => g.rotateY(0.35));
}
