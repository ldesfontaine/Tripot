import { fbm } from "../../common/three/textures.js";
import { lerp, smoothstep } from "../../common/three/ease.js";
import { BARRIER, ISLES, MAIN, along } from "./caledonie.js";
import { GROUND, LOOP, SPOTS, WATER, alongPath, lotOffset } from "./layout.js";

/*
 * Le terrain du plateau, calculé une fois sur une grille : la Nouvelle-Calédonie au centre, d'après
 * son vrai tracé, et la bande de pays qui porte le chemin tout autour. Hauteurs, couleurs et fonds
 * marins sortent tous de cette grille.
 */

export type Rgb = [number, number, number];
const hex = (h: number): Rgb => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

const STEP = 0.056;
const NX = Math.ceil((WATER.a * 2) / STEP) + 1;
const NZ = Math.ceil((WATER.b * 2) / STEP) + 1;

// --- Distances aux côtes ------------------------------------------------------------------------

type Pt = { x: number; z: number };

/** Distance signée à un contour fermé : positive à terre. */
function shoreDistance(ring: Pt[], x: number, z: number): number {
  let best = Infinity;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j]!;
    const b = ring[i]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const k = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, (a.x + dx * k - x) ** 2 + (a.z + dz * k - z) ** 2);
    if (a.z > z !== b.z > z && x < a.x + (dx * (z - a.z)) / dz) inside = !inside;
  }
  return Math.sqrt(best) * (inside ? 1 : -1);
}

const span = (ring: Pt[]) => ({ x0: Math.min(...ring.map((p) => p.x)), x1: Math.max(...ring.map((p) => p.x)), z0: Math.min(...ring.map((p) => p.z)), z1: Math.max(...ring.map((p) => p.z)) });
/** Le point est-il à moins de `d` du rectangle qui entoure l'île a ? */
const near = (a: number, x: number, z: number, d: number) => x > BOXES[a]!.x0 - d && x < BOXES[a]!.x1 + d && z > BOXES[a]!.z0 - d && z < BOXES[a]!.z1 + d;
const BOXES = ISLES.map((i) => span(i.ring));

/** Le long de l'île : rives est et ouest, et position de la barrière de chaque côté, par tranche. */
const BINS = 72;
const axial = MAIN.ring.map((p) => along(p.x, p.z));
const U0 = Math.min(...axial.map((p) => p.u));
const U1 = Math.max(...axial.map((p) => p.u));
const binOf = (u: number) => ((u - U0) / (U1 - U0)) * (BINS - 1);

function profile(pts: { u: number; v: number }[], pick: (...n: number[]) => number): number[] {
  const out: (number | undefined)[] = Array.from({ length: BINS });
  for (const p of pts) {
    const k = Math.round(binOf(p.u));
    if (k < 0 || k >= BINS) continue;
    out[k] = out[k] === undefined ? p.v : pick(out[k], p.v);
  }
  // Trous comblés de proche en proche, puis lissage.
  const at = (k: number) => {
    for (let d = 0; d < BINS; d++) {
      const l = out[k - d];
      const r = out[k + d];
      if (l !== undefined || r !== undefined) return ((l ?? r!) + (r ?? l!)) / 2;
    }
    return 0;
  };
  const full = Array.from({ length: BINS }, (_, k) => at(k));
  return full.map((_, k) => [-2, -1, 0, 1, 2].reduce((a, d) => a + full[Math.max(0, Math.min(BINS - 1, k + d))]!, 0) / 5);
}
const dense = (line: Pt[], closed: boolean) => line.flatMap((p, i) => {
  const q = line[i + 1] ?? (closed ? line[0]! : p);
  return Array.from({ length: 8 }, (_, k) => along(lerp(p.x, q.x, k / 8), lerp(p.z, q.z, k / 8)));
});
const coast = dense(MAIN.ring, true);
const EAST = profile(coast, Math.min);
const WEST = profile(coast, Math.max);
const mid = (u: number) => {
  const k = Math.max(0, Math.min(BINS - 1, Math.round(binOf(u))));
  return (EAST[k]! + WEST[k]!) / 2;
};
const reefs = BARRIER.flatMap((r) => dense(r, false));
/** La barrière proche de la côte seulement : les récifs des Loyauté et du grand large n'ouvrent pas le lagon. */
const barrier = (shore: number[], sign: number, max: number) =>
  profile(reefs.filter((p) => Math.sign(p.v - mid(p.u)) === sign && Math.abs(p.v - shore[Math.max(0, Math.min(BINS - 1, Math.round(binOf(p.u))))]!) < max), sign < 0 ? Math.min : Math.max);
