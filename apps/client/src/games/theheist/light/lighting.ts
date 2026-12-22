import * as THREE from "three";
import { CELL, TOP, bakeField, gridsOf, loadMap, sliceZ, type LightState, type MapDef, type MapId, type Torch } from "@tripot/shared/theheist";
import { AMBIANCES } from "../ambiance.js";
import { Dyn } from "./dyn.js";
import { bakeOpen, openOf } from "./openness.js";
import { blank, quads } from "./quads.js";
import { TORCHES } from "./shader.js";

/*
 * L'éclairage d'un lieu, à l'image. Les grilles d'octets du calcul partagé montent telles quelles sur la carte ; quand
 * une lampe change, un seul appel de dessin additionne celles qui brillent dans une petite texture (une tranche de
 * hauteur par carreau). Les surfaces n'ont plus que cette somme à lire : vingt-quatre lampes ou une, même prix.
 */

const MAX_LAMPS = 48;
/** Carreaux de front. */
const ACROSS = 4;
/** Temps d'allumage et d'extinction d'une lampe (s) : un filament, pas un interrupteur logique. */
const WARM = 0.07;
const COOL = 0.13;

const VERT = /* glsl */ `
in vec4 aTo; in vec4 aFrom; in vec4 aAt;
uniform vec2 uSize; uniform vec4 uGlow[${MAX_LAMPS}];
flat out ivec3 vFrom; flat out ivec2 vTo; flat out vec4 vAt; flat out int vLamp;
void main() {
  int n = int(aFrom.w);
  vFrom = ivec3(aFrom.xyz); vTo = ivec2(aTo.xy); vAt = aAt; vLamp = n;
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 p = (aTo.xy + c * aTo.zw) / uSize * 2.0 - 1.0;
  gl_Position = uGlow[n].a > 0.0 ? vec4(p, 0.0, 1.0) : vec4(2.0, 2.0, 0.0, 1.0);
}`;
const FRAG = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uMasks; uniform vec4 uGlow[${MAX_LAMPS}]; uniform vec4 uLamp[${MAX_LAMPS}];
flat in ivec3 vFrom; flat in ivec2 vTo; flat in vec4 vAt; flat in int vLamp;
layout(location = 0) out vec4 oE; layout(location = 1) out vec4 oD;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy) - vTo;
  float b = texelFetch(uMasks, vFrom + ivec3(c, 0), 0).r;
  float e = b * b * ${TOP.toFixed(1)};
  vec3 l = uLamp[vLamp].xyz - vec3((vAt.xy + vec2(c) + 0.5) * ${CELL}, vAt.z);
  // Ce qui vient droit de la lampe a une direction ; le rebond n'en a pas.
  float q = max(0.0, 1.0 - dot(l, l) / (uLamp[vLamp].w * uLamp[vLamp].w));
  float straight = min(1.0, e / max(q * q * vAt.w, 1e-3));
  vec3 glow = uGlow[vLamp].rgb * uGlow[vLamp].a * e;
  oE = vec4(glow, 0.0);
  oD = vec4(normalize(l) * dot(glow, vec3(0.3, 0.55, 0.15)) * straight * straight, 0.0);
}`;
const BASE_VERT = "void main() { gl_Position = vec4(vec2(float(gl_VertexID == 1), float(gl_VertexID == 2)) * 4.0 - 1.0, 0.0, 1.0); }";
const BASE_FRAG = /* glsl */ `
uniform sampler2D uOpen;
layout(location = 0) out vec4 oE; layout(location = 1) out vec4 oD;
void main() { vec4 o = texelFetch(uOpen, ivec2(gl_FragCoord.xy), 0); oE = vec4(0.0, 0.0, 0.0, o.r); oD = vec4(0.0, 0.0, 0.0, o.g); }`;

const c = new THREE.Color();
const u = <T>(value: T): { value: T } => ({ value });
/** Une teinte à force égale : la couleur d'une lampe ne change pas la lumière qu'elle donne pour les règles. */
function even(out: THREE.Vector4, hex: number, white = 0.35): THREE.Vector4 {
  c.setHex(hex);
  const top = Math.max(c.r, c.g, c.b);
  c.setRGB(c.r + (top - c.r) * white, c.g + (top - c.g) * white, c.b + (top - c.b) * white);
  const k = 1 / (c.r * 0.3 + c.g * 0.55 + c.b * 0.15);
  return out.set(c.r * k, c.g * k, c.b * k, out.w);
}

/** Avance le calcul d'un lieu pendant `ms` au plus. Vrai quand il est prêt. */
export function bakeSome(id: MapId, ms: number, small = false): boolean {
  const until = performance.now() + ms;
  const more = (): boolean => performance.now() < until;
  const { def } = loadMap(id, small);
  const { night } = AMBIANCES[id];
  return bakeField(def, more) && bakeOpen(def, night.moon ? dirOf(night.moon.from) : null, more);
}
export function dirOf([x, y, z]: readonly [number, number, number]): [number, number, number] {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

export interface Viewpoint {
  /** Personnage suivi. */
  x: number;
  y: number;
  z: number;
  /** Portée de sa vision de nuit, ou 0. */
  night: number;
}

/** L'éclairage d'un lieu ouvert. `uniforms` est partagé par toutes ses matières. */
export class Light {
  readonly uniforms;
  /** Force de chaque lampe à l'image, de 0 à 1. */
  readonly level: Float32Array;
  readonly time = u(0);
  /** Force des lampes à l'image seulement (le jackpot la fait battre). */
  gain = 1;
  private readonly target: THREE.WebGLRenderTarget;
  private readonly masks: THREE.DataArrayTexture;
  private readonly base: THREE.DataTexture;
  private readonly glow = Array.from({ length: MAX_LAMPS }, () => new THREE.Vector4());
  private readonly stage = new THREE.Scene();
  private readonly ground = new THREE.Scene();
  private readonly eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly dyn: Dyn;
  private stale = true;

  constructor(readonly def: MapDef) {
    bakeSome(def.id, Infinity, def.small);
    const { cols, rows, layers, slices, grids } = gridsOf(def);
    const amb = AMBIANCES[def.id];
    const { night } = amb;
    const down = Math.ceil(layers / ACROSS);
    const W = cols * ACROSS;
    const H = rows * down;
    this.level = new Float32Array(def.lamps.length);

    // Les grilles, rangées côte à côte dans une texture à étages.
    const order = grids.map((_, i) => i).sort((a, b) => grids[b]!.h - grids[a]!.h);
    const wide = 320;
    const place = new Map<number, [number, number]>();
    let [x, y, tall] = [0, 0, 0];
    for (const i of order) {
      const g = grids[i]!;
      if (x + g.w > wide) (x = 0), (y += tall), (tall = 0);
      place.set(i, [x, y]);
      x += g.w;
      tall = Math.max(tall, g.h);
    }
    const high = Math.max(1, y + tall);
    const bytes = new Uint8Array(wide * high * layers);
    const to: number[] = [];
    const from: number[] = [];
    const at: number[] = [];
    grids.forEach((g, i) => {
      const [sx, sy] = place.get(i)!;
      for (let k = 0; k < g.n; k++) {
        const layer = g.k0 + k;
        for (let j = 0; j < g.h; j++) bytes.set(g.data.subarray((k * g.h + j) * g.w, (k * g.h + j + 1) * g.w), (layer * high + sy + j) * wide + sx);
        to.push((layer % ACROSS) * cols + g.x0, Math.floor(layer / ACROSS) * rows + g.y0, g.w, g.h);
        from.push(sx, sy, layer, i);
        at.push(g.x0, g.y0, sliceZ(slices, layer), def.lamps[i]!.power);
      }
    });
    this.masks = new THREE.DataArrayTexture(bytes, wide, high, layers);
    this.masks.format = THREE.RedFormat;
    this.masks.unpackAlignment = 1;
    this.masks.needsUpdate = true;
    const o = openOf(def);
    const flat = new Uint8Array(W * H * 2);
    for (let k = 0; k < layers; k++) for (let j = 0; j < rows; j++) flat.set(o.subarray((k * rows + j) * cols * 2, (k * rows + j + 1) * cols * 2), ((Math.floor(k / ACROSS) * rows + j) * W + (k % ACROSS) * cols) * 2);
    this.base = new THREE.DataTexture(flat, W, H, THREE.RGFormat);
    this.base.unpackAlignment = 1;
    this.base.needsUpdate = true;

    this.target = new THREE.WebGLRenderTarget(W, H, { count: 2, type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
    const lamps = Array.from({ length: MAX_LAMPS }, (_, i) => {
      const l = def.lamps[i];
      return l ? new THREE.Vector4(l.x, l.y, l.z, l.r) : new THREE.Vector4(0, 0, 0, 1);
    });
    def.lamps.forEach((l, i) => even(this.glow[i]!, l.color));
    const shared = { depthTest: false, depthWrite: false, glslVersion: THREE.GLSL3, toneMapped: false };
    const ground = new THREE.Mesh(blank(3), new THREE.ShaderMaterial({ ...shared, vertexShader: BASE_VERT, fragmentShader: BASE_FRAG, uniforms: { uOpen: u(this.base) }, blending: THREE.NoBlending }));
    const add = { ...shared, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } as const;
    const geo = quads(to, from, at);
    const sum = new THREE.Mesh(geo, new THREE.ShaderMaterial({ ...add, vertexShader: VERT, fragmentShader: FRAG, uniforms: { uSize: u(new THREE.Vector2(W, H)), uMasks: u(this.masks), uGlow: u(this.glow), uLamp: u(lamps) } }));
    ground.frustumCulled = sum.frustumCulled = false;
    this.ground.add(ground);
    this.stage.add(sum);
    this.dyn = new Dyn(def, VERT, FRAG, add, new THREE.Vector2(W, H), ACROSS, MAX_LAMPS, even(new THREE.Vector4(), amb.night.torch.color));
    this.stage.add(this.dyn.mesh);

    const moon = night.moon ? dirOf(night.moon.from) : [0, 0, 1];
    const v3 = (hex: number, k: number): THREE.Vector3 => (c.setHex(hex), new THREE.Vector3(c.r * k, c.g * k, c.b * k));
    this.uniforms = {
      uE: u(this.target.textures[0]!), uD: u(this.target.textures[1]!),
      uGrid: u(new THREE.Vector4(1 / CELL, cols, rows, layers)), uAtlas: u(new THREE.Vector2(1 / W, 1 / H)),
      uLow: u(new THREE.Vector3(slices.z0, slices.h0, slices.n0)), uHigh: u(new THREE.Vector3(slices.z1, slices.h1, slices.n1)),
      uSky: u(v3(...night.sky)), uGround: u(v3(...night.ground)), uFill: u(v3(night.fill.color, night.fill.power)), uFillFrom: u(new THREE.Vector3(...dirOf(night.fill.from))),
      uMoon: u(v3(night.moon?.color ?? 0, night.moon?.power ?? 0)), uMoonFrom: u(new THREE.Vector3(...(moon as [number, number, number]))),
      uGains: u(new THREE.Vector4(night.lamps, 1, night.sight, slices.z1 - 0.2)), uNight: u(new THREE.Vector4(0, 0, 0, 0)),
      uTorchAt: u(Array.from({ length: TORCHES }, () => new THREE.Vector4())), uTorchTo: u(Array.from({ length: TORCHES }, () => new THREE.Vector4())), uTorchGlow: u(Array.from({ length: TORCHES }, () => new THREE.Vector4())),
      uLevel: u(new Float32Array(MAX_LAMPS)), uTime: this.time, uRim: u(new THREE.Color(amb.rim)),
    };
  }

  /** Une image : lampes, torches et éclairs du moment, vus de ce personnage. `sec` : temps écoulé. */
  frame(renderer: THREE.WebGLRenderer, s: LightState, me: Viewpoint, sec: number): void {
    const { level, glow, uniforms: v } = this;
    for (let i = 0; i < level.length; i++) {
      const to = s.lamps[i] ? 1 : 0;
      const was = level[i]!;
      if (was === to) continue;
      const step = sec / (to ? WARM : COOL);
      level[i] = to > was ? Math.min(1, was + step) : Math.max(0, was - step);
      glow[i]!.w = v.uLevel.value[i] = level[i]!;
      this.stale = true;
    }
    if (this.dyn.frame(s.flashes)) this.stale = true;
    v.uGains.value.x = AMBIANCES[this.def.id].night.lamps * this.gain;
    v.uNight.value.set(me.x, me.y, me.z + 1, me.night);
    this.torches(s.torches, me);
    if (this.stale) this.sum(renderer);
  }
  /** Allume tout d'un coup, sans fondu : à l'ouverture d'un lieu. */
  settle(s: LightState): void {
    s.lamps.forEach((on, i) => (this.glow[i]!.w = this.uniforms.uLevel.value[i] = this.level[i] = on ? 1 : 0));
    this.stale = true;
  }

  /** Les trois torches qui comptent le plus, les plus proches d'abord. */
  private torches(all: readonly Torch[], me: Viewpoint): void {
    const { uTorchAt, uTorchTo, uTorchGlow } = this.uniforms;
    const { torch } = AMBIANCES[this.def.id].night;
    for (let i = 0; i < TORCHES; i++) {
      const t = pick(all, me, i);
      if (!t) {
        uTorchAt.value[i]!.w = 0;
        continue;
      }
      const cp = Math.cos(t.pitch);
      uTorchAt.value[i]!.set(t.x, t.y, t.z, t.range);
      uTorchTo.value[i]!.set(Math.cos(t.yaw) * cp, Math.sin(t.yaw) * cp, Math.sin(t.pitch), t.cos);
      even(uTorchGlow.value[i]!, torch.color, 0.2).multiplyScalar(t.power * torch.power);
    }
  }

  private sum(renderer: THREE.WebGLRenderer): void {
    this.stale = false;
    const was = renderer.getRenderTarget();
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.target);
    renderer.render(this.ground, this.eye);
    renderer.render(this.stage, this.eye);
    renderer.setRenderTarget(was);
    renderer.autoClear = auto;
  }

  dispose(): void {
    this.target.dispose();
    this.masks.dispose();
    this.base.dispose();
    this.dyn.dispose();
    for (const s of [this.ground, this.stage]) for (const m of s.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) m.geometry.dispose(), m.material.dispose();
  }
}

const near = (t: Torch, me: Viewpoint): number => Math.hypot(t.x - me.x, t.y - me.y, t.z - me.z);
/** La `rank`-ième torche la plus proche, sans rien allouer. */
function pick(all: readonly Torch[], me: Viewpoint, rank: number): Torch | null {
  if (all.length <= TORCHES) return all[rank] ?? null;
  for (let i = 0; i < all.length; i++) {
    const d = near(all[i]!, me);
    let before = 0;
    for (let j = 0; j < all.length; j++) {
      const e = near(all[j]!, me);
      if (e < d || (e === d && j < i)) before++;
    }
    if (before === rank) return all[i]!;
  }
  return null;
}
