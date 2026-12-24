import * as THREE from "three";
import { LIGHT_PARS, TORCHES } from "./shader.js";

/*
 * Les faisceaux dans l'air, en une passe : l'image à moitié de sa taille, un trajet par pixel, huit points par torche et seulement dans son cône. Même cône et
 * même carte d'ombres que les surfaces. Les tranches d'air.ts, elles, repassent sur l'image entière autant de fois qu'elles sont : elles restent pour le
 * cran bas, qui n'a pas de traitement d'image.
 */
export const STEPS = 8;
const FRAG = /* glsl */ `
#define AIR
precision highp sampler2DShadow;
${LIGHT_PARS}
varying vec2 vUv;
uniform sampler2D tDepth; uniform mat4 uUnproject; uniform vec3 uEye;
uniform float uTime; uniform vec3 uHaze; uniform vec3 uLens[${TORCHES}];
/** Le morceau du trajet qui passe dans ce cône ; y < x : aucun. */
vec2 inside(vec3 from, vec3 ray, vec3 tip, vec3 axis, float lim, float range) {
  vec3 o = from - tip;
  float ra = dot(ray, axis); float oa = dot(o, axis); float k = lim * lim;
  float a = ra * ra - k; float b = ra * oa - dot(ray, o) * k; float c = oa * oa - dot(o, o) * k;
  vec2 t = vec2(0.0, 1e4);
  float d = b * b - a * c;
  if (d <= 0.0) { if (a < 0.0) return vec2(1.0, 0.0); }
  else {
    float s = sqrt(d); float q = abs(a) < 1e-5 ? 1e-5 : a;
    float t0 = (-b - s) / q; float t1 = (-b + s) / q;
    if (t0 > t1) { float z = t0; t0 = t1; t1 = z; }
    if (a < 0.0) t = vec2(t0, t1);
    else t = ra > 0.0 ? vec2(t1, 1e4) : vec2(0.0, t0);
  }
  // Devant la lampe, et jusqu'où elle porte.
  float near = -oa / (abs(ra) < 1e-5 ? 1e-5 : ra); float far = (range - oa) / (abs(ra) < 1e-5 ? 1e-5 : ra);
  if (ra > 0.0) t = vec2(max(t.x, near), min(t.y, far));
  else t = vec2(max(t.x, far), min(t.y, near));
  return vec2(max(t.x, 0.0), t.y);
}
void main() {
  vec2 full = vec2(textureSize(tDepth, 0));
  float z = texture2D(tDepth, (floor(vUv * full) + 0.5) / full).x;
  vec4 q = uUnproject * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
  vec3 ray = q.xyz / q.w - uEye;
  float most = length(ray);
  ray /= max(most, 1e-4);
  float shift = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${TORCHES}; i++) {
    if (uTorchAt[i].w <= 0.0) continue;
    vec3 axis = vec3(uTorchTo[i].x, uTorchTo[i].z, -uTorchTo[i].y);
    vec2 t = inside(uEye, ray, uLens[i], axis, uTorchTo[i].w, uTorchAt[i].w * 0.95);
    t.y = min(t.y, most);
    if (t.y <= t.x) continue;
    float along = dot(ray, axis);
    // De côté, un trait net ; de face, un voile ; le mien, vu de dos, reste léger.
    float phase = 0.26 + 0.47 * (1.0 - along * along) + 0.8 * pow(max(0.0, -along), 3.0);
    float thick = (t.y - t.x) / ${STEPS}.0;
    float got = 0.0;
    for (int k = 0; k < ${STEPS}; k++) {
      float d = t.x + (float(k) + shift) * thick;
      vec3 at = uEye + ray * d;
      vec3 l = at - uLens[i];
      float far = length(l);
      float in1 = (dot(l / max(far, 1e-3), axis) - uTorchTo[i].w) / (1.0 - uTorchTo[i].w);
      float r = far / uTorchAt[i].w;
      float body = lensOf(sqrt(max(0.0, 1.0 - in1))) * max(0.0, 1.0 - r * r * r * r);
      vec4 s = uTorchMat[i] * vec4(at, 1.0);
      if (s.w > 0.28) body *= texture(uTorchMap, s.xyz / s.w);
      // La poussière dérive, plus serrée près de l'œil.
      vec3 p = at * 2.6 + vec3(uTime * 0.30, uTime * 0.12, -uTime * 0.21);
      float dust = 0.72 + 0.28 * sin(p.x + 1.7 * sin(p.y * 0.7)) * sin(p.y * 1.3 + 1.3 * sin(p.z * 0.6)) * sin(p.z + p.x * 0.4);
      got += body * dust * smoothstep(0.7, 2.6, d) / (0.5 + 0.11 * far * far);
    }
    sum += uTorchGlow[i].rgb * got * thick * phase;
  }
  gl_FragColor = vec4(sum * uHaze, 1.0);
}`;

/** À confier à la chaîne d'images (`PostFx.air`). `shared` : la lumière du lieu. */
export function hazeMaterial(shared: Record<string, { value: unknown }>, haze: number, vertex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: vertex, fragmentShader: FRAG, depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: { ...shared, tDepth: { value: null }, uUnproject: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() }, uHaze: { value: new THREE.Vector3(haze, haze, haze) } },
  });
}
