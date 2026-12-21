import * as THREE from "three";
import { SIZE } from "@tripot/shared";

/*
 * Tracé du Tour du Caillou : une boucle organique autour de l'île. Les galets gardent tous leur
 * texte face au joueur ; on les espace donc selon une métrique « plus large que haute ».
 */

/** Demi-dimensions d'un galet. */
export const PEBBLE = { a: 0.68, b: 0.55, top: 0.2 } as const;
const PITCH_X = 1.44;
const PITCH_Z = 1.19;
const RATIO = 1.36;
/** Départ (Tontouta) en bas à gauche, puis sens horaire. */
const START_ANGLE = Math.PI * 0.68;

const outline = (t: number, a: number): THREE.Vector2 => {
  const n = 2.7;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const wobble = 1 + 0.014 * Math.sin(3 * t + 0.6) + 0.01 * Math.sin(5 * t + 2);
  return new THREE.Vector2(Math.sign(c) * Math.abs(c) ** (2 / n) * a * wobble, Math.sign(s) * Math.abs(s) ** (2 / n) * (a / RATIO) * wobble);
};

const STEPS = 2400;
const metric = (p: THREE.Vector2, q: THREE.Vector2) => Math.hypot((q.x - p.x) / PITCH_X, (q.y - p.y) / PITCH_Z);

function measure(a: number): { points: THREE.Vector2[]; at: number[]; total: number } {
  const points = Array.from({ length: STEPS + 1 }, (_, i) => outline(START_ANGLE + (i / STEPS) * Math.PI * 2, a));
  const at = [0];
  for (let i = 1; i <= STEPS; i++) at.push(at[i - 1]! + metric(points[i - 1]!, points[i]!));
  return { points, at, total: at[STEPS]! };
}

// La métrique est linéaire en taille : une mesure suffit pour trouver l'échelle exacte.
const HALF = SIZE / measure(1).total;
const loop = measure(HALF);

/** Centre de chaque galet dans le plan (x, z). */
export const SPOTS: readonly THREE.Vector2[] = Array.from({ length: SIZE }, (_, i) => {
  const k = loop.at.findIndex((d) => d >= i);
  return loop.points[Math.max(0, k)]!;
});

export const LOOP = { a: HALF, b: HALF / RATIO, points: loop.points.filter((_, i) => i % 24 === 0) } as const;

/** Ponton d'un terrain : côté lagon sur les flancs, derrière le galet en haut et en bas (le texte reste libre). */
export function pontoonOffset(i: number): { x: number; z: number } {
  const s = SPOTS[i]!;
  return Math.abs(s.x) / LOOP.a > Math.abs(s.y) / LOOP.b ? { x: -Math.sign(s.x) * 0.97, z: -0.06 } : { x: -0.05, z: -0.78 };
}

/** Distance (approchée) d'un point à la boucle : sert à peindre le récif sous les galets. */
export function distanceToLoop(x: number, z: number): number {
  let best = Infinity;
  for (const p of LOOP.points) best = Math.min(best, (p.x - x) ** 2 + (p.y - z) ** 2);
  return Math.sqrt(best);
}

/** Zone de lancer des dés, sur l'eau calme devant l'île. */
export const DICE_ZONE = { x: 0, z: LOOP.b * 0.5, half: 1.15 } as const;
/** Emplacement des deux paquets de cartes. */
export const DECK_SPOTS = { event: new THREE.Vector3(-LOOP.a * 0.56, 0, LOOP.b * 0.42), custom: new THREE.Vector3(LOOP.a * 0.56, 0, LOOP.b * 0.42) } as const;
