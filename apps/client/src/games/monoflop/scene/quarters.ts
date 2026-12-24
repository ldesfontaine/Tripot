import * as THREE from "three";
import { TILES } from "@tripot/shared";
import { WIDEN, along, place } from "./caledonie.js";
import { BEHIND, DECK_SPOTS, DICE_ZONE, PATH, PEBBLE, SPOTS, WATER, lotOffset } from "./layout.js";
import { BULK, PROPS, type PropName } from "./props.js";
import { countryAt, heightAt } from "./relief.js";
import { afloat, onCourse } from "./sea.js";

/*
 * Ce qui pousse et ce qui vit dans chaque quartier. Semis déterministe : chaque objet vérifie qu'il ne
 * cache ni une dalle, ni une parcelle, ni les dés, ni les cartes depuis la vue d'ensemble.
 */

interface Spot {
  x: number;
  z: number;
  y: number;
  s: number;
  r: number;
  tint?: number;
}

const LEAN = 1 / 22;

/** Tirage reproductible dans [0, 1). */
const dice = (k: number, salt: number) => {
  const v = Math.sin(k * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** L'objet laisse-t-il voir dalles, parcelles, dés et cartes ? */
export function clear(x: number, z: number, r: number, h: number): boolean {
  if (Math.abs(x / (WATER.a - r - 0.06)) ** WATER.n + Math.abs(z / (WATER.b - r - 0.06)) ** WATER.n > 1) return false;
  // Empreinte à l'écran : du pied de l'objet à la projection de son sommet.
  const x0 = Math.min(x, x + x * h * LEAN) - r;
  const x1 = Math.max(x, x + x * h * LEAN) + r;
  const z0 = z - h * BEHIND - r;
  const z1 = z + r;
  const hits = (cx: number, cz: number, a: number, b: number) => x1 > cx - a && x0 < cx + a && z1 > cz - b && z0 < cz + b;
  for (let i = 0; i < SPOTS.length; i++) {
    const s = SPOTS[i]!;
    if (hits(s.x, s.y - 0.06, PEBBLE.a + 0.09, PEBBLE.b + 0.14)) return false;
    const o = lotOffset(i);
    const wide = TILES[i]!.kind === "land" ? 0.36 : 0.44;
    if (hits(s.x + o.x, s.y + o.z - 0.1, wide, wide)) return false;
  }
  return !hits(DICE_ZONE.x, DICE_ZONE.z, 1.4, 1.3) && !hits(DECK_SPOTS.event.x, DECK_SPOTS.event.z, 0.9, 1.1) && !hits(DECK_SPOTS.custom.x, DECK_SPOTS.custom.z, 0.9, 1.1);
}

type Mix = [name: PropName, share: number, tints?: number[] | undefined, scale?: [number, number]][];
const COATS = [0xf3e8d8, 0xa8683f, 0x6d3f2c, 0xf3e8d8];
const HULLS = [0xf7efe2, 0xd96542, 0x8c9cff, 0xedb84f];
const WALLS = [0xf7e9d2, 0xf0cfa8, 0xe9b7a0, 0xd9cbe6, 0xf7efe2];
const CANVAS = [0xd96542, 0xe0568a, 0xedb84f, 0x8c9cff, 0xf7efe2];

/** Par case de départ : ce qu'on sème, et en quelle proportion. */
const SOWN: [from: number, Mix][] = [
  [-0.5, [["tuft", 0.42], ["niaouli", 0.36, undefined, [1, 1.5]], ["shrub", 0.12], ["cow", 0.1, COATS, [1.2, 1.4]]]],
  [7.5, [["rock", 0.36, [0xa8573a, 0x8a4630]], ["tuft", 0.2], ["niaouli", 0.24, undefined, [1, 1.4]], ["shrub", 0.12], ["truck", 0.08, undefined, [1.2, 1.3]]]],
  [12.6, [["palm", 0.55, undefined, [1, 1.35]], ["shrub", 0.3], ["rock", 0.15, [0xf3ead8]]]],
  [19.5, [["pine", 0.55, undefined, [0.95, 1.35]], ["shrub", 0.2], ["rock", 0.25, [0x8f3a26, 0x6e2b22]]]],
  [23.6, [["block", 0.34, WALLS, [0.9, 1.4]], ["palm", 0.2], ["lamp", 0.16], ["car", 0.18, HULLS], ["shrub", 0.12]]],
  [29.5, [["parasol", 0.45, CANVAS], ["palm", 0.35, undefined, [1, 1.35]], ["shrub", 0.2]]],
  [32.5, [["palm", 0.6], ["shrub", 0.4]]],
];

const CASTS = (name: string) => !["tuft", "canopy", "buoy"].includes(name);
/** Part gardée au cran bas : la végétation s'éclaircit, les repères des quartiers restent. */
const KEPT: Partial<Record<PropName, number>> = { tuft: 0, canopy: 0.5, shrub: 0.35, palm: 0.5, pine: 0.55, niaouli: 0.55, rock: 0.5, pile: 0.6 };

/** Éclaircit le décor (cran bas), ou le rétablit. */
export function thinOut(country: THREE.Group, low: boolean): void {
  for (const m of country.children as THREE.InstancedMesh[]) {
    m.count = low ? Math.ceil(m.instanceMatrix.count * (KEPT[m.name as PropName] ?? 1)) : m.instanceMatrix.count;
    m.visible = m.count > 0;
    m.castShadow = !low && CASTS(m.name);
  }
}

/** Ce qui flotte partage un matériau à part, qui le fait danser sur l'eau. */
const FLOATS = ["boat", "dinghy", "buoy"];

export function plantCountry(): { group: THREE.Group; /** Bateaux et bouées au mouillage. */ floating: THREE.Object3D[]; live(t: number): void } {
  const plots = Object.fromEntries(Object.keys(PROPS).map((k) => [k, [] as Spot[]])) as Record<PropName, Spot[]>;
  const taken: { x: number; z: number; r: number }[] = [];
  const put = (name: PropName, p: Omit<Spot, "y"> & { y?: number }): boolean => {
    const [r, h] = BULK[name];
    if (!clear(p.x, p.z, r * p.s, h * p.s)) return false;
    if (taken.some((q) => (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < (q.r + r * p.s) ** 2)) return false;
    taken.push({ x: p.x, z: p.z, r: r * p.s });
    plots[name].push({ ...p, y: p.y ?? heightAt(p.x, p.z) - 0.006 });
    return true;
  };

  // D'abord les pièces uniques, puis le semis autour d'elles.
  const beside = (i: number, dx: number, dz: number) => ({ x: SPOTS[i]!.x + dx, z: SPOTS[i]!.y + dz });
  put("windpump", { ...beside(5, 1.72, 0.1), s: 1.25, r: 0.4 });
  for (let k = 0; k < 9; k++) put("fence", { ...beside(2 + Math.floor(k / 2), 1.62 + (k % 2) * 0.04, -0.3 + (k % 2) * 0.36), s: 1, r: Math.PI / 2 });

  for (let k = 0; k < 24000; k++) {
    const x = (dice(k, 1) * 2 - 1) * WATER.a;
    const z = (dice(k, 2) * 2 - 1) * WATER.b;
    const { m, t } = countryAt(x, z);
    if (m < 0.09) continue;
    const mixOf = (t < 37.5 && SOWN.filter(([from]) => t >= from).at(-1)) || SOWN[0]!;
    let pick = dice(k, 3);
    const [name, , tints, scale] = mixOf[1].find(([, share]) => (pick -= share) < 0) ?? mixOf[1][0]!;
    const [lo, hi] = scale ?? [0.85, 1.2];
    const r = name === "block" ? 0 : dice(k, 5) * Math.PI * 2;
    put(name, { x, z, s: lo + dice(k, 4) * (hi - lo), r, ...(tints ? { tint: tints[k % tints.length]! } : {}) });
  }

  // Grande Terre et petites îles : forêt sombre à l'est, pins colonnaires au sud, cocotiers sur les plages.
  // Nouméa, en miniature sur sa presqu'île.
  const city = place(98.5, -103.5, WIDEN);
  for (let k = 0; k < 60; k++) {
    const x = city.x + (dice(k, 31) - 0.5) * 0.5;
    const z = city.z + dice(k, 32) * 0.4;
    if (heightAt(x, z) > 0.032) put("block", { x, z, r: 0, s: 0.3 + dice(k, 33) * 0.14, tint: WALLS[k % WALLS.length]! });
  }
  const isle = place(195, -145);
  for (let k = 0; k < 5200; k++) {
    const x = dice(k, 11) * 14 - 7;
    const z = dice(k, 12) * 7.4 - 5.4;
    const y = heightAt(x, z);
    if (y < 0.03 || countryAt(x, z).m > -0.05) continue;
    const { u, v } = along(x, z);
    const s = 0.55 + dice(k, 13) * 0.35;
    const south = u > 2.7 || Math.hypot(x - isle.x, z - isle.z) < 0.6;
    const at = { x, z, r: k, s };
    if (y < 0.055) plots.palm.length < 90 && put("palm", { ...at, s: s * 0.8 });
    else if (south && y < 0.5 && k % 2 === 0) put("pine", { ...at, s: s * 0.75 });
    else if (y < 0.55 && (v < -0.1 + Math.sin(u * 2.1) * 0.15 || y < 0.14) && k % 3) put("canopy", { ...at, s: s * 1.5, tint: [0x4b5636, 0x5d6440, 0x3d4830][k % 3]! });
    else if (y < 0.2 && k % 4 === 0) put("niaouli", { ...at, s: s * 0.6 });
  }

  // Le lagon : pieux du ponton, barques amarrées, voiliers et bouées au large.
  PATH.forEach((p, k) => {
    if (k % 3 || !((p.t > 32.6 && p.t < 37.4) || (p.t > 14.5 && p.t < 15.5) || (p.t > 17.5 && p.t < 18.5))) return;
    for (const side of [-1, 1]) {
      const h = Math.hypot(p.nx * 0.86, p.nz * 0.72) + 0.02;
      plots.pile.push({ x: p.x + p.nx * h * side, z: p.z + p.nz * h * side, y: 0, s: 1, r: 0 });
    }
  });
  for (let k = 0; k < 900; k++) {
    const x = (dice(k, 21) * 2 - 1) * 7;
    const z = (dice(k, 22) * 2 - 1) * 5.6;
    if (heightAt(x, z) > -0.12 || onCourse(x, z)) continue;
    const near = z > 3.9;
    const name = k % 3 === 0 ? "buoy" : near ? "dinghy" : "boat";
    const max = { buoy: 9, dinghy: 9, boat: 10 }[name];
    if (plots[name].length < max && !taken.some((q) => Math.hypot(q.x - x, q.z - z) < 0.75)) put(name, { x, z, y: 0, s: 1.05, r: dice(k, 23) * 6.28, tint: HULLS[k % 4]! });
  }

  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  const floating = afloat(material);
  const o = new THREE.Object3D();
  const c = new THREE.Color();
  for (const [name, spots] of Object.entries(plots) as [PropName, Spot[]][]) {
    if (!spots.length) continue;
    // Mélangés, pour qu'on puisse n'en montrer qu'une partie sans vider un coin du plateau.
    const order = spots.map((p, k) => [dice(k, 41), p] as const).sort((a, b) => a[0] - b[0]);
    spots.splice(0, spots.length, ...order.map(([, p]) => p));
    const m = new THREE.InstancedMesh(PROPS[name](), FLOATS.includes(name) ? floating.material : material, spots.length);
    spots.forEach((p, i) => {
      o.position.set(p.x, p.y, p.z);
      o.rotation.y = p.r;
      o.scale.setScalar(p.s);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, c.set(p.tint ?? 0xffffff));
    });
    m.castShadow = CASTS(name);
    m.receiveShadow = name === "block" || name === "canopy";
    m.name = name;
    group.add(m);
  }
  return { group, floating: group.children.filter((m) => FLOATS.includes(m.name)), live: floating.live };
}
