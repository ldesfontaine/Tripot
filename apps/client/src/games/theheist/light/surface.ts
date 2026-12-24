import { LIT } from "@tripot/shared/theheist";
import { MATTER_PARS } from "../../common/matter/matter.glsl.js";
import { NIGHT_PARS } from "./night.js";
import { ISLE } from "./shader.js";
import { PERSO_PARS } from "./perso.glsl.js";
import { SALLE_PARS } from "../salle/salle.glsl.js";
import { TORCH_LIGHT } from "./torch.glsl.js";

/*
 * Une matière sous la lumière du jeu. La part diffuse suit `shadeHere` (shader.ts) : mêmes grilles, même cône, mêmes seuils.
 * S'y ajoutent le relief, l'éclat des lampes et des torches, et le reflet du lieu. Rien ne brille là où la lumière ne va pas.
 */
export const surfaceOf = (reach: string, still: boolean): string => /* glsl */ `
#ifndef LOWER
#define LOWER 1.0
#endif
${MATTER_PARS}
${NIGHT_PARS}
${TORCH_LIGHT}
#ifdef SALLE
${SALLE_PARS}
#elif defined(PERSO)
${PERSO_PARS}
#else
varying vec3 vLocal; varying vec3 vBare; flat varying float vKind;
#endif
float lampNear = 1.0;
vec3 surfaceHere(vec3 base) {
  const vec3 LUMA = vec3(0.3, 0.55, 0.15);
  vec3 ng = normalize(vFacing);
  #ifdef SALLE
  float ao; Matter m = salleAt(base, vPlace, ng, ao);
  #elif defined(PERSO)
  if (!gl_FrontFacing) ng = -ng;
  float ao; Matter m = persoAt(base, ao);
  // Un jour bleu éclaire autant qu'un jour blanc : on lui retire sa teinte, pas sa force.
  const vec3 PALE = vec3(0.35, 0.6, 0.6);
  #else
  const float ao = 1.0; Matter m = matterAt(base, vKind, vPlace, ng, vLocal, vBare);
  #endif
  vec3 eye = normalize(cameraPosition - vPlace);
  vec3 v = vec3(eye.x, -eye.z, eye.y);
  vec3 flatN = vec3(ng.x, -ng.z, ng.y);
  vec3 p = vec3(vPlace.x, -vPlace.z, vPlace.y);
  vec4 q = hushAt(p + vec3(flatN.xy * ${reach}, flatN.z * 0.10));
  // Sol mouillé : l'eau remplit d'abord les creux, puis fait miroir. Elle fonce à peine la pierre et
  // rend peu les lampes : une plaque d'eau ne doit passer ni pour une ombre, ni pour un endroit éclairé.
  float wet = 0.0;
  if (uWet.x > 0.0 && ng.y > 0.9 && q.a > 0.05) {
    float pool = noise3(vPlace * vec3(0.42, 1.0, 0.42)) * 0.72 + noise3(vPlace * vec3(1.7, 1.0, 1.7)) * 0.28;
    float low = 1.0 - clamp(m.color.g / max(base.g, 0.01), 0.0, 1.4) / 1.4;
    wet = max(smoothstep(0.62 - 0.22 * uWet.x, 0.74 - 0.22 * uWet.x, pool + 0.22 * low), 0.62 * uWet.y) * smoothstep(0.15, 0.45, q.a);
    m.n = normalize(mix(m.n, ng, 0.94 * wet));
    m.color *= 1.0 - 0.24 * wet;
    m.rough = mix(m.rough, 0.09, wet);
    float r2 = m.rough * m.rough;
    m.a2 = mix(m.a2, r2 * r2, wet);
    m.f0 = mix(m.f0, vec3(0.035), wet);
  }
  vec3 n = vec3(m.n.x, -m.n.z, m.n.y);
  vec4 e; vec4 d;
  lampsAt(p + vec3(flatN.xy * ${reach}, flatN.z * 0.14), e, d);
  if (flatN.z > 0.5) {
    vec4 e1; vec4 d1;
    lampsAt(p + vec3(0.0, 0.0, 1.2), e1, d1);
    e.rgb = mix(e.rgb, e1.rgb, 0.7);
    d.xyz = mix(d.xyz, d1.xyz, 0.7);
  }
  float lum = dot(e.rgb, LUMA);
  vec3 to = d.xyz / max(lum, 1e-4);
  float straight = min(1.0, length(to));
  // Une peau laisse passer un peu de lumière au bord de l'ombre, et elle y rougit.
  vec3 face3 = m.skin > 0.0 ? max(vec3(0.0), (vec3(dot(n, to)) + vec3(0.42, 0.20, 0.14) * straight) / vec3(1.42, 1.20, 1.14)) : vec3(max(0.0, dot(n, to)));
  vec3 lamps = e.rgb * uGains.x * LOWER * mix(1.0, dropOf(to.z / max(length(to), 1e-3)), straight);
  vec3 light = lamps * (0.34 + 0.86 * face3 + 0.3 * (1.0 - straight));
  lampNear = clamp(lum * 2.5, 0.04, 1.0);
  float felt = lum * LOWER;
  vec3 shine = vec3(0.0);
  // La grille sait d'où vient l'essentiel de la lumière : assez pour un éclat, plus large quand elle vient de partout.
  // Une étoffe n'a pas d'éclat : vue rasante, il ferait un voile brun sur tout le sol, et mentirait sur ce qui est éclairé.
  #ifdef SALLE
  float sheen = 1.0 - smoothstep(0.45, 0.85, m.rough);
  #elif defined(PERSO)
  float sheen = 1.0 - 0.85 * smoothstep(0.55, 0.95, m.rough);
  #else
  const float sheen = 1.0;
  #endif
  if (straight > 0.05) shine += sheen * min(lamps, vec3(2.0)) * straight * glint(n, v, to / max(length(to), 1e-4), min(1.0, m.a2 + 0.004 + 0.25 * (1.0 - straight)), m.f0);
  Beam torch = torchesOn(p, vPlace, flatN, ng, n, v, m.a2, m.f0);
  vec3 beams = torch.light;
  shine += torch.shine;
  felt += torch.felt;
  // Le bord d'un îlot est celui des règles : la lumière tombe d'un coup sous le seuil où l'on se fait voir. Là où l'on peut se cacher, il fait noir.
  light = light * mix(${ISLE.toFixed(2)}, 1.0, smoothstep(${(LIT * 0.72).toFixed(3)}, ${(LIT * 1.06).toFixed(3)}, felt)) * mix(1.0, 1.5, smoothstep(${(LIT * 1.08).toFixed(3)}, ${(LIT * 2.6).toFixed(3)}, felt)) + beams;
  #ifdef SALLE
  // Les creux se perdent, sauf dans l'axe d'une torche. Puis la lumière des lustres, là où personne ne peut se tenir.
  light = (light - beams) * mix(1.0, ao, 0.8) * litAt(flatN.z) + beams * mix(1.0, ao, 0.45);
  vec3 crown = crownAt(m.n, ng);
  light += crown;
  felt += dot(crown, LUMA);
  shine *= mix(1.0, ao, 0.6);
  // Un filet de laiton luit, il ne brûle pas.
  shine /= 1.0 + 0.55 * max(shine.r, max(shine.g, shine.b));
  #endif
  // Plafond un peu plus bas que celui des matières d'avant : au-dessus, la courbe de tons mangerait motif et relief.
  light = max(light, vec3(0.0));
  float most = 0.66 / max(0.08, dot(base, LUMA));
  float top = max(light.r, max(light.g, light.b));
  light *= most * (1.0 - exp(-top / most)) / max(top, 1e-4);
  // La pénombre : ciel et tapis, un jour frisant, les alcôves plus profondes ; puis la lune et les veilleuses, chacune d'un côté.
  float up = 0.5 + 0.5 * n.z;
  float foot = footOf(p.z);
  float open = ao * mix(0.34, 1.0, e.a) * mix(0.62, 1.10, q.b) * mix(1.0, mix(0.66, 1.0, smoothstep(0.0, 1.1, foot)), 1.0 - abs(n.z));
  vec3 dusk = (mix(uGround, uSky, up) + uFill * max(0.0, dot(n, uFillFrom))) * open;
  float dim = uGains.y;
  // Un corps en prend moins que la pièce : au clair de lune, on est caché, et cela doit se lire.
  vec3 silver = uSilver * silverAt(p, q.a) * ${still ? "1.0" : "0.45"};
  #ifdef PERSO
  silver = vec3(dot(silver, PALE)) * vec3(1.02, 1.0, 0.92);
  #endif
  vec3 glow = silver * max(0.0, dot(n, uSilverFrom));
  vec2 way = (q.rg * 255.0 - 127.0) / 127.0;
  float near = min(1.0, 1.9 * length(way));
  vec3 low = normalize(vec3(way / max(length(way), 1e-3), clamp(0.8 * (0.35 - foot), -0.8, 0.35)));
  vec3 ember = uEmber.rgb * near;
  // Le mur qui porte la veilleuse en prend aussi sa part, rasante : c'est elle qui sort son relief du noir.
  glow += ember * (0.52 + 0.48 * max(0.0, dot(n, low)));
  dusk = dusk * hushTint(lum) * hushShape(p, foot, 1.0 - abs(flatN.z)) * dim + glow * uGains.y;
  shine += (silver * glint(n, v, uSilverFrom, min(1.0, m.a2 + 0.01), m.f0) + ember * glint(n, v, low, min(1.0, m.a2 + 0.05), m.f0)) * uGains.y * sheen;
  float grey = dot(m.color, LUMA);
  // Une matière noire garde un corps, et son motif avec : sans cela, un tapis sombre avale la pénombre.
  float was = max(0.02, dot(base, LUMA));
  vec3 faint = mix(vec3(grey), m.color, 0.95) * 0.66 + 0.062 * clamp(grey / was, 0.4, 1.8);
  #ifdef SALLE
  // Dans le noir, toutes les matières se valent presque : du marbre clair ne doit pas y passer pour un endroit éclairé, ni du velours y disparaître.
  // Sous la mezzanine, il fait plus noir que dans la salle, et le bois s'y distingue de la soie.
  float hall = hallAt(q.a);
  // Dehors, la nuit est bleue : les matières y gardent leur relief et leurs écarts, presque plus leur couleur.
  float outside = outAt(q.a);
  vec3 seen = tameAt(mix(m.color, vec3(grey), uSalleAir.z * outside), 1.4);
  faint = seen * (mix(0.048, 0.078, hall) * pow(was / 0.05, mix(0.62, 0.35, hall)) / was) + mix(0.0015, 0.004, hall);
  faint *= gainAt(outside, flatN.z);
  #endif
  #ifdef PERSO
  faint = persoFaint(m.color, grey);
  // La pénombre et l'étalonnage final sont bleus, ce qui va à un mur ; sur un corps, ce bleu mangerait sa couleur.
  dusk = mix(dusk, vec3(dot(dusk, PALE)) * vec3(1.08, 1.0, 0.80), 0.9) * (1.0 + SELF * 0.4);
  // Ma vue dans le noir éclaire le lieu, pas moi : caché, mon corps reste sombre, et le dit.
  if (SHOWN >= 0.0) dusk *= mix(1.0, 0.32, SELF);
  #endif
  vec3 dim3 = faint * dusk;
  #ifdef SALLE
  dim3 = tameAt(dim3, 1.45);
  #endif
  float wake = smoothstep(${(LIT * 0.4).toFixed(3)}, ${(LIT * 1.3).toFixed(3)}, felt);
  // Dans l'ombre des règles, une flaque ne renvoie presque plus les lampes : son reflet prolongerait la lumière.
  shine *= 1.0 - wet * mix(0.94, 0.55, wake);
  vec3 o = (mix(mix(vec3(grey), m.color, 0.8), m.color, wake) * light * 0.94 + light * 0.012 + dim3) * (1.0 - 0.65 * m.metal * uProbeK.y);
  vec3 here = light + dusk;
  o += shine;
  // Dans le noir, un reflet ne montrerait rien : on ne le cherche pas.
  float all = dot(here, LUMA);
  if (all > 0.012) o += sheen * mirror(m, vPlace, eye, all);
  #ifdef SALLE
  o += glowAt(m.color);
  #endif
  #ifdef PERSO
  o += persoSelf(m, n, v);
  #endif
  o += m.color * here * m.fuzz * pow(max(0.0, 1.0 - max(0.0, dot(n, v))), 3.0);
  return o;
}`;
