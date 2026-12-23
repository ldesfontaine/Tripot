import * as THREE from "three";
import { CELL, TOP, bakeField, fieldOf, gridsOf, loadMap, sliceZ, train, type LightState, type MapDef, type MapId, type Torch } from "@tripot/shared/theheist";
import type { SkinSource } from "../../common/models/material.js";
import { AMBIANCES } from "../ambiance.js";
import { Air } from "./air.js";
import { Dyn } from "./dyn.js";
import { Eye } from "./eye.js";
import { bakeOpen, openOf } from "./openness.js";
import { bakeNight } from "./night.js";
import { blank, quads } from "./quads.js";
import { TORCHES } from "./shader.js";
import { Shadows, type Patch } from "./shadows.js";
import { TorchMaps, within } from "./torches.js";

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
/** Retard de la main qui tient une torche (s). */
const HAND = 0.055;
const SLOTS = 16;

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
  return bakeField(def, more) && bakeOpen(def, night.moon ? dirOf(night.moon.from) : null, more) && bakeNight(def, more);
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
  /** Entrées de matière du décor (shader.ts) : relief et brillance, en GLSL. À fixer avant de bâtir le lieu. */
  matter: { relief?: string; gloss?: string } = {};
  /** Feuilles de matières et reflets (light/surface.ts) ; rien : les matières d'avant. À fixer avant de bâtir le lieu. */
  surface: Record<string, { value: unknown }> | null = null;
  /** Corps de cette image, qui peuvent cacher l'éclat d'une torche : place, hauteur, rayon. */
  readonly crowd: { x: number; y: number; z: number; h: number; r: number }[] = [];
  /** Force des lampes à l'image seulement (le jackpot la fait battre). */
  gain = 1;
  private readonly target: THREE.WebGLRenderTarget;
  private readonly masks: THREE.DataArrayTexture;
  private readonly base: THREE.DataTexture;
  private readonly glow = Array.from({ length: MAX_LAMPS }, () => new THREE.Vector4());
  private readonly stage = new THREE.Scene();
  private readonly ground = new THREE.Scene();
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly maps: TorchMaps;
  /** Faisceaux, éclats et halos : à poser dans la scène. */
  readonly air: Air;
  readonly shadows: Shadows;
  readonly eye: Eye;
  /** Torches affichées, à nous : celles qu'on reçoit sont recyclées. */
  private readonly shown: (Torch | null)[] = new Array<Torch | null>(TORCHES).fill(null);
  private readonly own = Array.from({ length: TORCHES }, (): Torch => ({ slot: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, range: 1, cos: 0.9, power: 1 }));
  /** Par personnage : direction de sa main, image où on l'a vue, bout de sa lampe. */
  private readonly hand = Array.from({ length: SLOTS }, () => ({ yaw: 0, pitch: 0, at: -9, lens: new THREE.Vector3(), held: -9 }));
  private count = 0;
  private readonly dyn: Dyn;
  /** Pour les mesures. */
  readonly internals: { masks: THREE.Texture; patches: Patch[]; bytes: number };
  private readonly view = new THREE.Frustum();
  private readonly seen = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere();
  private stale = true;
  private ready = false;

  constructor(readonly def: MapDef) {
    this.maps = new TorchMaps(def, def.event === "rame" ? train() : []);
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
    this.dyn = new Dyn(def, VERT, FRAG, add, new THREE.Vector2(W, H), ACROSS, MAX_LAMPS, even(new THREE.Vector4(), amb.night.torch.color), even(new THREE.Vector4(), 0xffa166, 0.12));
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
      uTorchAt: u(Array.from({ length: TORCHES }, () => new THREE.Vector4())), uTorchTo: u(Array.from({ length: TORCHES }, () => new THREE.Vector4())), uTorchGlow: u(Array.from({ length: TORCHES }, () => new THREE.Vector4())), uTorchHit: u(Array.from({ length: TORCHES }, () => new THREE.Vector4(0, 0, -99, 0))),
      uTorchMap: u(this.maps.texture), uTorchMat: u(this.maps.mats), uSoft: u(0), uLens: u(Array.from({ length: TORCHES }, () => new THREE.Vector3())),
      uLevel: u(new Float32Array(MAX_LAMPS)), uTime: this.time, uRim: u(new THREE.Color(amb.rim)),
    };
    this.air = new Air(this.uniforms, def.lamps.map((l, i) => ({ x: l.x, y: l.y, z: l.z, size: 0.5 + l.r * 0.14, glow: new THREE.Vector3(this.glow[i]!.x, this.glow[i]!.y, this.glow[i]!.z).multiplyScalar(0.16 * l.power) })), night.haze);
    this.eye = new Eye(fieldOf(def));
    const patches = grids.map((g, i) => ({ x0: g.x0, y0: g.y0, sx: place.get(i)![0], sy: place.get(i)![1], w: g.w, h: g.h }));
    this.internals = { masks: this.masks, patches, bytes: bytes.length + flat.length + W * H * 16 + Dyn.bytes(layers) };
    this.shadows = new Shadows(def, loadMap(def.id, def.small).space, fieldOf(def), patches, this.uniforms, this.masks);
    this.air.group.add(this.shadows.group);
  }

  /** Les personnages : ils arrêtent les torches, et portent une ombre sous les lampes. */
  bodies(figures: SkinSource & { group: THREE.Group }): void {
    this.maps.bodies(figures);
    this.shadows.bodies(figures);
  }

  /** Cran : finesse des ombres et des faisceaux. Ce qu'on peut voir ne change pas. */
  detail(level: "haute" | "moyenne" | "basse"): void {
    const side = level === "haute" ? 1024 : level === "moyenne" ? 768 : 512;
    this.maps.detail(side, level === "basse");
    this.shadows.detail(level === "basse");
    this.uniforms.uSoft.value = level === "basse" ? 0 : 1.1 / side;
    this.air.detail(level === "haute" ? 14 : level === "moyenne" ? 9 : 5, level === "basse");
  }

  /** Une image : lampes, torches et éclairs du moment, vus de ce personnage. `sec` : temps écoulé. À appeler avant le rendu. */
  frame(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, s: LightState, me: Viewpoint, sec: number): void {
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
    if (this.dyn.frame(s.flashes, this.time.value)) this.stale = true;
    v.uGains.value.x = AMBIANCES[this.def.id].night.lamps * this.gain;
    v.uNight.value.set(me.x, me.y, me.z + 1, me.night);
    this.torches(s.torches, me, sec);
    if (!this.ready) (this.ready = true), renderer.initRenderTarget(this.maps.map);
    if (this.stale) this.sum(renderer);
    this.view.setFromProjectionMatrix(this.seen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // Un cône hors champ n'éclaire rien qu'on voie : sa carte attend.
    for (let i = 0; i < TORCHES; i++) if (this.shown[i] && this.visible(this.shown[i]!)) this.maps.draw(renderer, i, this.shown[i]!);
    this.maps.done();
    this.shadows.frame(renderer, camera, level);
    this.eye.frame(s, me, camera, this.shown, this.air.glare, sec, v.uLens.value, this.crowd);
    v.uGains.value.y = this.eye.dusk;
    renderer.toneMappingExposure = this.eye.exposure;
  }
  /** Allume tout d'un coup, sans fondu : à l'ouverture d'un lieu. */
  settle(s: LightState): void {
    s.lamps.forEach((on, i) => (this.glow[i]!.w = this.uniforms.uLevel.value[i] = this.level[i] = on ? 1 : 0));
    this.stale = true;
    this.eye.reset();
  }
  /** Refait la somme des lampes à la prochaine image, même si rien n'a changé (carte graphique perdue, prise de vue). */
  refresh(): void {
    this.stale = true;
  }
  /** Ce personnage peut-il jeter une ombre devant une torche ? Hors champ, il compte encore. */
  touches(x: number, y: number, z: number): boolean {
    for (const t of this.shown) if (t && within(t, x, y, z, 1)) return true;
    return false;
  }
  /** Un objet de cette image, visible ou non : une torche peut le toucher hors champ. */
  cast(k: number, at: THREE.Matrix4): void {
    this.maps.cast(k, at);
  }
  /** Une boule autour du cône est-elle à l'écran ? */
  private visible(t: Torch): boolean {
    const half = t.range / 2;
    const cp = Math.cos(t.pitch);
    this.ball.center.set(t.x + Math.cos(t.yaw) * cp * half, t.z + Math.sin(t.pitch) * half, -(t.y + Math.sin(t.yaw) * cp * half));
    this.ball.radius = Math.hypot(half, t.range * Math.sqrt(1 - t.cos * t.cos));
    return this.view.intersectsSphere(this.ball);
  }

  /** Bout de la lampe d'un personnage, dans le repère de l'image : le faisceau en part. À donner avant chaque image. */
  lens(slot: number, at: THREE.Vector3): void {
    const h = this.hand[slot];
    if (h) h.lens.copy(at), (h.held = this.count + 1);
  }

  /** Les trois torches qui comptent le plus, les plus proches d'abord. */
  private torches(all: readonly Torch[], me: Viewpoint, sec: number): void {
    const { uTorchAt, uTorchTo, uTorchGlow, uTorchHit, uLens } = this.uniforms;
    this.count++;
    const { torch } = AMBIANCES[this.def.id].night;
    // La couronne déborde du cône : la carte d'ombres aussi.
    this.maps.wide = this.surface ? 1.46 : 1.06;
    for (let i = 0; i < TORCHES; i++) {
      const from = pick(all, me, i);
      const t = (this.shown[i] = from ? Object.assign(this.own[i]!, from) : null);
      if (!t) {
        uTorchAt.value[i]!.w = 0;
        continue;
      }
      // La main suit le regard avec un temps de retard ; une torche qui s'allume part droit.
      const h = this.hand[t.slot % SLOTS]!;
      const k = h.at === this.count - 1 ? 1 - Math.exp(-sec / HAND) : 1;
      h.yaw += Math.atan2(Math.sin(t.yaw - h.yaw), Math.cos(t.yaw - h.yaw)) * k;
      h.pitch += (t.pitch - h.pitch) * k;
      h.at = this.count;
      t.yaw = h.yaw;
      t.pitch = h.pitch;
      if (h.held === this.count) uLens.value[i]!.copy(h.lens);
      else uLens.value[i]!.set(t.x, t.z, -t.y);
      const cp = Math.cos(t.pitch);
      uTorchAt.value[i]!.set(t.x, t.y, t.z, t.range);
      const to = uTorchTo.value[i]!;
      to.set(Math.cos(t.yaw) * cp, Math.sin(t.yaw) * cp, Math.sin(t.pitch), t.cos);
      if (this.surface) this.hit(uTorchHit.value[i]!, t, to);
      this.maps.aim(i, t.x, t.z, -t.y, to.x, to.z, -to.y, t.cos, t.range);
      even(uTorchGlow.value[i]!, torch.color, 0.2).multiplyScalar(t.power * torch.power);
    }
  }

  /** Où l'axe d'une torche frappe le décor : la tache y renvoie un peu de lumière. */
  private hit(out: THREE.Vector4, t: Torch, to: THREE.Vector4): void {
    const { walls } = gridsOf(this.def);
    let [a, b] = [0.3, t.range];
    const cut = (d: number): boolean => t.z + to.z * d < 0 || walls.blocks(t.x, t.y, t.z, t.x + to.x * d, t.y + to.y * d, t.z + to.z * d);
    if (!cut(b)) return void out.set(0, 0, -99, 0);
    for (let k = 0; k < 9; k++) {
      const d = (a + b) / 2;
      if (cut(d)) b = d;
      else a = d;
    }
    const d = Math.max(0.2, a - 0.45);
    out.set(t.x + to.x * d, t.y + to.y * d, t.z + to.z * d, 0.03 * (1 - a / t.range));
  }

  private sum(renderer: THREE.WebGLRenderer): void {
    this.stale = false;
    const was = renderer.getRenderTarget();
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.target);
    renderer.render(this.ground, this.flat);
    renderer.render(this.stage, this.flat);
    renderer.setRenderTarget(was);
    renderer.autoClear = auto;
  }

  dispose(): void {
    this.target.dispose();
    this.masks.dispose();
    this.base.dispose();
    this.dyn.dispose();
    this.maps.dispose();
    this.shadows.dispose();
    this.air.dispose();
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
