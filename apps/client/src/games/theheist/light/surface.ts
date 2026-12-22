import { LIT } from "@tripot/shared/theheist";
import { MATTER_PARS } from "../../common/matter/matter.glsl.js";
import { TORCHES } from "./shader.js";

/*
 * Une matière sous la lumière du jeu. La part diffuse suit `shadeHere` (shader.ts) : mêmes grilles, même cône, mêmes seuils.
 * S'y ajoutent le relief, l'éclat des lampes et des torches, et le reflet du lieu. Rien ne brille là où la lumière ne va pas.
 */
export const surfaceOf = (reach: string): string => /* glsl */ `
${MATTER_PARS}
varying vec3 vLocal; varying vec3 vBare; flat varying float vKind;
float lampNear = 1.0;
vec3 surfaceHere(vec3 base) {
  const vec3 LUMA = vec3(0.3, 0.55, 0.15);
  vec3 ng = normalize(vFacing);
  Matter m = matterAt(base, vKind, vPlace, ng, vLocal, vBare);
  vec3 eye = normalize(cameraPosition - vPlace);
  vec3 v = vec3(eye.x, -eye.z, eye.y);
  vec3 n = vec3(m.n.x, -m.n.z, m.n.y);
  vec3 flatN = vec3(ng.x, -ng.z, ng.y);
  vec3 p = vec3(vPlace.x, -vPlace.z, vPlace.y);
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
  vec3 lamps = e.rgb * uGains.x;
  vec3 light = lamps * (0.34 + 0.86 * face3 + 0.3 * (1.0 - straight));
  lampNear = clamp(lum * 2.5, 0.04, 1.0);
  float felt = lum;
  vec3 shine = vec3(0.0);
  // La grille sait d'où vient l'essentiel de la lumière : assez pour un éclat, plus large quand elle vient de partout.
  if (straight > 0.05) shine += min(lamps, vec3(1.6)) * straight * glint(n, v, to / max(length(to), 1e-4), min(1.0, m.a2 + 0.004 + 0.25 * (1.0 - straight)), m.f0);
  vec3 beams = vec3(0.0);
  for (int i = 0; i < ${TORCHES}; i++) {
    if (uTorchAt[i].w <= 0.0) continue;
    vec3 l = uTorchAt[i].xyz - p;
    float far = length(l);
    l /= max(far, 1e-3);
    float c = coneOf(dot(-l, uTorchTo[i].xyz), uTorchTo[i].w, far, uTorchAt[i].w);
    if (c <= 0.0) continue;
    float face = max(0.0, dot(flatN, l));
    if (face > 0.0) c *= torchShade(i, vPlace, ng, far);
    // Tenue près de l'œil, une torche efface les creux : on force la pente du relief par rapport à la face, autour de 1 :
    // un creux perd ce que gagne une bosse.
    float slope = clamp(1.0 + 1.9 * ((0.10 + 0.90 * max(0.0, dot(n, l))) / (0.10 + 0.90 * face) - 1.0), 0.15, 2.6);
    beams += uTorchGlow[i].rgb * c * smoothstep(0.0, 0.1, face) * (0.42 + 0.58 * face) * (0.75 + 0.5 * c) * slope;
    shine += min(uTorchGlow[i].rgb, vec3(3.0)) * c * glint(n, v, l, min(1.0, m.a2 + 0.0015), m.f0);
    felt += c;
  }
  light = light * mix(0.38, 1.0, smoothstep(${LIT.toFixed(3)} * 0.45, ${LIT.toFixed(3)} * 1.25, felt)) + beams;
  // Plafond un peu plus bas que celui des matières d'avant : au-dessus, la courbe de tons mangerait motif et relief.
  float most = 0.60 / max(0.08, dot(base, LUMA));
  float top = max(light.r, max(light.g, light.b));
  light *= most * (1.0 - exp(-top / most)) / max(top, 1e-4);
  float up = 0.5 + 0.5 * n.z;
  float foot = p.z >= uGains.w ? p.z - uGains.w : p.z;
  float open = mix(0.34, 1.0, e.a) * mix(1.0, mix(0.66, 1.0, smoothstep(0.0, 1.1, foot)), 1.0 - abs(n.z));
  vec3 dusk = (mix(uGround, uSky, up) + uFill * max(0.0, dot(n, uFillFrom))) * open;
  dusk += uMoon * max(0.0, dot(n, uMoonFrom)) * d.a;
  dusk *= uGains.y * (1.0 + uGains.z * (1.0 - smoothstep(uNight.w * 0.35, uNight.w, distance(p, uNight.xyz))));
  float grey = dot(m.color, LUMA);
  vec3 faint = mix(vec3(grey), m.color, 0.5) * 0.6 + 0.09;
  float wake = smoothstep(${(LIT * 0.4).toFixed(3)}, ${(LIT * 1.3).toFixed(3)}, felt);
  vec3 o = (mix(mix(vec3(grey), m.color, 0.55), m.color, wake) * light * 0.94 + light * 0.012 + faint * dusk) * (1.0 - 0.65 * m.metal * uProbeK.y);
  vec3 here = light + dusk * 0.7;
  o += shine + mirror(m, vPlace, eye, dot(here, LUMA));
  o += m.color * here * m.fuzz * pow(1.0 - max(0.0, dot(n, v)), 3.0);
  return o;
}`;
