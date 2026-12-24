import * as THREE from "three";
import { DOOR, Gate, outsideOf, type MapDef, type MapId } from "@tripot/shared/theheist";
import { Sheets } from "../common/matter/sheets.js";
import { modelUrl } from "../common/models/glb.js";
import { assemble, box } from "../common/three/shapes.js";
import { part } from "./objects.js";
import { newRoom } from "./salle/plan.js";
import { painted, read } from "./salle/salle.js";

/*
 * Le dehors, vu des voleurs qui arrivent : la rue, le coin, la façade. Il ne reçoit pas la lumière du jeu : aucun vigile n'y vient, rien ne s'y joue dans
 * l'ombre. Des teintes fixes et des fenêtres peintes suffisent, en une poignée de dessins. Il ne se dessine jamais en même temps que le lieu, sauf le temps
 * d'une porte (stage.ts).
 *
 * Le vrai quartier vient de l'atelier (art/blender/dehors/kit.py), sa lumière déjà cuite : un seul dessin, et les feuilles de la rue pour les trois lieux.
 * Tant qu'il n'est pas arrivé, ou si `?salle=avant`, on voit le décor peint d'ici.
 */

interface Look {
  /** Ciel et brume. */
  sky: number;
  ground: number;
  walk: number;
  /** Façade du lieu : mur, soubassement, fenêtres allumées et éteintes. */
  wall: string;
  base: string;
  lit: string;
  dim: string;
  /** L'enseigne, et sa couleur. */
  sign: string;
  glow: string;
  high: number;
}
const LOOKS: Record<MapId, Look> = {
  casino: { sky: 0x141826, ground: 0x24262d, walk: 0x3a3a42, wall: "#4a2f35", base: "#2c1c21", lit: "#ffcf8a", dim: "#2a2029", sign: "CASINO", glow: "#ffd48a", high: 7.2 },
  metro: { sky: 0x131a22, ground: 0x23272b, walk: 0x3b4044, wall: "#5a5a56", base: "#333635", lit: "#e9dcb4", dim: "#2b3032", sign: "MÉTRO", glow: "#ffe9b8", high: 5.4 },
  rue: { sky: 0x101a2c, ground: 0x262a31, walk: 0x3c3b41, wall: "#54423d", base: "#322a2a", lit: "#ffd092", dim: "#262330", sign: "PASSAGE DES ARCADES", glow: "#ffcf86", high: 6.5 },
};

