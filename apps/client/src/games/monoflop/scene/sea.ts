import * as THREE from "three";
import { smoothstep } from "../../common/three/ease.js";
import { assemble, ball, paint, tube } from "../../common/three/shapes.js";
import { canvasTexture, makeCanvas, rippleNormal } from "../../common/three/textures.js";
import { BARRIER } from "./caledonie.js";
import { WATER } from "./layout.js";
import { heightAt, shallowAt } from "./relief.js";

/*
 * La mer qui vit : houle, reflets, vaguelettes sur les plages, écume du récif, ombre des nuages. Tout se passe
 * dans le programme de la surface d'eau, déjà dessinée : pas un appel de dessin de plus. Lent et discret, l'œil
 * reste aux cases. Seuls le sillage et les passages sous l'eau sont des objets.
 */

/** Ce que le programme lit : temps, dérive des rides, demi-taille du bassin, carte des rives. */
interface SeaUniforms {
  uSea: { value: number };
  uHalf: { value: THREE.Vector2 };
  uShore: { value: THREE.Texture };
}

/** Rouge : proximité du rivage (1 au bord) ; vert : la barrière de corail. */
function shoreMap(): THREE.CanvasTexture {
  const W = 384;
  const H = Math.round((W * WATER.b) / WATER.a);
  const px = (x: number) => (x / WATER.a / 2 + 0.5) * W;
  const pz = (z: number) => (z / WATER.b / 2 + 0.5) * H;
  const [, r] = makeCanvas(W, H);
  r.fillStyle = "#000";
  r.fillRect(0, 0, W, H);
  r.filter = "blur(1.6px)";
  r.strokeStyle = "#fff";
  r.lineWidth = 3.4;
  r.lineCap = r.lineJoin = "round";
  for (const line of BARRIER) {
    r.beginPath();
    // Sous le pays du chemin, pas de récif.
    for (const p of line) if (heightAt(p.x, p.z) < -0.14) r.lineTo(px(p.x), pz(p.z));
    r.stroke();
  }
  const reef = r.getImageData(0, 0, W, H).data;
  const [c, g] = makeCanvas(W, H);
  const img = g.createImageData(W, H);
  for (let j = 0, i = 0; j < H; j++)
    for (let k = 0; k < W; k++, i += 4) {
      img.data[i] = shallowAt(((k + 0.5) / W - 0.5) * 2 * WATER.a, ((j + 0.5) / H - 0.5) * 2 * WATER.b) * 255;
      img.data[i + 1] = reef[i]!;
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  return canvasTexture(c, false);
}

const HEAD = /* glsl */ `
uniform float uSea;
uniform vec2 uHalf;
uniform sampler2D uShore;
vec2 ripple(vec2 p) { return texture2D(normalMap, p).xy * 2.0 - 1.0; }`;

const SURFACE = /* glsl */ `
#include <map_fragment>
vec2 seaAt = (vMapUv * 2.0 - 1.0) * uHalf;
vec2 seaBed = texture2D(uShore, vMapUv).rg;
vec2 seaA = ripple(seaAt * 0.13 + vec2(uSea * 0.0045, uSea * 0.003));
vec2 seaB = ripple(seaAt * 0.21 - vec2(uSea * 0.004, uSea * 0.0052));
float seaRough = seaA.x + seaB.y;
{
  // Vaguelettes : deux lignes d'écume qui montent vers la plage, l'une derrière l'autre, et s'y éteignent.
  float foam = 0.0;
  for (int k = 0; k < 2; k++) {
    float w = fract(uSea * 0.055 + float(k) * 0.5 + seaRough * 0.16);
    float at = mix(0.70, 0.99, w);
    foam += (1.0 - smoothstep(0.0, 0.035, abs(seaBed.r - at))) * sin(w * 3.14159) * 0.55;
  }
  // Le bord mouillé avance et recule.
  foam += smoothstep(0.0, 0.03, seaBed.r - 0.965 - 0.016 * sin(uSea * 0.6 + seaRough * 6.0)) * 0.75;
  // Sur le récif, la houle casse par paquets.
  foam += seaBed.g * smoothstep(-0.1, 0.9, sin(uSea * 0.75 + seaRough * 9.0 + seaAt.x * 0.9)) * 0.6;
  // Éclats du soleil, là où deux trains de rides se croisent.
  float glint = smoothstep(0.30, 0.62, seaA.y - seaB.x) * (0.05 + 0.10 * seaBed.r);
  // Ombre d'un nuage, large et lente.
  float cloud = smoothstep(0.02, 0.34, ripple(seaAt * 0.022 + vec2(uSea * 0.0012, uSea * 0.0005)).x);
  diffuseColor.rgb *= 1.0 - 0.17 * cloud;
  diffuseColor.rgb += vec3(0.62, 0.80, 0.95) * glint * (1.0 - cloud * 0.7);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.985, 0.94), clamp(foam, 0.0, 0.85));
}`;

const NORMAL = /* glsl */ `
#include <normal_fragment_maps>
// Longue houle : elle incline à peine la surface, et ce sont les reflets qui glissent.
normal = normalize(normal + (viewMatrix * vec4(
  0.045 * cos(seaAt.x * 1.15 + seaAt.y * 0.5 - uSea * 0.55) + 0.02 * cos(seaAt.y * 2.1 + uSea * 0.4), 0.0,
  0.04 * cos(seaAt.y * 1.3 - seaAt.x * 0.35 + uSea * 0.45), 0.0)).xyz);`;

export interface Sea {
  mesh: THREE.Mesh;
  /** `t` en secondes, à l'horloge du décor : quand elle s'arrête, tout se fige sans saut. */
  live(t: number): void;
}

export function makeSea(bed: THREE.Texture): Sea {
  const g = new THREE.ShapeGeometry(new THREE.Shape(WATER_EDGE()));
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / WATER.a / 2 + 0.5, pos.getY(i) / WATER.b / 2 + 0.5);
  g.rotateX(-Math.PI / 2);
  const ripples = rippleNormal();
  ripples.repeat.set(7, 4.2);
  const uniforms: SeaUniforms = { uSea: { value: 0 }, uHalf: { value: new THREE.Vector2(WATER.a, WATER.b) }, uShore: { value: shoreMap() } };
  const material = new THREE.MeshPhysicalMaterial({ map: bed, normalMap: ripples, normalScale: new THREE.Vector2(0.42, 0.42), roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.08, clearcoatNormalMap: ripples, clearcoatNormalScale: new THREE.Vector2(0.3, 0.3) });
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.fragmentShader = s.fragmentShader
      .replace("#include <normalmap_pars_fragment>", `#include <normalmap_pars_fragment>\n${HEAD}`)
      .replace("#include <map_fragment>", SURFACE)
      .replace("#include <normal_fragment_maps>", NORMAL);
  };
  // Rendue avec le reste du plateau, à la fermeture.
  material.addEventListener("dispose", () => uniforms.uShore.value.dispose());
  const mesh = new THREE.Mesh(g, material);
  mesh.receiveShadow = true;
  return {
    mesh,
    live(t) {
      uniforms.uSea.value = t;
      ripples.offset.set((t * 0.006) % 1, (t * 0.0045) % 1);
    },
  };
}

