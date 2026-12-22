import { LIT } from "@tripot/shared/theheist";
import { LIGHT_PARS, TORCHES } from "../../games/theheist/light/shader.js";

/*
 * Étude 3D : la matière réaliste, en GLSL pur. Aucun moteur n'y paraît : le même texte sert à Three.js et à PlayCanvas.
 *
 * Elle lit la lumière du jeu sans la changer (LIGHT_PARS : mêmes grilles, même cône, mêmes ombres), et garde la formule
 * de `shadeOf` pour la lumière diffuse. Elle ajoute ce qui manque à une surface : relief, rugosité, reflets.
 *  - Un reflet suit toujours la lumière reçue ici : dans le noir, il s'éteint avec elle. L'image ne dit rien de plus que la règle.
 *  - La couleur reste celle des sommets. La feuille ne porte que ses variations, de moyenne 1.
 */

export const MATIERES = ["peint", "noyer", "lambris", "moquette", "marbre", "papier", "feutre", "velours", "cuir", "tissu", "laiton", "acier", "porcelaine", "peau", "cheveux", "lueur", "platre"] as const;
export type Matiere = (typeof MATIERES)[number];
export const NB = MATIERES.length;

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
varying vec3 vPlace; varying vec3 vFacing; varying vec3 vLocal; varying vec3 vNu; varying vec4 vTeinte; varying float vLueur; varying float vFade;
flat varying int vMat;
void main() {
  vec3 p = position; vec3 n = normal;
  vLocal = p; vNu = n;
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
  vMat = int(aM.x * 255.0 + 0.5);
  vTeinte = vec4(c, aM.y); vLueur = aM.w * 4.0;
  vPlace = p; vFacing = n;
  gl_Position = VUE * vec4(p, 1.0);
}`;

export const FRAG = /* glsl */ `
precision highp sampler2DArray; precision highp sampler2DShadow;
${LIGHT_PARS}
varying vec3 vLocal; varying vec3 vNu; varying vec4 vTeinte; varying float vLueur; varying float vFade;
flat varying int vMat;
/** Relief (x, y), puis (rugosité, mélange) : une couche par matière. */
uniform sampler2DArray uRelief; uniform sampler2DArray uGrain;
/** Par matière : (couche, répétitions par mètre en u, en v, force du relief), puis (métal, rugosité ajoutée, étoffe, peau). */
uniform vec4 uM0[${NB}]; uniform vec4 uM1[${NB}]; uniform vec3 uBas[${NB}]; uniform vec3 uHaut[${NB}];
uniform samplerCube uSonde; uniform vec3 uSondeAt; uniform vec3 uBoite0; uniform vec3 uBoite1; uniform float uSondeMip;
uniform vec3 uOeil; uniform vec3 uBrume; uniform vec2 uLoin; uniform vec3 uLisere; uniform float uExpo; uniform float uReflets;

