import { COASTS, REEFS } from "./caledonie-data.js";

/*
 * La Nouvelle-Calédonie posée au centre du plateau. Le tracé vient de vraies données ; ce fichier le
 * place : tourné de quelques degrés pour tenir en largeur, un peu épaissi pour rester lisible (la
 * Grande Terre est huit fois plus longue que large). Positions relatives des îles respectées.
 */

/** Axe réel de la Grande Terre, sous l'horizontale (est vers le bas). */
const AXIS = 0.686;
/** Inclinaison gardée sur le plateau : on lit toujours nord-ouest → sud-est. */
const TILT = 0.29;
const SCALE = 0.0262;
/** Étirement en travers de l'axe : positions, puis largeur de la Grande Terre et taille des petites îles. */
const ACROSS = 0.93;
export const WIDEN = 1.6;
const ISLE = 1.3;
const CENTRE = { x: -0.45, z: -0.95 };

/** Kilomètres (est, nord) → plateau (x vers la droite, z vers le joueur). `wide` : largeur propre à la Grande Terre. */
export function place(e: number, n: number, wide = 1): { x: number; z: number } {
  // Dans l'axe de l'île : u le long (vers le sud-est), v en travers (vers le sud-ouest).
  const u = e * Math.cos(AXIS) - n * Math.sin(AXIS);
  const v = -e * Math.sin(AXIS) - n * Math.cos(AXIS);
  const a = u * SCALE;
  const b = v * SCALE * ACROSS * wide;
  return { x: CENTRE.x + a * Math.cos(TILT) - b * Math.sin(TILT), z: CENTRE.z + a * Math.sin(TILT) + b * Math.cos(TILT) };
}

/** L'inverse, sur le plateau : u le long de l'île (vers le sud-est), v en travers (vers la côte ouest). */
export function along(x: number, z: number): { u: number; v: number } {
  const dx = x - CENTRE.x;
  const dz = z - CENTRE.z;
  return { u: dx * Math.cos(TILT) + dz * Math.sin(TILT), v: -dx * Math.sin(TILT) + dz * Math.cos(TILT) };
}

export interface Isle {
  name: string;
  ring: { x: number; z: number }[];
}

const unpack = (r: readonly number[]): [number, number][] => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2]! / 10, r[i * 2 + 1]! / 10]);

/** La presqu'île de Nouméa, à peine plus large qu'un trait à cette échelle : grossie sur place d'un tiers. */
const NOUMEA = place(98.5, -103.5, WIDEN);
const peninsula = (p: { x: number; z: number }) => {
  const near = Math.max(0, 1 - Math.hypot(p.x - NOUMEA.x, p.z - NOUMEA.z - 0.12) / 0.42);
  return { x: p.x + (p.x - NOUMEA.x) * near * 0.75, z: p.z + Math.max(0, p.z - NOUMEA.z) * near * 0.9 };
};

export const ISLES: Isle[] = COASTS.map(({ name, ring }) => {
  const pts = unpack(ring);
  if (name === "Grande Terre") return { name, ring: pts.map(([e, n]) => peninsula(place(e, n, WIDEN))) };
  const c = [0, 1].map((k) => pts.reduce((a, p) => a + p[k]!, 0) / pts.length) as [number, number];
  const local = pts.map(([e, n]) => place(c[0] + (e - c[0]) * ISLE, c[1] + (n - c[1]) * ISLE));
  if (name !== "Bélep") return { name, ring: local };
  // Les Bélep restent dans l'axe, au nord-ouest, mais plus près : leur vraie place est sous le chemin.
  const from = place(...c);
  const to = { x: -6.03, z: -3.02 };
  return { name, ring: local.map((p) => ({ x: to.x + (p.x - from.x) * 1.45, z: to.z + (p.z - from.z) * 1.1 })) };
});
export const MAIN = ISLES[0]!;

/** Barrière de corail : mêmes données, écartée de la côte comme la Grande Terre est élargie, angles adoucis. */
export const BARRIER = REEFS.map((r) => {
  let line = unpack(r).map(([e, n]) => place(e, n, WIDEN));
  for (let k = 0; k < 2; k++) {
    const cut = (a: (typeof line)[0], b: (typeof line)[0], t: number) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    line = [line[0]!, ...line.slice(1).flatMap((p, i) => [cut(line[i]!, p, 0.25), cut(line[i]!, p, 0.75)]), line.at(-1)!];
  }
  return line;
});
