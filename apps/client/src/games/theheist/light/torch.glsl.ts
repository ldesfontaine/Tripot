import { TORCHES } from "./shader.js";

/*
 * Ce que les torches donnent à une surface : la seule source, pour toutes les matières. À placer après LIGHT_PARS (shader.ts) et MATTER_PARS (matter.glsl.ts,
 * pour `glint`). La lumière est en valeurs linéaires, avant l'exposition et la courbe de tons.
 */
export const TORCH_LIGHT = /* glsl */ `
struct Beam {
  /** Lumière reçue, à multiplier par la teinte ; shine : éclat, à ajouter tel quel. */
  vec3 light; vec3 shine;
  /** Ce que les règles en retiennent : la part qui fait voir un corps. */
  float felt;
};
/**
 * p : la place, repère des règles (z en haut) ; place : la même, repère de l'image. flatN et n : normale de la face et normale travaillée, repère des règles ;
 * ng : celle de la face, repère de l'image. v : vers l'œil, repère des règles. a2, f0 : ceux de Matter.
 */
Beam torchesOn(vec3 p, vec3 place, vec3 flatN, vec3 ng, vec3 n, vec3 v, float a2, vec3 f0) {
  vec3 shine = vec3(0.0); float felt = 0.0;
  vec3 beams = vec3(0.0);
  #if TORCHE > 0
  vec3 hush = vec3(0.0);
  #endif
  for (int i = 0; i < ${TORCHES}; i++) {
    if (uTorchAt[i].w <= 0.0) continue;
    vec3 l = uTorchAt[i].xyz - p;
    float far = length(l);
    l /= max(far, 1e-3);
    float r = far / uTorchAt[i].w;
    float reach = max(0.0, 1.0 - r * r * r * r);
    float lim = uTorchTo[i].w;
    float in1 = (dot(-l, uTorchTo[i].xyz) - lim) / (1.0 - lim);
    #if TORCHE == 0
    // Un léger rebond : le mur frappé éclaire ce qui l'entoure, très loin sous le seuil où l'on se fait voir.
    vec3 b = uTorchHit[i].xyz - p;
    float bd = dot(b, b);
    if (bd < 7.0) beams += uTorchGlow[i].rgb * vec3(1.0, 0.80, 0.60) * uTorchHit[i].w * (0.25 + 0.75 * max(0.0, dot(n, b) / sqrt(max(bd, 1e-3)))) * (1.0 - bd / 7.0) * (1.0 - bd / 7.0) / (0.5 + bd);
    #else
    // Le mur frappé éclaire la pièce, de son côté seulement : sa lumière ne passe pas à travers lui.
    vec3 b = uTorchHit[i].xyz - p;
    float bd = dot(b, b);
    float from = dot(-b, uTorchFace[i].xyz);
    if (bd < 36.0 && from > -0.45) {
      float win = 1.0 - bd / 36.0;
      hush += uTorchGlow[i].rgb * vec3(1.0, 0.88, 0.74) * uTorchHit[i].w * (0.30 + 0.70 * max(0.0, dot(n, b) / sqrt(max(bd, 1e-3)))) * smoothstep(-0.45, 0.25, from) * win * win / (1.1 + bd);
    }
    #endif
    #if TORCHE == 0
    if (reach <= 0.0 || in1 < -1.1) continue;
    #else
    float away = sqrt(max(0.0, 1.0 - in1));
    float wide = uTorchFace[i].w;
    if (reach <= 0.0 || away > wide || dot(-l, uTorchTo[i].xyz) < 0.05) continue;
    #endif
    float face = max(0.0, dot(flatN, l));
    float shade = face > 0.0 ? torchShade(i, place, ng, far) : 1.0;
    // Pour les règles : le même cône, au même endroit.
    float c = in1 > 0.0 ? smoothstep(0.0, 0.35, in1) * (0.75 + 0.25 * in1 * in1) * reach * reach * shade : 0.0;
    // Tenue près de l'œil, une torche efface les creux : on force la pente du relief par rapport à la face, autour de 1 :
    // un creux perd ce que gagne une bosse.
    float slope = clamp(1.0 + 1.9 * ((0.10 + 0.90 * max(0.0, dot(n, l))) / (0.10 + 0.90 * face) - 1.0), 0.15, 2.6);
    // À l'image : un cœur chaud qui laisse voir la matière, un bord plus roux, puis une couronne qui se perd.
    #if TORCHE == 0
    float ring = smoothstep(-1.1, 0.05, in1);
    float body = c * (0.23 + 0.46 * max(0.0, in1)) + 0.03 * ring * ring * reach * reach * shade;
    vec3 tint = mix(vec3(1.12, 0.84, 0.58), vec3(1.04, 0.97, 0.88), smoothstep(-0.1, 0.65, in1));
    #else
    // Une vraie lampe faiblit avec la distance ; l'œil rattrape une partie du chemin.
    float body = lensOf(away) * glassOf(torchLens(i, place)) * reach * (1.35 / (1.0 + 0.012 * far * far)) * shade;
    vec3 tint = mix(vec3(1.05, 0.90, 0.72), vec3(1.0, 0.965, 0.90), smoothstep(1.05, 0.45, away));
    #endif
    #if TORCHE > 0
    hush += uTorchGlow[i].rgb * tint * spillOf(away, wide) * reach * shade * smoothstep(0.0, 0.1, face) * (0.42 + 0.58 * face) * slope;
    #endif
    beams += uTorchGlow[i].rgb * tint * body * smoothstep(0.0, 0.1, face) * (0.42 + 0.58 * face) * slope;
    shine += min(uTorchGlow[i].rgb, vec3(3.0)) * tint * c * 0.4 * glint(n, v, l, min(1.0, a2 + 0.0015), f0);
    felt += c;
  }
  #if TORCHE > 0
  beams += quiet(hush);
  #endif
  return Beam(beams, shine, felt);
}`;
