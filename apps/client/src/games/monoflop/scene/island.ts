import * as THREE from "three";
import { GAME_TITLES } from "@tripot/shared";
import { lerp, smoothstep } from "../../common/three/ease.js";
import { assemble, ball, box, paint, rod, slab, superellipse, tube, turned } from "../../common/three/shapes.js";
import { canvasTexture, fbm, makeCanvas, pixelTexture, rippleNormal, woodTextures } from "../../common/three/textures.js";
import { DECK_SPOTS, LOOP, distanceToLoop } from "./layout.js";

/*
 * Le Caillou : une île de terre rouge posée dans un plateau de bois, au milieu d'un lagon de fin de
 * journée. Relief, fonds marins, pins colonnaires et phare sont calculés depuis une même fonction
 * d'altitude ; rien ne vient d'un fichier.
 */

export const WATER = { a: LOOP.a + 1.05, b: LOOP.b + 0.95, n: 3 } as const;
const RIM = 0.42;
/** Bord extérieur du plateau : c'est lui que la caméra cadre. */
export const outline = (): THREE.Vector3[] => superellipse(WATER.a + RIM, WATER.b + RIM, WATER.n, 48).map((p) => new THREE.Vector3(p.x, 0.26, p.y));

/** Altitude du terrain (négative sous l'eau). L'île est longue, étroite et un peu de biais. */
export function heightAt(x: number, z: number): number {
  const tilt = 0.13;
  const cz = z + LOOP.b * 0.27;
  const u = (x * Math.cos(tilt) - cz * Math.sin(tilt)) / (LOOP.a * 0.66);
  const v = (x * Math.sin(tilt) + cz * Math.cos(tilt)) / (LOOP.b * 0.42);
  const edge = (fbm(x * 0.9 + 9, z * 0.9 + 4, 4, 2) - 0.5) * 0.85;
  const d = 1 - Math.abs(u) ** 2.3 - Math.abs(v) ** 2 + edge;
  if (d <= 0) return Math.max(-0.5, d * 0.35);
  // Chaîne centrale : crêtes de bruit replié, plus hautes vers le nord-ouest.
  const ridge = 1 - Math.abs(fbm(x * 0.75 + 31, z * 1.15 + 7, 4, 41) * 2 - 1);
  const spine = Math.exp(-((v + 0.12 + 0.18 * Math.sin(x * 0.9)) ** 2) * 3.2);
  const relief = smoothstep(0.12, 0.75, d) * spine * (0.35 + 1.15 * ridge ** 2.2) * (1.05 - 0.25 * u);
  return smoothstep(0, 0.16, d) * 0.07 + relief;
}

const C = (hex: number) => new THREE.Color(hex);
const SAND = C(0xf3d9a6);
const EARTH = C(0xcf6f45);
const DARK_EARTH = C(0xa24a34);
const SCRUB = C(0x86524a);
const PEAK = C(0x6d4468);

function terrain(): THREE.Mesh {
  const w = LOOP.a * 1.62;
  const d = LOOP.b * 1.35;
  const g = new THREE.PlaneGeometry(w, d, 210, 104);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, -LOOP.b * 0.27);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  g.computeVertexNormals();
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = pos.getY(i);
    const flat = nrm.getY(i);
    const n = fbm(x * 3.1, z * 3.1, 3, 17);
    c.copy(SAND).lerp(EARTH, smoothstep(0.06, 0.14, y + (n - 0.5) * 0.05));
    c.lerp(SCRUB, smoothstep(0.42, 0.62, n) * smoothstep(0.12, 0.3, y) * 0.75);
    c.lerp(DARK_EARTH, smoothstep(0.8, 0.45, flat) * 0.8);
    c.lerp(PEAK, smoothstep(0.55, 1.15, y + (n - 0.5) * 0.35) * 0.85);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** Fonds du lagon : sable clair près de l'île et sur le récif des galets, bleu nuit au large. */
