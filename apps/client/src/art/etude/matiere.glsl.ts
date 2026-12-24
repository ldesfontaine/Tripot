import { KINDS, type Kind } from "../../games/common/matter/kinds.js";
import { LIGHT_PARS } from "../../games/theheist/light/shader.js";
import { surfaceOf } from "../../games/theheist/light/surface.js";

/*
 * Étude 3D : ce qu'il faut autour de la matière du jeu (common/matter, theheist/light/surface.ts) pour la dessiner hors du jeu, dans Three.js comme dans
 * PlayCanvas. Aucun moteur n'y paraît.
 */
export const MATIERES = KINDS;
export type Matiere = Kind;

/** Attributs par sommet : aM = (matière × 4 + sens du fil, ombre de contact, part teintée, lueur / 4), sur huit bits. */
export const VERT = /* glsl */ `
#ifdef OS
uniform sampler2D uBones;
mat4 os(float i, int y) {
  int x = int(i) * 3;
  vec4 a = texelFetch(uBones, ivec2(x, y), 0); vec4 b = texelFetch(uBones, ivec2(x + 1, y), 0); vec4 c = texelFetch(uBones, ivec2(x + 2, y), 0);
  return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
}
#endif
varying vec3 vPlace; varying vec3 vFacing; varying vec3 vLocal; varying vec3 vBare; varying vec4 vTeinte; varying float vLueur; varying float vFade;
flat varying float vKind;
void main() {
  vec3 p = position; vec3 n = normal;
  vLocal = p; vBare = n;
  #ifdef OS
  int y = int(row);
  mat4 s = os(skinIndex.x, y) * skinWeight.x;
  if (skinWeight.y > 0.0) s += os(skinIndex.y, y) * skinWeight.y;
  if (skinWeight.z > 0.0) s += os(skinIndex.z, y) * skinWeight.z;
  if (skinWeight.w > 0.0) s += os(skinIndex.w, y) * skinWeight.w;
  p = (s * vec4(p, 1.0)).xyz; n = mat3(s) * n;
  vFade = fract(row) * 1.0101;
  #else
  vFade = 1.0;
  #endif
  vec3 c = aCol.rgb * aCol.rgb;
  #ifdef INSTANCES
  p = (instanceMatrix * vec4(p, 1.0)).xyz; n = mat3(instanceMatrix) * n;
  #endif
  #ifdef TEINTES
  c *= mix(vec3(1.0), instanceColor.rgb, aM.z);
  #endif
  vKind = floor(aM.x * 255.0 + 0.5);
  // L'ombre de contact assombrit la teinte, comme dans les modèles du jeu.
  vTeinte = vec4(c * mix(0.30, 1.0, aM.y), 1.0); vLueur = aM.w * 4.0;
  vPlace = p; vFacing = n;
  gl_Position = VUE * vec4(p, 1.0);
}`;

export const FRAG = /* glsl */ `
precision highp sampler2DShadow;
${LIGHT_PARS}
#define SANS_NUIT
${surfaceOf("ECART", true)}
varying vec4 vTeinte; varying float vLueur; varying float vFade;
uniform vec3 uBrume; uniform vec2 uLoin; uniform vec3 uLisere; uniform float uExpo;
vec3 neutre(vec3 c) {
  float x = min(c.r, min(c.g, c.b)); float o = x < 0.08 ? x - 6.25 * x * x : 0.04; c -= o;
  float peak = max(c.r, max(c.g, c.b)); if (peak < 0.76) return c;
  float np = 1.0 - 0.0576 / (peak + 0.24 - 0.76); c *= np / peak;
  return mix(c, vec3(np), 1.0 - 1.0 / (0.15 * (peak - np) + 1.0));
}
void main() {
  float ign = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
  if (vFade < 0.99 && vFade <= ign) discard;
  // La matière du jeu, la vraie : theheist/light/surface.ts.
  vec3 o = surfaceHere(vTeinte.rgb);
  #ifdef CORPS
  o += uLisere * pow(max(0.0, 1.0 - max(0.0, dot(normalize(vFacing), normalize(cameraPosition - vPlace)))), 3.0) * 0.16;
  #endif
  o = mix(o, vec3(0.0), min(vLueur, 1.0)) + vTeinte.rgb * vLueur;
  o = mix(o, uBrume, smoothstep(uLoin.x, uLoin.y, distance(vPlace, cameraPosition)));
  #ifdef DIRECT
  // Une exposition négative demande la lumière brute : c'est la sonde qui regarde.
  if (uExpo < 0.0) { SORTIE = vec4(o, 1.0); return; }
  o = neutre(o * uExpo);
  o = mix(o * 12.92, 1.055 * pow(max(o, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, o)) + (ign - 0.5) / 255.0;
  #endif
  SORTIE = vec4(o, 1.0);
}`;

