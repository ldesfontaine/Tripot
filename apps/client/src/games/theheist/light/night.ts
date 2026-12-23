import * as THREE from "three";
import { COOL, WARM } from "../../common/three/postfx.js";
import { openOf } from "./openness.js";
import { CELL, gridsOf, sliceZ, type MapDef, type MapId } from "@tripot/shared/theheist";

/*
 * La pénombre d'un lieu travaillé, pour l'image seulement : clair de lune par la verrière, veilleuses basses, coins profonds.
 * Rien ici n'éclaire un corps pour les règles. Tout reste donc nettement sous la clarté d'un endroit où l'on se fait voir : ces lueurs
 * montrent les volumes et les matières, jamais un danger.
 */
type Glow = [color: number, power: number];
type V3 = [number, number, number];
export interface Hush {
  sky: Glow;
  ground: Glow;
  fill: { color: number; power: number; from: V3 };
  /** Lune. Dehors, elle suit celle d'ambiance.ts, dont les ombres sont déjà calculées. */
  moon: { color: number; power: number; from: V3 } | null;
  /** Verrière : milieu, hauteur, demi-tailles, travées. Rien : le ciel est ouvert, ou il n'y en a pas. */
  pane: { at: V3; hw: number; hd: number; cols: number; rows: number } | null;
  /** Veilleuses sur pile : teinte, force, portée ; `cut` : part qui reste, plus rouge, quand le secteur tombe. */
  lamp: { color: number; power: number; reach: number; cut: number };
  /** Étalonnage : contraste, force des teintes. */
  grade: readonly [number, number];
  /** Sol mouillé par endroits : part de flaques, de 0 à 1 ; sous l'averse, tout le sol brille. */
  wet: number;
  /** Place au mur, et vers où elles regardent. */
  spots: readonly [x: number, y: number, z: number, to: "n" | "s" | "e" | "w"][];
}

const L = 0.34;
const UP = 3.94;
export const HUSH: Partial<Record<MapId, Hush>> = {
  casino: {
    sky: [0x9297a8, 0.31], ground: [0x8a6a62, 0.27],
    fill: { color: 0xa2a9c2, power: 0.4, from: [0.75, -0.5, 0.35] },
    moon: { color: 0xb6c4e2, power: 0.45, from: [0.44, -0.4, 0.8] },
    pane: { at: [23, 18.31, 6.75], hw: 10.3, hd: 6.7, cols: 6, rows: 4 },
    lamp: { color: 0xff9c4a, power: 0.95, reach: 3.4, cut: 0.75 },
    grade: [0.6, 1], wet: 0,
    spots: [
      // Grande salle.
      [14, 8.15, L, "n"], [18.8, 8.15, L, "n"], [28, 8.15, L, "n"], [33, 8.15, L, "n"], [16.4, 27.85, L, "s"], [20.6, 27.85, L, "s"], [25.4, 27.85, L, "s"], [30.4, 27.85, L, "s"],
      [12.15, 9.6, L, "e"], [12.15, 16.2, L, "e"], [12.15, 21.4, L, "e"], [12.15, 26.4, L, "e"], [33.85, 10.4, L, "w"], [33.85, 16.2, L, "w"], [33.85, 26.4, L, "w"],
      // Machines, bar, entrée, coulisses.
      [0.6, 11, L, "e"], [0.6, 18, L, "e"], [0.6, 25, L, "e"], [11.85, 9.6, L, "w"], [11.85, 16.2, L, "w"], [11.85, 21.4, L, "w"], [45.4, 11, L, "w"], [45.4, 24, L, "w"], [34.15, 10.4, L, "e"], [34.15, 26.4, L, "e"],
      [7, 0.6, L, "n"], [15, 0.6, L, "n"], [31, 0.6, L, "n"], [39, 0.6, L, "n"], [18.8, 7.85, L, "s"], [28, 7.85, L, "s"], [16.4, 28.15, L, "n"], [25.4, 28.15, L, "n"], [35.6, 28.15, L, "n"], [10, 39.4, L, "s"], [36, 39.4, L, "s"],
      // Balcon.
      [7, 0.6, UP, "n"], [15, 0.6, UP, "n"], [31, 0.6, UP, "n"], [39, 0.6, UP, "n"], [0.6, 16, UP, "e"], [45.4, 20, UP, "w"],
    ],
  },
  // Dehors, la nuit est bleue et claire en haut ; le pavé mouillé rend la lumière des lampadaires.
  rue: {
    sky: [0x7d95c4, 0.36], ground: [0x7a7470, 0.2],
    fill: { color: 0x93a9d6, power: 0.26, from: [0.8, -0.45, 0.3] },
    moon: { color: 0xadc2ee, power: 0.36, from: [0.5, 0.42, 0.76] },
    pane: null,
    lamp: { color: 0xffb066, power: 0.7, reach: 3, cut: 0.75 },
    grade: [0.45, 0.8], wet: 0.5,
    spots: [],
  },
  // Sous terre, une pénombre froide et plate ; l'humidité fait briller le quai par plaques.
  metro: {
    sky: [0x86a0aa, 0.34], ground: [0x66747a, 0.25],
    fill: { color: 0xa4c0ca, power: 0.32, from: [0.7, -0.55, 0.35] },
    moon: null, pane: null,
    lamp: { color: 0xffb45e, power: 0.8, reach: 3.2, cut: 0.75 },
    grade: [0.5, 0.5], wet: 0.28,
    spots: [],
  },
};
const TO = { n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] } as const;
const unit = ([x, y, z]: V3): V3 => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};

