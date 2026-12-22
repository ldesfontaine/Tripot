import * as THREE from "three";
import { PLATFORM, POSTS, TRACK, loadMap, topAt, train, type MapDef, type MapId, type Solid, type Space } from "@tripot/shared/theheist";
import { AMBIANCES, METRO, Pat, type Ambiance, type Skin } from "./ambiance.js";
import { FRONTS, LUSTRES, WAGONS, furnish, lots, place as stand } from "./furnish.js";
import { model } from "./objects.js";

/*
 * Le lieu : ses volumes habillés, et sa lumière. Tout ce qui ne bouge pas est fondu en quelques maillages.
 * Lampes et soleil sont calculés une fois, au chargement, dans une carte vue du dessus à deux étages :
 * murs et sols arrêtent la lumière pour de bon, et l'image n'a plus qu'une lecture de texture à payer.
 */

/** Rien ne dépasse cette hauteur dans les trois lieux. */
const HIGHEST = 8.5;
/** Texels par mètre : le soleil bas de la rue demande des bords d'ombre plus nets. */
const fine = (id: MapId): number => (id === "rue" ? 6 : 4);

export interface Light {
  tex: { value: THREE.DataTexture };
  box: { value: THREE.Vector4 };
  /** Hauteur qui sépare les deux étages. */
  split: { value: number };
  /** Force des lampes (l'averse et le jackpot la font varier), et motifs fins. */
  power: { value: number };
  rich: { value: number };
  time: { value: number };
  rim: { value: THREE.Color };
  sunlight: { value: number };
}

/** Étages de chaque lieu : hauteur du sol courant et de l'étage. */
export const FLOORS: Record<string, [number, number]> = { rue: [0, 3.4], casino: [0, 3.6], metro: [PLATFORM, 5.1] };

const col = new THREE.Color();
const three = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, z, -y);

/** Rapproche une lumière du blanc, à force égale : multipliée par une matière déjà teintée, elle la salirait. */
export function soft(c: THREE.Color, k: number): THREE.Color {
  const top = Math.max(c.r, c.g, c.b);
  return c.setRGB(c.r + (top - c.r) * k, c.g + (top - c.g) * k, c.b + (top - c.b) * k);
}

/** Cartes de lumière finies, et celle en cours : un lieu ne se calcule qu'une fois par page. */
const baked = new Map<string, Uint8Array>();
const baking = new Map<string, Generator<void, Uint8Array>>();
/** Avance le calcul d'un lieu pendant `ms` au plus. Vrai quand il est prêt. */
export function bakeSome(id: MapId, ms: number): boolean {
  if (baked.has(id)) return true;
  let g = baking.get(id);
  if (!g) {
    const { def, space } = loadMap(id);
    baking.set(id, (g = lightRows(def, space)));
  }
  const until = performance.now() + ms;
  do {
    const r = g.next();
    if (r.done) return baked.set(id, r.value), baking.delete(id), true;
  } while (performance.now() < until);
  return false;
}

/** La lumière d'un lieu, une demi-ligne à la fois. */
function* lightRows(def: MapDef, space: Space): Generator<void, Uint8Array> {
  const amb = AMBIANCES[def.id];
  const res = fine(def.id);
  const w = def.w * res;
  const h = def.d * res;
  const data = new Uint8Array(w * h * 2 * 4);
  const lamps = def.lamps.map((l) => {
    const c = soft(new THREE.Color(l.color), 0.5);
    return { ...l, c };
  });
  const sun = new THREE.Vector3(...amb.sun.from).normalize();
  const floors = FLOORS[def.id]!;
  for (let layer = 0; layer < 2; layer++)
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        if (i % 48 === 0) yield;
        const x = (i + 0.5) / res;
        const y = (j + 0.5) / res;
        let z = floors[layer]!;
        if (!layer && def.id === "metro" && y > TRACK.y0 && y < TRACK.y1) z = 0;
        const at = ((layer * h + j) * w + i) * 4;
        // Dans un volume : on prend la lumière du dessus, elle servira aux tranches.
        let lift = 0.25;
        space.near(x, y, 0.01, (s) => {
          if (s.z0 < z + 0.3 && topAt(s, x, y) > z + 0.25 && !s.clear && topAt(s, x, y) < z + 1.3) lift = Math.max(lift, topAt(s, x, y) - z + 0.1);
        });
        const outdoor = def.id === "rue" && space.ray(x, y, z + 0.25, x, y, z + 15, true) >= 14;
        const lampScale = outdoor ? 0.18 : 1;
        let r = 0;
        let g = 0;
        let b = 0;
        for (const l of lamps) {
          const tablePool = def.id === "casino" && !layer && l.z > 3.2 && l.z < 4.5 && l.r <= 7.5;
          const dh = Math.hypot(l.x - x, l.y - y);
          const d = Math.hypot(dh, (l.z - z) * 0.8);
          if ((tablePool ? dh >= 3.8 : d >= l.r) || (layer === 0 ? l.z > floors[1] + 1.2 && l.z < 5.4 : l.z < floors[1] + 0.4)) continue;
          if (space.ray(x, y, z + lift, l.x, l.y, l.z, true) < Math.hypot(l.x - x, l.y - y, l.z - z - lift) - 0.35) continue;
          const t = tablePool ? Math.max(0, 1 - dh / 3.8) : 0;
          const f = (tablePool
            ? t * t * (3 - 2 * t) * l.power * 1.45
            : (1 - d / l.r) ** 1.7 * l.power * (def.id === "casino" && !layer && l.r > 12 ? 0.72 : 1)) * lampScale;
          r += l.c.r * f;
          g += l.c.g * f;
          b += l.c.b * f;
        }
        // Soleil ou voûte : quatre rayons pour un bord doux.
        const sunLift = def.id === "rue" && lift <= 0.25 ? 0.08 : lift;
        const jitter = def.id === "rue" ? 0.25 / res : 0.5 / res;
        // Le rayon s'arrête au-dessus du plus haut mur ; deux coins d'accord dispensent des deux autres.
        const far = (HIGHEST - z - sunLift) / sun.z;
        const seen = (k: number): number => {
          const ox = x + (k % 2 ? 1 : -1) * jitter;
          const oy = y + (k > 1 ? 1 : -1) * jitter;
          return space.ray(ox, oy, z + sunLift, ox + sun.x * far, oy + sun.y * far, z + sunLift + sun.z * far, true) >= far - 0.01 ? 1 : 0;
        };
        const [p, q] = [seen(0), seen(3)];
        const lit = p === q ? p * 4 : 1 + seen(1) + seen(2);
        data[at] = Math.min(255, r * 130);
        data[at + 1] = Math.min(255, g * 130);
        data[at + 2] = Math.min(255, b * 130);
        data[at + 3] = lit * 63.75;
      }
  return data;
}

