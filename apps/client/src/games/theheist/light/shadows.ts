import * as THREE from "three";
import type { LightField, MapDef, Space } from "@tripot/shared/theheist";
import { dressMaterial, type SkinSource } from "../../common/models/material.js";
import { sceneSize } from "../../common/three/display.js";
import { LIGHT_PARS } from "./shader.js";
import { copy, outline, slim, type Outline } from "./torches.js";

/*
 * L'ombre d'un personnage sous les lampes : sa vraie silhouette, animée, projetée depuis la lampe sur le sol, et sur le mur
 * derrière lui. Elle n'enlève que la part de cette lampe : une ombre s'efface là où une autre lampe éclaire.
 * (Devant une torche, c'est la carte d'ombres de torches.ts qui s'en charge.)
 */

/** Lampes par personnage, et ombres en tout. */
const LAMPS = 2;
const MOST = 40;
/** Au-delà, une ombre ne se lit plus. */
const FAR = 18;
/** Longueur d'une ombre au sol (m). */
const LONG = 4;

const HEAD = /* glsl */ `
attribute vec4 aLamp; attribute vec4 aPlane; attribute vec4 aMask; attribute vec4 aFoot; attribute vec4 aSpan;
flat varying vec4 vLamp; flat varying vec4 vPlane; flat varying vec4 vMask; flat varying vec4 vFoot; flat varying vec4 vSpan; flat varying float vNth;`;
const FRAG = /* glsl */ `
precision highp sampler2DArray;
#define AIR
${LIGHT_PARS}
uniform sampler2DArray uMasks; uniform mat4 uBack; uniform mat4 uFront; uniform vec2 uView;
flat varying vec4 vLamp; flat varying vec4 vPlane; flat varying vec4 vMask; flat varying vec4 vFoot; flat varying vec4 vSpan; flat varying float vNth;
float maskAt(vec2 c, float k) {
  vec2 q = c - 0.5; vec2 b = floor(q); vec2 f = q - b;
  ivec2 o = ivec2(vMask.zw); ivec2 top = ivec2(vSpan.xy) - 1;
  ivec2 i = ivec2(b);
  float v = 0.0;
  for (int n = 0; n < 4; n++) {
    ivec2 s = ivec2(n & 1, n >> 1);
    ivec2 at = i + s;
    if (at.x < 0 || at.y < 0 || at.x > top.x || at.y > top.y) continue;
    float m = texelFetch(uMasks, ivec3(o + at, int(k)), 0).r;
    v += m * m * 2.0 * (s.x == 1 ? f.x : 1.0 - f.x) * (s.y == 1 ? f.y : 1.0 - f.y);
  }
  return v;
}
void main() {
  // Le point du plan sous ce pixel, tiré de l'écran seul : deux triangles d'une même ombre tombent à la même profondeur,
  // et le second est refusé. L'ombre ne se noircit pas elle-même.
  vec2 ndc = gl_FragCoord.xy / uView * 2.0 - 1.0;
  vec4 a = uBack * vec4(ndc, -1.0, 1.0); vec4 b = uBack * vec4(ndc, 1.0, 1.0);
  a.xyz /= a.w; b.xyz /= b.w;
  float t = (vPlane.w - dot(vPlane.xyz, a.xyz)) / dot(vPlane.xyz, b.xyz - a.xyz);
  vec3 q = a.xyz + (b.xyz - a.xyz) * t;
  if (distance(q, vFoot.xyz) > vFoot.w) discard;
  vec4 c = uFront * vec4(q + vPlane.xyz * (0.018 + 0.002 * vNth), 1.0);
  gl_FragDepth = c.z / c.w * 0.5 + 0.5;
  vec3 p = vec3(q.x, -q.z, q.y) + vec3(vPlane.x, -vPlane.z, vPlane.y) * 0.3;
  vec4 e; vec4 d;
  lampsAt(p, e, d);
  float all = dot(e.rgb, vec3(0.3, 0.55, 0.15));
  float own = maskAt(p.xy * uGrid.x - vMask.xy, floor(sliceOf(p.z) + 0.5));
  float dusk = dot(uSky, vec3(0.33)) * uGains.y * uDeep.x;
  float part = clamp(own * uGains.x / max(all * uGains.x + dusk, 1e-4), 0.0, 1.0);
  float soft = 1.0 - smoothstep(vFoot.w * 0.55, vFoot.w, distance(q, vFoot.xyz));
  gl_FragColor = vec4(vec3(0.004, 0.003, 0.008), part * soft * 0.92 * vSpan.w);
  if (gl_FragColor.a < 0.02) discard;
}`;

