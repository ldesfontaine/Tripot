import { KINDS } from "./kinds.js";
import { SANE } from "./sane.glsl.js";

/*
 * Ce qu'est une surface, avant toute lumière : sa teinte, son relief, sa rugosité ; et comment elle renvoie un éclat ou un reflet. Du GLSL
 * pur, sans rien d'un moteur ni d'un jeu : chaque jeu y branche son éclairage (TheHeist : light/surface.ts).
 * Pas de coordonnées à préparer : la feuille se lit sur le plan qui regarde la face, dans le repère de la pièce, en mètres.
 */
export const MATTER_PARS = /* glsl */ `
${SANE}
precision highp sampler2DArray;
uniform sampler2DArray uRelief; uniform sampler2DArray uGrain;
uniform vec4 uKindA[${KINDS.length}]; uniform vec4 uKindB[${KINDS.length}]; uniform vec4 uKindLow[${KINDS.length}]; uniform vec4 uKindHigh[${KINDS.length}];
/** Reflet du lieu : un cube pris une fois, sa place, et la boîte où il se cherche. x : niveaux du cube ; y : force. */
uniform samplerCube uProbe; uniform vec3 uProbeAt; uniform vec3 uProbeLow; uniform vec3 uProbeHigh; uniform vec2 uProbeK;
/** Ce que la qualité automatique garde, de 1 à 0 : relief, nuances lentes. À 0, rien n'est lu ni calculé. */
uniform vec2 uKeep;

struct Matter {
  vec3 color;
  /** Normale travaillée, repère de l'image. */
  vec3 n;
  /** Rugosité au carré, au carré : ce que demande GGX. */
  float a2;
  float rough;
  vec3 f0;
  float metal; float fuzz; float skin;
};

float noise3(vec3 p) {
  vec3 i = floor(p); vec3 f = p - i; f = f * f * (3.0 - 2.0 * f);
  #define H3(o) fract(sin(dot(i + o, vec3(127.1, 311.7, 74.7))) * 43758.5453)
  return mix(mix(mix(H3(vec3(0,0,0)), H3(vec3(1,0,0)), f.x), mix(H3(vec3(0,1,0)), H3(vec3(1,1,0)), f.x), f.y), mix(mix(H3(vec3(0,0,1)), H3(vec3(1,0,1)), f.x), mix(H3(vec3(0,1,1)), H3(vec3(1,1,1)), f.x), f.y), f.z);
}
/** Penche la normale selon un relief, sans tangentes en mémoire : le repère vient des dérivées à l'écran. */
vec3 tiltBy(vec3 n, vec3 px, vec3 py, vec2 gx, vec2 gy, vec2 r) {
  vec3 a = cross(py, n); vec3 b = cross(n, px);
  vec3 t = a * gx.x + b * gy.x; vec3 s = a * gx.y + b * gy.y;
  float l = max(dot(t, t), dot(s, s));
  return l == 0.0 ? n : normalize((t * r.x + s * r.y) * inversesqrt(l) * (gl_FrontFacing ? 1.0 : -1.0) + n * sqrt(max(0.05, 1.0 - dot(r, r))));
}
/** at, facing : place et normale à l'image ; local, bare : les mêmes dans le repère de la pièce, au repos ; kind : attribut du sommet. */
Matter matterAt(vec3 base, float kind, vec3 at, vec3 facing, vec3 local, vec3 bare) {
  int k = int(kind + 0.5); int id = k >> 2; int along = k & 3;
  vec4 A = uKindA[id]; vec4 B = uKindB[id];
  vec3 lx = dFdx(local); vec3 ly = dFdy(local); vec3 px = dFdx(at); vec3 py = dFdy(at);
  vec3 side = abs(bare);
  int a = side.x > side.y ? (side.x > side.z ? 0 : 2) : (side.y > side.z ? 1 : 2);
  int u = along != a ? along : (a + 1) % 3; int v = 3 - a - u;
  vec2 gx = vec2(lx[u], lx[v]) * A.yz; vec2 gy = vec2(ly[u], ly[v]) * A.yz;
  vec3 q = vec3(vec2(local[u], local[v]) * A.yz, A.x);
  vec2 relief = uKeep.x > 0.0 ? (textureGrad(uRelief, q, gx, gy).xy * 2.0 - 1.0) * uKeep.x : vec2(0.0);
  vec2 grain = textureGrad(uGrain, q, gx, gy).xy;
  Matter m;
  m.n = tiltBy(facing, px, py, gx, gy, relief * A.w);
  // Une tache lente, à l'échelle de la pièce : l'œil ne retrouve plus la tuile.
  float slow = uKeep.y > 0.0 ? (noise3(at * 1.7) * 0.65 + noise3(at * 5.3) * 0.35 - 0.5) * uKeep.y : 0.0;
  // Le motif lui-même passe par endroits, comme une étoffe ou un papier qui a vieilli : la répétition se perd.
  float tone = mix(uKindLow[id].w, grain.y, clamp(0.85 + 0.9 * slow, 0.45, 1.1));
  m.color = base * mix(uKindLow[id].rgb, uKindHigh[id].rgb, tone) * (1.0 + 0.16 * slow);
  m.rough = clamp(grain.x * uKindHigh[id].w + B.y + 0.10 * slow, 0.05, 1.0);
  // Un relief trop fin pour le pixel devient de la rugosité, pas un scintillement (Tokuyoshi et Kaplanyan, 2019).
  vec3 jx = dFdx(m.n); vec3 jy = dFdy(m.n);
  float r2 = m.rough * m.rough;
  m.a2 = min(1.0, r2 * r2 + min(0.18, 0.5 * (dot(jx, jx) + dot(jy, jy))));
  m.metal = B.x; m.fuzz = B.z; m.skin = B.w;
  m.f0 = mix(vec3(0.04), m.color, m.metal);
  return m;
}
/** Éclat d'une source : GGX, visibilité de Smith approchée, Fresnel de Schlick. Même unité que la lumière diffuse. */
vec3 glint(vec3 n, vec3 v, vec3 l, float a2, vec3 f0) {
  // La source juste derrière la surface, face à l'œil : v + l est nul, et n'a pas de direction.
  vec3 h = v + l; h *= inversesqrt(max(dot(h, h), 1e-8));
  float nl = max(0.0, dot(n, l)); float nh = max(0.0, dot(n, h)); float vh = max(0.0, dot(v, h)); float nv = max(1e-3, dot(n, v));
  float d = nh * nh * (a2 - 1.0) + 1.0;
  float vis = 0.5 / max(1e-4, mix(2.0 * nl * nv, nl + nv, sqrt(a2)));
  return (f0 + (1.0 - f0) * pow(max(0.0, 1.0 - vh), 5.0)) * (a2 / (d * d)) * vis * nl;
}
/**
 * Reflet du lieu, ramené à la lumière reçue ici (here) : dans le noir il s'éteint avec elle, et ne dit donc rien de plus que les règles.
 * Boîte : Lagarde, 2012. Rapport à la lumière reçue : Lazarov, 2013. Fresnel et rugosité sans table : Karis, 2014. at, n, v : repère de l'image.
 */
vec3 mirror(Matter m, vec3 at, vec3 v, float here) {
  if (uProbeK.y <= 0.0) return vec3(0.0);
  vec3 r = reflect(-v, m.n);
  vec3 k = max((uProbeLow - at) / r, (uProbeHigh - at) / r);
  r = at + r * max(0.0, min(k.x, min(k.y, k.z))) - uProbeAt;
  float rs = sqrt(sqrt(m.a2));
  const vec3 LUM = vec3(0.3, 0.55, 0.15);
  vec3 seen = sane(textureLod(uProbe, r, rs * uProbeK.x).rgb);
  float usual = max(0.05, dot(sane(textureLod(uProbe, m.n, uProbeK.x).rgb), LUM));
  // Un tapis rouge teinte ce qui l'entoure, il ne le repeint pas.
  seen = min(mix(vec3(dot(seen, LUM)), seen, 0.55) / usual, vec3(4.0));
  float nv = max(0.0, dot(m.n, v));
  vec4 q = rs * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y;
  vec2 ab = vec2(-1.04, 1.04) * a + q.zw;
  return seen * here * 0.32 * (m.f0 * ab.x + max(0.0, ab.y)) * uProbeK.y;
}`;