export function bakeLight(def: MapDef): Light {
  bakeSome(def.id, Infinity);
  const amb = AMBIANCES[def.id];
  const floors = FLOORS[def.id]!;
  const res = fine(def.id);
  const w = def.w * res;
  const h = def.d * res;
  const t = new THREE.DataTexture(baked.get(def.id)!, w, h * 2, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return { tex: { value: t }, box: { value: new THREE.Vector4(1 / def.w, 1 / def.d, h, 0) }, split: { value: (floors[0] + floors[1]) / 2 + 1.1 }, power: { value: amb.lamps[0]!.power * 1.9 }, rich: { value: 1 }, time: { value: 0 }, rim: { value: new THREE.Color(amb.rim) }, sunlight: { value: 1 } };
}

const PATTERN = /* glsl */ `
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float grid(vec2 p, float w) { vec2 f = fwidth(p) * 1.4 + w; vec2 g = min(fract(p), 1.0 - fract(p)); vec2 k = smoothstep(vec2(w) * 0.4, f, g); return min(k.x, k.y); }
/** Teinte du motif : x mélange vers la seconde teinte, y assombrit. */
vec2 pattern(float id, vec3 p, vec3 n) {
  vec2 uv = abs(n.y) > 0.6 ? p.xz : (abs(n.x) > abs(n.z) ? vec2(p.z, p.y) : vec2(p.x, p.y));
  float far = clamp(1.0 - length(fwidth(uv)) * 3.0, 0.0, 1.0);
  if (id < 0.5) return vec2(0.0);
  if (id < 1.5) { vec2 q = uv * vec2(2.6, 4.2); q.x += 0.5 * mod(floor(q.y), 2.0); return vec2(hash2(floor(q)) * 0.7, (1.0 - grid(q, 0.05)) * 0.34 * far); }
  if (id < 2.5) { vec2 q = uv * vec2(3.0, 6.0); q.x += 0.5 * mod(floor(q.y), 2.0); return vec2(hash2(floor(q)) * 0.25, (1.0 - grid(q, 0.04)) * 0.3 * far); }
  if (id < 3.5) { vec2 q = uv * 0.9; vec2 c = abs(fract(q) - 0.5); float d = abs(c.x + c.y - 0.36); float e = abs(c.x + c.y - 0.12); return vec2((1.0 - smoothstep(0.012, 0.03, d)) * 0.48 + (1.0 - smoothstep(0.01, 0.03, e)) * 0.3, 0.05 * hash2(floor(uv * 24.0))) * far; }
  if (id < 4.5) { vec2 q = uv * 0.8; float v = sin((uv.x + uv.y) * 2.2 + 2.4 * sin(uv.x * 1.3) + 1.6 * sin(uv.y * 2.1)); return vec2(smoothstep(0.86, 1.0, v) * 0.7, (1.0 - grid(q, 0.012)) * 0.25 * far); }
  if (id < 5.5) { return vec2(step(0.8, hash2(floor(uv * 16.0))) * 0.55 * far, (1.0 - grid(uv * 0.5, 0.01)) * 0.28 * far); }
  if (id < 6.5) { vec2 q = uv.yx * vec2(5.0, 0.7); q.y += hash2(vec2(floor(q.x), 3.0)); return vec2(hash2(floor(q)) * 0.8, (1.0 - grid(q, 0.03)) * 0.3 * far); }
  if (id < 7.5) { return vec2(hash2(floor(uv * 7.0)) * 0.12, 0.0); }
  if (id < 8.5) { vec2 q = uv * vec2(4.0, 11.0); q.x += 0.5 * mod(floor(q.y), 2.0); return vec2(hash2(floor(q)) * 0.9, (1.0 - grid(q, 0.07)) * 0.28 * far); }
  if (id < 9.5) { float r = abs(fract(uv.x * 4.0) - 0.5); return vec2(smoothstep(0.1, 0.2, r) * 0.8, (1.0 - smoothstep(0.0, 0.06, r)) * 0.18 * far); }
  if (id > 11.5 && id < 12.5) return vec2(0.0);
  if (id < 10.5) { return vec2(step(0.62, hash2(floor(uv * 9.0))), hash2(floor(uv * 14.0)) * 0.3); }
  if (id > 12.5) { float r = abs(fract(uv.x * 5.0) - 0.5); return vec2(0.0, (1.0 - smoothstep(0.02, 0.09, r)) * 0.42 * far); }
  return vec2(step(0.5, fract(uv.x * 1.4)), 0.0);
}`;

/** Matériau du lieu. `still` : géométrie du décor, avec motif ; sinon personnages et objets. */
export function placeMaterial(light: Light, o: { still?: boolean } = {}): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  const still = !!o.still;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uLight: light.tex, uBox: light.box, uSplit: light.split, uPower: light.power, uRich: light.rich, uTime: light.time, uRim: light.rim, uSun: light.sunlight });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vPlace; varying vec3 vFacing;${still ? "\nattribute vec4 alt; attribute float pat; varying vec4 vAlt; varying float vPat;" : ""}`)
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 placePos = vec4(transformed, 1.0);
        vec3 placeN = objectNormal;
        #ifdef USE_INSTANCING
          placePos = instanceMatrix * placePos;
          placeN = mat3(instanceMatrix) * placeN;
        #endif
        vPlace = (modelMatrix * placePos).xyz;
        vFacing = mat3(modelMatrix) * placeN;
        ${still ? "vAlt = alt; vPat = pat;" : ""}`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D uLight; uniform vec4 uBox; uniform float uSplit; uniform float uPower; uniform float uRich; uniform float uTime; uniform vec3 uRim; uniform float uSun;
        varying vec3 vPlace; varying vec3 vFacing;
        ${still ? `varying vec4 vAlt; varying float vPat;\n${PATTERN}` : ""}
        vec4 lightHere() {
          vec3 n = normalize(vFacing);
          vec2 p = vec2(vPlace.x, -vPlace.z) + vec2(n.x, -n.z) * 0.32;
          float v = clamp(p.y * uBox.y, 0.004, 0.996);
          ${still ? `
          // Un mur traverse les deux étages : la lumière passe de l'un à l'autre en fondu.
          float layer = abs(n.y) > 0.5 ? step(uSplit, vPlace.y + n.y * 0.2) : smoothstep(uSplit - 1.5, uSplit + 0.7, vPlace.y);
          return mix(texture2D(uLight, vec2(p.x * uBox.x, v * 0.5)), texture2D(uLight, vec2(p.x * uBox.x, (v + 1.0) * 0.5)), layer);` : `
          float layer = step(uSplit, vPlace.y + n.y * 0.2);
          return texture2D(uLight, vec2(p.x * uBox.x, (v + layer) * 0.5));`}
        }`,
      )
      .replace("#include <color_fragment>", `#include <color_fragment>\n${still ? "vec2 pt = pattern(floor(vPat + 0.5), vPlace, normalize(vFacing)); diffuseColor.rgb = mix(diffuseColor.rgb, vAlt.rgb, pt.x) * (1.0 - pt.y);" : ""}`)
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        vec4 place = lightHere();
        reflectedLight.directDiffuse *= place.a * uSun;`,
      )
      .replace(
        "#include <opaque_fragment>",
        `float up = 0.5 + 0.5 * normalize(vFacing).y;
        outgoingLight += diffuseColor.rgb * place.rgb * uPower * (0.55 + 0.6 * up);
        float edge = pow(1.0 - saturate(dot(normalize(vNormal), normalize(vViewPosition))), 3.0);
        outgoingLight += uRim * edge * (0.25 + place.a * 0.4) * ${still ? "0.35" : "0.9"};
        ${still ? "if (abs(vPat - 12.0) < 0.5) outgoingLight = diffuseColor.rgb * 1.35;" : ""}
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => `heist:${still}`;
  return m;
}