function lagoonTexture(): THREE.CanvasTexture {
  const deep = [48, 60, 132];
  const mid = [84, 110, 196];
  const shallow = [166, 184, 242];
  const sand = [246, 224, 186];
  const mix = (a: number[], b: number[], t: number) => a.map((v, k) => lerp(v, b[k]!, t));
  return pixelTexture(720, 436, true, (u, v, out) => {
    const x = (u * 2 - 1) * WATER.a;
    const z = (v * 2 - 1) * WATER.b;
    const n = fbm(x * 1.4 + 3, z * 1.4 + 8, 4, 23);
    const shore = smoothstep(-0.3, 0.0, heightAt(x, z) + (n - 0.5) * 0.12);
    const reef = smoothstep(1.0, 0.25, distanceToLoop(x, z) + (n - 0.5) * 0.7) * 0.72;
    const k = Math.max(shore, reef);
    let c = mix(deep, mid, smoothstep(0.05, 0.5, k + (n - 0.5) * 0.35));
    c = mix(c, shallow, smoothstep(0.42, 0.82, k));
    c = mix(c, sand, smoothstep(0.86, 1, shore) * 0.85);
    // Lumière qui danse sur le fond : un filet clair, peint une fois.
    const net = (1 - Math.abs(fbm(x * 2.6 + n, z * 2.6, 3, 91) * 2 - 1)) ** 9;
    c = c.map((q) => q + net * (18 + 34 * k));
    // Patates de corail et reflets de fond.
    const coral = fbm(x * 5, z * 5, 3, 51);
    if (coral > 0.62 && reef > 0.2) c = mix(c, [214, 120, 128], (coral - 0.62) * 2.2 * reef);
    out[0] = c[0]!;
    out[1] = c[1]!;
    out[2] = c[2]!;
  });
}

function water(): { mesh: THREE.Mesh; ripple: THREE.Texture } {
  const shape = new THREE.Shape(superellipse(WATER.a, WATER.b, WATER.n, 96));
  const g = new THREE.ShapeGeometry(shape);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / WATER.a / 2 + 0.5, pos.getY(i) / WATER.b / 2 + 0.5);
  g.rotateX(-Math.PI / 2);
  const ripple = rippleNormal();
  ripple.repeat.set(7, 4.2);
  const m = new THREE.Mesh(
    g,
    new THREE.MeshPhysicalMaterial({ map: lagoonTexture(), normalMap: ripple, normalScale: new THREE.Vector2(0.42, 0.42), roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.08, clearcoatNormalMap: ripple, clearcoatNormalScale: new THREE.Vector2(0.3, 0.3) }),
  );
  m.receiveShadow = true;
  return { mesh: m, ripple };
}