float bruit3(vec3 p) {
  vec3 i = floor(p); vec3 f = p - i; f = f * f * (3.0 - 2.0 * f);
  #define H(o) fract(sin(dot(i + o, vec3(127.1, 311.7, 74.7))) * 43758.5453)
  return mix(mix(mix(H(vec3(0,0,0)), H(vec3(1,0,0)), f.x), mix(H(vec3(0,1,0)), H(vec3(1,1,0)), f.x), f.y), mix(mix(H(vec3(0,0,1)), H(vec3(1,0,1)), f.x), mix(H(vec3(0,1,1)), H(vec3(1,1,1)), f.x), f.y), f.z);
}
struct Fiche { vec3 t; vec3 b; vec2 relief; vec2 grain; };
/** Lit la feuille sur le plan qui regarde l'axe a. Le fil suit u. */
Fiche lit(int a, int fil, vec4 m, vec3 dx, vec3 dy) {
  int u = fil != a ? fil : (a + 1) % 3;
  int v = 3 - a - u;
  vec2 k = m.yz;
  vec3 q = vec3(vec2(vLocal[u], vLocal[v]) * k, m.x);
  vec2 gx = vec2(dx[u], dx[v]) * k; vec2 gy = vec2(dy[u], dy[v]) * k;
  Fiche f;
  f.relief = textureGrad(uRelief, q, gx, gy).xy * 2.0 - 1.0;
  f.grain = textureGrad(uGrain, q, gx, gy).xy;
  f.t = vec3(gx, 0.0); f.b = vec3(gy, 0.0);
  return f;
}
/** Penche la normale selon un relief, sans tangentes en mémoire : le repère vient des dérivées à l'écran. */
vec3 penche(vec3 n, vec3 px, vec3 py, vec2 gx, vec2 gy, vec2 r) {
  vec3 a = cross(py, n); vec3 b = cross(n, px);
  vec3 t = a * gx.x + b * gy.x; vec3 s = a * gx.y + b * gy.y;
  float l = max(dot(t, t), dot(s, s));
  return l == 0.0 ? n : normalize((t * r.x + s * r.y) * inversesqrt(l) * faceDirection() + n * sqrt(max(0.05, 1.0 - dot(r, r))));
}
/** Reflet d'une source : GGX, visibilité de Smith approchée, Fresnel de Schlick. Même unité que la lumière diffuse. */
vec3 eclat(vec3 n, vec3 v, vec3 l, float a2, vec3 f0) {
  vec3 h = normalize(v + l);
  float nl = max(0.0, dot(n, l)); float nh = max(0.0, dot(n, h)); float vh = max(0.0, dot(v, h)); float nv = max(1e-3, dot(n, v));
  float d = nh * nh * (a2 - 1.0) + 1.0;
  float a = sqrt(a2);
  float vis = 0.5 / max(1e-4, mix(2.0 * nl * nv, nl + nv, a));
  return (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * (a2 / (d * d)) * vis * nl;
}
vec3 neutre(vec3 c) {
  float x = min(c.r, min(c.g, c.b)); float o = x < 0.08 ? x - 6.25 * x * x : 0.04; c -= o;
  float peak = max(c.r, max(c.g, c.b)); if (peak < 0.76) return c;
  float np = 1.0 - 0.0576 / (peak + 0.24 - 0.76); c *= np / peak;
  return mix(c, vec3(np), 1.0 - 1.0 / (0.15 * (peak - np) + 1.0));
}
void main() {
  float ign = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
  if (vFade < 0.99 && vFade <= ign) discard;
  int id = vMat >> 2; int fil = vMat & 3;
  vec4 m0 = uM0[id]; vec4 m1 = uM1[id];
  vec3 ng = normalize(vFacing);
  vec3 n3 = ng;
  vec3 dx = dFdx(vLocal); vec3 dy = dFdy(vLocal);
  vec3 px = dFdx(vPlace); vec3 py = dFdy(vPlace);
  // De quel côté regarder la matière : l'axe le plus proche de la normale. Au cran haut, deux axes se fondent.
  vec3 an = abs(vNu);
  int a = an.x > an.y ? (an.x > an.z ? 0 : 2) : (an.y > an.z ? 1 : 2);
  Fiche f = lit(a, fil, m0, dx, dy);
  vec2 grain = f.grain;
  n3 = penche(ng, px, py, f.t.xy, f.b.xy, f.relief * m0.w);
  #ifdef FIN
  {
    float top = an[a]; an[a] = -1.0;
    int b = an.x > an.y ? (an.x > an.z ? 0 : 2) : (an.y > an.z ? 1 : 2);
    float w = clamp((an[b] / top - 0.62) / 0.38, 0.0, 1.0) * 0.5;
    if (w > 0.01) {
      Fiche g = lit(b, fil, m0, dx, dy);
      grain = mix(grain, g.grain, w);
      n3 = normalize(mix(n3, penche(ng, px, py, g.t.xy, g.b.xy, g.relief * m0.w), w));
    }
  }
  #endif
  // Une tache lente, à l'échelle de la pièce : l'œil ne retrouve plus la tuile.
  float lent = bruit3(vPlace * 1.7) * 0.65 + bruit3(vPlace * 5.3) * 0.35 - 0.5;
  vec3 albedo = vTeinte.rgb * mix(uBas[id], uHaut[id], grain.y) * (1.0 + 0.16 * lent);
  float rug = clamp(grain.x + m1.y + 0.10 * lent, 0.05, 1.0);
  float metal = m1.x;
  float ao = vTeinte.a;

  vec3 n = vec3(n3.x, -n3.z, n3.y); vec3 nG = vec3(ng.x, -ng.z, ng.y);
  vec3 p = vec3(vPlace.x, -vPlace.z, vPlace.y);
  vec3 w3 = normalize(uOeil - vPlace); vec3 v = vec3(w3.x, -w3.z, w3.y);
  float nv = max(0.0, dot(n, v));
  // Un relief trop fin pour le pixel devient de la rugosité, pas un scintillement (Tokuyoshi et Kaplanyan, 2019).
  vec3 jx = dFdx(n3); vec3 jy = dFdy(n3);
  float a2 = rug * rug; a2 = min(1.0, a2 * a2 + min(0.18, 0.5 * (dot(jx, jx) + dot(jy, jy))));
  vec3 f0 = mix(vec3(0.04), albedo, metal);

  // --- La lumière du jeu, comme dans shadeOf ---
  vec4 e; vec4 d;
  lampsAt(p + vec3(nG.xy * ECART, nG.z * 0.14), e, d);
  if (nG.z > 0.5) {
    vec4 e1; vec4 d1;
    lampsAt(p + vec3(0.0, 0.0, 1.2), e1, d1);
    e.rgb = mix(e.rgb, e1.rgb, 0.7); d.xyz = mix(d.xyz, d1.xyz, 0.7);
  }
  float lum = dot(e.rgb, vec3(0.3, 0.55, 0.15));
  vec3 to = d.xyz / max(lum, 1e-4); float droit = min(1.0, length(to));
  // Une peau laisse passer un peu de lumière au bord de l'ombre, et elle y rougit.
  float nl = max(0.0, dot(n, to)); vec3 face3 = vec3(nl);
  if (m1.w > 0.0) face3 = max(vec3(0.0), (vec3(dot(n, to)) + vec3(0.42, 0.20, 0.14) * droit) / vec3(1.42, 1.20, 1.14));
  vec3 lampe = e.rgb * uGains.x;
  vec3 light = lampe * (0.34 + 0.86 * face3 + 0.3 * (1.0 - droit)) * mix(0.55, 1.0, ao);
  vec3 spec = vec3(0.0);
  // La grille sait d'où vient l'essentiel de la lumière : assez pour un reflet, élargi quand elle vient de partout.
  // Tout contre une ampoule, la grille sature : le reflet, lui, garde une force de surface éclairée.
  if (droit > 0.05) spec += min(lampe, vec3(1.6)) * droit * eclat(n, v, to / max(length(to), 1e-4), min(1.0, a2 + 0.004 + 0.25 * (1.0 - droit)), f0) * ao;
  float felt = lum; vec3 faisceaux = vec3(0.0);
  for (int i = 0; i < ${TORCHES}; i++) {
    if (uTorchAt[i].w <= 0.0) continue;
    vec3 l = uTorchAt[i].xyz - p; float far = length(l); l /= max(far, 1e-3);
    float c = coneOf(dot(-l, uTorchTo[i].xyz), uTorchTo[i].w, far, uTorchAt[i].w);
    if (c <= 0.0) continue;
    float face = max(0.0, dot(n, l));
    if (dot(nG, l) > 0.0) c *= torchShade(i, vPlace, ng, far);
    faisceaux += uTorchGlow[i].rgb * c * smoothstep(0.0, 0.1, face) * (0.42 + 0.58 * face) * (0.75 + 0.5 * c) * mix(0.7, 1.0, ao);
    spec += uTorchGlow[i].rgb * c * eclat(n, v, l, min(1.0, a2 + 0.0015), f0);
    felt += c;
  }
  light = light * mix(0.38, 1.0, smoothstep(${LIT.toFixed(3)} * 0.45, ${LIT.toFixed(3)} * 1.25, felt)) + faisceaux;
  float most = 0.78 / max(0.08, dot(vTeinte.rgb, vec3(0.3, 0.55, 0.15))); float cime = max(light.r, max(light.g, light.b));
  light *= most * (1.0 - exp(-cime / most)) / max(cime, 1e-4);
  float up = 0.5 + 0.5 * n.z;
  float foot = p.z >= uGains.w ? p.z - uGains.w : p.z;
  float open = mix(0.34, 1.0, e.a) * mix(1.0, mix(0.66, 1.0, smoothstep(0.0, 1.1, foot)), 1.0 - abs(n.z)) * ao;
  vec3 dusk = (mix(uGround, uSky, up) + uFill * max(0.0, dot(n, uFillFrom))) * open + uMoon * max(0.0, dot(n, uMoonFrom)) * d.a;
  dusk *= uGains.y * (1.0 + uGains.z * (1.0 - smoothstep(uNight.w * 0.35, uNight.w, distance(p, uNight.xyz))));
  float grey = dot(albedo, vec3(0.3, 0.55, 0.15));
  vec3 faint = mix(vec3(grey), albedo, 0.5) * 0.6 + 0.09;
  float wake = smoothstep(${(LIT * 0.4).toFixed(3)}, ${(LIT * 1.3).toFixed(3)}, felt);
  vec3 vue = mix(mix(vec3(grey), albedo, 0.55), albedo, wake);
  vec3 o = (vue * light * 0.94 + faint * dusk) * (1.0 - 0.80 * metal);

  // --- Reflet du lieu : une sonde, ramenée à la boîte de la pièce, puis à la lumière reçue ici (Lagarde 2012, Lazarov 2013) ---
  vec3 r3 = reflect(-w3, n3);
  vec3 k0 = (uBoite0 - vPlace) / r3; vec3 k1 = (uBoite1 - vPlace) / r3; vec3 k = max(k0, k1);
  r3 = vPlace + r3 * max(0.0, min(k.x, min(k.y, k.z))) - uSondeAt;
  float rs = sqrt(sqrt(a2));
  vec3 sonde = textureLod(uSonde, r3, rs * uSondeMip).rgb;
  float moyen = max(0.05, dot(textureLod(uSonde, n3, uSondeMip).rgb, vec3(0.3, 0.55, 0.15)));
  vec3 ici = light + dusk * 0.7;
  // Fresnel et rugosité intégrés : la formule de Karis (2014), sans table.
  vec4 q = rs * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a004 = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y;
  vec2 ab = vec2(-1.04, 1.04) * a004 + q.zw;
  // Un tapis rouge teinte ce qui l'entoure, il ne le repeint pas.
  sonde = mix(vec3(dot(sonde, vec3(0.3, 0.55, 0.15))), sonde, 0.55);
  spec += min(sonde / moyen, vec3(4.0)) * dot(ici, vec3(0.3, 0.55, 0.15)) * 0.32 * (f0 * ab.x + ab.y) * mix(ao * ao, 1.0, 0.2);
  o += spec * uReflets;
  // Duvet d'une étoffe : elle s'éclaircit de profil, là où une peinture noircirait.
  o += albedo * ici * m1.z * pow(1.0 - nv, 3.0) * ao;
  #ifdef CORPS
  o += uLisere * pow(1.0 - max(0.0, dot(ng, w3)), 3.0) * 0.16;
  #endif
  o = mix(o, vec3(0.0), min(vLueur, 1.0)) + vTeinte.rgb * vLueur;
  o = mix(o, uBrume, smoothstep(uLoin.x, uLoin.y, distance(vPlace, uOeil)));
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
  float contact = mix(0.50, 0.85, vTaille.w) * exp(-max(0.0, s0) / (0.05 + 0.22 * h)) * (1.0 - smoothstep(0.0, 1.0, max(0.0, s0) / 0.8));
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
  float k = 1.0 - (1.0 - contact) * (1.0 - min(0.82, porte * 0.82) * bord);
  SORTIE = vec4(vec3(1.0 - k), 1.0);
}`;