const REEF_EAST = barrier(EAST, -1, 0.75);
const REEF_WEST = barrier(WEST, 1, 1.1);
const sample = (a: number[], u: number) => {
  const k = Math.max(0, Math.min(BINS - 1.001, binOf(u)));
  const i = Math.floor(k);
  return lerp(a[i]!, a[i + 1] ?? a[i]!, k - i);
};

// --- Bande de pays autour de l'île ------------------------------------------------------------------

/** Largeur du sol de chaque côté du chemin, par case : pleine terre à l'ouest, îlots au nord, rien sur le lagon. */
const INNER = [1.5, 1.9, 2.05, 2.1, 2.0, 2.1, 2.1, 1.95, 1.8, 1.7, 1.5, 1.2, 1.0, 0.5, 0.1, -0.3, 0.1, 0.1, -0.3, 0.8, 1.4, 1.6, 1.7, 1.75, 1.9, 2.0, 2.0, 1.95, 1.9, 1.75, 1.6, 1.5, 1.2, -0.3, -0.3, -0.3, -0.3, -0.1];
const OUTER = [1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.2, 0.6, 0.1, -0.3, 0.1, 0.1, -0.3, 0.7, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.4, 1.2, 0.9, -0.3, -0.3, -0.3, -0.3, -0.1];
/** Du sol sous chaque parcelle : grands îlots pour Ouvéa, Lifou et Maré, simples bancs ailleurs. */
const ISLETS = SPOTS.flatMap((s, i) => {
  if ([12, 13, 15, 18].includes(i)) return [];
  const o = lotOffset(i);
  const isle = i === 14 || i === 16 || i === 17;
  return [{ x: s.x + o.x, z: s.y + o.z * (isle ? 0.15 : 1), r: isle ? 0.98 : 0.52 }];
});
const around = (a: readonly number[], t: number) => {
  const i = Math.floor(t);
  const k = smoothstep(0, 1, t - i);
  return lerp(a[i % a.length]!, a[(i + 1) % a.length]!, k);
};

/** Distance au bord de la bande (positive à terre), avec la case la plus proche. */
export function countryAt(x: number, z: number): { m: number; t: number; s: number } {
  // Le grand large, au milieu : loin de toute bande, on ne cherche même pas la case la plus proche.
  if (Math.abs(x / LOOP.a) ** 2.5 + Math.abs(z / LOOP.b) ** 2.5 < 0.24) return { m: -1, t: 0, s: 3 };
  const { t, s } = alongPath(x, z);
  // Au large, aucune bande n'arrive jusque-là : inutile de calculer sa côte.
  if (s > 2.9) return { m: 2.1 - s, t, s };
  const wave = (fbm(x * 1.3 + 40, z * 1.3 + 12, 3, 33) - 0.5) * 0.5;
  let m = Math.min(around(INNER, t) + wave - s, s + around(OUTER, t) + wave);
  for (const c of ISLETS) m = Math.max(m, c.r + wave * 0.6 - Math.hypot((x - c.x) * 0.92, z - c.z));
  // Un bras de mer autour de chaque île : jamais soudée au pays du chemin.
  if (m > -0.4) for (let a = 0; a < ISLES.length; a++) if (near(a, x, z, 0.35)) m = Math.min(m, -shoreDistance(ISLES[a]!.ring, x, z) - 0.2);
  return { m, t, s };
}

// --- La grille ------------------------------------------------------------------------------------------

const heights = new Float32Array(NX * NZ);
/** Couleur du sol (0 à 255), trois valeurs par point. */
const tints = new Float32Array(NX * NZ * 3);
/** Vrai sur la bande de pays, faux sur les îles. */
const country = new Uint8Array(NX * NZ);
/** Profondeur ressentie : 0 au large, 1 sur la plage. */
const shallows = new Float32Array(NX * NZ);

const SAND = hex(0xe9cd97);
const DRY = hex(0xb79f5c);
const PLAIN = hex(0x958a4c);
const OLIVE = hex(0x5c6236);
const FOREST = hex(0x3f4a30);
const SUMMIT = hex(0x6a6248);
const LATERITE = hex(0xa8472a);
const RUST = hex(0x7d3125);

