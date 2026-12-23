import * as THREE from "three";
import { CELL, FLARE, TOP, gridsOf, sliceZ, type Flash, type MapDef } from "@tripot/shared/theheist";
import { gentle } from "../../common/prefs.js";
import { quads } from "./quads.js";

/*
 * Éclairs de tir, fusées au sol, cible qui brille : des lampes de passage. Chacune reçoit une petite grille, calculée
 * quand elle apparaît ou se déplace, puis rejoint la somme des lampes. Un mur les arrête comme les autres.
 */
export const FLASHES = 5;
/** Côté d'une grille : de quoi couvrir 8 m de portée. */
const SIDE = 66;

export class Dyn {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly tex: THREE.DataArrayTexture;
  private readonly bytes: Uint8Array;
  private readonly to: Float32Array;
  private readonly from: Float32Array;
  private readonly at: Float32Array;
  private readonly glow: THREE.Vector4[];
  private readonly lamp: THREE.Vector4[];
  /** Place où la grille de chacune a été calculée. */
  private readonly made = Array.from({ length: FLASHES }, () => ({ x: 1e9, y: 0, z: 0, r: 0 }));

  constructor(private readonly def: MapDef, vert: string, frag: string, o: object, size: THREE.Vector2, private readonly across: number, most: number, private readonly tint: THREE.Vector4, private readonly ember: THREE.Vector4) {
    const { layers } = gridsOf(def);
    this.bytes = new Uint8Array(SIDE * SIDE * layers * FLASHES);
    this.tex = new THREE.DataArrayTexture(this.bytes, SIDE, SIDE, layers * FLASHES);
    this.tex.format = THREE.RedFormat;
    this.tex.unpackAlignment = 1;
    this.tex.needsUpdate = true;
    const n = layers * FLASHES * 4;
    [this.to, this.from, this.at] = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    this.glow = Array.from({ length: most }, () => tint.clone().setW(0));
    this.lamp = Array.from({ length: most }, () => new THREE.Vector4(0, 0, 0, 1));
    this.mesh = new THREE.Mesh(quads(this.to, this.from, this.at), new THREE.ShaderMaterial({ ...o, vertexShader: vert, fragmentShader: frag, uniforms: { uSize: { value: size }, uMasks: { value: this.tex }, uGlow: { value: this.glow }, uLamp: { value: this.lamp } } }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  static bytes(layers: number): number {
    return SIDE * SIDE * layers * FLASHES;
  }

  /** Vrai s'il faut refaire la somme. */
  frame(all: readonly Flash[], time: number): boolean {
    let changed = false;
    let any = false;
    for (let i = 0; i < FLASHES; i++) {
      const f = all[i];
      const g = this.glow[i]!;
      // Une fusée brûle rouge et vacille ; en moyenne elle éclaire ce que disent les règles, et sa zone ne bouge pas.
      const flare = !!f && f.r === FLARE.r;
      const w = f ? f.power * (flare && !gentle() ? 1 + 0.09 * Math.sin(time * 23 + i) + 0.06 * Math.sin(time * 41 + i * 2) : 1) : 0;
      const hue = flare ? this.ember : this.tint;
      if (f && g.x !== hue.x) g.set(hue.x, hue.y, hue.z, g.w);
      if (Math.abs(g.w - w) > 0.004) (g.w = w), (changed = true);
      if (!f) continue;
      any = true;
      const m = this.made[i]!;
      if (Math.hypot(f.x - m.x, f.y - m.y, f.z - m.z) < 0.16 && Math.abs(m.r - f.r) < 0.05) continue;
      Object.assign(m, { x: f.x, y: f.y, z: f.z, r: f.r });
      this.fill(i, f);
      changed = true;
    }
    this.mesh.visible = any;
    return changed;
  }

  private fill(slot: number, f: Flash): void {
    const { cols, rows, layers, slices, walls, solid } = gridsOf(this.def);
    const plane = cols * rows;
    const x0 = Math.max(0, Math.floor((f.x - f.r) / CELL));
    const y0 = Math.max(0, Math.floor((f.y - f.r) / CELL));
    const w = Math.min(SIDE, cols - x0, Math.ceil((f.x + f.r) / CELL) - x0);
    const h = Math.min(SIDE, rows - y0, Math.ceil((f.y + f.r) / CELL) - y0);
    // Loin de la source, une case sur deux suffit : on calcule par paires.
    const step = f.r > 4 ? 2 : 1;
    this.lamp[slot]!.set(f.x, f.y, f.z, f.r);
    for (let k = 0; k < layers; k++) {
      const z = sliceZ(slices, k);
      const layer = slot * layers + k;
      const o = layer * SIDE * SIDE;
      const e = (layer) * 4;
      const near = Math.abs(z - f.z) < f.r;
      this.to.set([(k % this.across) * cols + x0, Math.floor(k / this.across) * rows + y0, near ? w : 0, near ? h : 0], e);
      this.from.set([0, 0, layer, slot], e);
      this.at.set([x0, y0, z, 1], e);
      if (!near) continue;
      for (let j = 0; j < h; j += step)
        for (let i = 0; i < w; i += step) {
          const x = (i + x0 + step / 2) * CELL;
          const y = (j + y0 + step / 2) * CELL;
          const q = 1 - ((x - f.x) ** 2 + (y - f.y) ** 2 + (z - f.z) ** 2) / (f.r * f.r);
          const b = q <= 0 || solid[k * plane + (j + y0) * cols + i + x0] || walls.blocks(f.x, f.y, f.z, x, y, z) ? 0 : Math.round(Math.sqrt((q * q) / TOP) * 255);
          for (let v = 0; v < step; v++) for (let u = 0; u < step; u++) this.bytes[o + (j + v) * SIDE + i + u] = b;
        }
      this.tex.addLayerUpdate(layer);
    }
    this.tex.needsUpdate = true;
    for (const n of ["aTo", "aFrom", "aAt"]) this.mesh.geometry.getAttribute(n)!.needsUpdate = true;
  }

  dispose(): void {
    this.tex.dispose();
  }
}