/**
 * L'ombre qui pose un meuble : un rectangle au sol. L'ambiance se perd sous lui, et la lampe la plus proche projette son
 * plateau, bord doux compris, par simple géométrie. Un appel de dessin pour tous les meubles, à tous les crans.
 */
export const POSE_VERT = /* glsl */ `
varying vec3 vSol; flat varying vec4 vCentre; flat varying vec4 vTaille;
void main() {
  vCentre = aCentre; vTaille = aTaille;
  vec2 c = position.xy * (aTaille.xy + 1.3);
  float s = sin(aCentre.w); float k = cos(aCentre.w);
  vSol = vec3(aCentre.x + c.x * k - c.y * s, aCentre.y + c.x * s + c.y * k, aCentre.z + 0.012);
  gl_Position = VUE * vec4(vSol.x, vSol.z, -vSol.y, 1.0);
}`;
export const POSE_FRAG = /* glsl */ `
#define AIR
precision highp sampler2DShadow;
${LIGHT_PARS}
varying vec3 vSol; flat varying vec4 vCentre; flat varying vec4 vTaille;
uniform vec4 uLampe[4]; uniform float uForce[4];
float boite(vec2 q, vec2 h) { vec2 d = abs(q) - h; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
vec2 dans(vec2 p) { vec2 q = p - vCentre.xy; float s = sin(vCentre.w); float k = cos(vCentre.w); return vec2(q.x * k + q.y * s, q.y * k - q.x * s); }
void main() {
  // vTaille : demi-largeur, demi-profondeur, hauteur du plateau, plein (1) ou sur pieds (0).
  float s0 = boite(dans(vSol.xy), vTaille.xy);
  float h = mix(vTaille.z, 0.10, vTaille.w);
  float contact = mix(0.34, 0.58, vTaille.w) * exp(-max(0.0, s0) / (0.05 + 0.22 * h)) * (1.0 - smoothstep(0.0, 1.0, max(0.0, s0) / 0.8));
  vec4 e; vec4 d; lampsAt(vSol + vec3(0.0, 0.0, 0.5), e, d);
  float tout = dot(e.rgb, vec3(0.3, 0.55, 0.15)) * uGains.x + dot(uSky, vec3(0.33)) * uGains.y * 0.8;
  float porte = 0.0;
  for (int i = 0; i < 4; i++) {
    if (uForce[i] <= 0.0) continue;
    vec3 l = uLampe[i].xyz - vSol;
    float q = max(0.0, 1.0 - dot(l, l) / (uLampe[i].w * uLampe[i].w));
    if (q <= 0.0 || l.z <= vTaille.z + 0.1) continue;
    float t = vTaille.z / l.z;
    float s = boite(dans(vSol.xy + l.xy * t), vTaille.xy);
    float w = 0.03 + 0.20 * t / (1.0 - t);
    porte += (1.0 - smoothstep(-w, w, s)) * min(1.0, q * q * uForce[i] * uGains.x / max(tout, 1e-3));
  }
  float bord = 1.0 - smoothstep(0.7, 1.25, max(abs(dans(vSol.xy).x) - vTaille.x, abs(dans(vSol.xy).y) - vTaille.y));
  float k = 1.0 - max(0.34, (1.0 - contact) * (1.0 - min(0.5, porte * 0.5) * bord));
  SORTIE = vec4(vec3(1.0 - k), 1.0);
}`;
