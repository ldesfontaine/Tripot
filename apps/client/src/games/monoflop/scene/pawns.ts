import * as THREE from "three";
import { assemble, ball, paint, rod, slab, tube, turned } from "../../common/three/shapes.js";

/*
 * Les six pions du Caillou, émaillés à la couleur du joueur sur un socle cerclé de laiton :
 * cagou, crabe de cocotier, roussette, tortue, dugong, nautile. Hauteur ≈ 0,6 ; face vers +z.
 */

const IVORY = 0xfff3dc;
const DARK = 0x2b1a2b;
const BRASS = 0xdca450;
const CORAL = 0xe8683f;

const base = (c: number) => [
  paint(turned([[0, 0], [0.18, 0], [0.19, 0.015], [0.185, 0.035], [0.15, 0.05], [0, 0.052]], 40, false), c),
  paint(turned([[0.186, 0], [0.197, 0.008], [0.186, 0.016]], 40, false), BRASS, [0, 0.012, 0]),
];

const MODELS: ((c: number, shade: number) => THREE.BufferGeometry[])[] = [
  // Cagou : corps rond, huppe déployée, bec et pattes corail.
  (c, shade) => [
    paint(ball(0.115, 28), c, [0, 0.27, -0.02], [-0.35, 0, 0], [0.95, 0.92, 1.35]),
    paint(ball(0.085, 20), shade, [0.075, 0.275, -0.05], [-0.25, 0.12, 0.2], [0.42, 0.72, 1.35]),
    paint(ball(0.085, 20), shade, [-0.075, 0.275, -0.05], [-0.25, -0.12, -0.2], [0.42, 0.72, 1.35]),
    paint(tube([[0, 0.31, 0.07], [0, 0.39, 0.12], [0, 0.46, 0.11]], (t) => 0.066 - t * 0.02, 14, 14), c),
    paint(ball(0.064, 22), c, [0, 0.48, 0.115], undefined, [0.95, 0.95, 1.1]),
    paint(new THREE.ConeGeometry(0.021, 0.12, 12), CORAL, [0, 0.468, 0.225], [Math.PI / 2 + 0.16, 0, 0]),
    ...[-0.5, -0.25, 0, 0.25, 0.5].map((a, k) => paint(tube([[0, 0, 0], [a * 0.05, 0.075, -0.06], [a * 0.16, 0.1, -0.17]], (t) => 0.018 * Math.sin(Math.PI * (0.18 + t * 0.8)), 10, 6), k % 2 ? shade : IVORY, [0, 0.52, 0.09])),
    ...[-1, 1].map((s) => paint(ball(0.0125, 10), DARK, [s * 0.05, 0.495, 0.148])),
    ...[-1, 1].map((s) => paint(rod(0.012, 0.16, 8), CORAL, [s * 0.042, 0.12, 0])),
    paint(ball(0.05, 14), shade, [0, 0.235, -0.18], [0.5, 0, 0], [0.8, 0.35, 1.3]),
  ],
  // Crabe de cocotier : large, bas, pinces levées.
  (c, shade) => [
    paint(ball(0.15, 28), c, [0, 0.21, 0.02], [0.25, 0, 0], [1.15, 0.62, 0.95]),
    paint(ball(0.12, 22), shade, [0, 0.19, -0.13], [0.7, 0, 0], [0.95, 0.75, 1.05]),
    ...[-0.05, 0.05].map((z) => paint(tube([[-0.12, 0.245, z], [0, 0.31, z + 0.01], [0.12, 0.245, z]], () => 0.007, 16, 6), shade)),
    ...[-1, 1].flatMap((s) => [
      paint(tube([[s * 0.1, 0.22, 0.09], [s * 0.21, 0.27, 0.14], [s * 0.2, 0.38, 0.17]], (t) => 0.038 - t * 0.006, 14, 10), c),
      paint(ball(0.07, 20), c, [s * 0.19, 0.44, 0.18], [0.2, 0, s * -0.25], [0.8, 1.2, 0.72]),
      paint(tube([[s * 0.21, 0.49, 0.18], [s * 0.2, 0.565, 0.2], [s * 0.15, 0.6, 0.21]], (t) => 0.032 * (1 - t * 0.85), 12, 8), IVORY),
      paint(tube([[s * 0.15, 0.485, 0.19], [s * 0.12, 0.535, 0.21], [s * 0.125, 0.58, 0.215]], (t) => 0.022 * (1 - t * 0.85), 12, 8), IVORY),
      paint(rod(0.009, 0.07, 8), c, [s * 0.04, 0.32, 0.12], [0.35, 0, s * -0.2]),
      paint(ball(0.02, 12), DARK, [s * 0.048, 0.357, 0.133]),
      ...[-0.07, 0.0, 0.07].map((z, k) => paint(tube([[s * 0.12, 0.2, z], [s * (0.235 - k * 0.01), 0.22, z * 1.7], [s * 0.255, 0.065, z * 2.3]], (t) => 0.02 * (1 - t * 0.62), 14, 8), k % 2 ? c : shade)),
    ]),
  ],
  // Roussette : ailes ouvertes, museau de renard.
  (c, shade) => {
    const wing = new THREE.Shape();
    wing.moveTo(0.03, 0.08);
    wing.quadraticCurveTo(0.16, 0.22, 0.31, 0.17);
    wing.quadraticCurveTo(0.33, 0.04, 0.285, -0.09);
    wing.quadraticCurveTo(0.245, -0.03, 0.2, -0.13);
    wing.quadraticCurveTo(0.16, -0.05, 0.11, -0.15);
    wing.quadraticCurveTo(0.08, -0.07, 0.03, -0.1);
    const sheet = () => {
      const g = new THREE.ExtrudeGeometry(wing, { depth: 0.008, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 14 });
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + (p.getX(i) / 0.31) ** 2 * 0.09);
      g.computeVertexNormals();
      return g;
    };
    const left = sheet().rotateY(Math.PI);
    const lp = left.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < lp.count; i++) lp.setZ(i, (-lp.getX(i) / 0.31) ** 2 * 0.18 + lp.getZ(i));
    left.computeVertexNormals();
    return [
      paint(sheet(), c, [0.02, 0.34, -0.03]),
      paint(left, c, [-0.02, 0.34, -0.03]),
      ...[-1, 1].flatMap((s) => [[0.31, 0.17], [0.285, -0.09], [0.2, -0.13], [0.11, -0.15]].map(([x, y]) => paint(tube([[s * 0.04, 0.41, -0.015], [s * x! * 0.55, 0.36 + y! * 0.62, 0.016], [s * (x! + 0.012), 0.34 + y!, 0.075]], (t) => 0.011 * (1 - t * 0.55), 14, 7), shade))),
      paint(ball(0.085, 24), shade, [0, 0.31, 0], undefined, [0.92, 1.45, 0.85]),
      paint(ball(0.06, 20), IVORY, [0, 0.33, 0.035], undefined, [0.9, 1.25, 0.8]),
      paint(ball(0.068, 24), shade, [0, 0.475, 0.03]),
      paint(turned([[0.04, 0], [0.026, 0.045], [0, 0.066]], 18), IVORY, [0, 0.465, 0.075], [Math.PI / 2 + 0.15, 0, 0]),
      paint(ball(0.013, 10), DARK, [0, 0.458, 0.14]),
      ...[-1, 1].flatMap((s) => [paint(turned([[0.028, 0], [0.02, 0.04], [0, 0.075]], 14), shade, [s * 0.042, 0.52, 0.02], [0, 0, s * -0.35], [1, 1, 0.6]), paint(ball(0.0125, 10), DARK, [s * 0.03, 0.492, 0.087])]),
      ...[-1, 1].map((s) => paint(tube([[s * 0.035, 0.2, 0], [s * 0.045, 0.12, 0.02], [s * 0.05, 0.055, 0.04]], (t) => 0.014 - t * 0.004, 10, 8), DARK)),
    ];
  },
  // Tortue du lagon, qui remonte vers la surface.
  (c, shade) => {
    const scutes = [[0, 0], ...[0, 1, 2, 3, 4, 5].map((k) => [Math.cos((k * Math.PI) / 3) * 0.1, Math.sin((k * Math.PI) / 3) * 0.115])];
    const lift = (g: THREE.BufferGeometry) => g.rotateX(0.85).translate(0, 0.27, 0);
    return [
      ...[
        paint(ball(0.185, 32), c, [0, 0, 0], undefined, [0.95, 0.5, 1.12]),
        paint(ball(0.18, 28), IVORY, [0, -0.02, 0], undefined, [0.98, 0.38, 1.15]),
        ...scutes.map(([x, z]) => paint(ball(0.05, 6), shade, [x!, 0.083 - (x! * x! + z! * z!) * 1.9, z!], undefined, [1, 0.42, 1])),
        paint(ball(0.066, 20), IVORY, [0, 0.01, -0.255], undefined, [0.85, 0.8, 1.15]),
        ...[-1, 1].map((s) => paint(ball(0.0125, 8), DARK, [s * 0.043, 0.035, -0.29])),
        ...[-1, 1].map((s) => paint(ball(0.1, 18), IVORY, [s * 0.225, -0.01, -0.1], [0, s * 0.75, s * 0.25], [1.35, 0.17, 0.5])),
        ...[-1, 1].map((s) => paint(ball(0.07, 14), IVORY, [s * 0.14, -0.01, 0.19], [0, s * -0.7, 0], [1.1, 0.2, 0.55])),
      ].map(lift),
      paint(rod(0.026, 0.2, 12, 0.02), BRASS, [0, 0.12, 0.01]),
    ];
  },
  // Dugong : dressé sur sa nageoire, l'air satisfait.
  (c, shade) => {
    const fluke = new THREE.Shape();
    fluke.moveTo(0, -0.02);
    fluke.bezierCurveTo(0.07, 0.03, 0.17, 0.0, 0.2, 0.09);
    fluke.bezierCurveTo(0.12, 0.08, 0.05, 0.09, 0, 0.06);
    fluke.bezierCurveTo(-0.05, 0.09, -0.12, 0.08, -0.2, 0.09);
    fluke.bezierCurveTo(-0.17, 0.0, -0.07, 0.03, 0, -0.02);
    return [
      paint(slab(fluke, 0.032, 0.012, 3), shade, [0, 0.075, -0.07], [0.35, 0, 0]),
      paint(tube([[0, 0.1, -0.05], [0, 0.17, -0.055], [0, 0.29, -0.01], [0, 0.4, 0.02], [0, 0.5, 0.045], [0, 0.545, 0.075]], (t) => 0.135 * Math.sin(Math.PI * (0.1 + 0.62 * t)) ** 1.15 * (t > 0.72 ? 0.86 + (1 - t) * 0.5 : 1), 34, 24), c),
      paint(ball(0.1, 24), IVORY, [0, 0.32, 0.045], [0.1, 0, 0], [0.88, 1.35, 0.78]),
      paint(ball(0.088, 24), c, [0, 0.52, 0.06], undefined, [1, 0.95, 1]),
      paint(ball(0.056, 22), shade, [0, 0.492, 0.138], [0.35, 0, 0], [1.2, 0.85, 0.75]),
      ...[-1, 1].flatMap((s) => [
        paint(ball(0.011, 8), DARK, [s * 0.022, 0.515, 0.178]),
        paint(ball(0.0145, 10), DARK, [s * 0.062, 0.55, 0.118]),
        paint(ball(0.075, 18), shade, [s * 0.145, 0.33, 0.06], [0.4, 0, s * 0.85], [0.42, 1.25, 0.24]),
      ]),
    ];
  },
  // Nautile : spirale qui s'ouvre, zébrée d'ivoire.
  (c, shade) => {
    const pts: [number, number, number][] = [];
    const turns = 1.7;
    for (let k = 0; k <= 26; k++) {
      const a = (k / 26) * turns * Math.PI * 2;
      const r = 0.018 * Math.exp(a * 0.215);
      pts.push([Math.cos(a) * r, Math.sin(a) * r, 0]);
    }
    const shell = tube(pts, (t) => 0.012 * Math.exp(t * turns * Math.PI * 2 * 0.225), 90, 22);
    const g = paint(shell, c);
    const col = g.attributes.color as THREE.BufferAttribute;
    const pos = g.attributes.position as THREE.BufferAttribute;
    const ivory = new THREE.Color(IVORY);
    const dark = new THREE.Color(shade);
    for (let i = 0; i < pos.count; i++) {
      const a = Math.atan2(pos.getY(i), pos.getX(i));
      const band = Math.sin(a * 11 + Math.hypot(pos.getX(i), pos.getY(i)) * 9);
      if (band > 0.45) col.setXYZ(i, ivory.r, ivory.g, ivory.b);
      else if (band < -0.8) col.setXYZ(i, dark.r, dark.g, dark.b);
    }
    const end = pts.at(-1)!;
    const turn = (x: THREE.BufferGeometry) => x.scale(1.25, 1.25, 1.1).rotateZ(-2.2).rotateY(-0.35).translate(0, 0.3, 0);
    return [
      ...[g, ...[-2, -1, 0, 1, 2].map((k) => paint(tube([[0, 0, 0], [0.03, 0.05, k * 0.014], [0.015 + k * 0.012, 0.11, k * 0.03]], (t) => 0.013 * (1 - t * 0.6), 10, 8), CORAL, [end[0], end[1] - 0.01, 0]))].map(turn),
      paint(rod(0.03, 0.12, 12, 0.022), BRASS, [0, 0.09, 0]),
    ];
  },
];

/** Pion complet du joueur n° `kind`, à sa couleur. */
export function pawnGeometry(kind: number, color: number): THREE.BufferGeometry {
  const shade = new THREE.Color(color).multiplyScalar(0.45).getHex();
  return assemble([...base(color), ...MODELS[kind % MODELS.length]!(color, shade)]);
}
