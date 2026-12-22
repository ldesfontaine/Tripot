import * as THREE from "three";
import { PROPS } from "@tripot/shared/bernards";
import { ball, box, paint, rod, tube, turned } from "../common/three/shapes.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/*
 * Les coquilles, modelées en code. Chaque objet regarde vers +X, pose sur le sol (y = 0) et tient dans
 * une seule géométrie : couleur par sommet, et `glow`, la part de lumière qu'il émet lui-même.
 */

type V3 = [number, number, number];

/** Une pièce peinte. `glow` > 0 : elle brille dans le noir. */
export function part(geo: THREE.BufferGeometry, color: number, at?: V3, rot?: V3, scale?: V3 | number, glow = 0): THREE.BufferGeometry {
  const g = paint(geo, color, at, rot, scale);
  g.setAttribute("glow", new THREE.BufferAttribute(new Float32Array(g.attributes.position!.count).fill(glow), 1));
  return g;
}

export function fuse(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return out;
}

const X90: V3 = [0, 0, Math.PI / 2];
const Z90: V3 = [Math.PI / 2, 0, 0];
const flat = (w: number, h: number): THREE.BufferGeometry => {
  const g = new THREE.PlaneGeometry(w, h);
  g.rotateY(Math.PI / 2);
  return g;
};
const ring = (r: number, t: number, seg = 20): THREE.BufferGeometry => new THREE.TorusGeometry(r, t, 6, seg);
const cone = (r: number, h: number, seg = 18): THREE.BufferGeometry => new THREE.ConeGeometry(r, h, seg);

const C = {
  steel: 0xb9b4c4, dark: 0x2b2433, ink: 0x1b1622, cream: 0xf3e6cf, red: 0xd8432f, orange: 0xf07a32, amber: 0xf5b53d, blue: 0x3f63d8, sky: 0x7cc4ff,
  pink: 0xff6f9c, plum: 0x6d4391, wood: 0x9a5b34, woodDark: 0x5d3423, white: 0xfbf6ee, brass: 0xd9a13e, gum: 0x2a2530,
};

const wheel = (x: number, z: number, r: number, w: number): THREE.BufferGeometry[] => [
  part(rod(r, w, 18), C.gum, [x, r, z], Z90),
  part(rod(r * 0.55, w * 1.06, 14), C.steel, [x, r, z], Z90),
];

/** Une voiture : même châssis pour le taxi et la patrouille, tout le reste diffère. */
function car(body: number, roof: number): THREE.BufferGeometry[] {
  const out = [
    part(box(3.3, 0.55, 1.55, 0.2), body, [0, 0.62, 0]),
    part(box(1.75, 0.52, 1.35, 0.22), roof, [-0.15, 1.12, 0]),
    part(box(1.62, 0.34, 1.4, 0.08), 0x9fc6ff, [-0.15, 1.12, 0], undefined, undefined, 0.12),
    part(box(1.8, 0.1, 1.3, 0.05), roof, [-0.15, 1.36, 0]),
    part(box(0.14, 0.2, 1.5, 0.05), C.steel, [1.66, 0.46, 0]),
    part(box(0.14, 0.2, 1.5, 0.05), C.steel, [-1.66, 0.46, 0]),
  ];
  for (const z of [-0.55, 0.55]) {
    out.push(part(ball(0.13, 12), 0xfff1c4, [1.62, 0.7, z], undefined, [0.5, 1, 1], 2.6), part(box(0.06, 0.14, 0.26, 0.02), 0xff3a2e, [-1.66, 0.72, z], undefined, undefined, 1.6));
  }
  for (const x of [1.02, -1.02]) for (const z of [-0.72, 0.72]) out.push(...wheel(x, z, 0.32, 0.24));
  return out;
}

const seatLegs = (x: number, z: number, h: number, color: number): THREE.BufferGeometry[] => [[x, z], [x, -z], [-x, z], [-x, -z]].map(([a, b]) => part(rod(0.03, h, 6), color, [a!, h / 2, b!]));