/** Couples de tons des quartiers, par case de départ. */
const QUARTERS: [from: number, light: Rgb, dark: Rgb, scrub: Rgb][] = [
  [-0.5, hex(0xc4a35c), hex(0x968848), hex(0x676a3c)],
  [7.5, hex(0xb8693f), hex(0x8f4a30), hex(0x6b6338)],
  [12.6, hex(0xf1dcae), hex(0xdcbf88), hex(0x77773f)],
  [19.5, hex(0xa9452a), hex(0x7f3024), hex(0x4b4d30)],
  [23.6, hex(0xd0bfa2), hex(0xb09f88), hex(0x757742)],
  [29.5, hex(0xf2d8a4), hex(0xe0ba82), hex(0x85803f)],
  [32.5, hex(0xf4e0b4), hex(0xe2c892), hex(0x83803f)],
];

function countryTint(t: number, n: number, m: number): Rgb {
  const at = (t + (n - 0.5) * 0.9 + 38.5) % 38 - 0.5;
  const q = QUARTERS.filter(([from]) => at >= from).at(-1) ?? QUARTERS[0]!;
  const c = mix(q[1], q[2], smoothstep(0.38, 0.62, n));
  return mix(SAND, mix(c, q[3], smoothstep(0.6, 0.7, n) * 0.7), smoothstep(0.06, 0.2, m));
}

/** Grande Terre : chaîne décalée vers l'est, versant est raide et boisé, plaines sèches à l'ouest, sud rouge. */
function mainland(x: number, z: number, d: number): { y: number; c: Rgb } {
  const { u, v } = along(x, z);
  const q = (v - sample(EAST, u)) / Math.max(0.2, sample(WEST, u) - sample(EAST, u));
  const k = (u - U0) / (U1 - U0);
  const n = fbm(x * 2.6, z * 2.6, 3, 17);
  const crest = 0.36 + 0.05 * Math.sin(k * 19);
  const side = q < crest ? smoothstep(-0.12, crest, q) : 1 - smoothstep(crest, 0.86, q) * 0.94;
  // Crêtes de bruit replié ; deux massifs dominent, le Panié au nord et le Humboldt au sud.
  const ridge = 1 - Math.abs(fbm(x * 1.7 + 31, z * 1.9 + 7, 4, 41) * 2 - 1);
  const massif = 0.62 + 0.42 * Math.exp(-(((k - 0.27) / 0.12) ** 2)) + 0.4 * Math.exp(-(((k - 0.76) / 0.12) ** 2));
  const ends = smoothstep(0, 0.09, k) * smoothstep(1, 0.93, k);
  let y = 0.03 + smoothstep(0.02, 0.3, d) * (0.04 + side * massif * ends * (0.22 + 0.62 * ridge ** 2.4));
  // Massif isolé du Koniambo, sur la côte ouest, taillé en gradins par la mine.
  const mine = Math.exp(-(((k - 0.33 + (n - 0.5) * 0.06) / 0.034) ** 2) - ((q - 0.7 + (n - 0.5) * 0.25) / 0.12) ** 2);
  y += mine * 0.2;
  if (mine > 0.3) y = lerp(y, Math.floor(y / 0.07) * 0.07 + 0.02, 0.9);
  const south = smoothstep(0.66, 0.84, k + (n - 0.5) * 0.16);
  const wet = smoothstep(0.62, 0.3, q + (n - 0.5) * 0.35);
  let c = mix(mix(DRY, PLAIN, smoothstep(0.35, 0.65, n)), mix(OLIVE, FOREST, smoothstep(0.4, 0.62, n)), Math.max(wet, smoothstep(0.16, 0.42, y) * 0.8));
  c = mix(c, SUMMIT, smoothstep(0.55, 0.85, y) * 0.7);
  c = mix(c, mix(LATERITE, RUST, smoothstep(0.35, 0.65, n)), Math.max(south * (0.92 - wet * 0.4), smoothstep(0.34, 0.44, mine + (n - 0.5) * 0.3)));
  return { y, c: mix(SAND, c, smoothstep(0.015, 0.085, d + (n - 0.5) * 0.05)) };
}

/** Les Loyauté et les petites îles : plateaux de corail soulevés, bas et boisés, bordés de sable. */
function islet(x: number, z: number, d: number): { y: number; c: Rgb } {
  const n = fbm(x * 4, z * 4, 3, 19);
  return { y: 0.025 + smoothstep(0.03, 0.13, d) * (0.07 + n * 0.05), c: mix(hex(0xf0dcb0), mix(OLIVE, FOREST, smoothstep(0.4, 0.6, n) * 0.6), smoothstep(0.03, 0.09, d)) };
}

