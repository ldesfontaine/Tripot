import { LIT } from "@tripot/shared/theheist";

/*
 * Ce que chaque surface du lieu fait de la lumière. Mêmes formules que packages/shared/…/light.ts : une surface qui
 * paraît éclairée l'est aussi pour les règles.
 *  - uE, uD : somme des lampes allumées, rangée par tranches de hauteur côte à côte. uE porte la couleur, et l'ouverture
 *    de l'endroit en alpha (un coin est plus sombre) ; uD la direction d'où vient la lumière, et la lune en alpha.
 *  - uTorch* : jusqu'à trois torches, calculées au pixel.
 */
export const TORCHES = 3;

export const LIGHT_PARS = /* glsl */ `
uniform sampler2D uE; uniform sampler2D uD;
/** Cases par mètre, taille d'une tranche (cases), nombre de tranches. */
uniform vec4 uGrid; uniform vec2 uAtlas;
/** z0, h0, n0 puis z1, h1, n1. */
uniform vec3 uLow; uniform vec3 uHigh;
uniform vec3 uSky; uniform vec3 uGround; uniform vec3 uFill; uniform vec3 uFillFrom; uniform vec3 uMoon; uniform vec3 uMoonFrom;
uniform vec4 uGains; // lampes, luminosité choisie, vision de nuit, hauteur de l'étage
uniform vec4 uNight; // centre et portée de la vision de nuit
uniform vec4 uTorchAt[${TORCHES}]; // place, portée
uniform vec4 uTorchTo[${TORCHES}]; // direction, cosinus
uniform vec4 uTorchGlow[${TORCHES}]; // couleur × force
uniform vec4 uTorchHit[${TORCHES}]; // devant ce que l'axe touche, force du rebond
uniform highp sampler2DShadow uTorchMap; uniform mat4 uTorchMat[${TORCHES}]; uniform float uSoft;
#ifndef AIR
varying vec3 vPlace; varying vec3 vFacing;
#endif

float sliceOf(float z) {
  float top = uLow.x + (uLow.z - 1.0) * uLow.y;
  if (z <= top) return max(0.0, (z - uLow.x) / uLow.y);
  if (z < uHigh.x) return uLow.z - 1.0 + (z - top) / (uHigh.x - top);
  return min(uLow.z + uHigh.z - 1.0, uLow.z + (z - uHigh.x) / uHigh.y);
}
vec2 tile(float k) { return vec2(mod(k, 4.0), floor(k * 0.25)) * uGrid.yz; }
void lampsAt(vec3 p, out vec4 e, out vec4 d) {
  float s = sliceOf(p.z);
  float k = min(floor(s), uGrid.w - 2.0);
  float f = s - k;
  vec2 c = clamp(p.xy * uGrid.x, vec2(0.5), uGrid.yz - 0.5);
  vec2 a = (c + tile(k)) * uAtlas;
  vec2 b = (c + tile(k + 1.0)) * uAtlas;
  e = mix(texture2D(uE, a), texture2D(uE, b), f);
  d = mix(texture2D(uD, a), texture2D(uD, b), f);
}
float coneOf(float c, float lim, float d, float range) {
  float e = (c - lim) / (1.0 - lim);
  float r = d / range;
  float q = 1.0 - r * r * r * r;
  return e <= 0.0 || q <= 0.0 ? 0.0 : smoothstep(0.0, 0.35, e) * (0.75 + 0.25 * e * e) * q * q;
}
/** Part de lumière d'une torche qui arrive là, dans le repère de l'image ; n : normale, pour s'écarter de la surface. */
float torchShade(int i, vec3 at, vec3 n, float far) {
  vec4 q = uTorchMat[i] * vec4(at + n * (0.012 + 0.005 * far), 1.0);
  if (q.w <= 0.28) return 1.0;
  vec3 s = q.xyz / q.w;
  if (uSoft <= 0.0) return texture(uTorchMap, s);
  vec2 k = vec2(uSoft / ${TORCHES}.0, uSoft);
  return 0.25 * (texture(uTorchMap, s + vec3(k.x, k.y * 0.4, 0.0)) + texture(uTorchMap, s + vec3(-k.x * 0.4, k.y, 0.0)) + texture(uTorchMap, s - vec3(k.x, k.y * 0.4, 0.0)) + texture(uTorchMap, s - vec3(-k.x * 0.4, k.y, 0.0)));
}
`;

/**
 * Deux entrées pour enrichir une matière, à définir avant ce code : RELIEF(n, p) rend une normale travaillée, dans le repère
 * de l'image ; GLOSS vaut de 0 (mat) à 1 (verni). Sans elles, rien ne s'ajoute.
 * `reach` : de combien on s'écarte de la surface avant de lire la lumière. */