/** Rassemble des volumes en une géométrie, par sommets non partagés. */
class Bag {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  alt: number[] = [];
  pat: number[] = [];

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: number, skin: Skin, shade = 1): void {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize();
    for (const p of [a, b, c, a, c, d]) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      col.setHex(color).multiplyScalar(shade);
      this.col.push(col.r, col.g, col.b);
      col.setHex(skin.alt ?? color).multiplyScalar(shade);
      this.alt.push(col.r, col.g, col.b, 1);
      this.pat.push(skin.pat);
    }
  }

  /** Boîte droite, faces dessous comprises si `under`. */
  box(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, skin: Skin, o: { under?: boolean; top?: Skin; bare?: boolean } = {}): void {
    const side = (a: [number, number], b: [number, number], lo: number, hi: number, c: number, sk: Skin): void => this.quad(three(a[0], a[1], lo), three(b[0], b[1], lo), three(b[0], b[1], hi), three(a[0], a[1], hi), c, sk);
    const around: [[number, number], [number, number]][] = [[[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]], [[x1, y1], [x0, y1]], [[x0, y1], [x0, y0]]];
    const cut = skin.base !== undefined && z1 - z0 > 1.6 && !o.bare ? z0 + 0.95 : z0;
    for (const [a, b] of around) {
      if (cut > z0) side(a, b, z0, cut, skin.base!, { color: skin.base!, pat: Pat.Plain });
      side(a, b, cut, z1, skin.color, skin);
    }
    const top = o.top ?? skin;
    this.quad(three(x0, y0, z1), three(x1, y0, z1), three(x1, y1, z1), three(x0, y1, z1), top.color, top);
    if (o.under) this.quad(three(x0, y1, z0), three(x1, y1, z0), three(x1, y0, z0), three(x0, y0, z0), skin.color, skin, 0.8);
  }

  /** Boule à facettes : feuillage. */
  blob(x: number, y: number, z: number, radius: number, color: number): void {
    const g = new THREE.IcosahedronGeometry(radius, 1);
    const p = g.attributes.position!;
    for (let i = 0; i < p.count; i++) {
      const [px, py, pz] = [p.getX(i), p.getY(i), p.getZ(i)];
      this.pos.push(x + px, z + py, -y + pz);
      this.nor.push(px / radius, py / radius, pz / radius);
      col.setHex(color).multiplyScalar(0.86 + 0.2 * (py / radius));
      this.col.push(col.r, col.g, col.b);
      this.alt.push(col.r, col.g, col.b, 1);
      this.pat.push(Pat.Plain);
    }
    g.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    for (const [k, v, n] of [["position", this.pos, 3], ["normal", this.nor, 3], ["color", this.col, 3], ["alt", this.alt, 4], ["pat", this.pat, 1]] as const) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(v), n));
    g.computeBoundingSphere();
    return g;
  }
}

/** Chaque boutique a sa façade ; on s'oriente à la couleur. */
const SHOPS: Skin[] = [
  { color: 0xe4d8c4, pat: Pat.Plaster, alt: 0xd3c5ad, base: 0xa85d44 },
  { color: 0xc98f62, pat: Pat.Brick, alt: 0xb67c50, base: 0x5c4a40 },
  { color: 0x8ba0a8, pat: Pat.Plaster, alt: 0x7a9099, base: 0x35627a },
  { color: 0xd8b878, pat: Pat.Plaster, alt: 0xc9a662, base: 0x4d7a5e },
];
const shopAt = (x: number): Skin => SHOPS[x < 13 ? 0 : x < 24.2 ? 1 : x < 35 ? 2 : 3]!;

/** Façades de la rue : le mur recule d'un demi-mètre derrière les modules de l'atelier. */
function facades(def: MapDef): Solid[] {
  if (def.id !== "rue") return def.solids;
  const out: Solid[] = [];
  for (const s of def.solids) {
    const front = s.look === "facade" && s.z0 === 0;
    if (front && s.y === 2 && s.hw > 5) out.push({ ...s, y: 1.72, hd: 1.72, z1: 4 }, { ...s, z0: 4 });
    else if (front && s.hw === 0.3) out.push({ ...s, z0: 4 }, { ...s, y: 9 - 6.5, hd: 1.5 + 1, z1: 4 }, { ...s, y: (13 + def.d) / 2, hd: (def.d - 13) / 2, z1: 4 }, { ...s, x: s.x < 9 ? 0.02 : def.w - 0.02, hw: 0.02, y: 9, hd: 4, z1: 4 });
    else out.push(s);
  }
  for (const f of FRONTS) out.push(f.rot === Math.PI ? { x: f.x, y: 3.72, hw: 2, hd: 0.28, z0: 0, z1: 4, look: `front${f.kind}` } : { x: f.x, y: f.y, hw: 0.28, hd: 2, z0: 0, z1: 4, look: `front${f.kind}` });
  return out;
}

/** Un étage de façade ou un linteau n'a pas de soubassement. */
const def3 = (s: Solid): boolean => s.look === "facade" || s.look === "boutique";

