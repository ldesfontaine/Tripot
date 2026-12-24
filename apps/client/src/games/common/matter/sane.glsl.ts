/*
 * Une couleur faite de nombres. Une puissance ou une racine d'un nombre négatif, une division par zéro : selon la carte graphique, le résultat n'est pas un
 * nombre, et tout ce qui le lit ensuite le devient (un flou l'étale, une image réduite en est perdue). La lecture se fait sur les bits : un compilateur
 * peut supprimer `c != c` ou `isnan`, pas ceci.
 */
export const SANE = /* glsl */ `
#ifndef SANE
#define SANE
bool sick(vec3 c) { return any(equal(floatBitsToUint(c) & uvec3(0x7f800000u), uvec3(0x7f800000u))); }
vec3 sane(vec3 c) { return sick(c) ? vec3(0.0) : c; }
#endif`;
