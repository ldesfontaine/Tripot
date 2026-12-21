import * as THREE from "three";
import { BRASS, DARK, IVORY, pawnBase } from "../../common/three/pawn.js";
import { assemble, ball, box, paint, rod, tube, turned } from "../../common/three/shapes.js";

/* Les six pions du quotidien : tasse, réveil, cactus, grille-pain, arrosoir, lampe de bureau. */

const MODELS: ((c: number, shade: number) => THREE.BufferGeometry[])[] = [
  // Tasse fumante.
  (c, shade) => [
    paint(turned([[0, 0], [0.09, 0], [0.13, 0.03], [0.165, 0.16], [0.17, 0.27], [0.155, 0.275], [0.145, 0.2], [0, 0.18]], 36), c, [0, 0.05, 0]),
    paint(rod(0.148, 0.01, 32), 0x4a271c, [0, 0.29, 0]),
    paint(tube([[0.15, 0.27, 0], [0.25, 0.27, 0], [0.25, 0.14, 0], [0.13, 0.12, 0]], () => 0.022, 20, 10), shade),
    ...[-0.05, 0.05].map((x, k) => paint(tube([[x, 0.32, 0], [x + 0.045, 0.4, 0], [x - 0.02, 0.48, 0], [x + 0.03, 0.57, 0]], (t) => 0.02 * Math.sin(Math.PI * (0.15 + t * 0.85)), 22, 8), k ? IVORY : 0xe9dcf0)),
  ],
  // Réveil à cloches.
  (c, shade) => [
    paint(rod(0.175, 0.11, 40), c, [0, 0.28, 0], [Math.PI / 2, 0, 0]),
    paint(rod(0.14, 0.012, 40), IVORY, [0, 0.28, 0.058], [Math.PI / 2, 0, 0]),
    paint(box(0.018, 0.1, 0.012, 0.004), DARK, [0, 0.32, 0.068]),
    paint(box(0.075, 0.018, 0.012, 0.004), DARK, [0.03, 0.28, 0.068]),
    ...[-1, 1].map((s) => paint(turned([[0.075, 0], [0.07, 0.03], [0.035, 0.065], [0, 0.072]], 24), shade, [s * 0.105, 0.43, 0], [0, 0, s * -0.5])),
    ...[-1, 1].map((s) => paint(rod(0.018, 0.13, 10), BRASS, [s * 0.1, 0.1, 0], [0, 0, s * 0.45])),
    paint(tube([[-0.05, 0.47, 0], [0, 0.55, 0], [0.05, 0.47, 0]], () => 0.013, 16, 8), BRASS),
  ],
  // Cactus en pot, une fleur.
  (c, shade) => [
    paint(turned([[0, 0], [0.095, 0], [0.13, 0.13], [0.145, 0.135], [0.145, 0.17], [0, 0.165]], 32, false), IVORY, [0, 0.05, 0]),
    paint(turned([[0, 0], [0.085, 0.01], [0.1, 0.14], [0.08, 0.27], [0, 0.325]], 9), c, [0, 0.2, 0]),
    paint(tube([[0.07, 0.31, 0], [0.165, 0.31, 0], [0.175, 0.42, 0]], () => 0.038, 18, 9), shade),
    paint(ball(0.038, 12), shade, [0.175, 0.42, 0]),
    paint(tube([[-0.07, 0.36, 0], [-0.15, 0.36, 0], [-0.155, 0.44, 0]], () => 0.032, 18, 9), shade),
    paint(ball(0.032, 12), shade, [-0.155, 0.44, 0]),
    ...[0, 1, 2, 3, 4].map((k) => paint(ball(0.032, 10), 0xffd9e2, [Math.cos(k * 1.257) * 0.034, 0.53, Math.sin(k * 1.257) * 0.034], undefined, [1, 0.6, 1])),
    paint(ball(0.02, 10), BRASS, [0, 0.545, 0]),
  ],
  // Grille-pain, deux tartines qui sautent.
  (c, shade) =>
    [
      paint(box(0.36, 0.24, 0.2, 0.06), c, [0, 0.19, 0]),
      paint(box(0.34, 0.03, 0.18, 0.012), shade, [0, 0.07, 0]),
      ...[-0.045, 0.045].map((z) => paint(box(0.26, 0.012, 0.045, 0.004), DARK, [0, 0.308, z])),
      ...[-0.045, 0.045].map((z, k) => paint(box(0.2, 0.19, 0.03, 0.02), k ? 0xd9a05c : 0xc98a45, [0, 0.4 + k * 0.05, z])),
      paint(box(0.03, 0.05, 0.05, 0.01), IVORY, [0.195, 0.24, 0]),
      paint(rod(0.02, 0.02, 14), BRASS, [0.09, 0.15, 0.104], [Math.PI / 2, 0, 0]),
    ].map((g) => g.rotateY(-0.45)),
  // Arrosoir.
  (c, shade) =>
    [
      paint(turned([[0, 0], [0.13, 0], [0.14, 0.02], [0.115, 0.22], [0.1, 0.23], [0, 0.225]], 36), c, [-0.03, 0.05, 0]),
      paint(tube([[0.07, 0.12, 0], [0.2, 0.2, 0], [0.265, 0.36, 0]], (t) => 0.032 - t * 0.012, 18, 10), c),
      paint(turned([[0, 0], [0.02, 0], [0.055, 0.045], [0, 0.05]], 20, false), BRASS, [0.262, 0.35, 0], [0, 0, -0.45]),
      paint(tube([[-0.12, 0.13, 0], [-0.25, 0.22, 0], [-0.19, 0.42, 0], [0.0, 0.43, 0], [0.05, 0.27, 0]], () => 0.018, 34, 10), shade),
    ].map((g) => g.rotateY(-0.4)),
  // Lampe de bureau articulée.
  (c, shade) =>
    [
      paint(rod(0.013, 0.26, 10), BRASS, [-0.06, 0.17, 0], [0, 0, 0.45]),
      paint(ball(0.024, 14), shade, [-0.118, 0.29, 0]),
      paint(rod(0.013, 0.27, 10), BRASS, [-0.045, 0.39, 0], [0, 0, -0.62]),
      paint(ball(0.024, 14), shade, [0.035, 0.495, 0]),
      paint(turned([[0.03, 0], [0.05, 0.03], [0.125, 0.15], [0.115, 0.15], [0.04, 0.035], [0, 0.03]], 32), c, [0.03, 0.51, 0], [0, 0, -2.45]),
      paint(ball(0.045, 18), 0xffe9b0, [0.1, 0.425, 0]),
      paint(turned([[0, 0], [0.12, 0], [0.115, 0.03], [0, 0.04]], 32, false), shade, [0, 0.05, 0]),
    ].map((g) => g.rotateY(-0.5)),
];

export function pawnGeometry(kind: number, color: number): THREE.BufferGeometry {
  const shade = new THREE.Color(color).multiplyScalar(0.45).getHex();
  return assemble([...pawnBase(color), ...MODELS[kind % MODELS.length]!(color, shade)]);
}