function dress(bag: Bag, s: Solid, amb: Ambiance): void {
  const skin = s.look === "boutique" ? shopAt(s.x) : (amb.skins[s.look] ?? { color: 0xff00ff, pat: Pat.Plain });
  const [x0, y0, x1, y1] = [s.x - s.hw, s.y - s.hd, s.x + s.hw, s.y + s.hd];
  if (s.ramp) {
    // Un escalier : des marches pleines ; le corps, lui, glisse sur la pente.
    const long = s.ramp % 2 ? s.hw * 2 : s.hd * 2;
    const n = s.look === "rampe" ? 10 : Math.max(2, Math.round((s.z1 - s.z0) / 0.2));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * long;
      const b = ((k + 1) / n) * long;
      const z = s.z0 + ((k + 0.75) / n) * (s.z1 - s.z0);
      if (s.ramp === 1) bag.box(x0 + a, y0, x0 + b, y1, s.z0, z, skin);
      else if (s.ramp === 3) bag.box(x1 - b, y0, x1 - a, y1, s.z0, z, skin);
      else if (s.ramp === 2) bag.box(x0, y0 + a, x1, y0 + b, s.z0, z, skin);
      else bag.box(x0, y1 - b, x1, y1 - a, s.z0, z, skin);
    }
    return;
  }
  if (s.look === "rail") {
    // Garde-corps : main courante, poteaux, une lisse.
    const along = s.hw > s.hd;
    const len = along ? s.hw * 2 : s.hd * 2;
    bag.box(x0, y0, x1, y1, s.z1 - 0.07, s.z1, skin, { under: true });
    bag.box(along ? x0 : s.x - 0.015, along ? s.y - 0.015 : y0, along ? x1 : s.x + 0.015, along ? s.y + 0.015 : y1, s.z0 + 0.42, s.z0 + 0.46, skin, { under: true });
    const n = Math.max(1, Math.round(len / 1.2));
    for (let k = 0; k <= n; k++) {
      const at = -len / 2 + 0.03 + ((len - 0.06) * k) / n;
      const [px, py] = along ? [s.x + at, s.y] : [s.x, s.y + at];
      bag.box(px - 0.025, py - 0.025, px + 0.025, py + 0.025, s.z0, s.z1 - 0.07, skin);
    }
    return;
  }
  if (s.look === "grille") {
    const n = Math.round((s.hw * 2) / 0.16);
    for (let k = 0; k <= n; k++) bag.box(x0 + ((x1 - x0) * k) / n - 0.012, s.y - 0.012, x0 + ((x1 - x0) * k) / n + 0.012, s.y + 0.012, s.z0, s.z1, skin);
    bag.box(x0, s.y - 0.03, x1, s.y + 0.03, s.z1 - 0.08, s.z1, skin, { under: true });
    return;
  }
  const plain = (color: number): Skin => ({ color, pat: Pat.Plain });
  const wide = s.hw >= s.hd;
  if (s.look === "kiosque") {
    // Un soubassement, un présentoir éclairé en retrait, un toit qui déborde.
    const dark = plain(0x2e3237);
    bag.box(x0, y0, x1, y1, s.z0, s.z0 + 0.95, { ...skin, pat: Pat.Stripes });
    bag.box(x0 - 0.04, y0 - 0.04, x1 + 0.04, y1 + 0.04, s.z0 + 0.95, s.z0 + 1.01, plain(0xe9dcc2), { under: true });
    bag.box(x0 + 0.16, y0 + 0.16, x1 - 0.16, y1 - 0.16, s.z0 + 1.01, s.z1 - 0.32, { color: 0xf3dfb4, pat: Pat.Glow });
    const rows = [0xb84336, 0x35627a, 0xcfa042, 0x4d7a5e, 0xefe6d5, 0x8a5f3c];
    for (const [a, b, along, at] of [[x0, x1, true, y0 + 0.1], [x0, x1, true, y1 - 0.1], [y0, y1, false, x0 + 0.1], [y0, y1, false, x1 - 0.1]] as const)
      for (let r = 0; r < 2; r++)
        for (let u = a + 0.32, k = r; u < b - 0.4; u += 0.3, k++) {
          const z = s.z0 + 1.1 + r * 0.52;
          const paper = plain(rows[(k * 7 + r) % rows.length]!);
          along ? bag.box(u, at - 0.03, u + 0.22, at + 0.03, z, z + 0.34, paper) : bag.box(at - 0.03, u, at + 0.03, u + 0.22, z, z + 0.34, paper);
        }
    for (const px of [x0, x1 - 0.12]) for (const py of [y0, y1 - 0.12]) bag.box(px, py, px + 0.12, py + 0.12, s.z0 + 1.01, s.z1 - 0.32, dark);
    bag.box(x0 - 0.22, y0 - 0.22, x1 + 0.22, y1 + 0.22, s.z1 - 0.32, s.z1 - 0.1, skin.base !== undefined ? plain(skin.base) : { ...skin, pat: Pat.Plain }, { under: true });
    bag.box(x0, y0, x1, y1, s.z1 - 0.1, s.z1, dark);
    return;
  }
  if (s.look === "jardiniere") {
    if (s.z0 > 0.1) {
      for (let k = 0; k < 7; k++) {
        const a = k * 2.4;
        const f = k ? 0.26 : 0;
        bag.blob(s.x + Math.cos(a) * s.hw * f, s.y + Math.sin(a) * s.hd * f, s.z0 + 0.35 + (k / 7) * (s.z1 - s.z0 - 0.6), s.hw * (0.76 - k * 0.045), k % 2 ? 0x5e7c4e : 0x4e6b44);
      }
      return;
    }
    bag.box(x0, y0, x1, y1, s.z0, s.z1, skin, { top: plain(0x5b4636) });
    const n = Math.round((wide ? s.hw : s.hd) * 5);
    for (let k = 0; k < n; k++) {
      const at = -0.82 + (1.64 * k) / (n - 1);
      const off = (k % 2 ? 0.45 : -0.45) as number;
      bag.blob(s.x + (wide ? at * s.hw : off * s.hw), s.y + (wide ? off * s.hd : at * s.hd), s.z1 + 0.06, 0.17 + (k % 3) * 0.03, [0x5e7c4e, 0x7c9456, 0xc9695a][k % 3]!);
    }
    return;
  }
  if (s.look === "sofa" || s.look === "banquette") {
    const seat = s.z0 + Math.min(0.42, (s.z1 - s.z0) * 0.75);
    const shade = { ...skin, pat: Pat.Plain };
    const dark = { color: 0x2b1a14, pat: Pat.Plain };
    if (s.look === "banquette") {
      bag.box(x0, y0, x1, y1, seat - 0.02, s.z1, shade, { under: true });
      bag.box(x0 + 0.1, y0 + 0.1, x1 - 0.1, y1 - 0.1, s.z0, seat - 0.02, dark);
      return;
    }
    bag.box(x0, y0, x1, y1, s.z0 + 0.08, seat, shade, { under: true });
    bag.box(x0 + 0.06, y0 + 0.06, x1 - 0.06, y1 - 0.06, s.z0, s.z0 + 0.08, dark);
    // Dossier du côté du mur le plus proche du bord du volume : ouest, ou nord pour les longs d'est en ouest.
    if (wide) bag.box(x0, y1 - 0.24, x1, y1, seat, s.z1, shade), bag.box(x0, y0, x0 + 0.16, y1, seat, seat + 0.2, shade), bag.box(x1 - 0.16, y0, x1, y1, seat, seat + 0.2, shade);
    else bag.box(x1 - 0.24, y0, x1, y1, seat, s.z1, shade), bag.box(x0, y0, x1, y0 + 0.16, seat, seat + 0.2, shade), bag.box(x0, y1 - 0.16, x1, y1, seat, seat + 0.2, shade);
    return;
  }
  if (s.look === "comptoir") {
    bag.box(x0 + 0.05, y0 + 0.05, x1 - 0.05, y1 - 0.05, s.z0, s.z0 + 0.1, plain(0x231814));
    bag.box(x0 + 0.03, y0 + 0.03, x1 - 0.03, y1 - 0.03, s.z0 + 0.1, s.z1 - 0.07, { ...skin, pat: Pat.Stripes });
    bag.box(x0 - 0.02, y0 - 0.02, x1 + 0.02, y1 + 0.02, s.z1 - 0.07, s.z1, plain(0xb08a5a), { under: true });
    return;
  }
  if (s.look === "rayon" || s.look === "etagere") {
    // Un meuble à tablettes, garni des deux côtés.
    const h = s.z1 - s.z0;
    const n = Math.max(2, Math.round(h / 0.5));
    const goods = [0xb84336, 0x35627a, 0xcfa042, 0x4d7a5e, 0xefe6d5, 0x8a5f3c, 0x5c6773];
    const mid = 0.03;
    wide ? bag.box(x0, s.y - mid, x1, s.y + mid, s.z0, s.z1, skin) : bag.box(s.x - mid, y0, s.x + mid, y1, s.z0, s.z1, skin);
    wide ? (bag.box(x0, y0, x0 + 0.05, y1, s.z0, s.z1, skin), bag.box(x1 - 0.05, y0, x1, y1, s.z0, s.z1, skin)) : (bag.box(x0, y0, x1, y0 + 0.05, s.z0, s.z1, skin), bag.box(x0, y1 - 0.05, x1, y1, s.z0, s.z1, skin));
    for (let k = 0; k <= n; k++) {
      const z = s.z0 + 0.06 + ((h - 0.06) * k) / n;
      bag.box(x0, y0, x1, y1, z - 0.05, z, plain(skin.color), { under: true });
      if (k === n) break;
      const len = (wide ? s.hw : s.hd) * 2;
      for (const side of [-1, 1]) for (let u = 0.14, j = k * 3 + side; u < len - 0.4; u += 0.34 + ((j * 5) % 3) * 0.08, j++) {
        const w2 = 0.2 + ((j * 7 + 14) % 3) * 0.05;
        const tall = Math.min(h / n - 0.14, 0.18 + ((j * 11 + 22) % 4) * 0.05);
        const deep = (wide ? s.hd : s.hw) * 0.72;
        const c = plain(goods[(j * 5 + k * 3 + 35) % goods.length]!);
        const [a0, a1] = side < 0 ? [-deep, -mid] : [mid, deep];
        wide ? bag.box(x0 + u, s.y + a0, x0 + u + w2, s.y + a1, z, z + tall, c) : bag.box(s.x + a0, y0 + u, s.x + a1, y0 + u + w2, z, z + tall, c);
      }
    }
    return;
  }
  if (s.look === "edicule") {
    // Sortie de toit : une porte de service, un chapeau de zinc.
    bag.box(x0, y0, x1, y1, s.z0, s.z1 - 0.12, skin);
    bag.box(x0 - 0.12, y0 - 0.12, x1 + 0.12, y1 + 0.12, s.z1 - 0.12, s.z1, plain(0x5c6773), { under: true });
    for (const [px, w2] of [[x0 - 0.03, 0.03], [x1, 0.03]] as const) bag.box(px, s.y - 0.5, px + w2, s.y + 0.5, s.z0, s.z0 + 1.7, plain(0x35627a)), bag.box(px - 0.01, s.y + 0.3, px + w2 + 0.01, s.y + 0.38, s.z0 + 0.8, s.z0 + 0.88, plain(0xc99d4a));
    return;
  }
  if (s.look === "conteneur") {
    bag.box(x0 + 0.05, y0 + 0.05, x1 - 0.05, y1 - 0.05, s.z0 + 0.12, s.z1 - 0.1, { ...skin, pat: Pat.Stripes });
    const edge = plain(0x274a5c);
    for (const [a, b] of [[s.z0, s.z0 + 0.14], [s.z1 - 0.12, s.z1]] as const) bag.box(x0, y0, x1, y1, a, b, edge, { under: true });
    for (const px of [x0, x1 - 0.14]) for (const py of [y0, y1 - 0.14]) bag.box(px, py, px + 0.14, py + 0.14, s.z0, s.z1, edge);
    return;
  }
  if (s.look === "rangee") {
    bag.box(x0, y0, x1, y1, s.z0, s.z1 - 0.05, { ...skin, pat: Pat.Stripes });
    bag.box(x0 - 0.02, y0 - 0.02, x1 + 0.02, y1 + 0.02, s.z1 - 0.05, s.z1, plain(0xb68b40), { under: true });
    return;
  }
  const under = s.z0 > 0.4;
  bag.box(x0, y0, x1, y1, s.z0, s.z1, skin, { under, bare: s.z0 > 0.2 && def3(s) });
}

