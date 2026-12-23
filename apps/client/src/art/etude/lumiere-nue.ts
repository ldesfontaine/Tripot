import { CELL, LEVEL, gridsOf, sliceZ, type LightState, type MapDef } from "@tripot/shared/theheist";
import { AMBIANCES } from "../../games/theheist/ambiance.js";
import { openOf } from "../../games/theheist/light/openness.js";
import { TORCHES } from "../../games/theheist/light/shader.js";
import { dirOf } from "../../games/theheist/light/lighting.js";

/*
 * Étude 3D : ce que `Light` donne aux matières, sans Three.js, pour l'essai dans un autre moteur. Même somme des lampes, faite ici par le
 * processeur : le coin d'essai n'a que 32 × 32 cases, et ne change que d'un état à l'autre.
 */
const ACROSS = 4;
const lin = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const couleur = (hex: number): [number, number, number] => [lin(((hex >> 16) & 255) / 255), lin(((hex >> 8) & 255) / 255), lin((hex & 255) / 255)];
function even(hex: number, white = 0.35): [number, number, number] {
  let [r, g, b] = couleur(hex);
  const top = Math.max(r, g, b);
  [r, g, b] = [r + (top - r) * white, g + (top - g) * white, b + (top - b) * white];
  const k = 1 / (r * 0.3 + g * 0.55 + b * 0.15);
  return [r * k, g * k, b * k];
}

export interface Nue {
  w: number;
  h: number;
  e: Float32Array;
  d: Float32Array;
  /** Uniformes à plat, sous leur nom dans LIGHT_PARS. */
  u: Record<string, number | Float32Array>;
}
/** Les torches seules : c'est tout ce qui change d'une image à l'autre. */
export function torchesNues(def: MapDef, s: LightState): { at: Float32Array; to: Float32Array; glow: Float32Array } {
  const { night } = AMBIANCES[def.id];
  const at = new Float32Array(TORCHES * 4);
  const to = new Float32Array(TORCHES * 4);
  const glow = new Float32Array(TORCHES * 4);
  s.torches.slice(0, TORCHES).forEach((t, i) => {
    const cp = Math.cos(t.pitch);
    at.set([t.x, t.y, t.z, t.range], i * 4);
    to.set([Math.cos(t.yaw) * cp, Math.sin(t.yaw) * cp, Math.sin(t.pitch), t.cos], i * 4);
    glow.set(even(night.torch.color, 0.2).map((v) => v * t.power * night.torch.power), i * 4);
  });
  return { at, to, glow };
}
export function lumiereNue(def: MapDef, s: LightState): Nue {
  const { cols, rows, layers, slices, grids } = gridsOf(def);
  const w = cols * ACROSS;
  const h = rows * Math.ceil(layers / ACROSS);
  const e = new Float32Array(w * h * 4);
  const d = new Float32Array(w * h * 4);
  const ouvert = openOf(def);
  for (let k = 0; k < layers; k++) for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const o = ((Math.floor(k / ACROSS) * rows + j) * w + (k % ACROSS) * cols + i) * 4;
    const q = (k * rows + j) * cols + i;
    e[o + 3] = ouvert[q * 2]! / 255;
    d[o + 3] = ouvert[q * 2 + 1]! / 255;
  }
  grids.forEach((g, n) => {
    if (!s.lamps[n]) return;
    const l = def.lamps[n]!;
    const c = even(l.color);
    for (let k = 0; k < g.n; k++) for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) {
      const v = LEVEL[g.data[(k * g.h + j) * g.w + i]!]!;
      if (!v) continue;
      const layer = g.k0 + k;
      const o = ((Math.floor(layer / ACROSS) * rows + g.y0 + j) * w + (layer % ACROSS) * cols + g.x0 + i) * 4;
      const t = [l.x - (g.x0 + i + 0.5) * CELL, l.y - (g.y0 + j + 0.5) * CELL, l.z - sliceZ(slices, layer)];
      const r2 = t[0]! ** 2 + t[1]! ** 2 + t[2]! ** 2;
      const q = Math.max(0, 1 - r2 / (l.r * l.r));
      const droit = Math.min(1, v / Math.max(q * q * l.power, 1e-3)) ** 2;
      const lum = (c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15) * v;
      for (let a = 0; a < 3; a++) (e[o + a]! += c[a]! * v), (d[o + a]! += (t[a]! / Math.sqrt(r2)) * lum * droit);
    }
  });
  const { night, fog, rim } = AMBIANCES[def.id];
  const { at, to, glow } = torchesNues(def, s);
  const teinte = ([hex, k]: readonly [number, number]): Float32Array => Float32Array.from(couleur(hex), (v) => v * k);
  return {
    w, h, e, d,
    u: {
      uGrid: Float32Array.of(1 / CELL, cols, rows, layers), uAtlas: Float32Array.of(1 / w, 1 / h), uLow: Float32Array.of(slices.z0, slices.h0, slices.n0), uHigh: Float32Array.of(slices.z1, slices.h1, slices.n1),
      uSky: teinte(night.sky), uGround: teinte(night.ground), uFill: teinte([night.fill.color, night.fill.power]), uFillFrom: Float32Array.from(dirOf(night.fill.from)), uMoon: new Float32Array(3), uMoonFrom: Float32Array.of(0, 0, 1),
      uGains: Float32Array.of(night.lamps, 1, night.sight, slices.z1 - 0.2), uNight: new Float32Array(4), "uTorchAt[0]": at, "uTorchTo[0]": to, "uTorchGlow[0]": glow,
      uBrume: Float32Array.from(couleur(fog[0])), uLoin: Float32Array.of(fog[1], fog[2]), uLisere: Float32Array.from(couleur(rim)),
    },
  };
}