interface Copy {
  src: THREE.InstancedMesh;
  mesh: THREE.InstancedMesh;
  row: THREE.InstancedBufferAttribute;
  shape: Outline;
  own: Record<"aLamp" | "aPlane" | "aMask" | "aFoot" | "aSpan", THREE.InstancedBufferAttribute>;
}
/** Emprise d'une lampe : première case, place dans la texture, taille. */
export interface Patch {
  x0: number;
  y0: number;
  sx: number;
  sy: number;
  w: number;
  h: number;
}

export class Shadows {
  readonly group = new THREE.Group();
  private copies: Copy[] = [];
  private mat: THREE.ShaderMaterial | null = null;
  private readonly back = { value: new THREE.Matrix4() };
  private readonly front = { value: new THREE.Matrix4() };
  private readonly view = { value: new THREE.Vector2(1, 1) };
  private readonly m = new THREE.Matrix4();
  /** Mur trouvé par `wall` : normale et décalage. */
  private readonly plane = new THREE.Vector4();

  constructor(private readonly def: MapDef, private readonly space: Space, private readonly field: LightField, private readonly patches: Patch[], private readonly shared: Record<string, { value: unknown }>, private readonly masks: THREE.Texture) {}

  private low = false;
  /** Cran bas : des silhouettes de moins de triangles. */
  detail(low: boolean): void {
    this.low = low;
    for (const c of this.copies) c.mesh.geometry.setIndex(low ? c.shape.thin : c.shape.full);
  }

  bodies(figures: SkinSource & { group: THREE.Group }): void {
    this.clear();
    this.mat = dressMaterial(new THREE.ShaderMaterial({
      uniforms: { ...this.shared, uMasks: { value: this.masks }, uBack: this.back, uFront: this.front, uView: this.view },
      vertexShader: `#include <common>
      ${HEAD}
      void main() {
        #include <begin_vertex>
        vec3 p = (instanceMatrix * vec4(transformed, 1.0)).xyz;
        vec3 l = aLamp.xyz;
        float to = dot(aPlane.xyz, p - l);
        float k = clamp((aPlane.w - dot(aPlane.xyz, l)) / min(to, -0.12), 1.0, 9.0);
        vLamp = aLamp; vPlane = aPlane; vMask = aMask; vFoot = aFoot; vSpan = aSpan; vNth = float(gl_InstanceID);
        gl_Position = projectionMatrix * viewMatrix * vec4(l + (p - l) * k, 1.0);
      }`,
      fragmentShader: FRAG,
      transparent: true, depthWrite: true, depthFunc: THREE.LessDepth, side: THREE.DoubleSide,
    }), { skin: figures, paint: false });
    for (const [src, light] of slim(figures)) {
      const { mesh, row, own } = copy(light, this.mat, MOST, ["aLamp", "aPlane", "aMask", "aFoot", "aSpan"]);
      mesh.renderOrder = 2;
      this.group.add(mesh);
      this.copies.push({ src, mesh, row, own: own as Copy["own"], shape: outline(light) });
    }
    this.detail(this.low);
  }

  frame(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, level: Float32Array): void {
    if (!this.copies.length) return;
    sceneSize(renderer, this.view.value);
    this.front.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.back.value.copy(this.front.value).invert();
    for (const c of this.copies) {
      let n = 0;
      const from = c.src.instanceMatrix.array as Float32Array;
      const rows = c.src.geometry.getAttribute("row")!.array as Float32Array;
      for (let i = 0; i < c.src.count; i++) {
        const o = i * 16;
        const [x, y, z] = [from[o + 12]!, -from[o + 14]!, from[o + 13]!];
        if (Math.hypot(x - camera.position.x, -y - camera.position.z) > FAR) continue;
        n = this.cast(c, n, x, y, z, rows[i]!, from, o, level);
      }
      c.mesh.count = n;
      c.mesh.visible = n > 0;
      if (!n) continue;
      c.mesh.instanceMatrix.needsUpdate = c.row.needsUpdate = true;
      for (const a of Object.values(c.own)) a.needsUpdate = true;
    }
  }

