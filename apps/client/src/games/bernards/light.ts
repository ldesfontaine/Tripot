import * as THREE from "three";
import { HALF_W, NORTH, type City } from "@tripot/shared/bernards";

/*
 * La lumière de la ville. Des dizaines d'enseignes et de lampadaires éclairent la rue sans une seule
 * vraie lampe : leurs halos sont peints une fois dans une carte vue du dessus, que tous les matériaux
 * lisent à leur position. Coût par image : une lecture de texture.
 */

/** Étendue de la carte (m) : la ville, le quai, un peu de marge. */
export const MAP = { x: -HALF_W - 9, z: -NORTH - 8, w: (HALF_W + 9) * 2, h: NORTH + 24 } as const;
const PX = 8;
export const TORCHES = 4;

export interface CityLight {
  pools: { value: THREE.Texture };
  /** Puissance des halos : baisse pendant une panne. */
  power: { value: number };
  box: { value: THREE.Vector4 };
  time: { value: number };
  /** Lampes torches : position au sol, direction, portée (0 : éteinte). */
  torches: { value: THREE.Vector4[] };
  /** 1 : reflets mouillés et liserés ; 0 : cran bas, le sol se calcule bien plus vite. */
  rich: { value: number };
}

const hexOf = (c: number): string => `#${c.toString(16).padStart(6, "0")}`;

/** Peint les halos encore allumés. Refait seulement quand un réverbère tombe. */
export function paintPools(c: HTMLCanvasElement, city: City, broken?: Uint8Array): void {
  const g = c.getContext("2d")!;
  g.globalCompositeOperation = "source-over";
  g.globalAlpha = 1;
  g.fillStyle = "#000";
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = "lighter";
  for (const l of city.lamps) {
    if (l.post !== undefined && broken?.[l.post]) continue;
    const px = (l.x - MAP.x) * PX;
    const py = (-l.y - MAP.z) * PX;
    const r = l.r * PX;
    const grad = g.createRadialGradient(px, py, 0, px, py, r);
    grad.addColorStop(0, hexOf(l.color));
    grad.addColorStop(0.45, `${hexOf(l.color)}9a`);
    grad.addColorStop(0.85, `${hexOf(l.color)}2e`);
    grad.addColorStop(1, `${hexOf(l.color)}00`);
    g.globalAlpha = 0.66;
    g.fillStyle = grad;
    g.fillRect(px - r, py - r, r * 2, r * 2);
  }
}

export function cityLight(city: City): CityLight {
  const c = document.createElement("canvas");
  c.width = MAP.w * PX;
  c.height = MAP.h * PX;
  paintPools(c, city);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  return { pools: { value: t }, power: { value: 1 }, box: { value: new THREE.Vector4(MAP.x, MAP.z, MAP.w, MAP.h) }, time: { value: 0 }, torches: { value: Array.from({ length: TORCHES }, () => new THREE.Vector4()) }, rich: { value: 1 } };
}

export interface MaterialOptions {
  /** Reflets mouillés (sol). */
  wet?: boolean;
  /** Géométrie portant l'attribut `glow`. */
  glow?: boolean;
  map?: THREE.Texture;
  color?: number;
  side?: THREE.Side;
}

/** Matériau commun : mat, coloré par sommet, éclairé par la carte des halos, liseré à contre-jour. */
export function cityMaterial(light: CityLight, o: MaterialOptions = {}): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: o.glow !== false, color: o.color ?? 0xffffff, map: o.map ?? null, side: o.side ?? THREE.FrontSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uPools: light.pools, uPower: light.power, uBox: light.box, uTime: light.time, uTorch: light.torches, uRich: light.rich });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${o.glow === false ? "" : "attribute float glow;"}\nvarying float vGlow;\nvarying vec3 vCity;`)
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 cityPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          cityPos = instanceMatrix * cityPos;
        #endif
        vCity = (modelMatrix * cityPos).xyz;
        vGlow = ${o.glow === false ? "0.0" : "glow"};`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D uPools; uniform float uPower; uniform vec4 uBox; uniform float uTime; uniform float uRich; uniform vec4 uTorch[${TORCHES}];
        varying float vGlow; varying vec3 vCity;
        vec3 poolAt(vec2 p) { vec3 c = texture2D(uPools, (p - uBox.xy) / uBox.zw).rgb; return c * uPower; }
        // Faisceaux des vigiles : bord net, ils éclairent vraiment ce qu'ils touchent.
        vec3 torchAt(vec2 p) {
          float sum = 0.0;
          for (int i = 0; i < ${TORCHES}; i++) {
            vec4 t = uTorch[i];
            if (t.w <= 0.0) continue;
            vec2 d = p - t.xy; float l = length(d);
            float a = dot(d / max(l, 0.001), vec2(cos(t.z), -sin(t.z)));
            sum += smoothstep(0.865, 0.885, a) * (1.0 - smoothstep(t.w * 0.55, t.w, l)) * smoothstep(0.2, 1.2, l);
          }
          return vec3(1.0, 0.9, 0.66) * min(sum, 1.2) * 0.55;
        }
        float cHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float cNoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(cHash(i), cHash(i + vec2(1.0, 0.0)), f.x), mix(cHash(i + vec2(0.0, 1.0)), cHash(i + vec2(1.0, 1.0)), f.x), f.y); }`,
      )
      .replace(
        "#include <opaque_fragment>",
        `vec3 cityN = normalize(vNormal);
        float up = 0.5 + 0.5 * inverseTransformDirection(cityN, viewMatrix).y;
        vec3 pool = poolAt(vCity.xz) + torchAt(vCity.xz);
        float falloff = exp(-max(vCity.y, 0.0) * 0.28);
        vec3 view = normalize(vViewPosition);
        float rim = pow(1.0 - saturate(dot(cityN, view)), 3.0);
        outgoingLight += diffuseColor.rgb * pool * falloff * (0.75 + 0.9 * up) * 1.9;
        ${
          o.wet
            ? `if (uRich > 0.5) {
        float damp = cNoise(vCity.xz * vec2(0.55, 0.8)) * 0.62 + cNoise(vCity.xz * vec2(1.0, 1.5) + 7.3) * 0.38;
        float wetness = 0.12 + 0.88 * smoothstep(0.69, 0.71, damp);
        vec2 wob = vec2(cNoise(vCity.xz * 3.1 + uTime * 0.12), cNoise(vCity.xz * 2.7 - uTime * 0.1)) - 0.5;
        vec3 mirror = poolAt(vCity.xz + vec2(wob.x * 0.25, -1.2 + wob.y * 0.5)) + poolAt(vCity.xz + vec2(wob.x * 0.4, -2.8 + wob.y * 0.9)) * 0.8;
        outgoingLight = outgoingLight * (1.0 - wetness * 0.38) + mirror * wetness * 0.42 + outgoingLight * vec3(0.1, 0.12, 0.3) * wetness;
        }`
            : `outgoingLight += (pool * falloff + vec3(0.10, 0.09, 0.2)) * rim * 0.75;`
        }
        outgoingLight += diffuseColor.rgb * vGlow * (0.35 + 0.65 * uPower);
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => `city:${!!o.wet}:${o.glow !== false}`;
  return m;
}