for (let j = 0, i = 0; j < NZ; j++)
  for (let k = 0; k < NX; k++, i++) {
    const x = k * STEP - WATER.a;
    const z = j * STEP - WATER.b;
    const land = countryAt(x, z);
    let y = Math.max(-0.3, land.m * 0.6);
    let c: Rgb = SAND;
    let shore = smoothstep(-0.75, 0, land.m);
    if (land.m > 0) {
      const n = fbm(x * 1.7, z * 1.7, 3, 29);
      // Le sol reste plat sous le chemin et les parcelles ; il se soulève un peu au-delà, côté île.
      const hills = smoothstep(1.32, 1.75, land.s) * smoothstep(0.05, 0.35, land.m) * (z > -4.4 ? 0.42 * n : 0);
      y = GROUND * smoothstep(0, 0.16, land.m) + hills;
      c = countryTint(land.t, n, land.m);
    } else {
      for (let a = 0; a < ISLES.length; a++) {
        if (!near(a, x, z, 0.9)) continue;
        const d = shoreDistance(ISLES[a]!.ring, x, z);
        shore = Math.max(shore, smoothstep(-0.5, 0, d));
        if (d > 0) ({ y, c } = a ? islet(x, z, d) : mainland(x, z, d));
        else y = Math.max(y, d * 0.6);
      }
      // Entre la côte et la barrière : le lagon, clair partout.
      const { u, v } = along(x, z);
      const inside = Math.min(v - sample(REEF_EAST, u), sample(REEF_WEST, u) - v) + (fbm(x * 3, z * 3, 2, 57) - 0.5) * 0.12;
      const ends = smoothstep(U0 - 0.75, U0 - 0.1, u) * smoothstep(U1 + 0.6, U1, u);
      shore = Math.max(shore, smoothstep(-0.2, 0.14, inside) * ends * 0.62);
    }
    heights[i] = y;
    country[i] = land.m > -0.05 ? 1 : 0;
    tints[i * 3] = c[0];
    tints[i * 3 + 1] = c[1];
    tints[i * 3 + 2] = c[2];
    shallows[i] = shore;
  }

const read = (a: Float32Array, x: number, z: number): number => {
  const fx = Math.max(0, Math.min(NX - 1.001, (x + WATER.a) / STEP));
  const fz = Math.max(0, Math.min(NZ - 1.001, (z + WATER.b) / STEP));
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const at = j * NX + i;
  return lerp(lerp(a[at]!, a[at + 1]!, fx - i), lerp(a[at + NX]!, a[at + NX + 1]!, fx - i), fz - j);
};

/** Altitude du sol (négative sous l'eau). */
export const heightAt = (x: number, z: number): number => read(heights, x, z);
/** Clarté de l'eau : 0 au large, 1 au bord. */
export const shallowAt = (x: number, z: number): number => read(shallows, x, z);

export interface Ground {
  position: Float32Array;
  color: Float32Array;
  /** Triangles des îles et du pays du chemin, au plus fin puis une maille sur deux. */
  isles: number[];
  country: number[];
  coarse: number[];
}

/** Maillage du sol émergé, sans les triangles noyés ni ceux que cache le cadre ; les îles à part, seules à porter une ombre. */
export function groundMesh(): Ground {
  const ids = new Int32Array(NX * NZ).fill(-1);
  const position: number[] = [];
  const color: number[] = [];
  const isles: number[] = [];
  const flat: number[] = [];
  const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const put = (i: number, j: number) => {
    const at = j * NX + i;
    if (ids[at]! < 0) {
      ids[at] = position.length / 3;
      position.push(i * STEP - WATER.a, heights[at]!, j * STEP - WATER.b);
      color.push(linear(tints[at * 3]!), linear(tints[at * 3 + 1]!), linear(tints[at * 3 + 2]!));
    }
    return ids[at]!;
  };
  const cells = (step: number, into: (at: number) => number[]) => {
    for (let j = 0; j + step < NZ; j += step)
      for (let i = 0; i + step < NX; i += step) {
        const at = j * NX + i;
        if (Math.max(heights[at]!, heights[at + step]!, heights[at + NX * step]!, heights[at + (NX + 1) * step]!) < -0.02) continue;
        if (Math.abs((i * STEP - WATER.a) / WATER.a) ** WATER.n + Math.abs((j * STEP - WATER.b) / WATER.b) ** WATER.n > 1.02) continue;
        const [a, b, c, d] = [put(i, j), put(i + step, j), put(i, j + step), put(i + step, j + step)];
        into(at).push(a, c, b, b, c, d);
      }
  };
  cells(1, (at) => (country[at] ? flat : isles));
  const coarse: number[] = [];
  cells(2, () => coarse);
  return { position: new Float32Array(position), color: new Float32Array(color), isles, country: flat, coarse };
}
