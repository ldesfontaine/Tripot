import { KINDS } from "../../common/matter/kinds.js";

/*
 * Un corps et ce qu'il tient, dans les mêmes matières que le lieu : tissu, cuir, métal et peau viennent des images cuites.
 * Un corps ne luit jamais de lui-même : ni liseré ni voile, seulement la lumière qu'il reçoit. Le sien, à soi, est un peu
 * plus clair, et sur son écran seulement.
 */

const CUIR = KINDS.indexOf("cuir");
const TISSU = KINDS.indexOf("tissu");
/** Mètres de corps que couvre la largeur de l'image cuite. */
const SPAN = 2.2;
export const PERSO_PARS = /* glsl */ `
#ifndef SELF
#define SELF 0.0
#endif
#ifndef SHOWN
#define SHOWN -1.0
#endif
/** Posés par la matière avant l'appel : normale à l'image, puis occlusion, rugosité et métal des images cuites. */
vec3 facingHere; vec3 ormHere = vec3(1.0, 0.72, 0.0); vec2 uvHere;
Matter persoAt(inout vec3 base, out float ao) {
  Matter m;
  m.color = base;
  m.n = facingHere;
  ao = ormHere.r;
  m.rough = clamp(ormHere.g, 0.08, 1.0);
  m.metal = ormHere.b;
  // De près, la trame de l'étoffe ou le grain du cuir : les feuilles du lieu, à l'échelle du corps. L'image cuite n'a pas cette finesse.
  vec2 q = uvHere * ${SPAN.toFixed(2)};
  vec2 qx = dFdx(q); vec2 qy = dFdy(q); vec3 px = dFdx(vPlace); vec3 py = dFdy(vPlace);
  float near = 1.0 - smoothstep(0.0012, 0.0035, length(abs(qx) + abs(qy)));
  if (uKeep.x > 0.0 && near > 0.0 && m.metal < 0.5) {
    float cloth = smoothstep(0.62, 0.74, m.rough);
    vec4 k = mix(uKindA[${CUIR}], uKindA[${TISSU}], step(0.5, cloth));
    vec3 at = vec3(q * k.yz * 1.6, k.x);
    float much = near * (1.0 - m.metal) * mix(0.5, 1.0, abs(cloth * 2.0 - 1.0));
    vec2 gx = qx * k.yz * 1.6; vec2 gy = qy * k.yz * 1.6;
    vec2 rel = (textureGrad(uRelief, at, gx, gy).xy * 2.0 - 1.0) * uKeep.x * much;
    m.n = tiltBy(m.n, px, py, qx, qy, rel);
    m.color *= 1.0 + (textureGrad(uGrain, at, gx, gy).y - 0.5) * 0.5 * much;
  }
  // Un relief trop fin pour le pixel devient de la rugosité, pas un scintillement.
  vec3 jx = dFdx(m.n); vec3 jy = dFdy(m.n);
  float r2 = m.rough * m.rough;
  m.a2 = min(1.0, r2 * r2 + min(0.18, 0.5 * (dot(jx, jx) + dot(jy, jy))));
  // Une étoffe accroche un peu la lumière à son bord ; le cuir et le métal, non.
  m.fuzz = 0.35 * smoothstep(0.6, 0.9, m.rough) * (1.0 - m.metal);
  m.skin = 0.0;
  m.f0 = mix(vec3(0.04), m.color, m.metal);
  // Un vêtement noir reste noir sous une torche : seul ce qui est clair monte jusqu'en haut.
  base = max(base, vec3(0.2));
  return m;
}
/** Ce que rend un corps dans la pénombre : sa couleur, resserrée pour que le noir garde ses plis et que le clair ne perce pas. */
vec3 persoFaint(vec3 color, float grey) {
  return mix(vec3(grey), color, 0.55) * (0.14 * pow(max(grey, 0.004) / 0.05, 0.6) / max(grey, 0.004)) + 0.006;
}
/**
 * Mon corps, sur mon écran seulement. Dans le noir, juste de quoi garder mains et arme en volume. Quand le serveur me juge éclairé, une lumière franche et
 * chaude me tombe sur l'épaule et borde mes contours : je le vois du coin de l'œil, sans rien lire.
 */
vec3 persoSelf(Matter m, vec3 n, vec3 v) {
  if (SELF <= 0.0) return vec3(0.0);
  float fall = max(0.0, dot(n, vec3(0.28, -0.22, 0.93)));
  if (SHOWN < 0.0) return m.color * (0.05 + 0.16 * fall) * vec3(1.0, 0.94, 0.86);
  vec3 dim = m.color * (0.03 + 0.09 * fall) * vec3(0.82, 0.94, 1.12);
  float rim = pow(max(0.0, 1.0 - max(0.0, dot(n, v))), 2.5);
  // Une matraque noire doit le dire aussi : un peu de clair s'ajoute à sa teinte.
  vec3 lit = (m.color + 0.10) * (0.16 + 1.25 * fall * fall) * vec3(1.0, 0.80, 0.55) + vec3(1.0, 0.72, 0.42) * rim * (0.22 + 0.60 * fall);
  return mix(dim, lit, SHOWN);
}`;
