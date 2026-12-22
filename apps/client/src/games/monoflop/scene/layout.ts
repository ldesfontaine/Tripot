import * as THREE from "three";
import { SIZE } from "@tripot/shared";

/*
 * Tracé du Tour du Caillou : une boucle organique autour de l'île. Les dalles gardent toutes leur
 * texte face au joueur ; on les espace donc selon une métrique « plus large que haute ».
 */

/** Demi-dimensions d'une dalle. */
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

/** Centre de chaque dalle dans le plan (x, z). */
export const SPOTS: readonly THREE.Vector2[] = Array.from({ length: SIZE }, (_, i) => {
  const k = loop.at.findIndex((d) => d >= i);
  return loop.points[Math.max(0, k)]!;
});

export const LOOP = { a: HALF, b: HALF / RATIO, points: loop.points.filter((_, i) => i % 24 === 0) } as const;

/** Une parcelle : demi-largeur au sol, hauteur courante d'un bâtiment. */
const LOT = { r: 0.32, h: 0.5 } as const;
/** Vu de la caméra d'ensemble, un objet haut cache le sol derrière lui sur cette part de sa hauteur. */
export const BEHIND = 0.56;

/**
 * Place de chaque parcelle, cherchée une fois : au plus près de sa dalle, sans mordre sur une dalle ni
 * sur une autre parcelle, et sans que son bâtiment cache un nom ou un prix. En haut, derrière la dalle.
 */
const LOTS: readonly { x: number; z: number }[] = (() => {
  const placed: { x: number; z: number }[] = [];
  const bite = (x: number, z: number, cx: number, cz: number, a: number, b: number) => {
    const w = Math.min(x + LOT.r, cx + a) - Math.max(x - LOT.r, cx - a);
    const d = Math.min(z + LOT.r, cz + b) - Math.max(z - LOT.r - LOT.h * BEHIND, cz - b);
    return w > 0 && d > 0 ? w * d : 0;
  };
  SPOTS.forEach((s, i) => {
    // La rangée du haut tourne le dos au cadre : ses parcelles s'y adossent.
    if (i >= 12 && i <= 18) return void placed.push({ x: s.x, z: s.y - 0.8 });
    let best = { cost: Infinity, x: 0, z: 0 };
    for (let a = 0; a < 48; a++)
      for (let r = 0.7; r < 1.7; r += 0.05) {
        const x = s.x + Math.cos((a / 48) * Math.PI * 2) * r;
        const z = s.y + Math.sin((a / 48) * Math.PI * 2) * r;
        // Toujours côté île, jamais hors du bassin.
        if (x * s.x + z * s.y * RATIO ** 2 > s.x ** 2 + (s.y * RATIO) ** 2) continue;
        let cost = r + Math.abs(z - s.y) * 0.25;
        if (cost >= best.cost) continue;
        for (const o of SPOTS) cost += bite(x, z, o.x, o.y, PEBBLE.a + 0.07, PEBBLE.b + 0.07) * (o === s ? 14 : 30);
        for (const o of placed) cost += bite(x, z, o.x, o.z, LOT.r, LOT.r) * 25;
        for (const o of SPOTS) if (o !== s && Math.hypot(o.x - x, (o.y - z) * 1.2) < Math.hypot(s.x - x, (s.y - z) * 1.2)) cost += 0.6;
        if (cost < best.cost) best = { cost, x, z };
      }
    placed.push({ x: best.x, z: best.z });
  });
  return placed;
})();

export function lotOffset(i: number): { x: number; z: number } {
  return { x: LOTS[i]!.x - SPOTS[i]!.x, z: LOTS[i]!.z - SPOTS[i]!.y };
}

/** Le chemin sous les dalles : 480 points, leur numéro de case (à virgule) et leur normale vers l'intérieur. */
export const PATH: readonly { x: number; z: number; t: number; nx: number; nz: number }[] = Array.from({ length: 480 }, (_, k) => {
  const i = k * 5;
  const p = loop.points[i]!;
  const a = loop.points[(i + STEPS - 5) % STEPS]!;
  const b = loop.points[(i + 5) % STEPS]!;
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: p.x, z: p.y, t: loop.at[i]!, nx: -(b.y - a.y) / l, nz: (b.x - a.x) / l };
});

/** Où tombe un point par rapport au chemin : case la plus proche (à virgule) et écart signé, positif vers l'île. */
export function alongPath(x: number, z: number): { t: number; s: number } {
  let best = Infinity;
  let c = 0;
  for (let k = 0; k < PATH.length; k += 16) {
    const p = PATH[k]!;
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < best) {
      best = d;
      c = k;
    }
  }
  let at = PATH[c]!;
  best = Infinity;
  for (let k = -9; k <= 9; k++) {
    const p = PATH[(c + k + PATH.length) % PATH.length]!;
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < best) {
      best = d;
      at = p;
    }
  }
  return { t: at.t, s: Math.sqrt(best) * Math.sign((x - at.x) * at.nx + (z - at.z) * at.nz || 1) };
}

/** Bassin du plateau (eau comprise) : une superellipse un peu plus large que la boucle. */
export const WATER = { a: LOOP.a + 1.05, b: LOOP.b + 0.95, n: 3 } as const;
/** Hauteur du sol le long du chemin. */
export const GROUND = 0.1;

/** Zone de lancer des dés, sur l'eau calme devant l'île. */
export const DICE_ZONE = { x: 0, z: LOOP.b * 0.5, half: 1.15 } as const;
/** Emplacement des deux paquets de cartes. */
export const DECK_SPOTS = { event: new THREE.Vector3(-LOOP.a * 0.56, 0, LOOP.b * 0.42), custom: new THREE.Vector3(LOOP.a * 0.56, 0, LOOP.b * 0.42) } as const;