/** Veilleuses qui ont bien un mur derrière elles, et le champ libre devant : un plan qui bouge ne laisse pas de lampe en l'air. */
export function nightLamps(def: MapDef): { x: number; y: number; z: number; nx: number; ny: number }[] {
  const { walls } = gridsOf(def);
  return (HUSH[def.id]?.spots ?? []).flatMap(([x, y, z, to]) => {
    const [nx, ny] = TO[to];
    const held = [-0.12, 0.12].every((k) => walls.around(x - nx * 0.06 + ny * k, y - ny * 0.06 + nx * k, z) >= 0);
    const clear = [0.05, 0.3].every((k) => walls.around(x + nx * k, y + ny * k, z) < 0);
    const gate = def.gates.some((g) => Math.abs(g.z0 - (z - L)) < 1.5 && Math.hypot(g.x - x, g.y - y) < g.w / 2 + 0.25);
    return held && clear && !gate ? [{ x, y, z, nx, ny }] : [];
  });
}

const done = new WeakMap<MapDef, Uint8Array>();
const going = new WeakMap<MapDef, Generator<void, Uint8Array>>();
/** Avance ce calcul ; vrai quand il est prêt, ou quand ce lieu n'en a pas besoin. */
export function bakeNight(def: MapDef, more: () => boolean = () => true): boolean {
  if (done.has(def) || !HUSH[def.id]) return true;
  let g = going.get(def);
  if (!g) going.set(def, (g = night(def, HUSH[def.id]!)));
  do {
    const r = g.next();
    if (r.done) return done.set(def, r.value), going.delete(def), true;
  } while (more());
  return false;
}