export interface Place {
  group: THREE.Group;
  /** Ce qui cache la vue d'en haut : retiré pour le survol du briefing. */
  roofs: THREE.Group;
  /** La rame, au métro : posée hors de la station quand elle n'est pas là. */
  train: THREE.Group | null;
  light: Light;
  still: THREE.Material;
  glass: THREE.Material;
  dispose(): void;
}

const TILE = 13;
const ROOF = new Set(["dalle"]);

/** `furniture` : matière des modèles, partagée avec les objets. */
export function buildPlace(def: MapDef, space: Space, light: Light, furniture: THREE.Material): Place {
  const amb = AMBIANCES[def.id];
  const still = placeMaterial(light, { still: true });
  const glass = new THREE.MeshBasicMaterial({ color: 0xcfe4ee, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
  const group = new THREE.Group();
  const roofs = new THREE.Group();
  group.add(roofs);
  const bags = new Map<string, Bag>();
  const into = (x: number, y: number, roof: boolean): Bag => {
    const key = `${roof ? "t" : "m"}${Math.floor(x / TILE)}:${Math.floor(y / TILE)}`;
    let b = bags.get(key);
    if (!b) bags.set(key, (b = new Bag()));
    return b;
  };
  // Le sol, par grandes dalles : le motif se dessine tout seul.
  for (let x = 0; x < def.w; x += TILE)
    for (let y = 0; y < def.d; y += TILE) {
      const [x1, y1] = [Math.min(def.w, x + TILE), Math.min(def.d, y + TILE)];
      into(x, y, false).quad(three(x, y, 0), three(x1, y, 0), three(x1, y1, 0), three(x, y1, 0), amb.floor.color, amb.floor);
    }
  const panes = new Bag();
  // Ce que remplace un modèle attend à part : on l'efface quand le modèle est posé.
  const waiting = new Map<string, Bag>(lots(def).flatMap((l) => (l.look ? [[l.look, new Bag()] as const] : [])));
  for (const s of facades(def)) {
    const spare = waiting.get(s.look);
    if (spare) {
      dress(spare, s, amb);
      continue;
    }
    if (s.look === "vitrine") continue; // dessinée à part : pleine ou vide
    if (s.look === "vitre") {
      panes.box(s.x - s.hw, s.y - s.hd, s.x + s.hw, s.y + s.hd, s.z0, s.z1, { color: 0xffffff, pat: 0 });
      continue;
    }
    // Un long volume se coupe en travées, pour que l'image ne dessine que ce qu'elle voit.
    const nx = Math.max(1, Math.ceil((s.hw * 2) / (TILE * 1.4)));
    const ny = Math.max(1, Math.ceil((s.hd * 2) / (TILE * 1.4)));
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) {
        const part: Solid = nx * ny === 1 ? s : { ...s, x: s.x - s.hw + (s.hw * 2 * (i + 0.5)) / nx, y: s.y - s.hd + (s.hd * 2 * (j + 0.5)) / ny, hw: s.hw / nx, hd: s.hd / ny };
        dress(into(part.x, part.y, ROOF.has(s.look)), part, amb);
      }
  }
  details(def, space, (x, y) => into(x, y, false));
  for (const [key, b] of bags) {
    const m = new THREE.Mesh(b.build(), still);
    m.receiveShadow = true;
    (key[0] === "t" ? roofs : group).add(m);
  }
  const spares = new Map<string, THREE.Mesh>();
  for (const [look, b] of waiting) {
    if (!b.pos.length) continue;
    const m = new THREE.Mesh(b.build(), still);
    m.receiveShadow = true;
    spares.set(look, m);
    group.add(m);
  }
  // Plafonds : des lieux clos, qu'on ouvre pour le survol.
  if (Number.isFinite(def.ceiling)) {
    const top = def.ceiling;
    const bag = new Bag();
    const skin = def.id === "casino" ? { color: 0x5a4030, alt: 0x3d2a1f, pat: Pat.Plaster } : { color: 0x8794a0, alt: 0x6d7a86, pat: Pat.Plaster };
    for (let x = 0; x < def.w; x += TILE) for (let y = 0; y < def.d; y += TILE) {
      const [x1, y1] = [Math.min(def.w, x + TILE), Math.min(def.d, y + TILE)];
      bag.quad(three(x, y1, top), three(x1, y1, top), three(x1, y, top), three(x, y, top), skin.color, skin);
    }
    // Poutres, ou caissons : elles donnent l'échelle.
    for (let x = 4; x < def.w; x += 6) bag.box(x - 0.18, 0.6, x + 0.18, def.d - 0.6, top - 0.35, top, { color: skin.alt, pat: Pat.Plain }, { under: true });
    roofs.add(new THREE.Mesh(bag.build(), still));
  }
  if (panes.pos.length) group.add(new THREE.Mesh(panes.build(), glass));

  let gone = false;
  void furnish(def, furniture, (o) => (gone ? (o as THREE.InstancedMesh).geometry.dispose() : void group.add(o)), (look) => {
    const m = spares.get(look);
    if (m) group.remove(m), m.geometry.dispose();
  });
  let rame: THREE.Group | null = null;
  if (def.event === "rame") {
    rame = new THREE.Group();
    const body = new Bag();
    const windows = new Bag();
    for (const s of train()) s.look === "vitre" ? windows.box(s.x - s.hw, s.y - s.hd, s.x + s.hw, s.y + s.hd, s.z0, s.z1, { color: 0xffffff, pat: 0 }) : dress(body, s, amb);
    const simple = new THREE.Mesh(body.build(), still);
    const panes = new THREE.Mesh(windows.build(), glass);
    simple.receiveShadow = true;
    rame.add(simple, panes);
    const cars = rame;
    void model("wagon").then((parts) => {
      const geo = parts?.values().next().value;
      if (!geo || gone) return geo?.dispose();
      cars.remove(simple);
      cars.add(stand(geo, furniture, WAGONS));
    });
    rame.visible = false;
    group.add(rame);
  }
  group.add(...signs(def));
  if (amb.sky) group.add(sky(amb.sky, def, amb.sun.from));
  return {
    group, roofs, train: rame, light, still, glass,
    dispose() {
      gone = true;
      group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        if (o instanceof THREE.InstancedMesh) o.dispose();
        for (const m of [o.material].flat() as THREE.MeshBasicMaterial[]) if (m !== furniture) m.map?.dispose(), m.dispose();
      });
      light.tex.value.dispose();
    },
  };
}

