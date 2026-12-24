import * as THREE from "three";
import { quads } from "./quads.js";
import { LIGHT_PARS, TORCHES } from "./shader.js";

/*
 * Ce que la lumière laisse voir dans l'air : le faisceau des torches, leur éclat quand elles nous font face, et le halo
 * des lampes. Trois appels de dessin, à tous les crans.
 *
 * Un faisceau se dessine par tranches transparentes, face à la caméra : chaque point y lit le même cône et la même carte
 * d'ombres que les surfaces. Pas besoin de relire la profondeur de l'image, donc rien de plus à payer au cran bas.
 */
const MOST = 14;

/**
 * Sans post-traitement, l'image est déjà convertie pour l'écran quand on y ajoute la lueur : on convertit donc la lueur
 * aussi, pour qu'elle voile autant qu'au cran haut. `n` : couches qui se superposent.
 */
const SHOW = /* glsl */ `
uniform float uShown;
vec4 show(vec3 c, float n) { return vec4(uShown > 0.5 ? pow(c * 0.8, vec3(0.4545)) * 0.62 * pow(n, -0.545) : c, 1.0); }`;
const BEAM_VERT = /* glsl */ `
uniform vec4 uTorchAt[${TORCHES}]; uniform vec4 uTorchTo[${TORCHES}]; uniform vec3 uLens[${TORCHES}]; uniform float uCuts;
flat out int vTorch; out vec3 vP; out float vThick;
void main() {
  int t = gl_InstanceID / ${MOST};
  int k = gl_InstanceID - t * ${MOST};
  vTorch = t;
  vec4 at = uTorchAt[t]; vec4 to = uTorchTo[t];
  if (at.w <= 0.0 || float(k) >= uCuts) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  vec3 o = uLens[t];
  vec3 a = vec3(to.x, to.z, -to.y);
  float len = at.w * 0.82;
  float wide = len * sqrt(max(0.0, 1.0 - to.w * to.w)) / to.w;
  vec3 v = normalize(o + a * len * 0.5 - cameraPosition);
  float c = dot(a, v);
  vec3 e1 = a - v * c;
  float s = length(e1);
  e1 = s > 0.02 ? e1 / s : normalize(cross(v, vec3(0.0, 1.0, 0.01)));
  vec3 e2 = cross(v, e1);
  float t0 = min(0.0, len * c - wide * s);
  float t1 = max(0.0, len * c + wide * s);
  vThick = (t1 - t0) / uCuts;
  float side = position.y * 2.0 - 1.0;
  vP = o + v * mix(t0, t1, (float(k) + 0.5) / uCuts) + e1 * mix(-wide * abs(c), len * s + wide * abs(c), position.x) + e2 * side * wide;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
const BEAM_FRAG = /* glsl */ `
precision highp sampler2DShadow;
#define AIR
${LIGHT_PARS}
uniform float uTime; uniform vec3 uHaze; uniform vec3 uLens[${TORCHES}];
flat in int vTorch; in vec3 vP; in float vThick;
uniform float uCuts;
out vec4 o;
${SHOW}
void main() {
  vec3 p = vec3(vP.x, -vP.z, vP.y);
  vec3 l = p - vec3(uLens[vTorch].x, -uLens[vTorch].z, uLens[vTorch].y);
  float d = length(l);
  float c = coneOf(dot(l / max(d, 1e-3), uTorchTo[vTorch].xyz), uTorchTo[vTorch].w, d, uTorchAt[vTorch].w);
  if (c <= 0.0) discard;
  c *= torchShade(vTorch, vP, vec3(0.0), d);
  // Un peu de poussière qui dérive, et l'air plus dense près de la lampe.
  float dust = 0.82 + 0.18 * sin(p.x * 2.3 + uTime * 0.35) * sin(p.y * 2.7 - uTime * 0.22) * sin(p.z * 3.1 + uTime * 0.3);
  vec3 ray = vP - cameraPosition;
  float near = length(ray);
  // De côté, un trait net ; de face, un voile ; le mien, vu de dos, reste léger.
  float along = dot(ray / near, vec3(uTorchTo[vTorch].x, uTorchTo[vTorch].z, -uTorchTo[vTorch].y));
  float phase = 0.26 + 0.47 * (1.0 - along * along) + 0.8 * pow(max(0.0, -along), 3.0);
  float k = c * dust * phase * vThick * smoothstep(0.7, 2.6, near) / (0.5 + 0.11 * d * d);
  o = show(uTorchGlow[vTorch].rgb * uHaze * k * 0.6, uCuts);
}`;
const GLARE_VERT = /* glsl */ `
uniform vec4 uTorchAt[${TORCHES}]; uniform vec3 uLens[${TORCHES}]; uniform vec4 uGlare[${TORCHES}];
flat out int vTorch; out vec2 vC;
void main() {
  vTorch = gl_InstanceID;
  vC = position.xy * 2.0 - 1.0;
  vec4 at = uTorchAt[gl_InstanceID];
  vec4 q = viewMatrix * vec4(uLens[gl_InstanceID], 1.0);
  // Toujours devant : c'est l'œil qui est ébloui, pas l'endroit.
  gl_Position = uGlare[gl_InstanceID].x > 0.001 && at.w > 0.0 ? projectionMatrix * (q + vec4(vC * uGlare[gl_InstanceID].y, 0.0, 0.0)) : vec4(2.0, 2.0, 0.0, 1.0);
}`;
const GLARE_FRAG = /* glsl */ `
uniform vec4 uGlare[${TORCHES}]; uniform vec4 uTorchGlow[${TORCHES}];
flat in int vTorch; in vec2 vC;
out vec4 o;
${SHOW}
void main() {
  float r = length(vC);
  if (r > 1.0) discard;
  float soft = 1.0 - r;
  float core = exp(-r * r * 90.0 * uGlare[vTorch].z);
  float veil = soft * soft * 0.32 * uGlare[vTorch].x;
  float ray = exp(-abs(vC.y) * 60.0) * soft * soft * 0.35 * uGlare[vTorch].x;
  o = show(uTorchGlow[vTorch].rgb * 0.6 * (core * 1.6 * min(1.0, uGlare[vTorch].x * 2.0 + 0.25) + veil + ray), 1.0);
}`;
const HALO_VERT = /* glsl */ `
in vec4 aAt; in vec4 aTo;
out vec2 vC; out vec3 vGlow;
uniform float uLevel[48];
void main() {
  float k = uLevel[int(aTo.w)];
  vC = position.xy * 2.0 - 1.0;
  vGlow = aTo.rgb * k;
  vec4 q = viewMatrix * vec4(aAt.x, aAt.z, -aAt.y, 1.0);
  gl_Position = k > 0.0 ? projectionMatrix * (q + vec4(vC * aAt.w, 0.25, 0.0)) : vec4(2.0, 2.0, 0.0, 1.0);
}`;
const HALO_FRAG = /* glsl */ `
in vec2 vC; in vec3 vGlow; out vec4 o;
${SHOW}
void main() { float s = max(0.0, 1.0 - length(vC)); o = show(vGlow * s * s * s, 1.0); }`;

export interface AirUniforms {
  [k: string]: { value: unknown };
}

export class Air {
  readonly group = new THREE.Group();
  /** Force de l'éclat, taille, finesse du cœur ; une entrée par torche. */
  readonly glare = Array.from({ length: TORCHES }, () => new THREE.Vector4());
  private readonly cuts = { value: 8 };
  private readonly shown = { value: 0 };
  private readonly haze: { value: THREE.Vector3 };

  constructor(shared: AirUniforms, lamps: { x: number; y: number; z: number; size: number; glow: THREE.Vector3; of: number }[], haze: number) {
    this.haze = { value: new THREE.Vector3(haze, haze, haze) };
    const common = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, glslVersion: THREE.GLSL3, side: THREE.DoubleSide } as const;
    const card = (n: number): THREE.InstancedBufferGeometry => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3));
      g.setIndex([0, 1, 2, 2, 1, 3]);
      g.instanceCount = n;
      return g;
    };
    const add = (g: THREE.BufferGeometry, order: number, o: THREE.ShaderMaterialParameters): void => {
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...common, ...o }));
      m.frustumCulled = false;
      m.renderOrder = order;
      this.group.add(m);
    };
    add(card(MOST * TORCHES), 20, { vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, uniforms: { ...shared, uCuts: this.cuts, uHaze: this.haze, uShown: this.shown } });
    const halos = quads([...lamps.flatMap((l) => [l.glow.x, l.glow.y, l.glow.z, l.of])], new Float32Array(lamps.length * 4), [...lamps.flatMap((l) => [l.x, l.y, l.z, l.size])]);
    halos.setAttribute("position", card(1).getAttribute("position"));
    add(halos, 19, { vertexShader: HALO_VERT, fragmentShader: HALO_FRAG, uniforms: { uLevel: shared.uLevel!, uShown: this.shown } });
    add(card(TORCHES), 30, { vertexShader: GLARE_VERT, fragmentShader: GLARE_FRAG, depthTest: false, uniforms: { ...shared, uGlare: { value: this.glare }, uShown: this.shown } });
  }

  /** Tranches par faisceau : la même lumière, plus ou moins lisse. `raw` : dessiné droit à l'écran, sans post-traitement. */
  detail(cuts: number, raw: boolean): void {
    this.shown.value = raw ? 1 : 0;
    this.cuts.value = Math.min(MOST, cuts);
  }

  /** Les tranches des faisceaux, inutiles quand la chaîne d'images les dessine (haze.ts). */
  set slices(on: boolean) {
    this.group.children[0]!.visible = on;
  }

  dispose(): void {
    for (const m of this.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) if (m.isMesh) m.geometry.dispose(), m.material.dispose();
  }
}
