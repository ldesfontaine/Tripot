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

export interface CityLight {
  pools: { value: THREE.Texture };
  /** Puissance des halos : baisse pendant une panne. */
  power: { value: number };
  box: { value: THREE.Vector4 };
  time: { value: number };
  /** Découpe : position du crabe à l'écran (NDC), profondeur, rayon. */
  cut: { value: THREE.Vector4 };
  aspect: { value: number };
}

const hexOf = (c: number): string => `#${c.toString(16).padStart(6, "0")}`;

export function cityLight(city: City): CityLight {
  const c = document.createElement("canvas");
  c.width = MAP.w * PX;
  c.height = MAP.h * PX;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = "lighter";
  const pool = (x: number, y: number, r: number, color: number, k = 1): void => {
    const px = (x - MAP.x) * PX;
    const py = (-y - MAP.z) * PX;
    const grad = g.createRadialGradient(px, py, 0, px, py, r * PX);
    grad.addColorStop(0, hexOf(color));
    grad.addColorStop(0.35, `${hexOf(color)}88`);
    grad.addColorStop(1, `${hexOf(color)}00`);
    g.globalAlpha = 0.62 * k;
    g.fillStyle = grad;
    g.fillRect(px - r * PX, py - r * PX, r * 2 * PX, r * 2 * PX);
  };
  for (const l of city.lamps) pool(l.x, l.y, l.r, l.color);
  // Le quai : la bouche d'égout luit, les façades des côtés débordent sur la rue.
  pool(0, 1.5, 7, 0xff8a4a, 0.9);
  for (let y = 4; y < NORTH; y += 9) {
    pool(-HALF_W - 1, y + ((y * 7) % 5), 6, [0xff4f7b, 0x36c8ff, 0xffb23e][(y * 3) % 3]!, 0.55);
    pool(HALF_W + 1, y + ((y * 11) % 5), 6, [0x5b8cff, 0xffb23e, 0xa46bff][(y * 5) % 3]!, 0.55);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  return { pools: { value: t }, power: { value: 1 }, box: { value: new THREE.Vector4(MAP.x, MAP.z, MAP.w, MAP.h) }, time: { value: 0 }, cut: { value: new THREE.Vector4(0, 0, 0, 0) }, aspect: { value: 1 } };
}

export interface MaterialOptions {
  /** S'efface en tramé quand il cache mon crabe. */
  cut?: boolean;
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
    Object.assign(s.uniforms, { uPools: light.pools, uPower: light.power, uBox: light.box, uTime: light.time, uCut: light.cut, uAspect: light.aspect });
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
        uniform sampler2D uPools; uniform float uPower; uniform vec4 uBox; uniform float uTime; uniform vec4 uCut; uniform float uAspect;
        varying float vGlow; varying vec3 vCity;
        vec3 poolAt(vec2 p) { vec3 c = texture2D(uPools, (p - uBox.xy) / uBox.zw).rgb; return c * uPower; }
        float cHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float cNoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(cHash(i), cHash(i + vec2(1.0, 0.0)), f.x), mix(cHash(i + vec2(0.0, 1.0)), cHash(i + vec2(1.0, 1.0)), f.x), f.y); }`,
      )
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
        ${
          o.cut
            ? `if (uCut.w > 0.0 && gl_FragCoord.z < uCut.z) {
          vec2 dc = (gl_FragCoord.xy / vec2(textureScreen) * 2.0 - 1.0 - uCut.xy) * vec2(uAspect, 1.0);
          float keep = smoothstep(uCut.w * 0.62, uCut.w, length(dc));
          if (keep < 0.99 * fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))))) discard;
        }`
            : ""
        }`,
      )
      .replace(
        "#include <opaque_fragment>",
        `vec3 cityN = normalize(vNormal);
        float up = 0.5 + 0.5 * inverseTransformDirection(cityN, viewMatrix).y;
        vec3 pool = poolAt(vCity.xz);
        float falloff = exp(-max(vCity.y, 0.0) * 0.28);
        vec3 view = normalize(vViewPosition);
        float rim = pow(1.0 - saturate(dot(cityN, view)), 3.0);
        outgoingLight += diffuseColor.rgb * pool * falloff * (0.75 + 0.9 * up) * 1.9;
        ${
          o.wet
            ? `float damp = cNoise(vCity.xz * vec2(0.55, 0.8)) * 0.62 + cNoise(vCity.xz * vec2(1.0, 1.5) + 7.3) * 0.38;
        float wetness = 0.12 + 0.88 * smoothstep(0.69, 0.71, damp);
        vec2 wob = vec2(cNoise(vCity.xz * 3.1 + uTime * 0.12), cNoise(vCity.xz * 2.7 - uTime * 0.1)) - 0.5;
        vec3 mirror = poolAt(vCity.xz + vec2(wob.x * 0.25, -1.2 + wob.y * 0.5)) + poolAt(vCity.xz + vec2(wob.x * 0.4, -2.8 + wob.y * 0.9)) * 0.8;
        outgoingLight = outgoingLight * (1.0 - wetness * 0.38) + mirror * wetness * 0.42 + outgoingLight * vec3(0.1, 0.12, 0.3) * wetness;`
            : `outgoingLight += (pool * falloff + vec3(0.10, 0.09, 0.2)) * rim * 0.75;`
        }
        outgoingLight += diffuseColor.rgb * vGlow * (0.35 + 0.65 * uPower);
        #include <opaque_fragment>`,
      );
    if (o.cut) {
      s.uniforms.textureScreen = screen;
      s.fragmentShader = `uniform vec2 textureScreen;\n${s.fragmentShader}`;
    }
  };
  m.customProgramCacheKey = () => `city:${!!o.cut}:${!!o.wet}:${o.glow !== false}`;
  return m;
}

/** Taille du tampon de rendu (px), pour situer un fragment à l'écran. */
export const screen = { value: new THREE.Vector2(1, 1) };