/** Quatre octets par case : d'où viennent les veilleuses (x, y, longueur : leur force), le vide alentour, la lune. */
function* night(def: MapDef, h: Hush): Generator<void, Uint8Array> {
  const { cols, rows, layers, slices, solid, walls } = gridsOf(def);
  const plane = cols * rows;
  const out = new Uint8Array(plane * layers * 4);
  const warm = new Float32Array(plane * 2);
  const lamps = nightLamps(def);
  const [mx, my, mz] = unit(h.moon?.from ?? [0, 0, 1]);
  // À ciel ouvert, ombres de la lune déjà calculées avec l'ouverture du lieu.
  const sky = h.pane ? null : openOf(def);
  const R = 9;
  const a = new Float32Array(plane);
  const sum = new Float32Array(Math.max(cols, rows) + 1);
  for (let k = 0; k < layers; k++) {
    const z = sliceZ(slices, k);
    warm.fill(0);
    for (const l of lamps) {
      const r = h.lamp.reach;
      if (Math.abs(z - l.z) > r) continue;
      const [i0, i1] = [Math.max(0, Math.floor((l.x - r) / CELL)), Math.min(cols - 1, Math.ceil((l.x + r) / CELL))];
      const [j0, j1] = [Math.max(0, Math.floor((l.y - r) / CELL)), Math.min(rows - 1, Math.ceil((l.y + r) / CELL))];
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const [dx, dy, dz] = [(i + 0.5) * CELL - l.x, (j + 0.5) * CELL - l.y, z - l.z];
        const d = Math.hypot(dx, dy, dz);
        const q = 1 - (d * d) / (r * r);
        const front = (dx * l.nx + dy * l.ny) / Math.max(d, 0.2);
        if (q <= 0 || front <= 0 || solid[k * plane + j * cols + i] || walls.blocks(l.x + l.nx * 0.06, l.y + l.ny * 0.06, l.z, l.x + dx, l.y + dy, z)) continue;
        const e = (q * q * (0.35 + 0.65 * front)) / (1 + 1.1 * d * d) / Math.max(0.2, Math.hypot(dx, dy));
        const at = (j * cols + i) * 2;
        warm[at] = warm[at]! - dx * e;
        warm[at + 1] = warm[at + 1]! - dy * e;
      }
      yield;
    }
    // Part de vide à moins de 2,25 m : une alcôve est plus profonde qu'un angle.
    for (let c = 0; c < plane; c++) a[c] = solid[k * plane + c] ? 0 : 1;
    for (const [n, m, s, t] of [[rows, cols, cols, 1], [cols, rows, 1, cols]] as const)
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < m; i++) sum[i + 1] = sum[i]! + a[j * s + i * t]!;
        for (let i = 0; i < m; i++) a[j * s + i * t] = (sum[Math.min(m, i + R + 1)]! - sum[Math.max(0, i - R)]!) / (2 * R + 1);
      }
    yield;
    const p = h.pane;
    const up = p ? (p.at[2] - z) / mz : 0;
    for (let j = 0; j < rows; j++) {
      if (j % 4 === 3) yield;
      for (let i = 0; i < cols; i++) {
      const c = j * cols + i;
      const o = (k * plane + c) * 4;
      const [x, y] = [(i + 0.5) * CELL, (j + 0.5) * CELL];
      const signed = (v: number): number => Math.round(127 + 127 * Math.max(-1, Math.min(1, v)));
      out[o] = signed(warm[c * 2]!);
      out[o + 1] = signed(warm[c * 2 + 1]!);
      out[o + 2] = Math.round(255 * Math.min(1, Math.max(0, (a[c]! - 0.25) / 0.7)));
      if (!p) {
        // 0 sous un toit, la moitié à ciel ouvert, tout au clair de lune.
        out[o + 3] = solid[k * plane + c] || !h.wet || (h.moon && walls.blocks(x, y, z, x, y, 40)) ? 0 : h.moon && sky![(k * plane + c) * 2 + 1]! ? 255 : 128;
        continue;
      }
      const seen = !solid[k * plane + c] && Math.abs(x + mx * up - p.at[0]) < p.hw + 0.4 && Math.abs(y + my * up - p.at[1]) < p.hd + 0.4;
      out[o + 3] = seen && !walls.blocks(x, y, z, x + mx * up, y + my * up, p.at[2]) ? 255 : 0;
     }
    }
    yield;
  }
  return out;
}

/** Ce que la verrière laisse passer : ses montants, l'éventail de chaque travée, des bords doux. */
function shadowOfPane(cols: number, rows: number): THREE.DataTexture {
  const [W, H] = [384, 256];
  const px = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const [u, v] = [((i + 0.5) / W) * cols, ((j + 0.5) / H) * rows];
    // En mètres dans la travée, large de 3,4 environ.
    const [fx, fy] = [(u % 1) * 3.4, ((v % 1) - 0.5) * 3.4];
    const edge = Math.min(fx, 3.4 - fx, 1.7 - Math.abs(fy));
    let k = 0.25 + 0.75 * smooth(0.03, 0.26, edge);
    const r = Math.hypot(fx, fy);
    const turn = Math.atan2(fy, fx) / (Math.PI / 6);
    const spoke = Math.abs(turn - Math.round(turn)) * (Math.PI / 6) * r;
    const long = [2.5, 2, 1.5][Math.min(2, Math.abs(Math.round(turn)))]!;
    k *= 1 - 0.3 * (1 - smooth(0.02, 0.14, spoke)) * (1 - smooth(long - 0.1, long + 0.05, r));
    const out = Math.min(i, j, W - 1 - i, H - 1 - j);
    px[j * W + i] = out < 2 ? 0 : Math.round(255 * k);
  }
  const t = new THREE.DataTexture(px, W, H, THREE.RedFormat);
  t.unpackAlignment = 1;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const ACROSS = 4;
const c = new THREE.Color();
export class Nightfall {
  readonly uniforms: Record<string, { value: unknown }>;
  private readonly map: THREE.DataTexture;
  private readonly pane: THREE.DataTexture;
  private readonly glow = new THREE.Vector4();
  private on = 1;
  /** Étalonnage posé par la matière, quand aucun post-traitement ne s'en charge (cran bas). */
  readonly grade = new THREE.Vector2();
  /** Flaques, et film d'eau partout. */
  private readonly wet = new THREE.Vector2();