  /** Les ombres d'un personnage : ses deux lampes les plus fortes, au sol et au mur. */
  private cast(c: Copy, n: number, x: number, y: number, z: number, row: number, from: Float32Array, o: number, level: Float32Array): number {
    let [a, b, ea, eb] = [-1, -1, 0.05, 0.05];
    for (let i = 0; i < level.length; i++) {
      if (level[i]! <= 0) continue;
      const e = this.field.lampAt(i, x, y, z + 1.1) * level[i]!;
      if (e > ea) (b = a), (eb = ea), (a = i), (ea = e);
      else if (e > eb) (b = i), (eb = e);
    }
    const floor = this.space.groundAt(x, y, z, 0.2);
    for (let k = 0; k < LAMPS; k++) {
      const i = k ? b : a;
      if (i < 0) break;
      const l = this.def.lamps[i]!;
      // La seconde lampe ne compte que si elle tient tête à la première.
      if (l.z < z + 1.9 || (k && eb < ea * 0.5)) continue;
      const far = Math.hypot(x - l.x, y - l.y);
      const [ux, uy] = far > 0.05 ? [(x - l.x) / far, (y - l.y) / far] : [0, 0];
      // Une silhouette entière porte déjà toute son ombre.
      const vis = Math.min(1, (row % 1) * 2.0202) * level[i]!;
      if (n < MOST) this.put(c, n++, from, o, row, i, 0, 1, 0, floor, x, floor, -y, this.reach(x, y, floor, ux, uy), vis);
      // Le mur derrière lui, à hauteur de buste.
      if (!k && far > 0.8 && n < MOST) {
        const dz = z + 1.2 - l.z;
        const len = Math.hypot(far, dz);
        const s = (LONG + len) / len;
        const hit = this.space.ray(x, y, z + 1.2, l.x + (x - l.x) * s, l.y + (y - l.y) * s, l.z + dz * s, false);
        const [hx, hy, hz] = [x + (ux * far * hit) / len, y + (uy * far * hit) / len, z + 1.2 + (dz * hit) / len];
        if (hit < LONG * 0.8 && hz > floor + 0.1 && this.wall(hx, hy, hz)) {
          const p = this.plane;
          this.put(c, n++, from, o, row, i, p.x, p.y, p.z, p.w, hx, hz, -hy, 1.9, vis);
        }
      }
    }
    return n;
  }

  private put(c: Copy, n: number, from: Float32Array, o: number, row: number, lamp: number, nx: number, ny: number, nz: number, w: number, fx: number, fy: number, fz: number, long: number, vis: number): void {
    const l = this.def.lamps[lamp]!;
    const g = this.patches[lamp]!;
    c.mesh.setMatrixAt(n, this.m.fromArray(from, o));
    c.row.setX(n, Math.floor(row));
    c.own.aLamp.setXYZW(n, l.x, l.z, -l.y, lamp);
    c.own.aPlane.setXYZW(n, nx, ny, nz, w);
    c.own.aMask.setXYZW(n, g.x0, g.y0, g.sx, g.sy);
    c.own.aFoot.setXYZW(n, fx, fy, fz, long);
    c.own.aSpan.setXYZW(n, g.w, g.h, 0, vis);
  }

  /** Jusqu'où le sol continue, dans cette direction : une ombre ne flotte pas au-dessus d'une fosse. */
  private reach(x: number, y: number, z: number, ux: number, uy: number): number {
    if (!ux && !uy) return 1.2;
    let d = 0.5;
    while (d < LONG && Math.abs(this.space.groundAt(x + ux * d, y + uy * d, z + 0.05, 0.05) - z) < 0.06) d += 0.35;
    return d;
  }

  /** Face verticale touchée en ce point. */
  private wall(x: number, y: number, z: number): boolean {
    let found = false;
    this.space.near(x, y, 0.06, (s) => {
      if (found || s.ramp || z < s.z0 || z > s.z1 || s.z1 - s.z0 < 1) return;
      if (Math.abs(x - s.x + s.hw) < 0.04) this.plane.set(-1, 0, 0, -(s.x - s.hw)), (found = true);
      else if (Math.abs(x - s.x - s.hw) < 0.04) this.plane.set(1, 0, 0, s.x + s.hw), (found = true);
      else if (Math.abs(y - s.y + s.hd) < 0.04) this.plane.set(0, 0, 1, -(s.y - s.hd)), (found = true);
      else if (Math.abs(y - s.y - s.hd) < 0.04) this.plane.set(0, 0, -1, s.y + s.hd), (found = true);
    });
    return found;
  }

  private clear(): void {
    for (const c of this.copies) this.group.remove(c.mesh), c.mesh.dispose();
    this.copies = [];
    this.mat?.dispose();
  }
  dispose(): void {
    this.clear();
  }
}
