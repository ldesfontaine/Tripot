import { CROWNS } from "./plan.js";

/*
 * La matière de la grande salle : douze feuilles peintes, une couche par matière. Chaque sommet dit laquelle, où il se trouve dessus, sa teinte, et ce que
 * Blender y a calculé : ses creux, et la lumière des lustres. Le reste de l'éclairage est celui du jeu (light/surface.ts).
 */
/** Rang de la verrière dans les feuilles : c'est la nuit qui l'éclaire, pas le secteur. */
const VITRAIL = 10;
export const SALLE_VERT = /* glsl */ `
attribute vec2 aSheet; attribute vec2 aUv; attribute vec4 aInk; attribute vec4 aCrown;
flat varying float vSheet; flat varying float vOwn; varying float vShare; varying vec2 vUvS; varying vec4 vInk; varying vec4 vCrown;`;
/** Dans le corps du programme. Un lustre par terre ne reçoit plus la lumière cuite là-haut : celle des règles, comme tout ce qui est au sol. */
export const SALLE_MAIN = /* glsl */ `
vSheet = aSheet.x; vShare = aSheet.y / 15.0; vUvS = aUv; vInk = aInk; vCrown = aCrown; vOwn = -1.0;
#ifdef USE_INSTANCING
  vOwn = gl_InstanceID == 0 ? 1.0 : 0.0;
  if (instanceMatrix[3].y < 2.2) vCrown = vec4(0.0, 0.0, 0.0, vCrown.a - step(0.5, vCrown.a) * 128.0 / 255.0);
#endif`;

