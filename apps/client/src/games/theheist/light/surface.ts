import { LIT } from "@tripot/shared/theheist";
import { MATTER_PARS } from "../../common/matter/matter.glsl.js";
import { NIGHT_PARS } from "./night.js";
import { TORCHES } from "./shader.js";

/*
 * Une matière sous la lumière du jeu. La part diffuse suit `shadeHere` (shader.ts) : mêmes grilles, même cône, mêmes seuils.
 * S'y ajoutent le relief, l'éclat des lampes et des torches, et le reflet du lieu. Rien ne brille là où la lumière ne va pas.
 */
export const surfaceOf = (reach: string, still: boolean): string => /* glsl */ `
${MATTER_PARS}
${NIGHT_PARS}
varying vec3 vLocal; varying vec3 vBare; flat varying float vKind;
float lampNear = 1.0;
vec3 surfaceHere(vec3 base) {
  const vec3 LUMA = vec3(0.3, 0.55, 0.15);
  vec3 ng = normalize(vFacing);
  Matter m = matterAt(base, vKind, vPlace, ng, vLocal, vBare);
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
  vec3 lamps = e.rgb * uGains.x;
  vec3 light = lamps * (0.34 + 0.86 * face3 + 0.3 * (1.0 - straight));
  lampNear = clamp(lum * 2.5, 0.04, 1.0);
  float felt = lum;
  vec3 shine = vec3(0.0);
  // La grille sait d'où vient l'essentiel de la lumière : assez pour un éclat, plus large quand elle vient de partout.
  if (straight > 0.05) shine += min(lamps, vec3(1.2)) * straight * glint(n, v, to / max(length(to), 1e-4), min(1.0, m.a2 + 0.004 + 0.25 * (1.0 - straight)), m.f0);
  vec3 beams = vec3(0.0);
  for (int i = 0; i < ${TORCHES}; i++) {
    if (uTorchAt[i].w <= 0.0) continue;
    vec3 l = uTorchAt[i].xyz - p;
    float far = length(l);
    l /= max(far, 1e-3);
    float r = far / uTorchAt[i].w;
    float reach = max(0.0, 1.0 - r * r * r * r);
    float lim = uTorchTo[i].w;
    float in1 = (dot(-l, uTorchTo[i].xyz) - lim) / (1.0 - lim);
    // Un léger rebond : le mur frappé éclaire ce qui l'entoure, très loin sous le seuil où l'on se fait voir.
    vec3 b = uTorchHit[i].xyz - p;
    float bd = dot(b, b);
    if (bd < 7.0) beams += uTorchGlow[i].rgb * vec3(1.0, 0.80, 0.60) * uTorchHit[i].w * (0.25 + 0.75 * max(0.0, dot(n, b) / sqrt(max(bd, 1e-3)))) * (1.0 - bd / 7.0) * (1.0 - bd / 7.0) / (0.5 + bd);
    if (reach <= 0.0 || in1 < -1.1) continue;
    float face = max(0.0, dot(flatN, l));
    float shade = face > 0.0 ? torchShade(i, vPlace, ng, far) : 1.0;
    // Pour les règles : le même cône, au même endroit.
    float c = in1 > 0.0 ? smoothstep(0.0, 0.35, in1) * (0.75 + 0.25 * in1 * in1) * reach * reach * shade : 0.0;
    // Tenue près de l'œil, une torche efface les creux : on force la pente du relief par rapport à la face, autour de 1 :
    // un creux perd ce que gagne une bosse.
    float slope = clamp(1.0 + 1.9 * ((0.10 + 0.90 * max(0.0, dot(n, l))) / (0.10 + 0.90 * face) - 1.0), 0.15, 2.6);
    // À l'image : un cœur chaud qui laisse voir la matière, un bord plus roux, puis une couronne qui se perd.
    float ring = smoothstep(-1.1, 0.05, in1);
    float body = c * (0.23 + 0.46 * max(0.0, in1)) + 0.03 * ring * ring * reach * reach * shade;
    vec3 tint = mix(vec3(1.12, 0.84, 0.58), vec3(1.04, 0.97, 0.88), smoothstep(-0.1, 0.65, in1));
    beams += uTorchGlow[i].rgb * tint * body * smoothstep(0.0, 0.1, face) * (0.42 + 0.58 * face) * slope;
    shine += min(uTorchGlow[i].rgb, vec3(3.0)) * tint * c * 0.4 * glint(n, v, l, min(1.0, m.a2 + 0.0015), m.f0);
    felt += c;
  }
  // Le bord d'un îlot est celui des règles : la lumière tombe des deux tiers entre le seuil où l'on se fait voir et un peu en dessous.
  light = light * mix(0.30, 1.0, smoothstep(${(LIT * 0.62).toFixed(3)}, ${(LIT * 1.08).toFixed(3)}, felt)) * mix(1.0, 1.22, smoothstep(${(LIT * 1.08).toFixed(3)}, ${(LIT * 2).toFixed(3)}, felt)) + beams;
  // Plafond un peu plus bas que celui des matières d'avant : au-dessus, la courbe de tons mangerait motif et relief.
  float most = 0.66 / max(0.08, dot(base, LUMA));
  float top = max(light.r, max(light.g, light.b));
  light *= most * (1.0 - exp(-top / most)) / max(top, 1e-4);
  // La pénombre : ciel et tapis, un jour frisant, les alcôves plus profondes ; puis la lune et les veilleuses, chacune d'un côté.
  float up = 0.5 + 0.5 * n.z;
  float foot = p.z >= uGains.w ? p.z - uGains.w : p.z;
  float open = mix(0.34, 1.0, e.a) * mix(0.62, 1.10, q.b) * mix(1.0, mix(0.66, 1.0, smoothstep(0.0, 1.1, foot)), 1.0 - abs(n.z));
  vec3 dusk = (mix(uGround, uSky, up) + uFill * max(0.0, dot(n, uFillFrom))) * open;
  float dim = uGains.y * (1.0 + uGains.z * (1.0 - smoothstep(uNight.w * 0.35, uNight.w, distance(p, uNight.xyz))));
  // Un corps en prend moins que la pièce : au clair de lune, on est caché, et cela doit se lire.
  vec3 silver = uSilver * silverAt(p, q.a) * ${still ? "1.0" : "0.45"};
  vec3 glow = silver * max(0.0, dot(n, uSilverFrom));
  vec2 way = (q.rg * 255.0 - 127.0) / 127.0;
  float near = length(way);
  vec3 low = normalize(vec3(way / max(near, 1e-3), clamp(0.8 * (0.35 - foot), -0.8, 0.35)));
  vec3 ember = uEmber.rgb * near;
  glow += ember * (0.30 + 0.70 * max(0.0, dot(n, low)));
  // La vision de nuit d'un voleur éclaircit la pénombre, pas la lune ni les veilleuses : un sol à l'ombre passerait pour éclairé.
  dusk = dusk * dim + glow * uGains.y;
  shine += (silver * glint(n, v, uSilverFrom, min(1.0, m.a2 + 0.01), m.f0) + ember * glint(n, v, low, min(1.0, m.a2 + 0.05), m.f0)) * uGains.y;
  float grey = dot(m.color, LUMA);
  // Une matière noire garde un corps, et son motif avec : sans cela, un tapis sombre avale la pénombre.
  float was = max(0.02, dot(base, LUMA));
  vec3 faint = mix(vec3(grey), m.color, 0.72) * 0.66 + 0.062 * clamp(grey / was, 0.4, 1.8);
  float wake = smoothstep(${(LIT * 0.4).toFixed(3)}, ${(LIT * 1.3).toFixed(3)}, felt);
  // Dans l'ombre des règles, une flaque ne renvoie presque plus les lampes : son reflet prolongerait la lumière.
  shine *= 1.0 - wet * mix(0.94, 0.55, wake);
  vec3 o = (mix(mix(vec3(grey), m.color, 0.55), m.color, wake) * light * 0.94 + light * 0.012 + faint * dusk) * (1.0 - 0.65 * m.metal * uProbeK.y);
  vec3 here = light + dusk;
  o += shine + mirror(m, vPlace, eye, dot(here, LUMA));
  o += m.color * here * m.fuzz * pow(1.0 - max(0.0, dot(n, v)), 3.0);
  return o;
}`;