const WATER_EDGE = (): THREE.Vector2[] =>
  Array.from({ length: 96 }, (_, i) => {
    const a = (i / 96) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return new THREE.Vector2(Math.sign(c) * Math.abs(c) ** (2 / WATER.n) * WATER.a, Math.sign(s) * Math.abs(s) ** (2 / WATER.n) * WATER.b);
  });

/** Bateaux et bouées au mouillage : ils montent, descendent et roulent, chacun à son rythme. */
export function afloat(material: THREE.MeshStandardMaterial): { material: THREE.MeshStandardMaterial; live(t: number): void } {
  const m = material.clone();
  const time = { value: 0 };
  m.onBeforeCompile = (s) => {
    s.uniforms.uSea = time;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform float uSea;").replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float own = instanceMatrix[3].x * 2.3 + instanceMatrix[3].z * 1.7;
        float roll = 0.09 * sin(uSea * 0.9 + own);
        transformed.x -= transformed.y * roll;
        transformed.y += transformed.x * roll + 0.012 * sin(uSea * 0.7 + own * 1.3);
      #endif`,
    );
  };
  return { material: m, live: (t) => void (time.value = t) };
}

/** Sillage en V, derrière un bateau qui avance vers +z. */
export function wake(): THREE.Mesh {
  const [c, g] = makeCanvas(64, 128);
  const img = g.createImageData(64, 128);
  for (let y = 0, i = 0; y < 128; y++)
    for (let x = 0; x < 64; x++, i += 4) {
      // Le bateau est en haut du dessin ; les deux bras s'écartent et s'effacent.
      const d = y / 127;
      const off = Math.abs(x - 31.5) / 31.5;
      const arm = Math.exp(-(((off - 0.12 - d * 0.72) / 0.09) ** 2)) * (1 - d) ** 1.4;
      const trail = Math.exp(-((off / 0.16) ** 2)) * (1 - d) ** 2 * 0.7;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.min(255, (arm + trail) * 255 * smoothstep(0, 0.05, d));
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.8).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0, -0.42), new THREE.MeshBasicMaterial({ color: 0xfffaf0, alphaMap: canvasTexture(c, false), transparent: true, opacity: 0.6, depthWrite: false }));
  m.renderOrder = 1;
  return m;
}

