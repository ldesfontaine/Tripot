import * as THREE from "three";
import type { LightField, MapDef } from "@tripot/shared/theheist";
import { LIGHT_PARS } from "./shader.js";

/*
 * L'ombre qui pose un objet : la pénombre se perd sous lui, et ses deux lampes les plus fortes projettent son plateau au sol, bord doux
 * compris. De la géométrie simple, un rectangle par objet, un seul appel de dessin, à tous les crans. Le vrai objet et le faux passent par ici de
 * la même façon : l'ombre ne trahit personne.
 */
/** Objets d'une grande partie, personnages et tables du lieu. */
const MOST = 160;
const VERT = /* glsl */ `
attribute vec4 aAt; attribute vec4 aSize; attribute vec4 aLampA; attribute vec4 aLampB; attribute vec2 aPower;
varying vec3 vOn; flat varying vec4 vAt; flat varying vec4 vSize; flat varying vec4 vLampA; flat varying vec4 vLampB; flat varying vec2 vPower;
void main() {
  vAt = aAt; vSize = aSize; vLampA = aLampA; vLampB = aLampB; vPower = aPower;
  vec2 c = position.xy * (aSize.xy + 0.9);
  float s = sin(aAt.w); float k = cos(aAt.w);
  vOn = vec3(aAt.x + c.x * k - c.y * s, aAt.y + c.x * s + c.y * k, aAt.z + 0.013);
  gl_Position = projectionMatrix * viewMatrix * vec4(vOn.x, vOn.z, -vOn.y, 1.0);
}`;
const FRAG = /* glsl */ `
#define AIR
precision highp sampler2DShadow;
${LIGHT_PARS}
varying vec3 vOn; flat varying vec4 vAt; flat varying vec4 vSize; flat varying vec4 vLampA; flat varying vec4 vLampB; flat varying vec2 vPower;
float box2(vec2 q, vec2 h) { vec2 d = abs(q) - h; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
vec2 inside(vec2 p) { vec2 q = p - vAt.xy; float s = sin(vAt.w); float k = cos(vAt.w); return vec2(q.x * k + q.y * s, q.y * k - q.x * s); }
/** Part de cette lampe que l'objet arrête ici. */
float castBy(vec4 lamp, float power, float all) {
  vec3 l = lamp.xyz - vOn;
  float q = max(0.0, 1.0 - dot(l, l) / (lamp.w * lamp.w));
  if (power <= 0.0 || q <= 0.0 || l.z <= vSize.z + 0.1) return 0.0;
  float t = vSize.z / l.z;
  float w = 0.03 + 0.20 * t / (1.0 - t);
  return (1.0 - smoothstep(-w, w, box2(inside(vOn.xy + l.xy * t), vSize.xy))) * min(1.0, q * q * power * uGains.x / max(all, 1e-3));
}
void main() {
  // vSize : demi-largeur, demi-profondeur, hauteur du plateau, plein (1) ou sur pieds (0).
  vec2 at = inside(vOn.xy);
  float gap = max(0.0, box2(at, vSize.xy));
  float h = mix(vSize.z, 0.10, vSize.w);
  float touch = mix(0.34, 0.58, vSize.w) * exp(-gap / (0.05 + 0.22 * h)) * (1.0 - smoothstep(0.0, 0.85, gap));
  vec4 e; vec4 d; lampsAt(vOn + vec3(0.0, 0.0, 0.5), e, d);
  float all = dot(e.rgb, vec3(0.3, 0.55, 0.15)) * uGains.x + dot(uSky, vec3(0.33)) * uGains.y * uDeep.x;
  float dark = castBy(vLampA, vPower.x, all) + castBy(vLampB, vPower.y, all);
  float rim = 1.0 - smoothstep(0.45, 0.88, max(abs(at.x) - vSize.x, abs(at.y) - vSize.y));
  // Un plancher : on devine toujours le tapis dans l'ombre.
  gl_FragColor = vec4(vec3(max(0.34, (1.0 - touch) * (1.0 - min(0.5, dark * 0.5) * rim))), 1.0);
}`;

/** Un point s'éclaire de ses deux plus fortes lampes : elles ne changent pas tant qu'il ne bouge pas. */
interface Lit {
  a: number;
  b: number;
}

export class Grounds {
  readonly mesh: THREE.Mesh;
  private n = 0;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly put: Record<"aAt" | "aSize" | "aLampA" | "aLampB" | "aPower", THREE.InstancedBufferAttribute>;
  private readonly known = new Map<number, Lit>();

  constructor(private readonly def: MapDef, private readonly field: LightField, uniforms: Record<string, { value: unknown }>, private readonly level: Float32Array) {
    this.geo.setAttribute("position", new THREE.BufferAttribute(Float32Array.from([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    this.geo.setIndex([0, 1, 2, 2, 1, 3]);
    const add = (name: string, size: number): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(MOST * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
      return a;
    };
    this.put = { aAt: add("aAt", 4), aSize: add("aSize", 4), aLampA: add("aLampA", 4), aLampB: add("aLampB", 4), aPower: add("aPower", 2) };
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      // Elle ne fait qu'assombrir : ce qu'il y a dessous, multiplié.
      blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  begin(): void {
    this.n = 0;
  }
  /** `hw`, `hd` : demi-emprise ; `top` : hauteur de ce qui fait de l'ombre ; `full` : posé de tout son long, ou sur pieds. */
  add(x: number, y: number, z: number, turn: number, hw: number, hd: number, top: number, full: boolean): void {
    if (this.n >= MOST) return;
    const i = this.n++;
    const { aAt, aSize, aLampA, aLampB, aPower } = this.put;
    aAt.setXYZW(i, x, y, z, turn);
    aSize.setXYZW(i, hw, hd, top, full ? 1 : 0);
    const { a, b } = this.lamps(x, y, z);
    for (const [to, n, k] of [[aLampA, a, 0], [aLampB, b, 1]] as const) {
      const l = this.def.lamps[n];
      if (l) to.setXYZW(i, l.x, l.y, l.z, l.r);
      aPower.setComponent(i, k, l ? l.power * this.level[n]! : 0);
    }
  }
  private lamps(x: number, y: number, z: number): Lit {
    // Une case de 25 cm, comme les grilles de lumière.
    const key = Math.floor(x * 4) + 512 * (Math.floor(y * 4) + 512 * Math.floor(z * 2));
    let l = this.known.get(key);
    if (l) return l;
    l = { a: -1, b: -1 };
    let [ea, eb] = [0.02, 0.02];
    for (let i = 0; i < this.def.lamps.length; i++) {
      const e = this.field.lampAt(i, x, y, z + 1);
      if (e > ea) (l.b = l.a), (eb = ea), (l.a = i), (ea = e);
      else if (e > eb) (l.b = i), (eb = e);
    }
    if (this.known.size > 4000) this.known.clear();
    this.known.set(key, l);
    return l;
  }
  end(): void {
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) for (const a of Object.values(this.put)) a.needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
