import * as THREE from "three";
import { LIT, type MapDef } from "@tripot/shared/theheist";
import { inRoom } from "./plan.js";

/*
 * La poussière dans la lumière des suspensions de la salle : un cône par lampe, un seul dessin. Il a, à hauteur de buste, la largeur exacte de l'endroit où un
 * corps se voit pour les règles : ce que l'œil prend pour éclairé l'est, et rien d'autre. Il s'éteint avec sa lampe.
 */
const CHEST = 1.2;
const SEG = 28;

/** Rayon, à hauteur de buste, où cette lampe seule fait voir un corps (shared/…/light.ts, `fall`). */
export function litRadius(l: { z: number; r: number; power: number }): number {
  if (l.power <= LIT) return 0;
  return Math.sqrt(Math.max(0, l.r * l.r * (1 - Math.sqrt(LIT / l.power)) - (l.z - CHEST) ** 2));
}

const VERT = /* glsl */ `
in vec4 aTop; in vec3 aLow; in vec3 aGlow;
uniform float uLevel[48];
out vec3 vAt; out vec3 vN; out float vT; flat out vec3 vGlow;
void main() {
  float t = position.y;
  float r = mix(aTop.w, aLow.y, t);
  vAt = vec3(aTop.x + position.x * r, mix(aTop.z, aLow.x, t), -aTop.y + position.z * r);
  vN = normalize(vec3(position.x, (aLow.y - aTop.w) / (aTop.z - aLow.x), position.z));
  vT = t;
  float k = uLevel[int(aLow.z)];
  vGlow = aGlow * k;
  gl_Position = k > 0.0 ? projectionMatrix * viewMatrix * vec4(vAt, 1.0) : vec4(2.0, 2.0, 0.0, 1.0);
}`;
const FRAG = /* glsl */ `
in vec3 vAt; in vec3 vN; in float vT; flat in vec3 vGlow;
uniform float uTime; uniform float uShown;
out vec4 o;
void main() {
  vec3 ray = vAt - cameraPosition;
  float d = length(ray);
  // vT dépasse 1 au bas du cône, lu un peu en dehors du triangle.
  // Au bord, on traverse peu d'air : le cône n'a pas de contour.
  float thick = abs(dot(normalize(vec3(vN.x, 0.0, vN.z)), normalize(vec3(ray.x, 0.0, ray.z))));
  float dust = 0.78 + 0.22 * sin(vAt.x * 3.1 + uTime * 0.23) * sin(vAt.y * 4.3 - uTime * 0.31) * sin(vAt.z * 2.7 + uTime * 0.19);
  float k = pow(thick, 3.0) * pow(max(0.0, 1.0 - vT), 1.3) * smoothstep(0.0, 0.05, vT) * dust * smoothstep(0.4, 1.8, d);
  vec3 c = vGlow * k;
  o = vec4(uShown > 0.5 ? pow(c * 0.8, vec3(0.4545)) * 0.42 : c, 1.0);
}`;

export class Cones {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly shown = { value: 0 };

  constructor(def: MapDef, uniforms: Record<string, { value: unknown }>) {
    const lamps = def.lamps.map((l, i) => ({ ...l, i, lit: litRadius(l) })).filter((l) => l.lit > 0.4 && inRoom(l.x, l.y) && l.z < 6);
    const g = new THREE.InstancedBufferGeometry();
    const pos: number[] = [];
    const index: number[] = [];
    for (let k = 0; k <= SEG; k++) for (const t of [0, 1]) pos.push(Math.cos((k / SEG) * Math.PI * 2), t, Math.sin((k / SEG) * Math.PI * 2));
    for (let k = 0; k < SEG; k++) index.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 2, k * 2 + 1, k * 2 + 3);
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(index);
    const c = new THREE.Color();
    const put = (name: string, size: number, f: (l: (typeof lamps)[number]) => number[]): unknown => g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(lamps.flatMap(f)), size));
    put("aTop", 4, (l) => [l.x, l.y, l.z + 0.02, 0.3]);
    // Le cône continue jusqu'au buste avec la bonne largeur, et finit de se perdre là.
    put("aLow", 3, (l) => [CHEST - 0.25, 0.3 + ((l.lit - 0.3) * (l.z - CHEST + 0.25)) / (l.z - CHEST), l.i]);
    put("aGlow", 3, (l) => c.setHex(l.color).multiplyScalar((0.13 * l.power) / (0.6 + 0.9 * l.lit * l.lit)).toArray());
    g.instanceCount = lamps.length;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uLevel: uniforms.uLevel!, uTime: uniforms.uTime!, uShown: this.shown }, vertexShader: VERT, fragmentShader: FRAG, glslVersion: THREE.GLSL3,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 18;
    this.mesh.name = "salle, poussière";
  }
  /** Sans traitement d'image, l'écran est déjà converti : la lueur aussi. */
  raw(on: boolean): void {
    this.shown.value = on ? 1 : 0;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