const FONT = "'Bricolage Grotesque Variable', sans-serif";
/** Un mur peint : des étages de fenêtres, certaines allumées, toujours les mêmes. `sign` : l'enseigne, au milieu. */
function wallOf(w: number, h: number, l: Look, o: { sign?: string; seed: number; busy: number }): THREE.CanvasTexture {
  const K = Math.min(24, 1024 / w);
  const c = document.createElement("canvas");
  (c.width = Math.round(w * K)), (c.height = Math.round(h * K));
  const g = c.getContext("2d")!;
  g.fillStyle = l.wall;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = l.base;
  g.fillRect(0, c.height - 0.7 * K, c.width, 0.7 * K);
  let s = o.seed;
  const next = (): number => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const rows = Math.max(1, Math.floor((h - 1.4) / 2.6));
  for (let i = 0; i < Math.floor(w / 2.4); i++)
    for (let j = 0; j < rows; j++) {
      const x = (w / 2 + (i - (Math.floor(w / 2.4) - 1) / 2) * 2.4 - 0.55) * K;
      const y = (0.9 + j * 2.6) * K;
      // Au milieu, l'enseigne prend la place des fenêtres.
      if (o.sign && j === 0 && Math.abs(x / K + 0.55 - w / 2) < o.sign.length * 0.62 + 1) continue;
      g.fillStyle = l.base;
      g.fillRect(x - 0.09 * K, y - 0.09 * K, 1.28 * K, 1.68 * K);
      g.fillStyle = next() < o.busy ? l.lit : l.dim;
      g.fillRect(x, y, 1.1 * K, 1.5 * K);
      g.fillStyle = l.base;
      g.fillRect(x + 0.52 * K, y, 0.06 * K, 1.5 * K);
    }
  if (o.sign) {
    g.font = `800 ${1.35 * K}px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = l.base;
    const half = g.measureText(o.sign).width / 2 + 0.6 * K;
    g.fillRect(c.width / 2 - half, 0.55 * K, half * 2, 1.9 * K);
    g.fillStyle = l.glow;
    g.fillText(o.sign, c.width / 2, 1.52 * K);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface Outdoors {
  group: THREE.Group;
  sky: number;
  /** L'état des portes, dans l'ordre de `def.gates` : celles d'entrée pivotent avec celles du jeu. */
  gates(state: ArrayLike<number>): void;
  dispose(): void;
}
/** Le quartier : la couleur de sa feuille, le relief qui accroche la lumière cuite, ce qui luit, puis la brume. */
const STREET = {
  vert: /* glsl */ `
attribute vec2 aSheet; attribute vec2 aUv; attribute vec4 aInk; attribute vec4 aCrown;
flat varying float vSheet; flat varying float vGlass; varying vec2 vUvS; varying vec4 vInk; varying vec4 vCrown; varying vec3 vAt; varying vec3 vN;
void main() {
  vSheet = aSheet.x; vGlass = aSheet.y; vUvS = aUv; vInk = aInk; vCrown = aCrown; vN = normal;
  vec4 p = vec4(position, 1.0);
  #ifdef USE_INSTANCING
  p = instanceMatrix * p;
  vN = mat3(instanceMatrix) * normal;
  #endif
  p = modelMatrix * p;
  vAt = p.xyz;
  gl_Position = projectionMatrix * viewMatrix * p;
}`,
  frag: /* glsl */ `
uniform sampler2DArray uPaint; uniform sampler2DArray uRelief; uniform sampler2DArray uGrain; uniform vec3 uSky; uniform float uShine; uniform float uFloor;
flat varying float vSheet; flat varying float vGlass; varying vec2 vUvS; varying vec4 vInk; varying vec4 vCrown; varying vec3 vAt; varying vec3 vN;
/** Ce qu'une vitre renvoie : des façades supposées à neuf mètres, leurs fenêtres et leurs becs de gaz, le ciel au-dessus, le pavé en dessous. */
vec3 across(vec3 n, vec3 v) {
  vec3 r = reflect(-v, n);
  vec3 hit = vAt + r * (9.0 / max(0.12, dot(r, n)));
  float h = hit.y - uFloor;
  float s = dot(hit, normalize(vec3(n.z, 0.0, -n.x) + vec3(1e-4)));
  vec3 c = mix(uSky * 1.7, uSky * 0.8, clamp(h / 26.0, 0.0, 1.0));
  float house = floor(s / 9.0);
  c = mix(mix(vec3(0.060, 0.042, 0.032), vec3(0.085, 0.070, 0.056), step(0.5, fract(house * 0.37))) * (1.35 - 0.11 * h), c, smoothstep(6.8, 7.1, h));
  float cell = floor(s / 3.0);
  vec2 w = abs(vec2(fract(s / 3.0) - 0.5, (h - 4.9) / 3.0));
  float lit = step(0.62, fract(sin(cell * 12.99) * 43758.55));
  c += vec3(1.0, 0.66, 0.32) * 0.42 * lit * smoothstep(0.19, 0.15, w.x) * smoothstep(0.32, 0.28, w.y);
  vec2 lamp = vec2((fract(s / 9.0) - 0.5) * 9.0, h - 3.2);
  c += vec3(1.0, 0.74, 0.42) * (0.85 * exp(-dot(lamp, lamp) * 16.0) + 0.13 * exp(-dot(lamp, lamp) * 0.7));
  return mix(vec3(0.050, 0.045, 0.042), c, smoothstep(-0.3, 0.1, h));
}
void main() {
  vec3 q = vec3(vUvS, floor(vSheet + 0.5));
  vec3 color = texture(uPaint, q).rgb * vInk.rgb * vInk.rgb * 2.0;
  vec3 n = normalize(vN);
  vec3 dx = dFdx(vAt); vec3 dy = dFdy(vAt); vec2 ux = dFdx(vUvS); vec2 uy = dFdy(vUvS);
  vec3 t = dx * uy.y - dy * ux.y; vec3 b = dy * ux.x - dx * uy.x;
  float size = max(dot(t, t), dot(b, b));
  vec2 rel = texture(uRelief, q).xy * 2.0 - 1.0;
  vec3 m = size > 0.0 ? normalize(n - (t * rel.x + b * rel.y) * inversesqrt(max(size, 1e-12))) : n;
  // Les lampes sont en hauteur : le relief se lit comme sous une lumière qui tombe.
  vec3 from = normalize(n * 0.55 + vec3(0.25, 0.8, 0.15));
  float slope = clamp((0.25 + max(0.0, dot(m, from))) / (0.25 + max(0.0, dot(n, from))), 0.45, 1.6);
  float ao = min(1.0, texture(uGrain, q).y / 0.6) * vInk.a;
  vec3 light = vCrown.rgb * vCrown.rgb * uShine;
  vec3 night = vec3(0.034, 0.046, 0.080) * (0.55 + 0.45 * n.y);
  vec3 v = normalize(cameraPosition - vAt);
  // Le pavé mouillé rend un peu de ce qui l'éclaire, de biais.
  float wet = n.y > 0.9 ? pow(clamp(1.0 - dot(m, v), 0.0, 1.0), 4.0) * 0.55 : 0.0;
  vec3 o = color * (light * slope * mix(1.0, ao, 0.7) + night * ao) + light * wet * 0.35;
  o += color * max(0.0, (vCrown.a * 255.0 - 128.0) / 100.0) * 2.6;
  if (vGlass > 7.0) o += across(normalize(n + (m - n) * 0.03), v) * (0.60 + 0.60 * pow(clamp(1.0 - dot(n, v), 0.0, 1.0), 3.0)) + light * 0.02;
  float far = distance(cameraPosition, vAt);
  gl_FragColor = vec4(mix(o, uSky, 0.72 * smoothstep(26.0, 78.0, far)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
};
/** Un ciel de nuit : dégradé, lune voilée, quelques étoiles. */
const SKY = /* glsl */ `
uniform vec3 uSky; varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  vec3 c = mix(uSky * 1.25, uSky * 0.42, smoothstep(-0.02, 0.75, d.y));
  vec3 cell = floor(d * 230.0);
  float star = fract(sin(dot(cell, vec3(12.99, 78.23, 37.72))) * 43758.55);
  c += step(0.9988, star) * smoothstep(0.12, 0.5, d.y) * 0.35;
  float moon = dot(d, normalize(vec3(-0.42, 0.52, 0.55)));
  c += vec3(0.75, 0.80, 0.92) * smoothstep(0.9990, 0.9994, moon) + vec3(0.10, 0.12, 0.18) * pow(max(0.0, moon), 60.0);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Le modèle et ses feuilles, puis de quoi les rendre. `null` s'ils n'arrivent pas : le décor peint reste. */
async function street(def: MapDef, renderer: THREE.WebGLRenderer, sky: number, gone: () => boolean): Promise<{ group: THREE.Group; gates: Outdoors["gates"]; dispose(): void } | null> {
  const sheets = new Sheets(renderer, painted("rue"));
  const file = (name: string): Promise<ArrayBuffer> => fetch(modelUrl(`dehors/${name}`)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`dehors, ${name} : ${r.status}`))));
  const [buf, leaves] = await Promise.all([file(def.id), file("portes"), sheets.load(512)]);
  if (gone()) return sheets.dispose(), null;
  const { geo } = read(buf);
  const uSky = { value: new THREE.Color(sky) };
  const wall = new THREE.ShaderMaterial({ vertexShader: STREET.vert, fragmentShader: STREET.frag, uniforms: { uPaint: sheets.paint, uRelief: sheets.relief, uGrain: sheets.grain, uSky, uShine: { value: 7 }, uFloor: { value: def.entries[0]?.z0 ?? 0 } } });
  const dome = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { uSky }, fragmentShader: SKY,
    vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0); gl_Position.z = gl_Position.w * 0.99999; }",
  });
  const group = new THREE.Group();
  const heaven = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 12), dome);
  heaven.frustumCulled = false;
  heaven.renderOrder = -1;
  group.add(heaven, new THREE.Mesh(geo, wall));
  // Dehors, les portes du jeu n'ont aucune lumière : celles-ci les couvrent, éclairées comme leur mur, et le rideau de fer ferme les ouvertures qui ne servent pas.
  const { geo: leaf, parts } = read(leaves);
  const shut = def.solids.filter((s) => s.look === "rideau" && Math.min(s.hw, s.hd) < 0.11 && (s.x < 0.5 || s.y < 0.5 || s.x > def.w - 0.5 || s.y > def.d - 0.5));
  const hung = (part: number, n: number): THREE.InstancedMesh => {
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(leaf.attributes)) g.setAttribute(k, a);
    g.setIndex(leaf.index);
    g.setDrawRange(parts[part]!.de, parts[part]!.tout);
    const o = new THREE.InstancedMesh(g, wall, n);
    o.frustumCulled = false;
    o.visible = n > 0;
    group.add(o);
    return o;
  };
  const [doors, blinds] = [hung(0, def.entries.length), hung(1, shut.length)];
  const m = new THREE.Matrix4();
  /** Contre le milieu du mur, dix-sept centimètres devant : la porte du jeu et sa poignée en prennent quinze ; `dir` : vers le dedans. */
  const stand = (x: number, y: number, z: number, dir: number): THREE.Matrix4 => m.makeRotationY(dir - Math.PI / 2).setPosition(x - Math.cos(dir) * 0.17, z, -(y - Math.sin(dir) * 0.17));
  shut.forEach((s, i) => blinds.setMatrixAt(i, stand(s.x, s.y, s.z0, s.hw < s.hd ? (s.x < 1 ? 0 : Math.PI) : s.y < 1 ? Math.PI / 2 : -Math.PI / 2)));
  const at = def.entries.map((g) => def.gates.indexOf(g));
  // La même charnière et le même angle que passages.ts, vus de l'autre côté.
  const swing = new THREE.Matrix4().makeTranslation(DOOR.w / 2, 0, 0).multiply(new THREE.Matrix4().makeRotationY(1.75)).multiply(new THREE.Matrix4().makeTranslation(-DOOR.w / 2, 0, 0));
  let was = "";
  const gates = (state: ArrayLike<number>): void => {
    const key = at.map((i) => state[i] ?? 0).join();
    if (key === was) return;
    was = key;
    def.entries.forEach((g, i) => {
      stand(g.x, g.y, g.z0, g.dir!);
      if (state[at[i]!] === Gate.Open) m.multiply(swing);
      doors.setMatrixAt(i, m);
    });
    doors.instanceMatrix.needsUpdate = true;
  };
  gates([]);
  return { group, gates, dispose: () => [geo, leaf, doors.geometry, blinds.geometry, doors, blinds, heaven.geometry, wall, dome, sheets].forEach((o) => o.dispose()) };
}

export function buildOutdoors(def: MapDef, renderer?: THREE.WebGLRenderer): Outdoors {
  const l = LOOKS[def.id];
  const group = new THREE.Group();
  const [x0, y0, x1, y1] = def.out;
  const floor = def.entries[0]?.z0 ?? 0;
  const paint = new THREE.MeshBasicMaterial({ vertexColors: true });
  const flat = (g: THREE.BufferGeometry): THREE.BufferGeometry => (g.index ? g.toNonIndexed() : g);
  const bits: THREE.BufferGeometry[] = [];
  /** Une boîte peinte, plus claire dessus que sur les côtés : sans lumière, c'est ce qui la fait lire. */
  const block = (cx: number, cy: number, w: number, d: number, z0: number, z1: number, color: number, shade = 0.72): void => {
    bits.push(flat(part(box(w, z1 - z0, d, 0.01), new THREE.Color(color).multiplyScalar(shade).getHex(), [cx, (z0 + z1) / 2, -cy])));
    bits.push(flat(part(box(w * 0.995, 0.02, d * 0.995, 0.005), color, [cx, z1 + 0.005, -cy])));
  };
  // Le sol, un trottoir au pied des murs, et le seuil éclairé de chaque porte.
  bits.push(flat(part(box(x1 - x0, 0.02, y1 - y0, 0.005), l.ground, [(x0 + x1) / 2, floor - 0.02, -(y0 + y1) / 2])));
  bits.push(flat(part(box(def.w + 3.6, 0.02, def.d + 3.6, 0.005), l.walk, [def.w / 2, floor - 0.005, -def.d / 2])));
  for (const g of def.entries) {
    const [c, q] = [Math.round(Math.cos(g.dir!)), Math.round(Math.sin(g.dir!))];
    bits.push(flat(part(box(c ? 1.6 : DOOR.w + 0.6, 0.02, c ? DOOR.w + 0.6 : 1.6, 0.005), 0xc8965a, [g.x - c * 1.2, floor + 0.005, -(g.y - q * 1.2)])));
    bits.push(flat(part(box(c ? 0.3 : 0.7, 0.16, c ? 0.7 : 0.3, 0.01), 0xffdca0, [g.x - c * 0.5, floor + DOOR.h + 0.25, -(g.y - q * 0.5)])));
  }
  const textures: THREE.CanvasTexture[] = [];
  const planes: THREE.Mesh[] = [];
  /** Un mur debout, tourné vers `dir`, percé des entrées qui y donnent. */
  const wall = (cx: number, cy: number, w: number, h: number, dir: number, t: THREE.CanvasTexture, pierced = false): void => {
    const doors = pierced ? def.entries.filter((g) => Math.cos(g.dir! - dir) < -0.9).map((g) => (g.x - cx) * -Math.sin(dir) + (g.y - cy) * Math.cos(dir)).sort((a, b) => a - b) : [];
    const pos: number[] = [];
    const uv: number[] = [];
    const rect = (a: number, b: number, low: number, high: number): void => {
      if (b - a < 0.01) return;
      for (const [x, y] of [[a, low], [b, low], [b, high], [a, low], [b, high], [a, high]] as const) pos.push(x, y, 0), uv.push(x / w + 0.5, y / h);
    };
    let from = -w / 2;
    for (const at of doors) rect(from, at - DOOR.w / 2, 0, h), rect(at - DOOR.w / 2, at + DOOR.w / 2, DOOR.h, h), (from = at + DOOR.w / 2);
    rect(from, w / 2, 0, h);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t }));
    m.position.set(cx, floor, -cy);
    m.rotation.y = dir + Math.PI / 2;
    planes.push(m);
    textures.push(t);
    group.add(m);
  };
  // Le bâtiment : quatre façades, la grande enseigne du côté où l'on arrive.
  const south = y0 < 0;
  const [N, S, W, E] = [Math.PI / 2, -Math.PI / 2, Math.PI, 0];
  if (south) wall(def.w / 2, -0.02, def.w, l.high, S, wallOf(def.w, l.high, l, { sign: l.sign, seed: 7, busy: 0.5 }), true);
  else wall(def.w / 2, def.d + 0.02, def.w, l.high, N, wallOf(def.w, l.high, l, { sign: l.sign, seed: 7, busy: 0.5 }), true);
  wall(-0.02, def.d / 2, def.d, l.high, W, wallOf(def.d, l.high, l, { seed: 19, busy: 0.28 }), true);
  wall(def.w + 0.02, def.d / 2, def.d, l.high, E, wallOf(def.d, l.high, l, { seed: 23, busy: 0.28 }), true);
  block(def.w / 2, def.d / 2, def.w, def.d, floor + l.high - 0.1, floor + l.high, 0x241c26);
  // Autour : les immeubles, les voitures, le fourgon.
  for (const s of def.solids) {
    if (!outsideOf(def, s) || s.look === "trottoir") continue;
    if (s.look === "immeuble") {
      block(s.x, s.y, s.hw * 2, s.hd * 2, s.z0, s.z1, 0x2b2632);
      const long = s.hw > s.hd;
      if (Math.max(s.hw, s.hd) < 3) continue;
      const t = wallOf(Math.max(s.hw, s.hd) * 2, s.z1 - s.z0, { ...l, wall: "#3b3440", base: "#262130" }, { seed: Math.round(s.x * 31 + s.y * 7 + 900), busy: 0.32 });
      for (const k of [1, -1]) wall(s.x + (long ? 0 : k * (s.hw + 0.01)), s.y + (long ? k * (s.hd + 0.01) : 0), Math.max(s.hw, s.hd) * 2, s.z1 - s.z0, long ? (k > 0 ? N : S) : k > 0 ? E : W, t);
    } else if (s.look !== "voiture" && s.look !== "fourgon") {
      block(s.x, s.y, s.hw * 2, s.hd * 2, s.z0, s.z1, s.look === "colis" || s.look === "banc" ? 0x6b4a30 : 0x4a4d55);
    } else {
      const van = s.look === "fourgon";
      const color = van ? 0x8a8f98 : 0x6d3a36;
      const high = s.z1 - s.z0;
      block(s.x, s.y, s.hw * 2, s.hd * 2, s.z0 + 0.32, s.z0 + (van ? high : high * 0.62), color);
      if (!van) block(s.x, s.y, s.hw * 1.05, s.hd * 1.7, s.z0 + high * 0.62, s.z1, 0x2d3440);
      for (const a of [-1, 1]) for (const b of [-1, 1]) block(s.x + a * s.hw * 0.62, s.y + b * s.hd * 0.86, 0.66, 0.2, s.z0, s.z0 + 0.6, 0x17171a);
      // Portes arrière ouvertes, l'intérieur éclairé : on en descend.
      if (van) block(s.x - s.hw - 0.02, s.y, 0.04, s.hd * 1.6, s.z0 + 0.45, s.z1 - 0.2, 0xe8b878, 1);
    }
  }
  const mesh = new THREE.Mesh(assemble(bits), paint);
  group.add(mesh);
  group.traverse((o) => (o.matrixAutoUpdate = false, o.updateMatrix()));
  let drop = (): void => {
    group.clear();
    mesh.geometry.dispose();
    paint.dispose();
    for (const p of planes) p.geometry.dispose(), (p.material as THREE.Material).dispose();
    for (const t of new Set(textures)) t.dispose();
  };
  let gone = false;
  let gates: Outdoors["gates"] = () => {};
  if (renderer && newRoom(def.id))
    void street(def, renderer, l.sky, () => gone)
      .then((real) => {
        if (!real) return;
        if (gone) return real.dispose();
        drop();
        group.add(real.group);
        real.group.traverse((o) => (o.matrixAutoUpdate = false, o.updateMatrix()));
        gates = real.gates;
        drop = () => (group.clear(), real.dispose());
      })
      .catch((e: unknown) => console.warn("Dehors :", e));
  return { group, sky: l.sky, gates: (s) => gates(s), dispose: () => ((gone = true), drop()) };
}