/** Cadre du plateau : bois sombre biseauté, filet de laiton, plaque gravée. */
function tray(): THREE.Group {
  const g = new THREE.Group();
  const ring = (outer: number, inner: number, height: number, bevel: number) => {
    const s = new THREE.Shape(superellipse(WATER.a + outer, WATER.b + outer, WATER.n, 128));
    s.holes.push(new THREE.Path(superellipse(WATER.a + inner, WATER.b + inner, WATER.n, 128).reverse()));
    return slab(s, height, bevel, 5);
  };
  const wood = woodTextures(0x3a1d1a, 0x8a4c30);
  for (const t of [wood.map, wood.roughnessMap]) t.repeat.set(0.16, 0.16);
  const rim = new THREE.Mesh(ring(RIM, -0.06, 0.62, 0.09), new THREE.MeshPhysicalMaterial({ ...wood, roughness: 0.55, clearcoat: 0.5, clearcoatRoughness: 0.25 }));
  rim.position.y = -0.36;
  const brass = new THREE.MeshStandardMaterial({ color: 0xd8a65a, metalness: 0.55, roughness: 0.34 });
  const inlay = new THREE.Mesh(ring(RIM * 0.62, RIM * 0.4, 0.03, 0), brass);
  inlay.position.y = 0.24;
  const floor = new THREE.Mesh(slab(new THREE.Shape(superellipse(WATER.a + 0.1, WATER.b + 0.1, WATER.n, 96)), 0.2, 0.02), new THREE.MeshStandardMaterial({ color: 0x24141c, roughness: 0.9 }));
  floor.position.y = -0.36;
  const [c, k] = makeCanvas(1024, 128);
  k.fillStyle = "#d8a65a";
  k.fillRect(0, 0, 1024, 128);
  k.fillStyle = "#3b1f1c";
  k.textAlign = "center";
  k.textBaseline = "middle";
  k.font = "800 74px 'Bricolage Grotesque Variable', sans-serif";
  k.fillText(`${GAME_TITLES.monoflop}, le Tour du Caillou`, 512, 68, 990);
  const plaque = new THREE.Mesh(box(3.2, 0.04, 0.3, 0.015), [brass, brass, new THREE.MeshStandardMaterial({ map: canvasTexture(c), metalness: 0.35, roughness: 0.42 }), brass, brass, brass]);
  plaque.position.set(0, 0.265, WATER.b + RIM * 0.5);
  for (const m of [rim, inlay, floor, plaque]) {
    m.castShadow = m !== floor;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

// --- Végétation et petites constructions ------------------------------------------------------

/** Pin colonnaire : la silhouette haute et étroite des côtes du Sud. */
function pineGeometry(): THREE.BufferGeometry {
  const parts = [paint(rod(0.012, 0.12, 6), 0x5b3427, [0, 0.05, 0])];
  for (let k = 0; k < 7; k++) {
    const t = k / 6;
    const r = lerp(0.062, 0.022, t) * (k % 2 ? 0.9 : 1);
    parts.push(paint(turned([[0, 0.055], [r, 0], [0, 0.004]], 8, false), k % 2 ? 0x46325c : 0x3a294e, [0, 0.09 + k * 0.052, 0]));
  }
  return assemble(parts);
}

function palmGeometry(): THREE.BufferGeometry {
  const parts = [paint(tube([[0, 0, 0], [0.02, 0.12, 0], [0.06, 0.25, 0.01]], (t) => 0.014 - t * 0.006, 10, 6), 0x8a5a3c)];
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    const dir = [Math.cos(a), Math.sin(a)] as const;
    const leaf = tube([[0, 0, 0], [dir[0] * 0.07, 0.035, dir[1] * 0.07], [dir[0] * 0.15, -0.02, dir[1] * 0.15]], (t) => 0.016 * Math.sin(Math.PI * (0.12 + t * 0.86)), 8, 5);
    parts.push(paint(leaf, k % 2 ? 0xc98f3a : 0xa9702f, [0.06, 0.25, 0.01], undefined, [1, 0.6, 1]));
  }
  parts.push(paint(ball(0.014, 8), 0x5b3427, [0.07, 0.235, 0.02]));
  return assemble(parts);
}

function lighthouse(): THREE.Mesh {
  const g = assemble([
    paint(turned([[0.1, 0], [0.085, 0.05], [0.055, 0.42], [0.052, 0.56]], 24), 0xf7efe2),
    paint(turned([[0, 0], [0.08, 0], [0.082, 0.02], [0, 0.022]], 24, false), 0xd96542, [0, 0.56, 0]),
    paint(rod(0.04, 0.07, 16), 0xffd98a, [0, 0.61, 0]),
    paint(turned([[0.056, 0], [0.03, 0.04], [0, 0.065]], 24), 0xd96542, [0, 0.645, 0]),
  ]);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }));
  m.castShadow = true;
  return m;
}