const BUILD: Record<string, () => THREE.BufferGeometry[]> = {
  casserole: () => [
    part(turned([[0, 0.02], [0.27, 0.02], [0.33, 0.07], [0.34, 0.28], [0.36, 0.3], [0.32, 0.3], [0.31, 0.1], [0, 0.08]], 28, false), C.red),
    part(rod(0.045, 0.46, 10), C.dark, [-0.55, 0.26, 0], X90),
    part(ring(0.345, 0.018, 28), C.cream, [0, 0.3, 0], Z90),
  ],
  seau: () => [
    part(turned([[0, 0.02], [0.22, 0.02], [0.32, 0.44], [0.34, 0.46], [0.3, 0.45], [0.21, 0.08], [0, 0.06]], 24, false), C.sky),
    part(ring(0.33, 0.02, 24), C.white, [0, 0.45, 0], Z90),
    part(new THREE.TorusGeometry(0.32, 0.014, 6, 18, Math.PI), C.steel, [0, 0.45, 0], [0, 0, 0.5]),
    part(box(0.02, 0.16, 0.2, 0.01), C.amber, [0.28, 0.25, 0], [0, 0, -0.24]),
  ],
  cafetiere: () => [
    part(rod(0.27, 0.22, 8, 0.19), C.steel, [0, 0.12, 0]),
    part(rod(0.19, 0.06, 8), C.dark, [0, 0.26, 0]),
    part(rod(0.19, 0.24, 8, 0.24), C.steel, [0, 0.4, 0]),
    part(cone(0.24, 0.08, 8), C.steel, [0, 0.55, 0]),
    part(ball(0.045, 8), C.dark, [0, 0.61, 0]),
    part(tube([[-0.2, 0.5, 0], [-0.36, 0.48, 0], [-0.34, 0.28, 0]], () => 0.035, 10, 6), C.dark),
    part(cone(0.07, 0.14, 6), C.steel, [0.25, 0.46, 0], [0, 0, -1]),
  ],
  "grille-pain": () => [
    part(box(0.36, 0.34, 0.56, 0.1), C.steel, [0, 0.21, 0]),
    part(box(0.38, 0.06, 0.58, 0.02), C.dark, [0, 0.05, 0]),
    part(box(0.07, 0.03, 0.42, 0.01), 0xff7a2e, [0.07, 0.375, 0], undefined, undefined, 1.6),
    part(box(0.07, 0.03, 0.42, 0.01), 0xff7a2e, [-0.07, 0.375, 0], undefined, undefined, 1.6),
    part(box(0.05, 0.2, 0.3, 0.02), 0xe0a45a, [0.07, 0.42, 0]),
    part(rod(0.04, 0.05, 10), C.red, [0.19, 0.18, 0.12], X90),
  ],
  ballon: () => {
    const out = [part(ball(0.35, 22), C.white, [0, 0.35, 0])];
    const ico = new THREE.IcosahedronGeometry(0.335);
    const seen = new Set<string>();
    const pos = ico.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(pos, i);
      const id = v.toArray().map((x) => x.toFixed(2)).join();
      if (seen.has(id)) continue;
      seen.add(id);
      const g = new THREE.CylinderGeometry(0.11, 0.12, 0.05, 5);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize()));
      out.push(part(g, C.plum, [v.x, v.y + 0.35, v.z]));
    }
    ico.dispose();
    return out;
  },
  gyrophare: () => [
    part(rod(0.29, 0.1, 20), C.dark, [0, 0.05, 0]),
    part(turned([[0.24, 0.1], [0.24, 0.3], [0.17, 0.42], [0, 0.46]], 22, false), 0xff8b1f, undefined, undefined, undefined, 1.5),
    part(ring(0.245, 0.02, 22), C.steel, [0, 0.12, 0], Z90),
  ],
  glaciere: () => [
    part(box(0.66, 0.42, 0.94, 0.07), C.blue, [0, 0.23, 0]),
    part(box(0.7, 0.14, 0.98, 0.06), C.white, [0, 0.5, 0]),
    part(new THREE.TorusGeometry(0.4, 0.025, 6, 16, Math.PI), C.white, [0, 0.5, 0], [0, Math.PI / 2, 0], [1, 0.55, 1]),
    part(box(0.02, 0.14, 0.4, 0.01), C.white, [0.335, 0.25, 0]),
  ],
  cone: () => [
    part(box(0.72, 0.07, 0.72, 0.02), 0xd95f22, [0, 0.035, 0]),
    part(rod(0.25, 0.8, 20, 0.05), C.orange, [0, 0.45, 0]),
    part(rod(0.205, 0.15, 20, 0.17), C.white, [0, 0.36, 0], undefined, undefined, 0.35),
    part(rod(0.135, 0.12, 20, 0.105), C.white, [0, 0.62, 0], undefined, undefined, 0.35),
  ],
  buste: () => [
    part(rod(0.24, 0.08, 20), C.woodDark, [0, 0.04, 0]),
    part(rod(0.04, 0.28, 8), C.brass, [0, 0.2, 0]),
    part(turned([[0, 0.3], [0.2, 0.31], [0.27, 0.42], [0.25, 0.56], [0.13, 0.66], [0.08, 0.7], [0.07, 0.76], [0, 0.78]], 24), 0xf0d9c4, undefined, undefined, [0.85, 1, 1.25]),
    part(ball(0.13, 18), 0xf0d9c4, [0.02, 0.88, 0], undefined, [0.95, 1.2, 0.9]),
    part(box(0.34, 0.05, 0.36, 0.02), C.pink, [0, 0.72, 0]),
    part(box(0.05, 0.34, 0.09, 0.02), C.pink, [0.24, 0.56, 0.08], [0, 0, 0.15]),
  ],
  chaise: () => [
    part(box(0.6, 0.06, 0.62, 0.02), C.amber, [0, 0.46, 0]),
    part(box(0.05, 0.4, 0.62, 0.02), C.amber, [-0.3, 0.76, 0], [0, 0, 0.16]),
    ...seatLegs(0.25, 0.27, 0.45, C.steel),
    part(rod(0.02, 0.6, 6), C.steel, [0, 0.22, 0.27], [0, 0, 0.9]),
    part(rod(0.02, 0.6, 6), C.steel, [0, 0.22, -0.27], [0, 0, 0.9]),
  ],
  enceinte: () => [
    part(box(0.52, 0.85, 0.6, 0.06), C.ink, [0, 0.43, 0]),
    part(rod(0.2, 0.03, 24), 0xff4f8a, [0.27, 0.3, 0], X90, undefined, 1.1),
    part(rod(0.17, 0.05, 24), C.dark, [0.275, 0.3, 0], X90),
    part(ball(0.08, 12), C.steel, [0.29, 0.3, 0], undefined, [0.5, 1, 1]),
    part(rod(0.11, 0.03, 20), 0x4fd0ff, [0.27, 0.64, 0], X90, undefined, 1.1),
    part(rod(0.09, 0.05, 20), C.dark, [0.275, 0.64, 0], X90),
    part(box(0.06, 0.05, 0.4, 0.02), C.steel, [0, 0.89, 0]),
  ],
  extincteur: () => [
    part(turned([[0, 0.02], [0.2, 0.02], [0.21, 0.08], [0.21, 0.6], [0.14, 0.72], [0.06, 0.76], [0, 0.76]], 24, false), 0xe02f24),
    part(box(0.02, 0.22, 0.24, 0.01), C.white, [0.205, 0.36, 0]),
    part(rod(0.05, 0.1, 10), C.steel, [0, 0.8, 0]),
    part(box(0.3, 0.04, 0.06, 0.01), C.dark, [0.08, 0.88, 0], [0, 0, 0.12]),
    part(tube([[0.05, 0.8, 0], [0.28, 0.76, 0.12], [0.3, 0.5, 0.16], [0.28, 0.34, 0.14]], () => 0.028, 14, 6), C.gum),
    part(cone(0.06, 0.16, 10), C.gum, [0.28, 0.27, 0.14]),
  ],
  poubelle: () => [
    part(turned([[0, 0.03], [0.32, 0.03], [0.38, 0.74], [0, 0.74]], 18, false), 0x7d7690),
    ...[0.18, 0.38, 0.58].map((y) => part(ring(0.335 + y * 0.055, 0.016, 18), 0x5c556e, [0, y, 0], Z90)),
    part(turned([[0, 0.92], [0.2, 0.9], [0.4, 0.8], [0.42, 0.74], [0, 0.74]], 18, false), 0x938ba8),
    part(ring(0.07, 0.02, 10), C.dark, [0, 0.93, 0]),
    part(tube([[0.3, 0.78, 0.2], [0.46, 0.66, 0.25], [0.44, 0.5, 0.22]], (t) => 0.05 * (1 - t * 0.7), 8, 5), C.amber),
  ],
  borne: () => [
    part(rod(0.25, 0.08, 16), C.dark, [0, 0.04, 0]),
    part(rod(0.17, 0.5, 16), 0xe23b2a, [0, 0.33, 0]),
    part(ball(0.18, 16), 0xe23b2a, [0, 0.6, 0]),
    part(rod(0.05, 0.08, 6), C.amber, [0, 0.79, 0]),
    part(rod(0.08, 0.5, 12), C.amber, [0, 0.45, 0], Z90),
    part(rod(0.1, 0.14, 12), C.amber, [0.19, 0.42, 0], X90),
    part(ring(0.19, 0.025, 16), 0xb82a1e, [0, 0.57, 0], Z90),
  ],
  tele: () => [
    part(box(0.72, 0.8, 1.1, 0.1), C.wood, [-0.04, 0.52, 0]),
    part(box(0.06, 0.62, 0.78, 0.08), C.ink, [0.32, 0.55, -0.1]),
    part(box(0.05, 0.54, 0.7, 0.08), 0x86d0ff, [0.35, 0.55, -0.1], undefined, undefined, 1.25),
    part(rod(0.05, 0.06, 12), C.brass, [0.33, 0.7, 0.43], X90),
    part(rod(0.05, 0.06, 12), C.brass, [0.33, 0.55, 0.43], X90),
    part(rod(0.012, 0.55, 5), C.steel, [-0.05, 1.12, 0.14], [0.45, 0, 0]),
    part(rod(0.012, 0.55, 5), C.steel, [-0.05, 1.12, -0.14], [-0.45, 0, 0]),
    ...seatLegs(0.22, 0.4, 0.14, C.woodDark),
  ],
  wc: () => [
    part(turned([[0, 0.02], [0.2, 0.02], [0.17, 0.2], [0.3, 0.38], [0.33, 0.44], [0.24, 0.44], [0.16, 0.3], [0, 0.26]], 24), C.white, [0.12, 0, 0], undefined, [1.15, 1, 0.95]),
    part(ring(0.27, 0.05, 24), C.cream, [0.12, 0.46, 0], Z90, [1.15, 1, 0.95]),
    part(box(0.26, 0.48, 0.62, 0.05), C.white, [-0.36, 0.66, 0]),
    part(box(0.3, 0.06, 0.66, 0.03), C.white, [-0.36, 0.92, 0]),
    part(rod(0.04, 0.05, 10), C.brass, [-0.36, 0.97, 0]),
    part(box(0.06, 0.5, 0.48, 0.05), C.pink, [-0.2, 0.74, 0], [0, 0, 0.12]),
  ],
  chariot: () => {
    const out: THREE.BufferGeometry[] = [];
    for (let i = 0; i <= 5; i++) out.push(part(rod(0.014, 0.5, 5), C.steel, [-0.4 + i * 0.17, 0.62, 0.34], [0.16, 0, 0]), part(rod(0.014, 0.5, 5), C.steel, [-0.4 + i * 0.17, 0.62, -0.34], [-0.16, 0, 0]));
    for (const y of [0.4, 0.62, 0.86]) for (const s of [-1, 1]) out.push(part(rod(0.016, 0.95, 5), C.steel, [0.02, y, s * (0.3 + (y - 0.4) * 0.17)], X90));
    for (const y of [0.42, 0.64, 0.86]) out.push(part(rod(0.016, 0.7, 5), C.steel, [0.48, y, 0], Z90), part(rod(0.016, 0.7, 5), C.steel, [-0.44, y, 0], Z90));
    out.push(part(box(0.9, 0.03, 0.6, 0.01), 0x8a8498, [0.02, 0.38, 0]), part(rod(0.035, 0.74, 8), C.red, [-0.58, 0.98, 0], Z90));
    out.push(part(rod(0.02, 0.5, 6), C.steel, [-0.5, 0.75, 0.33], [0, 0, 0.35]), part(rod(0.02, 0.5, 6), C.steel, [-0.5, 0.75, -0.33], [0, 0, 0.35]));
    for (const x of [-0.36, 0.38]) for (const z of [-0.26, 0.26]) out.push(part(rod(0.02, 0.24, 6), C.steel, [x, 0.25, z]), part(rod(0.08, 0.05, 12), C.gum, [x, 0.08, z], Z90));
    out.push(part(box(0.26, 0.3, 0.2, 0.03), C.orange, [0.2, 0.56, 0.05], [0, 0.4, 0.2]), part(ball(0.13, 12), C.pink, [-0.12, 0.54, -0.1]));
    return out;
  },
  parasol: () => {
    const out = [part(rod(0.3, 0.12, 20), C.dark, [0, 0.06, 0]), part(rod(0.03, 2, 8), C.cream, [0, 1.05, 0]), part(ball(0.06, 10), C.amber, [0, 2.12, 0])];
    for (let i = 0; i < 8; i++) {
      const g = new THREE.ConeGeometry(1.15, 0.42, 1, 1, true, (i / 8) * Math.PI * 2, Math.PI / 4);
      out.push(part(g, i % 2 ? C.cream : C.red, [0, 1.88, 0]));
      const under = new THREE.ConeGeometry(1.14, 0.4, 1, 1, true, (i / 8) * Math.PI * 2, Math.PI / 4);
      under.scale(1, 1, 1);
      under.index?.array.reverse();
      under.computeVertexNormals();
      out.push(part(under, i % 2 ? 0xc9b79c : 0x8f2a1e, [0, 1.86, 0]));
    }
    return out;
  },
  enseigne: () => [
    part(box(0.18, 0.1, 0.9, 0.03), C.dark, [0, 0.05, 0]),
    part(rod(0.03, 0.5, 6), C.dark, [0, 0.3, 0.3]),
    part(rod(0.03, 0.5, 6), C.dark, [0, 0.3, -0.3]),
    part(box(0.1, 0.95, 1.1, 0.06), C.ink, [0, 0.98, 0]),
    part(new THREE.TorusGeometry(0.33, 0.035, 8, 24), 0xff4f8a, [0.08, 0.98, 0], [0, Math.PI / 2, 0], undefined, 2.6),
    part(tube([[0.09, 1.16, 0], [0.09, 0.95, 0.13], [0.09, 1.0, 0], [0.09, 0.78, 0.04]], () => 0.03, 14, 6), 0x54d8ff, undefined, undefined, undefined, 2.6),
  ],
  bonbons: () => {
    const out = [
      part(rod(0.24, 0.06, 18), C.red, [0, 0.03, 0]),
      part(rod(0.05, 0.5, 10), C.red, [0, 0.3, 0]),
      part(rod(0.2, 0.32, 18, 0.24), C.red, [0, 0.68, 0]),
      part(box(0.08, 0.1, 0.12, 0.02), C.steel, [0.22, 0.66, 0]),
      part(ball(0.29, 20), 0xbfe4ff, [0, 1.06, 0], undefined, undefined, 0.12),
      part(turned([[0, 1.42], [0.1, 1.4], [0.15, 1.32], [0, 1.32]], 16, false), C.red),
    ];
    const colors = [C.pink, C.amber, C.sky, C.orange, C.white, C.plum];
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4;
      const y = 0.88 + (i % 9) * 0.035;
      const r = Math.sqrt(Math.max(0, 0.29 ** 2 - (y - 1.06) ** 2)) * 1.0;
      out.push(part(ball(0.055, 7), colors[i % 6]!, [Math.cos(a) * r, y, Math.sin(a) * r]));
    }
    return out;
  },
  frigo: () => [
    part(box(0.95, 1.85, 1.0, 0.13), 0x8fd0e8, [0, 0.95, 0]),
    part(box(0.03, 0.02, 0.96, 0.005), C.dark, [0.475, 1.35, 0]),
    part(rod(0.025, 0.34, 8), C.steel, [0.53, 1.55, 0.36]),
    part(rod(0.025, 0.5, 8), C.steel, [0.53, 1.0, 0.36]),
    part(box(0.02, 0.13, 0.16, 0.01), C.amber, [0.485, 1.1, -0.15], [0.2, 0, 0]),
    part(box(0.02, 0.16, 0.12, 0.01), C.pink, [0.485, 0.9, -0.28], [-0.15, 0, 0]),
    part(box(0.02, 0.1, 0.1, 0.01), C.white, [0.485, 1.58, -0.2]),
  ],
  lavelinge: () => [
    part(box(0.95, 1.05, 1.0, 0.07), C.white, [0, 0.55, 0]),
    part(new THREE.TorusGeometry(0.29, 0.05, 8, 26), C.steel, [0.49, 0.48, 0], [0, Math.PI / 2, 0]),
    part(rod(0.26, 0.05, 24), 0x3e8fd6, [0.48, 0.48, 0], X90, undefined, 0.35),
    part(ball(0.13, 10), C.pink, [0.49, 0.4, 0.06], undefined, [0.4, 1, 1]),
    part(box(0.03, 0.14, 0.9, 0.01), 0xd5cede, [0.475, 0.93, 0]),
    part(rod(0.05, 0.05, 12), C.dark, [0.5, 0.93, 0.3], X90),
    part(box(0.02, 0.05, 0.16, 0.005), 0xff7a2e, [0.49, 0.93, -0.2], undefined, undefined, 1.8),
  ],
  cabine: () => [
    part(box(1.15, 2.0, 1.2, 0.05), 0x3f6fe0, [0, 1.06, 0]),
    part(box(0.04, 1.7, 0.86, 0.02), 0x5c8bff, [0.58, 0.98, 0]),
    part(box(1.28, 0.14, 1.34, 0.06), C.white, [0, 2.12, 0]),
    part(rod(0.06, 0.3, 8), C.white, [-0.35, 2.32, 0.35]),
    part(box(0.03, 0.08, 0.14, 0.01), 0xff4b3a, [0.61, 1.1, 0.3], undefined, undefined, 1.5),
    part(new THREE.CircleGeometry(0.12, 3), C.white, [0.605, 1.5, 0], [0, Math.PI / 2, 0]),
    part(new THREE.CircleGeometry(0.07, 14), C.white, [0.605, 1.65, 0], [0, Math.PI / 2, 0]),
  ],
  jukebox: () => [
    part(box(0.75, 1.1, 1.15, 0.08), C.woodDark, [0, 0.56, 0]),
    part(rod(0.575, 0.75, 28), C.woodDark, [0, 1.1, 0], X90),
    part(new THREE.TorusGeometry(0.5, 0.05, 8, 24, Math.PI), 0xff5f8f, [0.38, 1.1, 0], [0, Math.PI / 2, 0], undefined, 2.2),
    part(box(0.05, 0.8, 0.09, 0.03), 0xffb23e, [0.38, 0.66, 0.5], undefined, undefined, 2),
    part(box(0.05, 0.8, 0.09, 0.03), 0xffb23e, [0.38, 0.66, -0.5], undefined, undefined, 2),
    part(new THREE.CircleGeometry(0.4, 24, 0, Math.PI), 0x9be4ff, [0.385, 1.1, 0], [0, Math.PI / 2, 0], undefined, 0.8),
    part(box(0.04, 0.5, 0.78, 0.03), C.brass, [0.38, 0.42, 0]),
    ...[-0.24, 0, 0.24].map((z) => part(box(0.03, 0.4, 0.1, 0.02), C.dark, [0.4, 0.42, z])),
  ],
  arcade: () => [
    part(box(0.85, 0.95, 0.95, 0.05), C.plum, [-0.02, 0.48, 0]),
    part(box(0.6, 1.0, 0.95, 0.05), C.plum, [-0.15, 1.36, 0]),
    part(box(0.04, 0.52, 0.72, 0.03), 0x59ffd9, [0.17, 1.32, 0], [0, 0, 0.18], undefined, 1.2),
    part(box(0.36, 0.06, 0.9, 0.02), C.dark, [0.28, 0.98, 0], [0, 0, -0.16]),
    part(rod(0.02, 0.14, 6), C.steel, [0.3, 1.06, 0.22]),
    part(ball(0.05, 10), C.red, [0.3, 1.14, 0.22]),
    ...[0, 0.12, 0.24].map((z, i) => part(rod(0.035, 0.04, 10), [C.amber, C.pink, C.sky][i]!, [0.3, 1.02, -0.05 - z], undefined, undefined, 0.8)),
    part(box(0.2, 0.24, 0.95, 0.04), 0xffb23e, [0.14, 1.78, 0], undefined, undefined, 1.5),
    part(box(0.03, 0.34, 0.5, 0.02), C.ink, [0.41, 0.45, 0]),
  ],
  canape: () => [
    part(box(0.95, 0.42, 2.1, 0.12), 0xc2503a, [0, 0.33, 0]),
    part(box(0.32, 0.72, 2.1, 0.14), 0xa83f2d, [-0.42, 0.62, 0]),
    part(box(0.95, 0.56, 0.28, 0.12), 0xa83f2d, [0.02, 0.46, 1.0]),
    part(box(0.95, 0.56, 0.28, 0.12), 0xa83f2d, [0.02, 0.46, -1.0]),
    part(box(0.66, 0.14, 0.84, 0.06), 0xd86a4e, [0.1, 0.58, 0.44]),
    part(box(0.66, 0.14, 0.84, 0.06), 0xd86a4e, [0.1, 0.58, -0.44]),
    part(box(0.2, 0.34, 0.36, 0.08), C.amber, [-0.08, 0.76, 0.68], [0, 0.2, 0.3]),
    ...seatLegs(0.36, 0.9, 0.14, C.woodDark),
  ],
  piano: () => {
    const out = [
      part(box(0.95, 1.3, 2.0, 0.06), 0x241a26, [-0.2, 0.67, 0]),
      part(box(0.55, 0.1, 1.9, 0.03), 0x33242f, [0.45, 0.78, 0]),
      part(box(0.34, 0.05, 1.68, 0.01), C.white, [0.52, 0.85, 0]),
      part(box(1.05, 0.06, 2.08, 0.02), 0x33242f, [-0.2, 1.36, 0]),
      part(rod(0.05, 0.7, 8), 0x33242f, [0.62, 0.36, 0.86]),
      part(rod(0.05, 0.7, 8), 0x33242f, [0.62, 0.36, -0.86]),
      part(rod(0.035, 0.18, 8), C.brass, [0.15, 1.48, 0.7]),
      part(ball(0.05, 8), 0xffc766, [0.15, 1.6, 0.7], undefined, [0.8, 1.6, 0.8], 3),
      part(box(0.03, 0.34, 0.6, 0.01), C.cream, [0.3, 1.08, 0], [0, 0, 0.15]),
    ];
    for (let i = 0; i < 14; i++) if (i % 7 !== 2 && i % 7 !== 6) out.push(part(box(0.2, 0.05, 0.06, 0.01), C.ink, [0.46, 0.885, -0.76 + i * 0.12]));
    return out;
  },
  hotdogs: () => {
    const out = [
      part(box(1.1, 0.75, 1.9, 0.07), C.red, [0, 0.82, 0]),
      part(box(1.16, 0.06, 1.96, 0.02), C.steel, [0, 1.22, 0]),
      part(box(0.03, 0.36, 1.5, 0.01), C.cream, [0.56, 0.82, 0]),
      part(rod(0.03, 1.0, 6), C.steel, [0, 1.7, 0.8]),
      part(rod(0.03, 1.0, 6), C.steel, [0, 1.7, -0.8]),
      ...wheel(0, 0.98, 0.4, 0.1),
      ...wheel(0, -0.98, 0.4, 0.1),
      part(rod(0.16, 0.95, 14), 0xe0a45a, [0.1, 2.42, 0], Z90),
      part(rod(0.1, 1.2, 12), 0xc8442c, [0.1, 2.52, 0], Z90),
      part(tube([[0.12, 2.63, -0.5], [0.05, 2.64, -0.25], [0.16, 2.64, 0], [0.05, 2.64, 0.25], [0.13, 2.63, 0.5]], () => 0.025, 18, 5), C.amber, undefined, undefined, undefined, 0.6),
      part(rod(0.14, 0.22, 14), C.steel, [-0.2, 1.36, 0.4]),
      part(rod(0.06, 0.26, 10), C.red, [0.3, 1.38, -0.5]),
      part(rod(0.06, 0.26, 10), C.amber, [0.3, 1.38, -0.68]),
    ];
    for (let i = 0; i < 8; i++) out.push(part(box(1.5, 0.06, 0.27, 0.02), i % 2 ? C.cream : C.red, [0, 2.2, -0.945 + i * 0.27], undefined, undefined, 0.08));
    return out;
  },
  dab: () => [
    part(box(1.0, 1.95, 1.25, 0.09), 0x3f63d8, [0, 1.0, 0]),
    part(box(0.05, 0.42, 0.7, 0.04), 0x9ff0ff, [0.5, 1.38, -0.08], undefined, undefined, 1.3),
    part(box(0.26, 0.07, 1.0, 0.02), C.steel, [0.56, 1.06, 0]),
    part(box(0.05, 0.3, 0.3, 0.02), C.dark, [0.52, 0.82, -0.25]),
    part(box(0.06, 0.05, 0.42, 0.01), 0xffc23e, [0.52, 0.84, 0.28], undefined, undefined, 1.8),
    part(box(0.2, 0.02, 0.3, 0.005), 0x9be08a, [0.6, 0.84, 0.28], [0, 0.2, -0.3]),
    part(box(0.9, 0.24, 1.3, 0.05), C.amber, [0.06, 2.0, 0], undefined, undefined, 1.1),
  ],
  statue: () => [
    part(box(1.3, 0.5, 1.3, 0.05), 0x7f7690, [0, 0.25, 0]),
    part(box(1.05, 0.12, 1.05, 0.03), 0x938aa6, [0, 0.55, 0]),
    part(box(0.03, 0.2, 0.7, 0.01), C.brass, [0.66, 0.27, 0]),
    part(turned([[0, 0.6], [0.34, 0.62], [0.27, 1.1], [0.36, 1.7], [0.2, 1.95], [0, 1.98]], 20), 0xc08a3a),
    part(ball(0.24, 16), 0xc08a3a, [0, 2.18, 0], undefined, [1, 1.12, 0.95]),
    part(rod(0.26, 0.05, 18), 0xc08a3a, [0, 2.36, 0]),
    part(rod(0.17, 0.3, 18), 0xc08a3a, [0, 2.52, 0]),
    part(rod(0.075, 0.85, 8), 0xc08a3a, [0.42, 1.78, 0.2], [0, 0.4, 1.9]),
    part(rod(0.075, 0.75, 8), 0xc08a3a, [0.02, 1.4, -0.38], [0.35, 0, 0]),
    part(ball(0.09, 8), C.white, [0.02, 2.7, 0.05], undefined, [1.5, 0.4, 1.2]),
  ],
  taxi: () => [
    ...car(C.amber, 0xffc956),
    part(box(0.3, 0.2, 0.62, 0.05), 0xfff0c0, [-0.1, 1.52, 0], undefined, undefined, 2),
    ...[-0.9, -0.45, 0, 0.45, 0.9].flatMap((x) => [0.785, -0.785].map((z) => part(box(0.22, 0.11, 0.02, 0.005), C.ink, [x, 0.7, z]))),
  ],
  patrouille: () => [
    ...car(0x2b3470, C.white),
    part(box(0.95, 0.4, 1.58, 0.06), C.white, [0, 0.66, 0]),
    part(box(0.26, 0.17, 0.5, 0.05), 0xff3b30, [-0.1, 1.5, 0.29], undefined, undefined, 2.4),
    part(box(0.26, 0.17, 0.5, 0.05), 0x4b7bff, [-0.1, 1.5, -0.29], undefined, undefined, 2.8),
    part(box(0.06, 0.34, 1.1, 0.03), C.dark, [1.74, 0.62, 0]),
  ],
};

/** Géométrie d'une coquille, au sol, face vers +X. */
export function shellGeometry(k: number): THREE.BufferGeometry {
  return fuse(BUILD[PROPS[k]!.id]!());
}
export { flat };