export const SALLE_PARS = /* glsl */ `
uniform sampler2DArray uSalleC; uniform sampler2DArray uSalleR; uniform sampler2DArray uSalleG;
/** Couleur moyenne et duvet, côtés en mètres ; lumière la plus forte des lustres. */
uniform vec4 uSalleMean[12]; uniform vec2 uSalleSide[12]; uniform float uSalleTop; uniform float uLevel[48];
flat varying float vSheet; flat varying float vOwn; varying float vShare; varying vec2 vUvS; varying vec4 vInk; varying vec4 vCrown;
/** Ce que donne là-haut le grand lustre, qui peut tomber avec la première lampe (vShare : sa part), et les cinq autres, avec le secteur de la salle. */
float crownLevel() {
  if (vOwn > -0.5) return vOwn > 0.5 ? uLevel[0] : uLevel[${CROWNS}];
  return pow(max(0.0, vShare * uLevel[0] + (1.0 - vShare) * uLevel[${CROWNS}]), 0.65);
}
/** Au-dessus de 2,2 m, aucun joueur debout au sol : là seulement, les lustres éclairent pour de bon. */
float highAt() { return step(0.5, vCrown.a); }
float lowerAt() { return 1.0 - 0.75 * highAt(); }
/**
 * Clarté de la pénombre, de 0 à 1. Au casino : 1 dans le grand volume et sur la mezzanine, 0 dans les pièces basses. Dans la rue : w sous un toit, 1 à ciel
 * ouvert (sky, la grille de la nuit). Au métro (côté négatif) : w partout.
 */
uniform vec4 uSalleHall;
/** Clarté de la pénombre sous un toit, puis dehors ; part de gris dehors ; éclat d'un sol sous une lampe. */
uniform vec4 uSalleAir;
float litAt(float up) { return mix(1.0, uSalleAir.w, smoothstep(0.7, 0.95, up)); }
/** Première des six lampes de la rame, ou -1 : ses globes et ses phares suivent la plus proche. */
uniform float uSalleRame;
/** Lampes des kiosques, dans l'ordre où kit.py les a bâtis ; un sommet qui luit dit le sien (vShare). */
uniform float uSalleKiosque[2];
/** Le liseré chaud des objets : dehors, vu de biais, il couvrirait tout le sol d'un voile brun. */
float rimAt() { return uSalleHall.z > 0.0 ? 0.25 : 0.0; }
float outAt(float sky) { return uSalleHall.z > 0.0 ? 0.0 : uSalleHall.z < 0.0 ? 1.0 : smoothstep(0.08, 0.4, sky); }
/**
 * L'œil perd les couleurs dans le noir. La pénombre ramène toutes les matières à la même clarté : sans ce frein, un rouge ou une ardoise sombres y seraient
 * relevés avec toute leur teinte, et vireraient au violet ou au bleu vif. most : part de la plus forte des trois couleurs, 1 pour un gris.
 */
vec3 tameAt(vec3 c, float most) {
  if (uSalleHall.z > 0.0) return c;
  float l = dot(c, vec3(0.30, 0.55, 0.15));
  float peak = max(c.r, max(c.g, c.b)) / max(l, 1e-5);
  return mix(vec3(l), c, min(1.0, (most - 1.0) / max(peak - 1.0, 1e-3)));
}
/** Dans la rue et le métro, plus de liseré pour porter la pénombre : elle remonte d'autant, à la clarté des anciennes matières. */
float gainAt(float outside, float up) {
  if (uSalleHall.z > 0.0) return 1.0;
  // La voûte du métro, où personne ne va, se devine : sans elle, on ne se sentirait pas sous terre.
  // Un sol à l'ombre reste plus sombre que les murs : c'est lui qui dit où l'on se cache.
  return mix(uSalleAir.x, uSalleAir.y, outside) * mix(1.0, 0.35, smoothstep(0.7, 0.95, up)) * (uSalleHall.z < 0.0 ? 1.0 + 2.6 * smoothstep(5.4, 6.6, vPlace.y) : 1.0);
}
float hallAt(float sky) {
  if (uSalleHall.z < 0.0) return uSalleHall.w;
  if (uSalleHall.z <= 0.0) return mix(uSalleHall.w, 1.0, outAt(sky));
  vec2 d = abs(vPlace.xz - uSalleHall.xy) - uSalleHall.zw;
  return max(d.x, d.y) < 0.0 || vPlace.y > 3.45 ? 1.0 : 0.0;
}
Matter salleAt(out vec3 base, vec3 at, vec3 facing, out float ao) {
  int id = int(vSheet + 0.5);
  // Teinte et creux, lus un peu en dehors du triangle au bord d'une feuille, passent sous zéro : la lumière deviendrait négative, puis éblouissante.
  vec4 ink = max(vInk, vec4(0.0));
  vec3 q = vec3(vUvS, float(id));
  vec3 tint = ink.rgb * ink.rgb * 2.0;
  vec2 rel = uKeep.x > 0.0 ? (texture(uSalleR, q).xy * 2.0 - 1.0) * uKeep.x : vec2(0.0);
  vec2 g = texture(uSalleG, q).xy;
  Matter m;
  m.metal = smoothstep(0.62, 0.78, g.y);
  ao = mix(min(1.0, g.y / 0.6), clamp((g.y - 0.8) * 5.0, 0.0, 1.0), m.metal) * min(ink.a, 1.0);
  base = uSalleMean[id].rgb * tint;
  m.color = texture(uSalleC, q).rgb * tint;
  vec2 side = uSalleSide[id];
  m.n = tiltBy(facing, dFdx(at), dFdy(at), dFdx(vUvS) * side, dFdy(vUvS) * side, rel);
  // Une feuille de plante emprunte la pierre polie, teinte en vert : elle n'en a pas l'éclat.
  m.rough = clamp(ink.g > 1.15 * ink.r ? max(g.x, 0.92) : g.x, 0.05, 1.0);
  vec3 jx = dFdx(m.n); vec3 jy = dFdy(m.n);
  float r2 = m.rough * m.rough;
  m.a2 = min(1.0, r2 * r2 + min(0.18, 0.5 * (dot(jx, jx) + dot(jy, jy))));
  m.fuzz = uSalleMean[id].a; m.skin = 0.0;
  m.f0 = mix(vec3(0.04), m.color, m.metal);
  return m;
}
/** Lumière des lustres, calculée une fois dans Blender, rebonds compris ; elle suit leur lampe. Resserrée : l'œil ne voit pas du simple au centuple. */
vec3 crownAt(vec3 n, vec3 flatN) {
  if (highAt() < 0.5) return vec3(0.0);
  vec3 l = normalize(vec3(23.0, 5.4, -18.0) - vPlace);
  float slope = clamp((0.35 + max(0.0, dot(n, l))) / (0.35 + max(0.0, dot(flatN, l))), 0.35, 1.9);
  // Au bord d'un triangle, l'anticrénelage lit la couleur un peu en dehors : elle y passe sous zéro, et sa puissance n'est plus un nombre.
  return pow(max(vCrown.rgb, vec3(0.0)), vec3(1.3)) * uSalleTop * crownLevel() * slope;
}
/** Flammes, cristal, albâtre : ce qui luit suit la lampe de la salle ; le ciel derrière la verrière, jamais. */
vec3 glowAt(vec3 color) {
  float k = (vCrown.a * 255.0 - 128.0 * highAt()) / 100.0;
  if (uSalleRame >= 0.0) return color * k * 3.4 * uLevel[int(uSalleRame + clamp(floor((vPlace.x - 4.0) / 9.5 + 0.5), 0.0, 5.0))];
  int rang = int(vShare * 15.0 + 0.5);
  if (uSalleHall.z == 0.0) return rang == 0 ? vec3(0.0) : color * k * 3.4 * uLevel[int(uSalleKiosque[min(rang, 2) - 1])];
  if (abs(vSheet - ${VITRAIL}.0) > 0.5) return color * k * 3.4 * (vOwn > 0.5 ? uLevel[0] : uLevel[${CROWNS}]);
  // Derrière les vitraux, la lune : une tache claire, et la nuit autour.
  vec2 d = (vPlace.xz - vec2(26.5, -16.0)) / vec2(5.5, 4.5);
  return color * k * (0.55 + 2.2 * exp(-dot(d, d)));
}`;