/** Une source visible sous chaque lampe : la lumière vient toujours de quelque part. */
function fixtures(def: MapDef, space: Space, into: (x: number, y: number) => Bag): void {
  const amb = AMBIANCES[def.id];
  const glow: Skin = { color: amb.torch, pat: Pat.Glow };
  const hung = (b: Bag, x: number, y: number, z: number, top: number, metal: Skin): void => {
    if (top - z > 0.12) b.box(x - 0.015, y - 0.015, x + 0.015, y + 0.015, z, top, metal);
  };
  for (const l of def.lamps) {
    const b = into(l.x, l.y);
    const up = l.z + space.ray(l.x, l.y, l.z, l.x, l.y, l.z + 6, false);
    const roof = Math.min(up, def.ceiling);
    if (def.id === "metro") {
      const metal: Skin = { color: 0x596673, pat: Pat.Plain };
      const z = Math.min(roof - 0.1, l.z + 0.35);
      b.box(l.x - 1.5, l.y - 0.13, l.x + 1.5, l.y + 0.13, z, z + 0.09, metal);
      b.box(l.x - 1.42, l.y - 0.08, l.x + 1.42, l.y + 0.08, z - 0.05, z, l.mains ? glow : { color: 0xffc878, pat: Pat.Glow }, { under: true });
      for (const k of [-1.1, 1.1]) hung(b, l.x + k, l.y, z + 0.09, roof, metal);
    } else if (def.id === "casino") {
      if (LUSTRES.some(([x, y]) => Math.hypot(x - l.x, y - l.y) < 4) && l.z > 3.2 && l.z < 6) continue;
      const brass: Skin = { color: 0xb68b40, pat: Pat.Plain };
      const z = Math.min(roof - 0.06, l.z + 0.5);
      b.box(l.x - 0.3, l.y - 0.3, l.x + 0.3, l.y + 0.3, z, z + 0.06, brass, { under: true });
      b.box(l.x - 0.22, l.y - 0.22, l.x + 0.22, l.y + 0.22, z - 0.05, z, glow, { under: true });
      hung(b, l.x, l.y, z + 0.06, roof, brass);
    } else {
      const iron: Skin = { color: 0x2e3237, pat: Pat.Plain };
      if (POSTS.some(([x, y]) => x === l.x && y === l.y)) continue;
      let [x, y, z] = [l.x, l.y, l.z];
      if (up - l.z < 1.2) (z = up - 0.42), hung(b, x, y, z + 0.2, up, iron);
      else {
        // Dehors : la lanterne se fixe au mur le plus proche, au bout d'une potence.
        let best = 4.5;
        let to = [0, 0];
        for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const gap = space.ray(l.x, l.y, l.z - 0.3, l.x + d[0] * 5, l.y + d[1] * 5, l.z - 0.3, false);
          if (gap < best) (best = gap), (to = [d[0], d[1]]);
        }
        if (best >= 4.5) continue;
        x += to[0]! * (best - 0.35);
        y += to[1]! * (best - 0.35);
        z -= 0.3;
        b.box(Math.min(x, x + to[0]! * 0.35) - 0.02, Math.min(y, y + to[1]! * 0.35) - 0.02, Math.max(x, x + to[0]! * 0.35) + 0.02, Math.max(y, y + to[1]! * 0.35) + 0.02, z + 0.24, z + 0.28, iron, { under: true });
      }
      b.box(x - 0.09, y - 0.09, x + 0.09, y + 0.09, z - 0.08, z + 0.16, glow, { under: true });
      b.box(x - 0.13, y - 0.13, x + 0.13, y + 0.13, z + 0.16, z + 0.24, iron, { under: true });
      b.box(x - 0.11, y - 0.11, x + 0.11, y + 0.11, z - 0.12, z - 0.08, iron, { under: true });
    }
  }
}