/** Une ligne de nage, loin des dés et des cartes : départ, arrivée, écart au milieu. */
const LANES: [number, number, number, number, number][] = [
  [-4.6, 1.0, 1.2, 2.35, 0.3],
  [4.9, 1.1, 2.9, -2.2, 0.5],
  [-3.4, 3.3, -1.0, 1.4, -0.3],
  [0.6, -2.6, 4.6, -0.9, -0.4],
];
/** Un passage toutes les EVERY secondes, long de PASS. */
const EVERY = 26;
const PASS = 13;

/** Passages sous la surface : un petit banc de poissons, puis une tortue. Des ombres, rien de plus. */
export function swimmers(): { group: THREE.Group; live(t: number): void } {
  const fish = (x: number, z: number, s: number) => [
    paint(ball(0.05, 8), 0xffffff, [x, 0, z], undefined, [0.42 * s, 0.05, 1.25 * s]),
    paint(new THREE.CircleGeometry(0.036 * s, 3).rotateX(-Math.PI / 2).rotateY(Math.PI / 2), 0xffffff, [x, 0, z - 0.075 * s]),
  ];
  const shoal = assemble([...fish(0, 0.1, 1), ...fish(-0.13, 0, 0.85), ...fish(0.12, -0.05, 0.9), ...fish(-0.03, -0.17, 0.75), ...fish(0.2, -0.2, 0.7)]);
  const turtle = assemble([
    paint(ball(0.11, 14), 0xffffff, [0, 0, 0], undefined, [0.85, 0.05, 1.05]),
    paint(ball(0.04, 8), 0xffffff, [0, 0, 0.14], undefined, [0.8, 0.05, 1.1]),
    ...[-1, 1].flatMap((s) => [
      paint(tube([[s * 0.06, 0, 0.06], [s * 0.16, 0, 0.06], [s * 0.21, 0, -0.03]], (k) => 0.03 * (1 - k * 0.6), 8, 5), 0xffffff, undefined, undefined, [1, 0.1, 1]),
      paint(ball(0.03, 6), 0xffffff, [s * 0.075, 0, -0.11], undefined, [0.7, 0.05, 1.2]),
    ]),
  ]);
  const material = new THREE.MeshBasicMaterial({ color: 0x0b2347, transparent: true, opacity: 0, depthWrite: false });
  const group = new THREE.Group();
  const bodies = [shoal, turtle].map((g) => {
    const m = new THREE.Mesh(g, material);
    m.position.y = 0.006;
    m.visible = false;
    group.add(m);
    return m;
  });
  const at = (lane: (typeof LANES)[number], k: number, axis: 0 | 1) => {
    const from = lane[axis]!;
    const to = lane[axis + 2]!;
    // L'écart se prend en travers du trajet : une courbe, pas une règle.
    return from + (to - from) * k + Math.sin(k * Math.PI) * lane[4] * (axis ? 1 : -1);
  };
  return {
    group,
    live(t) {
      const turn = Math.floor(t / EVERY);
      const k = (t - turn * EVERY) / PASS;
      const lane = LANES[turn % LANES.length]!;
      const body = bodies[turn % bodies.length]!;
      for (const m of bodies) m.visible = m === body && k < 1;
      if (k >= 1) return;
      const x = at(lane, k, 0);
      const z = at(lane, k, 1);
      body.position.x = x;
      body.position.z = z;
      body.rotation.y = Math.atan2(at(lane, k + 0.02, 0) - x, at(lane, k + 0.02, 1) - z) + Math.sin(t * 2.6) * 0.09;
      material.opacity = 0.34 * smoothstep(0, 0.16, k) * smoothstep(1, 0.84, k);
    },
  };
}
