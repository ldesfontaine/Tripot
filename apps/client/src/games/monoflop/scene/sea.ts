import * as THREE from "three";
import { smoothstep } from "../../common/three/ease.js";
import { assemble, ball, paint, rod, slab, tube } from "../../common/three/shapes.js";
import { canvasTexture, makeCanvas, rippleNormal } from "../../common/three/textures.js";
import { BARRIER } from "./caledonie.js";
import { WATER } from "./layout.js";
import { heightAt, shallowAt } from "./relief.js";

/*
 * La mer qui vit : houle, reflets, vaguelettes sur les plages, écume du récif, ombre des nuages. Tout se passe
 * dans le programme de la surface d'eau, déjà dessinée : pas un appel de dessin de plus. Le mouvement se voit de la
 * vue d'ensemble, mais reste dans l'eau, loin des noms et des prix. Les voiliers et les animaux sont des objets.
 */

/** Ce que le programme lit : temps, dérive des rides, demi-taille du bassin, carte des rives. */
interface SeaUniforms {
  uSea: { value: number };
  uHalf: { value: THREE.Vector2 };
  uShore: { value: THREE.Texture };
  /** Éclaboussure d'un dauphin : où, et depuis combien de secondes. */
  uSplash: { value: THREE.Vector3 };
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
uniform vec3 uSplash;
// Relief lu flou : de grandes formes souples, pas du grain.
vec2 ripple(vec2 p) { return (textureLod(normalMap, p, 3.6).xy * 2.0 - 1.0) * 1.7; }`;

const SURFACE = /* glsl */ `
#include <map_fragment>
vec2 seaAt = (vMapUv * 2.0 - 1.0) * uHalf;
vec2 seaBed = texture2D(uShore, vMapUv).rg;
vec2 seaA = ripple(seaAt * 0.10 + vec2(uSea * 0.015, uSea * 0.008));
vec2 seaB = ripple(seaAt * 0.15 - vec2(uSea * 0.013, uSea * 0.019));
float seaRough = seaA.x + seaB.y;
{
  // La côte n'est pas une horloge : chaque plage a son moment.
  float shift = sin(seaAt.x * 0.9) * 0.35 + sin(seaAt.y * 1.3 + 1.0) * 0.3;
  // Vaguelettes : deux lignes d'écume qui montent vers la plage, l'une derrière l'autre, et s'y éteignent.
  float foam = 0.0;
  for (int k = 0; k < 2; k++) {
    float w = fract(uSea * 0.15 + float(k) * 0.5 + shift + seaRough * 0.14);
    float at = mix(0.46, 0.97, w);
    foam += (1.0 - smoothstep(0.0, 0.055, abs(seaBed.r - at))) * w * (1.0 - w) * 3.4;
  }
  // Le bord mouillé avance et recule.
  foam += smoothstep(0.0, 0.05, seaBed.r - 0.93 - 0.05 * sin(uSea * 0.95 + shift * 6.0 + seaRough * 2.0)) * 0.8;
  // Sur le récif, la houle casse par paquets.
  foam += seaBed.g * smoothstep(-0.1, 0.8, sin(uSea * 1.2 + seaRough * 6.0 + seaAt.x * 1.3)) * 0.85;
  // L'anneau d'une éclaboussure s'élargit et s'efface.
  float ring = length(seaAt - uSplash.xy) - uSplash.z * 0.42;
  float broken = 0.5 + 0.25 * (sin(dot(seaAt, vec2(31.0, 13.0))) + sin(dot(seaAt, vec2(-17.0, 27.0)) + 2.0));
  foam += (1.0 - smoothstep(0.0, 0.04 + 0.07 * uSplash.z, abs(ring))) * broken * smoothstep(0.15, 0.5, uSplash.z) * max(0.0, 0.7 - uSplash.z * 0.45);
  // La gerbe elle-même, vite retombée.
  foam += (1.0 - smoothstep(0.05, 0.12 + 0.12 * broken, length(seaAt - uSplash.xy))) * (0.4 + 0.6 * broken) * max(0.0, 1.0 - uSplash.z * 1.8);
  // Ombre d'un nuage, large et lente.
  float cloud = smoothstep(0.02, 0.34, ripple(seaAt * 0.022 + vec2(uSea * 0.0022, uSea * 0.0009)).x);
  float off = 1.0 - smoothstep(0.25, 0.6, seaBed.r);
  // Au large : la houle en larges bandes, puis un filet de reflets qui se fait et se défait.
  float swell = sin(seaAt.x * 0.9 - seaAt.y * 1.5 - uSea * 0.8 + seaA.x * 2.0);
  float net = (1.0 - smoothstep(0.0, 0.07, abs(seaA.x + seaB.x))) * smoothstep(-0.7, 0.9, swell);
  // Éclats du soleil, là où deux trains de rides se croisent.
  float glint = smoothstep(0.26, 0.55, seaA.y - seaB.x) * (0.10 + 0.08 * seaBed.r);
  diffuseColor.rgb *= (1.0 - 0.17 * cloud) * (1.0 + 0.14 * swell * off);
  diffuseColor.rgb += (vec3(0.62, 0.80, 0.95) * glint + vec3(0.16, 0.36, 0.72) * net * off * 0.26) * (1.0 - cloud * 0.6);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.985, 0.94), clamp(foam, 0.0, 0.88));
}`;

const NORMAL = /* glsl */ `
#include <normal_fragment_maps>
// Longue houle : elle incline à peine la surface, et ce sont les reflets qui glissent.
normal = normalize(normal + (viewMatrix * vec4(
  0.045 * cos(seaAt.x * 1.15 + seaAt.y * 0.5 - uSea * 0.55) + 0.02 * cos(seaAt.y * 2.1 + uSea * 0.4), 0.0,
  0.04 * cos(seaAt.y * 1.3 - seaAt.x * 0.35 + uSea * 0.45), 0.0)).xyz);`;

export interface Sea {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  /** Un corps retombe dans l'eau, ou en sort. */
  splash(x: number, z: number, t: number): void;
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
  const uniforms: SeaUniforms = { uSea: { value: 0 }, uHalf: { value: new THREE.Vector2(WATER.a, WATER.b) }, uShore: { value: shoreMap() }, uSplash: { value: new THREE.Vector3(0, 0, 9) } };
  let splashed = -9;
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
    splash(x, z, t) {
      splashed = t;
      uniforms.uSplash.value.set(x, -z, 0);
    },
    live(t) {
      uniforms.uSea.value = t;
      uniforms.uSplash.value.z = Math.min(9, t - splashed);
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
        float roll = 0.15 * sin(uSea * 1.1 + own);
        transformed.x -= transformed.y * roll;
        transformed.y += transformed.x * roll + 0.012 * sin(uSea * 0.7 + own * 1.3);
      #endif`,
    );
  };
  return { material: m, live: (t) => void (time.value = t) };
}

