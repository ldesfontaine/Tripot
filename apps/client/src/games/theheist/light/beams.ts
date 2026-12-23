import * as THREE from "three";
import { NIGHT_PARS } from "./night.js";
import { LIGHT_PARS } from "./shader.js";

/*
 * Les rais de lune sous la verrière : quelques tranches face à la caméra, où chaque point relit la même lune que les surfaces. Un seul appel
 * de dessin, additif et très faible : il montre l'air de la salle, il ne voile personne.
 */
const MOST = 8;
const VERT = /* glsl */ `
uniform float uCuts; uniform vec2 uLens;
flat out float vDeep; out vec3 vRay;
void main() {
  float k = float(gl_InstanceID);
  // Tranches plus serrées près de l'œil.
  vDeep = 2.0 + 17.0 * pow((k + 0.5) / uCuts, 1.35);
  vec3 q = vec3((position.xy * 2.0 - 1.0) * uLens, -1.0);
  vRay = mat3(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]), vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])) * q;
  gl_Position = k < uCuts ? projectionMatrix * vec4(q * vDeep, 1.0) : vec4(2.0, 2.0, 0.0, 1.0);
}`;
const FRAG = /* glsl */ `
#define AIR
precision highp sampler2DShadow;
${LIGHT_PARS}
${NIGHT_PARS}
uniform float uCuts; uniform float uShown; uniform vec3 uHaze; uniform float uTime;
flat in float vDeep; in vec3 vRay; out vec4 o;
void main() {
  // Un pas de côté différent à chaque pixel : les tranches ne se voient plus.
  float shift = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) - 0.5;
  vec3 at = cameraPosition + vRay * (vDeep * (1.0 + (uShown > 0.5 ? 0.35 : 0.9) * shift / uCuts));
  vec3 p = vec3(at.x, -at.z, at.y);
  if (p.z < 0.0 || p.z > uPaneZ) discard;
  vec2 q = (p.xy + uSilverFrom.xy * ((uPaneZ - p.z) / uSilverFrom.z) - uPane.xy) * uPane.zw;
  if (max(abs(q.x), abs(q.y)) > 0.5) discard;
  float k = silverAt(p, hushAt(p).a);
  float dust = 0.8 + 0.2 * sin(p.x * 1.7 + uTime * 0.2) * sin(p.y * 1.3 - uTime * 0.15) * sin(p.z * 2.1 + uTime * 0.1);
  // Plus vif quand on regarde vers la lune, et vers le haut, où l'air n'a encore rien rencontré.
  float to = dot(normalize(vec3(vRay.x, -vRay.z, vRay.y)), uSilverFrom);
  vec3 c = uSilver * uHaze * k * dust * (0.55 + 0.75 * to * to) * (0.45 + 0.55 * smoothstep(0.0, 4.0, p.z)) * uGains.y * (17.0 / uCuts);
  o = vec4(uShown > 0.5 ? c * 1.7 : c, 1.0); // sans post-traitement, l'écran est déjà converti : une pente moyenne suffit
}`;

export class Moonbeams {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly lens = new THREE.Vector2();
  constructor(shared: Record<string, { value: unknown }>, haze: number) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    g.instanceCount = MOST;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...shared, uCuts: { value: MOST }, uLens: { value: this.lens }, uShown: { value: 0 }, uHaze: { value: new THREE.Vector3(haze, haze, haze) } },
      vertexShader: VERT, fragmentShader: FRAG, glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 18;
  }
  /** Tranches selon le cran : même lumière, plus ou moins lisse. */
  detail(level: "haute" | "moyenne" | "basse"): void {
    const u = this.mesh.material.uniforms;
    u.uCuts!.value = level === "haute" ? MOST : level === "moyenne" ? 6 : 3;
    u.uShown!.value = level === "basse" ? 1 : 0;
  }
  frame(camera: THREE.PerspectiveCamera): void {
    const y = Math.tan((camera.fov * Math.PI) / 360);
    this.lens.set(y * camera.aspect, y);
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