/** Fenêtre à volets, posée sur un mur dont l'avant regarde `dir` (0 est, 1 nord, 2 ouest, 3 sud). */
function pane(b: Bag, x: number, y: number, z: number, dir: number, shutter: number): void {
  const [nx, ny] = [[1, 0], [0, 1], [-1, 0], [0, -1]][dir] as [number, number];
  const slab = (a0: number, a1: number, z0: number, z1: number, out: number, color: number): void => {
    const [ax, ay] = [Math.abs(ny), Math.abs(nx)];
    const xs = [x + ax * a0, x + ax * a1 + nx * out];
    const ys = [y + ay * a0, y + ay * a1 + ny * out];
    b.box(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), z0, z1, { color, pat: Pat.Plain }, { under: true });
  };
  slab(-0.5, 0.5, z, z + 1.35, 0.03, 0x33434f);
  slab(-0.03, 0.03, z, z + 1.35, 0.05, 0xefe6d5);
  slab(-0.5, 0.5, z + 0.85, z + 0.9, 0.05, 0xefe6d5);
  slab(-0.6, 0.6, z - 0.08, z, 0.12, 0xc9bda8);
  slab(-0.98, -0.52, z, z + 1.35, 0.06, shutter);
  slab(0.52, 0.98, z, z + 1.35, 0.06, shutter);
}