/** Sillage en V, derrière un bateau qui avance vers +z. */
function wakes(count: number): THREE.InstancedMesh {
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
  const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.5, 1.2).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0, -0.6), new THREE.MeshBasicMaterial({ color: 0xfffaf0, alphaMap: canvasTexture(c, false), transparent: true, opacity: 0.72, depthWrite: false }), count);
  m.renderOrder = 1;
  m.frustumCulled = false;
  return m;
}

/** Les voiliers qui naviguent : une boucle chacun, en eau libre, loin des dés et des cartes ; vitesse par seconde. */
const COURSES: { points: [number, number][]; speed: number; tint: number }[] = [
  { points: [[-5.3, 0.5], [-4.1, 1.1], [-3.4, 2.3], [-3.2, 3.5], [-2.3, 3.9], [-1.7, 3.1], [-1.8, 1.9], [-2.7, 1.2], [-4.0, 0.3], [-4.9, -0.1]], speed: 0.34, tint: 0xffffff },
  { points: [[1.8, 2.6], [2.5, 2.2], [3.3, 2.5], [3.6, 3.2], [2.9, 3.8], [2.0, 3.6]], speed: 0.27, tint: 0xf0b27a },
  { points: [[-2.6, -3.6], [-1.2, -4.1], [0.2, -4.1], [0.7, -3.5], [-0.3, -3.1], [-1.6, -3.2]], speed: 0.3, tint: 0xd9b8e8 },
];
const STOPS = 200;
/** Chaque boucle en points également espacés : x, z, x, z… */
const TRACKS = COURSES.map(({ points }) => {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, "centripetal");
  return { length: curve.getLength(), at: Float32Array.from(curve.getSpacedPoints(STOPS).flatMap((p) => [p.x, p.z])) };
});