function scatter(geo: THREE.BufferGeometry, spots: { x: number; y: number; z: number; s: number; r: number }[]): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), spots.length);
  const o = new THREE.Object3D();
  spots.forEach((p, i) => {
    o.position.set(p.x, p.y, p.z);
    o.scale.setScalar(p.s);
    o.rotation.y = p.r;
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
  });
  m.castShadow = true;
  return m;
}

/** Banc de sable sous un paquet de cartes. */
function sandbank(at: THREE.Vector3): THREE.Mesh {
  const m = new THREE.Mesh(slab(new THREE.Shape(superellipse(0.78, 1.0, 2.6, 48)), 0.09, 0.04, 4), new THREE.MeshStandardMaterial({ color: 0xefd3a0, roughness: 0.95 }));
  m.position.set(at.x, -0.035, at.z);
  m.receiveShadow = m.castShadow = true;
  return m;
}

export interface Island {
  group: THREE.Group;
  /** Rides de l'eau et voilier : à appeler à chaque image. */
  live(now: number): void;
}

export function makeIsland(): Island {
  const group = new THREE.Group();
  const sea = water();
  group.add(tray(), sea.mesh, terrain(), sandbank(DECK_SPOTS.event), sandbank(DECK_SPOTS.custom));

  // Semis déterministe : pins sur les crêtes basses, cocotiers sur le sable.
  const pines: Parameters<typeof scatter>[1] = [];
  const palms: typeof pines = [];
  for (let i = 0; i < 2600; i++) {
    const x = (fbm(i * 1.713, 3.3, 1, 61) * 2.4 - 1.2) * LOOP.a * 0.7;
    const z = (fbm(i * 2.291, 8.8, 1, 67) * 2.4 - 1.2) * LOOP.b * 0.5 - LOOP.b * 0.27;
    const y = heightAt(x, z);
    const s = 0.75 + ((i * 37) % 100) / 180;
    if (y > 0.13 && y < 0.62 && fbm(x * 1.6, z * 1.6, 2, 71) > 0.5 && pines.length < 190) pines.push({ x, y: y - 0.01, z, s, r: i });
    else if (y > 0.035 && y < 0.075 && palms.length < 46) palms.push({ x, y: y - 0.01, z, s: s * 1.15, r: i * 1.3 });
  }
  group.add(scatter(pineGeometry(), pines), scatter(palmGeometry(), palms));

  const light = lighthouse();
  light.position.set(LOOP.a * 0.63, 0.02, LOOP.b * 0.02);
  const islet = new THREE.Mesh(slab(new THREE.Shape(superellipse(0.3, 0.22, 2.2, 32)), 0.08, 0.035, 3), new THREE.MeshStandardMaterial({ color: 0xf3d9a6, roughness: 0.95 }));
  islet.position.set(light.position.x, -0.03, light.position.z);
  islet.receiveShadow = true;
  group.add(light, islet);

  const boat = new THREE.Mesh(
    assemble([
      paint(ball(0.1, 16), 0xfbf1de, [0, 0.02, 0], undefined, [0.5, 0.35, 1.3]),
      paint(rod(0.006, 0.34, 6), 0x5b3427, [0, 0.2, 0.01]),
      paint(slab(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.17, 0), new THREE.Vector2(0, 0.3)]), 0.008, 0.002), 0xfff6e6, [0.004, 0.06, 0.0], [0, 0, Math.PI / 2]),
    ]),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
  );
  boat.castShadow = true;
  boat.scale.setScalar(1.8);
  group.add(boat);

  return {
    group,
    live(now) {
      const t = now / 1000;
      sea.ripple.offset.set((t * 0.006) % 1, (t * 0.0045) % 1);
      const a = t * 0.035;
      boat.position.set(Math.cos(a) * 1.5 - LOOP.a * 0.02, Math.sin(t * 1.3) * 0.008, LOOP.b * 0.52 + Math.sin(a) * 0.75);
      boat.rotation.set(Math.sin(t * 0.9) * 0.05, -a, Math.sin(t * 1.1) * 0.06);
    },
  };
}