/** Marquages et finitions qui n'arrêtent personne. */
function details(def: MapDef, space: Space, into: (x: number, y: number) => Bag): void {
  fixtures(def, space, into);
  const flat = (x0: number, y0: number, x1: number, y1: number, z: number, c: number): void => into((x0 + x1) / 2, (y0 + y1) / 2).quad(three(x0, y0, z), three(x1, y0, z), three(x1, y1, z), three(x0, y1, z), c, { color: c, pat: 0 });
  if (def.id === "metro") {
    for (let x = 0.6; x < def.w - 1; x += 8) {
      const x1 = Math.min(def.w - 0.6, x + 8);
      if (x < 53) flat(x, 13.45, Math.min(53.6, x1), 13.8, PLATFORM + 0.006, METRO.edge);
      if (x1 > 2.4) flat(Math.max(2.4, x), 17.2, x1, 17.55, PLATFORM + 0.006, METRO.edge);
    }
    for (const y of [14.9, 16.1]) for (let x = 0.6; x < def.w - 1; x += 9) into(x, y).box(x, y - 0.05, Math.min(def.w - 0.6, x + 9), y + 0.05, 0.02, 0.16, { color: 0x9aa3aa, pat: Pat.Metal, alt: 0x828b92 });
    for (let x = 1.4; x < def.w - 1; x += 1.1) into(x, 15.5).box(x, 14.5, x + 0.26, 16.5, 0, 0.05, { color: 0x4d453e, pat: Pat.Plain });
  } else if (def.id === "rue") {
    // Trottoirs, passage piéton, bandes au sol du parking.
    for (let x = 0.6; x < 47; x += 11.7) flat(x, 11.4, x + 11.7, 13, 0.012, 0xc4b9a8), flat(x, 4, x + 11.7, 5.2, 0.012, 0xc4b9a8);
    for (let k = 0; k < 8; k++) flat(23.4, 5.5 + k * 0.76, 25.1, 5.9 + k * 0.76, 0.014, 0xe9e2d4);
    for (const [x0, x1, y, dir, z] of [[1.6, 13, 4, 1, 4.75], [15.4, 33, 4, 1, 4.75], [35.4, 47, 4, 1, 4.75], [2, 46, 33.4, 3, 3.1]] as const) for (let x = x0, k = 0; x < x1; x += 2.75, k++) pane(into(x, y), x, y, z, dir, [0x4d7a5e, 0x35627a, 0x8a5f3c][Math.floor(x / 9) % 3]!);
    // Une porte au fond de chaque façade : bois plein en bas, vitre en haut.
    for (const f of FRONTS) {
      const [dx, dy] = f.rot === Math.PI ? [0, -0.24] : [f.rot > 0 ? -0.24 : 0.24, 0];
      const [ax, ay] = dy ? [1, 0] : [0, 1];
      const leaf = (a0: number, a1: number, z0: number, z1: number, t: number, c: number): void => into(f.x, f.y).box(f.x + dx + ax * a0 - ay * t, f.y + dy + ay * a0 - ax * t, f.x + dx + ax * a1 + ay * t, f.y + dy + ay * a1 + ax * t, z0, z1, { color: c, pat: Pat.Plain });
      leaf(-0.95, 0.95, 0, 2.5, 0.03, [0x3f5a4c, 0x6b3d2a, 0x2f4a5c][f.kind - 1]!);
      for (const k of [-0.47, 0.47]) leaf(k - 0.32, k + 0.32, 1, 2.2, 0.045, 0xe8c98e), leaf(k - 0.32, k + 0.32, 0.2, 0.85, 0.045, [0x4c6b5b, 0x7d4a34, 0x3b5a6e][f.kind - 1]!);
      leaf(-0.06, 0.06, 0.95, 1.2, 0.07, 0xc99d4a);
    }
    for (let y = 6; y < 33; y += 3) pane(into(0, y), 0.6, y, 4.75, 0, 0x35627a), pane(into(47, y), 47.4, y, 4.75, 2, 0x4d7a5e);
    for (let x = 26.4; x < 42; x += 3.6) flat(x, 29.6, x + 0.1, 33, 0.014, 0xe9e2d4);
  } else {
    // L'allée de marbre, de l'entrée au coffre.
    for (let y = 8; y < 28; y += 5) flat(20.7, y, 20.8, y + 5, 0.008, 0xb68b40), flat(25.2, y, 25.3, y + 5, 0.008, 0xb68b40);
    for (let y = 0.6; y < 16; y += 5) into(23, y).quad(three(21, y, 0.01), three(25, y, 0.01), three(25, Math.min(16, y + 5), 0.01), three(21, Math.min(16, y + 5), 0.01), 0xddd3c0, { color: 0xddd3c0, alt: 0xb9ab92, pat: Pat.Marble });
  }
}

/** Enseignes : un seul maillage, une seule image dessinée ici. */
function signs(def: MapDef): THREE.Object3D[] {
  if (!def.signs.length) return [];
  const W = 512;
  const H = 128;
  const cols = 2;
  const rows = Math.ceil(def.signs.length / cols);
  const c = document.createElement("canvas");
  c.width = W * cols;
  c.height = H * rows;
  const g = c.getContext("2d")!;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const style = { rue: ["#2f3a44", "#fbe9c8"], casino: ["#231814", "#ffd98a"], metro: ["#1c2a3a", "#f2f8fc"] }[def.id] as [string, string];
  const pos: number[] = [];
  const uv: number[] = [];
  def.signs.forEach((s, i) => {
    const x = (i % cols) * W;
    const y = Math.floor(i / cols) * H;
    g.fillStyle = style[0];
    g.fillRect(x, y, W, H);
    g.strokeStyle = style[1];
    g.globalAlpha = 0.5;
    g.lineWidth = 4;
    g.strokeRect(x + 9, y + 9, W - 18, H - 18);
    g.globalAlpha = 1;
    g.fillStyle = style[1];
    g.font = "800 66px 'Bricolage Grotesque Variable'";
    const tw = g.measureText(s.text).width;
    g.save();
    g.translate(x + W / 2, y + H / 2 + 5);
    g.scale(Math.min(1, (W - 60) / tw), 1);
    g.fillText(s.text, 0, 0);
    g.restore();
    const hw = s.w / 2;
    const hh = s.w / 8;
    // Largeur en travers de la direction du panneau.
    const [lx, ly] = [Math.sin(s.dir), -Math.cos(s.dir)];
    const at = (a: number, b: number): THREE.Vector3 => three(s.x + Math.cos(s.dir) * 0.05 - lx * a * hw, s.y + Math.sin(s.dir) * 0.05 - ly * a * hw, s.z + b * hh);
    const [p0, p1, p2, p3] = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
    const [u0, u1, v0, v1] = [x / c.width, (x + W) / c.width, 1 - (y + H) / c.height, 1 - y / c.height];
    for (const [p, u, v] of [[p0, u0, v0], [p1, u1, v0], [p2, u1, v1], [p0, u0, v0], [p2, u1, v1], [p3, u0, v1]] as const) pos.push(p.x, p.y, p.z), uv.push(u, v);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uv), 2));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return [new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t }))];
}

function sky(k: { top: number; mid: number; low: number }, def: MapDef, sunFrom?: [number, number, number]): THREE.Mesh {
  const geo = new THREE.SphereGeometry(110, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const p = geo.attributes.position!;
  const c = new Float32Array(p.count * 3);
  const [top, mid, low, glow] = [new THREE.Color(k.top), new THREE.Color(k.mid), new THREE.Color(k.low), new THREE.Color(0xffd28a)];
  const sun = sunFrom ? three(...sunFrom).normalize() : null;
  const dir = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const [px, py, pz] = [p.getX(i), p.getY(i), p.getZ(i)];
    const h = Math.max(0, py / 110);
    col.copy(low).lerp(mid, Math.pow(Math.min(1, h * 2.1), 0.85)).lerp(top, Math.pow(Math.max(0, h * 1.35 - 0.22), 1.1));
    if (sun) {
      dir.set(px, py, pz).normalize();
      const s = Math.max(0, dir.dot(sun));
      col.lerp(glow, Math.pow(s, 2.2) * (1 - h * 0.65) * 0.72);
    }
    c.set([col.r, col.g, col.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(c, 3));
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  m.position.set(def.w / 2, -2, -def.d / 2);
  m.renderOrder = -10;
  return m;
}