/** Rien d'amarré sur la route d'un voilier, ni là où sautent les dauphins. */
export const onCourse = (x: number, z: number, room = 0.42): boolean => TRACKS.some(({ at }) => {
  for (let i = 0; i < at.length; i += 2) if ((at[i]! - x) ** 2 + (at[i + 1]! - z) ** 2 < room * room) return true;
  return false;
}) || LEAPS.some(([lx, lz, dx, dz]) => {
  const along = Math.max(0, Math.min(SPAN * 3, (x - lx) * dx + (z - lz) * dz));
  return (lx + dx * along - x) ** 2 + (lz + dz * along - z) ** 2 < room * room;
});

export function fleet(): { group: THREE.Group; live(t: number): void } {
  const hull = assemble([
    paint(ball(0.1, 16), 0xfbf1de, [0, 0.02, 0], undefined, [0.5, 0.35, 1.3]),
    paint(rod(0.006, 0.34, 6), 0x5b3427, [0, 0.2, 0.01]),
    paint(slab(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.17, 0), new THREE.Vector2(0, 0.3)]), 0.008, 0.002), 0xfff6e6, [0.004, 0.06, 0.0], [0, 0, Math.PI / 2]),
  ]);
  const boats = new THREE.InstancedMesh(hull, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), COURSES.length);
  boats.frustumCulled = false;
  const trails = wakes(COURSES.length);
  const c = new THREE.Color();
  COURSES.forEach((k, i) => boats.setColorAt(i, c.set(k.tint)));
  const o = new THREE.Object3D();
  const group = new THREE.Group();
  group.add(boats, trails);
  return {
    group,
    live(t) {
      for (let i = 0; i < COURSES.length; i++) {
        const { at, length } = TRACKS[i]!;
        const f = (((t * COURSES[i]!.speed) / length + i * 0.37) % 1) * STOPS;
        const k = Math.floor(f);
        const x = at[k * 2]! + (at[k * 2 + 2]! - at[k * 2]!) * (f - k);
        const z = at[k * 2 + 1]! + (at[k * 2 + 3]! - at[k * 2 + 1]!) * (f - k);
        // Le cap se lit un peu plus loin : le nez tourne avant la coque, sans à-coup.
        const g = (f + 5) % STOPS;
        const n = Math.floor(g);
        const ahead = Math.atan2(at[n * 2]! + (at[n * 2 + 2]! - at[n * 2]!) * (g - n) - x, at[n * 2 + 1]! + (at[n * 2 + 3]! - at[n * 2 + 1]!) * (g - n) - z);
        // Le sillage reste à plat ; la coque, elle, monte, descend et gîte.
        o.position.set(x, 0.007, z);
        o.rotation.set(0, ahead, 0, "YXZ");
        o.scale.setScalar(1);
        o.updateMatrix();
        trails.setMatrixAt(i, o.matrix);
        o.position.y = Math.sin(t * 1.3 + i * 2) * 0.01;
        o.rotation.x = Math.sin(t * 1.1 + i) * 0.06;
        o.rotation.z = 0.08 + Math.sin(t * 0.9 + i * 3) * 0.07;
        o.scale.setScalar(1.6);
        o.updateMatrix();
        boats.setMatrixAt(i, o.matrix);
      }
      boats.instanceMatrix.needsUpdate = trails.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Une ligne de nage, loin des dés et des cartes : départ, arrivée, écart au milieu. */
const LANES: [number, number, number, number, number][] = [
  [-4.6, 1.0, 1.2, 2.35, 0.3],
  [4.9, 1.1, 2.9, -2.2, 0.5],
  [-3.4, 3.3, -1.0, 1.4, -0.3],
  [0.6, -2.6, 4.6, -0.9, -0.4],
];
/** Un passage toutes les EVERY secondes, long de PASS. */
const EVERY = 14;
const PASS = 12;
/** Où sautent les dauphins, et vers où : départ, puis direction. */
export const LEAPS: [number, number, number, number][] = [
  [-3.6, 0.55, 0.97, 0.22],
  [2.9, -2.15, 0.98, 0.18],
];
/** Trois bonds de HOP secondes, un toutes les BEAT, longs de SPAN. */
const HOP = 1.25;
const BEAT = 1.9;
export const SPAN = 1.1;
/** Le second dauphin suit de près. */
const LATE = 0.3;

/** Passages : deux dauphins qui sautent, un banc de poissons, puis une tortue, ces deux-là en ombres sous l'eau. */
export function swimmers(splash: (x: number, z: number, t: number) => void): { group: THREE.Group; live(t: number, life: number): void } {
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
  const back = 0x64809f;
  const fin = 0x4c6480;
  const dolphin = assemble([
    paint(tube([[0, -0.05, -0.27], [0, 0.015, -0.14], [0, 0.04, 0.02], [0, 0.02, 0.16], [0, -0.012, 0.24]], (k) => 0.009 + 0.041 * Math.sin(Math.PI * Math.min(1, k * 0.86 + 0.1)) ** 0.9, 18, 10), back),
    paint(ball(0.036, 10), 0xf1e9dc, [0, 0.002, 0.07], undefined, [0.86, 0.72, 2.9]),
    paint(ball(0.013, 7), back, [0, -0.022, 0.275], undefined, [0.9, 0.7, 2.6]),
    paint(new THREE.ConeGeometry(0.036, 0.1, 5), fin, [0, 0.105, -0.045], [-0.62, 0, 0], [0.28, 1, 1]),
    ...[-1, 1].flatMap((s) => [
      paint(ball(0.036, 7), fin, [s * 0.042, -0.055, -0.295], [0, s * 0.65, 0], [1.4, 0.14, 0.5]),
      paint(ball(0.03, 7), fin, [s * 0.055, -0.012, 0.09], [0, s * -0.5, s * -0.7], [1.4, 0.16, 0.5]),
    ]),
  ]);
  const pod = new THREE.InstancedMesh(dolphin, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32 }), 2);
  pod.frustumCulled = false;
  pod.visible = false;
  group.add(pod);
  const o = new THREE.Object3D();
  let wet = -1;
  /** `s` : secondes depuis le début du passage. */
  const leap = (s: number, turn: number, t: number, life: number) => {
    const [x, z, dx, dz] = LEAPS[(turn >> 1) % LEAPS.length]!;
    pod.visible = s < BEAT * 3 + LATE && life > 0.02;
    if (!pod.visible) return;
    for (let i = 0; i < 2; i++) {
      const own = s - i * LATE;
      const n = Math.max(0, Math.min(2, Math.floor(own / BEAT)));
      const k = (own - n * BEAT) / HOP;
      // Entre deux bonds, ils filent sous l'eau. Quand la mer s'apaise, ils y restent.
      const up = k > 0 && k < 1 ? Math.sin(k * Math.PI) * 0.86 : -1;
      const along = (n + Math.min(1, Math.max(0, k)) * 0.86) * SPAN;
      const side = i * 0.3;
      o.position.set(x + dx * along - dz * side, up - 0.3 - (1 - life) * 1.2, z + dz * along + dx * side);
      o.rotation.set(-Math.cos(Math.max(0, Math.min(1, k)) * Math.PI) * 0.95, Math.atan2(dx, dz), 0, "YXZ");
      o.scale.setScalar(1.6);
      o.updateMatrix();
      pod.setMatrixAt(i, o.matrix);
      if (i) continue;
      // Un anneau d'écume à la sortie, un autre à la retombée.
      const mark = own < 0 ? -1 : n * 2 + (k > 0.92 ? 1 : 0);
      if (mark !== wet && mark >= 0 && life > 0.5) splash(o.position.x, o.position.z, t);
      wet = mark;
    }
    pod.instanceMatrix.needsUpdate = true;
  };
  const at = (lane: (typeof LANES)[number], k: number, axis: 0 | 1) => {
    const from = lane[axis]!;
    const to = lane[axis + 2]!;
    // L'écart se prend en travers du trajet : une courbe, pas une règle.
    return from + (to - from) * k + Math.sin(k * Math.PI) * lane[4] * (axis ? 1 : -1);
  };
  return {
    group,
    live(t, life) {
      const turn = Math.floor(t / EVERY);
      const s = t - turn * EVERY;
      const k = s / PASS;
      const leaping = turn % 2 === 0;
      if (leaping) leap(s - 1, turn, t, life);
      else pod.visible = false;
      const pass = turn >> 1;
      const lane = LANES[pass % LANES.length]!;
      const body = bodies[pass % bodies.length]!;
      for (const m of bodies) m.visible = !leaping && m === body && k < 1;
      if (leaping) return;
      if (k >= 1) return;
      const x = at(lane, k, 0);
      const z = at(lane, k, 1);
      body.position.x = x;
      body.position.z = z;
      body.rotation.y = Math.atan2(at(lane, k + 0.02, 0) - x, at(lane, k + 0.02, 1) - z) + Math.sin(t * 2.6) * 0.09;
      material.opacity = 0.42 * smoothstep(0, 0.16, k) * smoothstep(1, 0.84, k);
    },
  };
}