  constructor(def: MapDef, readonly h: Hush) {
    bakeNight(def);
    const src = done.get(def)!;
    const { cols, rows, layers } = gridsOf(def);
    const [W, H] = [cols * ACROSS, rows * Math.ceil(layers / ACROSS)];
    const flat = new Uint8Array(W * H * 4);
    for (let k = 0; k < layers; k++) for (let j = 0; j < rows; j++) flat.set(src.subarray((k * rows + j) * cols * 4, (k * rows + j + 1) * cols * 4), ((Math.floor(k / ACROSS) * rows + j) * W + (k % ACROSS) * cols) * 4);
    this.map = new THREE.DataTexture(flat, W, H);
    this.map.magFilter = this.map.minFilter = THREE.LinearFilter;
    this.map.needsUpdate = true;
    this.pane = shadowOfPane(h.pane?.cols ?? 1, h.pane?.rows ?? 1);
    const p = h.pane;
    const v3 = ([hex, k]: Glow): THREE.Vector3 => (c.setHex(hex), new THREE.Vector3(c.r * k, c.g * k, c.b * k));
    const u = <T>(value: T): { value: T } => ({ value });
    this.uniforms = {
      uSky: u(v3(h.sky)), uGround: u(v3(h.ground)), uFill: u(v3([h.fill.color, h.fill.power])), uFillFrom: u(new THREE.Vector3(...unit(h.fill.from))),
      uHush: u(this.map), uPaneMap: u(this.pane), uPane: u(p ? new THREE.Vector4(p.at[0], p.at[1], 0.5 / p.hw, 0.5 / p.hd) : new THREE.Vector4()), uPaneZ: u(p?.at[2] ?? 0), uWet: u(this.wet),
      uSilver: u(v3(h.moon ? [h.moon.color, h.moon.power] : [0, 0])), uSilverFrom: u(new THREE.Vector3(...unit(h.moon?.from ?? [0, 0, 1]))), uEmber: u(this.glow), uGrade: u(this.grade), uCool: u(COOL), uWarm: u(WARM),
    };
    this.wet.x = h.wet;
    this.frame(false, false, 9);
  }
  /** `cut` : le secteur est coupé. Les veilleuses passent sur pile : plus basses, plus rouges. */
  frame(cut: boolean, rain: boolean, sec: number): void {
    if (this.h.wet) this.wet.y += ((rain ? 1 : 0) - this.wet.y) * (1 - Math.exp(-sec / 2.5));
    this.on += ((cut ? 0 : 1) - this.on) * (1 - Math.exp(-sec / 0.4));
    c.setHex(this.h.lamp.color);
    const k = this.h.lamp.power * (this.h.lamp.cut + (1 - this.h.lamp.cut) * this.on);
    this.glow.set(c.r * k, c.g * k * (0.82 + 0.18 * this.on), c.b * k * (0.6 + 0.4 * this.on), 0);
  }
  dispose(): void {
    this.map.dispose();
    this.pane.dispose();
  }
}

export const NIGHT_PARS = /* glsl */ `
#ifdef SANS_NUIT
// Le coin d'étude n'a ni verrière ni veilleuses.
const vec3 uSilver = vec3(0.0); const vec3 uSilverFrom = vec3(0.0, 0.0, 1.0); const vec4 uEmber = vec4(0.0); const vec2 uWet = vec2(0.0);
vec4 hushAt(vec3 p) { return vec4(0.498, 0.498, 0.79, 0.0); }
float silverAt(vec3 p, float seen) { return 0.0; }
#else
uniform sampler2D uHush; uniform sampler2D uPaneMap; uniform vec4 uPane; uniform float uPaneZ; uniform vec3 uSilver; uniform vec3 uSilverFrom; uniform vec4 uEmber; uniform vec2 uWet;
/** Veilleuses (x, y), vide alentour, lune : la même grille que les lampes. */
vec4 hushAt(vec3 p) {
  float s = sliceOf(p.z);
  float k = min(floor(s), uGrid.w - 2.0);
  vec2 c = clamp(p.xy * uGrid.x, vec2(0.5), uGrid.yz - 0.5);
  return mix(texture2D(uHush, (c + tile(k)) * uAtlas), texture2D(uHush, (c + tile(k + 1.0)) * uAtlas), s - k);
}
/** Clair de lune à travers la verrière. */
float silverAt(vec3 p, float seen) {
  if (uPaneZ <= 0.0) return smoothstep(0.55, 0.95, seen);
  vec2 q = (p.xy + uSilverFrom.xy * ((uPaneZ - p.z) / uSilverFrom.z) - uPane.xy) * uPane.zw + 0.5;
  return smoothstep(0.15, 0.85, seen) * texture2D(uPaneMap, q).r;
}
#endif`;