export const shadeOf = (reach: string): string => /* glsl */ `
/** Part de la pénombre que rend une matière noire. */
#ifndef FAINT
#define FAINT 0.09
#endif
#ifndef FACING
#define FACING vFacing
#endif
#ifdef SHINE
/** Reflet des lampes et des torches sur le cuir et le métal : remis à zéro par la matière, qui donne aussi la rugosité. */
vec3 shine = vec3(0.0); float roughHere = 1.0;
void gleam(vec3 n, vec3 l, vec3 p, vec3 power) {
  vec3 v = cameraPosition - vPlace;
  vec3 h = normalize(l + normalize(vec3(v.x, -v.z, v.y)));
  float a = max(0.06, roughHere * roughHere);
  float q = max(0.0, dot(n, h));
  float k = q * q * (a * a - 1.0) + 1.0;
  shine += power * (a * a / (k * k)) * max(0.0, dot(n, l)) * 0.25;
}
#endif
/** Lumière des lampes à cet endroit, de 0 à 1 : une ampoule de modèle brille avec elle. */
float lampNear = 1.0;
/** base : teinte de la matière avant son motif. */
vec3 shadeHere(vec3 albedo, vec3 base) {
  vec3 n3 = normalize(FACING);
  #ifdef RELIEF
    n3 = normalize(RELIEF(n3, vPlace));
  #endif
  #ifdef GLOSS
    vec3 eye = normalize(cameraPosition - vPlace);
    eye = vec3(eye.x, -eye.z, eye.y);
    float gloss = GLOSS;
    float tight = exp2(1.0 + 8.0 * gloss);
    float shine = 0.0;
  #endif
  vec3 n = n3;
  n = vec3(n.x, -n.z, n.y);
  vec3 p = vec3(vPlace.x, -vPlace.z, vPlace.y);
  vec4 e; vec4 d;
  lampsAt(p + vec3(n.xy * ${reach}, n.z * 0.14), e, d);
  if (n.z > 0.5) {
    // Le sol montre surtout la lumière qu'y recevrait un corps debout : là où il brille, on se fait voir.
    vec4 e1; vec4 d1;
    lampsAt(p + vec3(0.0, 0.0, 1.2), e1, d1);
    e.rgb = mix(e.rgb, e1.rgb, 0.7);
    d.xyz = mix(d.xyz, d1.xyz, 0.7);
  }
  float lum = dot(e.rgb, vec3(0.3, 0.55, 0.15));
  // Lampes : douces de loin, franches de près ; une face tournée ailleurs ne garde que le rebond.
  vec3 to = d.xyz / max(lum, 1e-4);
  vec3 light = e.rgb * uGains.x * (0.34 + 0.86 * max(0.0, dot(n, to)) + 0.3 * (1.0 - min(1.0, length(to))));
  #ifdef SHINE
  gleam(n, to / max(length(to), 1e-3), p, e.rgb * uGains.x * min(1.0, length(to)));
  #endif
  lampNear = clamp(lum * 2.5, 0.04, 1.0);
  float felt = lum;
  #ifdef GLOSS
    shine += lum * uGains.x * pow(max(0.0, dot(n, normalize(to + eye))), tight);
  #endif
  vec3 beams = vec3(0.0);
  for (int i = 0; i < ${TORCHES}; i++) {
    if (uTorchAt[i].w <= 0.0) continue;
    vec3 l = uTorchAt[i].xyz - p;
    float far = length(l);
    l /= max(far, 1e-3);
    float c = coneOf(dot(-l, uTorchTo[i].xyz), uTorchTo[i].w, far, uTorchAt[i].w);
    if (c <= 0.0) continue;
    float face = max(0.0, dot(n, l));
    if (face > 0.0) c *= torchShade(i, vPlace, n3, far);
    // Même rasante, au sol, la tache reste franche : pour les règles, l'angle ne compte pas.
    beams += uTorchGlow[i].rgb * c * smoothstep(0.0, 0.1, face) * (0.42 + 0.58 * face) * (0.75 + 0.5 * c);
    #ifdef SHINE
    gleam(n, l, p, uTorchGlow[i].rgb * c);
    #endif
    #ifdef GLOSS
      shine += 4.0 * c * pow(max(0.0, dot(n, normalize(l + eye))), tight);
    #endif
    felt += c;
  }
  // Sous le seuil où un corps se voit, la lumière tombe vite : le bord d'un îlot dit où commence le danger.
  light = light * mix(0.38, 1.0, smoothstep(${LIT.toFixed(3)} * 0.45, ${LIT.toFixed(3)} * 1.25, felt)) + beams;
  // Une matière claire ne sature pas : la limite suit sa teinte de base, et le motif garde tout son contraste.
  float most = 0.78 / max(0.08, dot(base, vec3(0.3, 0.55, 0.15)));
  float top = max(light.r, max(light.g, light.b));
  light *= most * (1.0 - exp(-top / most)) / max(top, 1e-4);
  float grey = dot(albedo, vec3(0.3, 0.55, 0.15));
  // La pénombre : ciel et sol, un jour frisant qui distingue les faces, et les coins plus sombres.
  float up = 0.5 + 0.5 * n.z;
  float foot = p.z >= uGains.w ? p.z - uGains.w : p.z;
  float open = mix(0.34, 1.0, e.a) * mix(1.0, mix(0.66, 1.0, smoothstep(0.0, 1.1, foot)), 1.0 - abs(n.z));
  vec3 dusk = (mix(uGround, uSky, up) + uFill * max(0.0, dot(n, uFillFrom))) * open;
  dusk += uMoon * max(0.0, dot(n, uMoonFrom)) * d.a;
  dusk *= uGains.y * (1.0 + uGains.z * (1.0 - smoothstep(uNight.w * 0.35, uNight.w, distance(p, uNight.xyz))));
  // Sous le seuil où un corps se voit, l'œil perd les couleurs : l'ombre se reconnaît à sa teinte.
  // Une matière noire garde un corps : sans cela, un tapis sombre avale la pénombre.
  vec3 faint = mix(vec3(grey), albedo, 0.5) * 0.6 + FAINT;
  float wake = smoothstep(${(LIT * 0.4).toFixed(3)}, ${(LIT * 1.3).toFixed(3)}, felt);
  return mix(mix(vec3(grey), albedo, 0.55), albedo, wake) * light * 0.94 + light * 0.012 + faint * dusk
  #ifdef GLOSS
    + vec3(min(1.5, shine) * gloss * 0.35)
  #endif
  ;
}
`;
