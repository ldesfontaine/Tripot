import type * as THREE from "three";
import { paint, turned } from "./shapes.js";

/** Teintes communes aux pions émaillés. */
export const IVORY = 0xfff3dc;
export const DARK = 0x2b1a2b;
export const BRASS = 0xdca450;

/** Socle rond cerclé de laiton, à la couleur du joueur. */
export const pawnBase = (c: number): THREE.BufferGeometry[] => [
  paint(turned([[0, 0], [0.18, 0], [0.19, 0.015], [0.185, 0.035], [0.15, 0.05], [0, 0.052]], 40, false), c),
  paint(turned([[0.186, 0], [0.197, 0.008], [0.186, 0.016]], 40, false), BRASS, [0, 0.012, 0]),
];
