import { HANDS } from "./hands.js";
import * as THREE from "three";
import { PLATFORM, POSTS, train, type MapDef, type MapId, type Solid, type Space } from "@tripot/shared/theheist";
import { LIGHT_PARS, shadeOf } from "./light/shader.js";
import type { Light } from "./light/lighting.js";
import { AMBIANCES, METRO, Pat, type Ambiance, type Skin } from "./ambiance.js";
import { FRONTS, LUSTRES, WAGONS, furnish, lots, place as stand } from "./furnish.js";
import { kindOf, kindOfPaint, type Kind } from "../common/matter/kinds.js";
import { RELIEF_CUIT } from "../common/models/glb.js";
import { nightLamps } from "./light/night.js";
import { GRADE } from "../common/three/postfx.js";
import { surfaceOf } from "./light/surface.js";
import { model } from "./objects.js";
import { covered, groundOf, newRoom } from "./salle/plan.js";
import { SALLE_MAIN, SALLE_VERT } from "./salle/salle.glsl.js";

/*
 * Le lieu : ses volumes habillés, et sa lumière. Tout ce qui ne bouge pas est fondu en quelques maillages.
 * L'éclairage vient de light/ : le lieu ne fait que le lire.
 */

export { Light, bakeSome } from "./light/lighting.js";


/** Les images d'un personnage réaliste (common/models/perso.ts). */
export interface BodyImages {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  /** Occlusion, rugosité, métal. */
  orm?: THREE.Texture;
}

const col = new THREE.Color();
const three = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, z, -y);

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
  if (id < 4.5) { vec2 q = uv * 0.8; float v = sin((uv.x + uv.y) * 2.2 + 2.4 * sin(uv.x * 1.3) + 1.6 * sin(uv.y * 2.1)); return vec2(smoothstep(0.9, 1.0, v) * 0.16, (1.0 - grid(q, 0.012)) * 0.25 * far); }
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

/** Clarté d'une silhouette qui n'a pas encore ses couleurs (shared/…/reveal.ts). */
const SHADE = 0.28;
/**
 * Matériau du lieu. `still` : géométrie du décor, avec motif ; sinon personnages et objets. `bulbs` : les lueurs d'un modèle
 * (un lustre) suivent la lampe qui l'entoure. `body` : apparaît en silhouette puis en couleurs, par la partie décimale de `row`. `images` : un
 * personnage réaliste, avec son relief et, sauf au cran bas, son occlusion et ses reflets.
 */
/** Mon corps à moi : sa ligne parmi les personnages, et ce qu'il en reste à l'image, de 0 à 1 (veil.ts) ; z : 0 par mes yeux, où ne restent que les mains (hands.ts), -1 sinon. */
export const MINE = { value: new THREE.Vector3(-1, 1, -1) };
/** Le serveur me juge-t-il éclairé ? De 0 à 1, le temps d'un battement ; -1 : le corps d'avant, qui ne le dit pas. */
export const MINE_LIT = { value: -1 };

export function placeMaterial(light: Light, o: { still?: boolean; bulbs?: boolean; body?: boolean; images?: BodyImages; salle?: Record<string, { value: unknown }> } = {}): THREE.MeshLambertMaterial {
  const img = o.images;
  const m = new THREE.MeshLambertMaterial({ vertexColors: !o.salle, ...(img && { map: img.map, normalMap: img.normalMap, normalScale: RELIEF_CUIT, side: THREE.DoubleSide }) });
  const still = !!o.still;
  /** Matières travaillées : relief, rugosité, reflets. Sinon, celles d'avant : teinte et motif. */
  const fine = !!light.surface;
  const real = fine && !!img;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, light.uniforms, light.surface, o.salle);
    if (o.body) (s.uniforms.uMine = MINE), (s.uniforms.uMineLit = MINE_LIT), (s.uniforms.uHand = HANDS.view), (s.uniforms.uLens = HANDS.lens);
    if (img?.orm) s.uniforms.uOrm = { value: img.orm };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vPlace; varying vec3 vFacing;${still ? "\nuniform float uLevel[48]; attribute vec4 alt; attribute float pat; varying vec3 vAlt; varying float vPat; varying float vLit;" : ""}${o.body ? "\nvarying float vFade; varying float vUnseen; flat varying float vSelf; uniform vec3 uMine; uniform mat4 uHand; uniform vec2 uLens;\nfloat within(vec4 i, vec4 w, float a, float b) { return dot(w, step(a - 0.5, i) * step(i, vec4(b + 0.5))); }\n/** Ce que l'on voit de soi par ses propres yeux : les avant-bras, les mains et ce qu'elles tiennent. */\nfloat unseen(vec4 i, vec4 w) { return 1.0 - within(i, w, 9.0, 10.0) - within(i, w, 17.0, 18.0); }" : ""}${o.salle ? SALLE_VERT : fine && !img ? "\nattribute float kind; varying vec3 vLocal; varying vec3 vBare; flat varying float vKind;" : ""}`)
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
        ${still ? "vAlt = alt.rgb; vPat = pat; vLit = alt.a > 1.5 ? uLevel[int(alt.a + 0.5) - 2] : 1.0;" : ""}${o.body ? "vFade = fract(row) * 1.0101; vSelf = floor(row) == uMine.x ? 1.0 : 0.0; vUnseen = unseen(skinIndex, skinWeight); if (vSelf > 0.5 && uMine.z >= 0.0) { mvPosition = uHand * vec4(transformed, 1.0); mvPosition.xy *= uLens.x; gl_Position = projectionMatrix * mvPosition; gl_Position.z = (gl_Position.z + gl_Position.w) * uLens.y - gl_Position.w; }" : ""}
        ${o.salle ? SALLE_MAIN : fine && !img ? "vLocal = position; vBare = normal; vKind = kind;" : ""}`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `${o.salle ? "#define SALLE\n#define LOWER lowerAt()\n" : ""}${o.bulbs ? "#define LUEUR lampNear\n" : ""}${o.body ? "#define CORPS\n" : ""}${real ? `#define PERSO\n${o.body ? "#define SELF vSelf\nuniform float uMineLit;\n#define SHOWN uMineLit\n" : ""}${img?.orm ? "uniform sampler2D uOrm;\n" : ""}` : img ? `#define FACING facingHere\n#define FAINT 0.155\nvec3 facingHere;\n${img.orm ? "#define SHINE\nuniform sampler2D uOrm;\n" : ""}` : ""}#include <common>
        uniform vec3 uRim;
        ${still && light.matter.relief ? `vec3 relief(vec3 n, vec3 p) { ${light.matter.relief} }\n#define RELIEF(n, p) relief(n, p)` : ""}
        ${still && light.matter.gloss ? `#define GLOSS ${light.matter.gloss}` : ""}
        #define TORCHE ${light.torch}
        ${LIGHT_PARS}
        ${still ? `varying vec3 vAlt; varying float vPat; varying float vLit;\n${PATTERN}` : ""}${o.body ? "varying float vFade; varying float vUnseen; flat varying float vSelf; uniform vec3 uMine;" : ""}
        ${fine ? `${GRADE}\nuniform vec2 uGrade; uniform vec3 uCool; uniform vec3 uWarm;` : ""}
        ${fine ? surfaceOf(still ? "0.3" : "0.12", still) : shadeOf(still ? "0.3" : "0.12")}`,
      )
      .replace("#include <color_fragment>", `${o.body ? `float left = vFade < 0.49 ? vFade * 2.0 : 1.0;
if (vSelf > 0.5) left = min(left, min(uMine.y, uMine.z < 0.0 || vUnseen < 0.5 ? 1.0 : 0.0));
if (left < 1.0 && left <= fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))))) discard;` : ""}
#include <color_fragment>\n${still ? `${fine ? "if (abs(vPat - 10.0) < 1.5 && abs(vPat - 10.0) > 0.5) {" : "{"} vec2 pt = pattern(floor(vPat + 0.5), vPlace, normalize(vFacing)); diffuseColor.rgb = mix(diffuseColor.rgb, vAlt, pt.x) * (1.0 - pt.y); }` : ""}`)
      .replace(
        "#include <opaque_fragment>",
        `${img ? `facingHere = inverseTransformDirection(normal, viewMatrix);${real ? " uvHere = vMapUv;" : ""}\n` : ""}${!img?.orm ? "" : real ? "ormHere = texture2D(uOrm, vMapUv).rgb;\n" : "vec3 orm = texture2D(uOrm, vMapUv).rgb; roughHere = orm.g;\n"}outgoingLight = ${fine ? "surfaceHere(diffuseColor.rgb)" : `shadeHere(diffuseColor.rgb${img?.orm ? " * (1.0 - 0.75 * orm.b)" : ""}, ${still ? "vColor.rgb" : "diffuseColor.rgb"})`};
        ${img?.orm && !real ? "outgoingLight = outgoingLight * mix(1.0, orm.r, 0.5) + shine * mix(vec3(0.05), diffuseColor.rgb, orm.b) * orm.r;" : ""}
        ${still ? "if (abs(vPat - 12.0) < 0.5) outgoingLight = diffuseColor.rgb * mix(0.05, 1.5, vLit);" : real ? "" : `float edge = pow(1.0 - saturate(dot(normalize(vNormal), normalize(vViewPosition))), 3.0);
        outgoingLight += uRim * edge * ${o.salle ? "rimAt()" : "0.25"};`}
        ${o.body ? `outgoingLight *= mix(${SHADE.toFixed(2)}, 1.0, clamp(vFade * 2.0 - 1.0, 0.0, 1.0));` : ""}
        #include <opaque_fragment>`,
      )
      .replace("#include <dithering_fragment>", fine ? "if (uGrade.x > 0.0) gl_FragColor.rgb = graded(gl_FragColor.rgb, uGrade, uCool, uWarm);" : "");
  };
  m.customProgramCacheKey = () => `heist:${light.torch}:${!!o.salle}:${fine}:${still ? `${light.matter.relief}:${light.matter.gloss}` : ""}:${!!o.bulbs}:${!!o.body}:${img ? (img.orm ? 2 : 1) : 0}`;
  return m;
}

/** Le lieu qu'on bâtit a-t-il ses matières travaillées ? */
let fineNow = false;
/** Ce qu'est un mur « enduit », selon le lieu. */
let plasterNow: Kind = "platre";
/** Au casino le jaune est du laiton ; ailleurs, c'est une peinture ou une couverture de journal. */
let goldNow = true;
const PLASTER: Record<MapId, Kind> = { casino: "platre", rue: "enduit", metro: "beton" };

/** De quoi est faite une face : son motif le dit, sinon sa peinture. */
const COURSES = new Set<Kind>(["pave", "brique", "enduit", "beton", "faience"]);
function skinKind(color: number, skin: Skin, along: 0 | 1 | 2, n?: THREE.Vector3): number {
  const of: Record<number, Kind> = { [Pat.Cobble]: "pave", [Pat.Tile]: "faience", [Pat.Terrazzo]: "beton", [Pat.Brick]: "brique", [Pat.Stripe]: "tissu", [Pat.Ballast]: "pave", [Pat.Carpet]: "moquette", [Pat.Marble]: "marbre", [Pat.Wood]: "noyer", [Pat.Stripes]: "noyer", [Pat.Metal]: "acier", [Pat.Glow]: "lueur" };
  const known = skin.kind ?? of[skin.pat];
  // Une maçonnerie a ses rangs couchés, quelle que soit la forme du mur.
  const flat = n && Math.abs(n.x) > Math.abs(n.z) ? 2 : 0;
  if (known) return kindOf(known, known === "moquette" || known === "marbre" ? 0 : COURSES.has(known) ? flat : along);
  col.setHex(color);
  return skin.pat === Pat.Plaster ? kindOf(plasterNow, flat) : kindOf(kindOfPaint(col.r, col.g, col.b, goldNow), along);
}

/** Rassemble des volumes en une géométrie, par sommets non partagés. */
class Bag {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  alt: number[] = [];
  pat: number[] = [];
  kind: number[] = [];

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: number, skin: Skin, shade = 1): void {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize();
    // Le fil du bois suit le grand côté.
    const long = a.distanceToSquared(b) >= a.distanceToSquared(d) ? b : d;
    const [lx, ly, lz] = [Math.abs(long.x - a.x), Math.abs(long.y - a.y), Math.abs(long.z - a.z)];
    const kind = skinKind(color, skin, lx >= ly && lx >= lz ? 0 : ly >= lz ? 1 : 2, n);
    for (const p of [a, b, c, a, c, d]) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      col.setHex(color).multiplyScalar(shade);
      this.col.push(col.r, col.g, col.b);
      col.setHex(skin.alt ?? color).multiplyScalar(shade);
      this.alt.push(col.r, col.g, col.b, skin.lamp === undefined ? 1 : skin.lamp + 2);
      this.pat.push(skin.pat);
      this.kind.push(kind);
    }
  }

  /** Boîte droite, faces dessous comprises si `under`. */
  box(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, skin: Skin, o: { under?: boolean; top?: Skin; bare?: boolean } = {}): void {
    const side = (a: [number, number], b: [number, number], lo: number, hi: number, c: number, sk: Skin): void => this.quad(three(a[0], a[1], lo), three(b[0], b[1], lo), three(b[0], b[1], hi), three(a[0], a[1], hi), c, sk);
    const around: [[number, number], [number, number]][] = [[[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]], [[x1, y1], [x0, y1]], [[x0, y1], [x0, y0]]];
    const base = skin.base ?? (fineNow ? skin.wood : undefined);
    // Le lambris a sa hauteur : 90 cm.
    const cut = base !== undefined && z1 - z0 > 1.6 && !o.bare ? z0 + (fineNow && skin.panel ? 0.9 : 0.95) : z0;
    for (const [a, b] of around) {
      if (cut > z0) side(a, b, z0, cut, base!, { color: base!, pat: Pat.Plain, ...(skin.panel ? { kind: skin.panel } : {}) });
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
      this.kind.push(0);
    }
    g.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    for (const [k, v, n] of [["position", this.pos, 3], ["normal", this.nor, 3], ["color", this.col, 3], ["alt", this.alt, 4], ["pat", this.pat, 1], ["kind", this.kind, 1]] as const) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(v), n));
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
  if (def.id !== "rue" || newRoom(def.id)) return def.solids;
  const out: Solid[] = [];
  for (const s of def.solids) {
    const front = s.look === "facade" && s.z0 === 0;
    // Les façades du sud, et le hall de l'hôtel derrière deux d'entre elles : ses murs s'arrêtent au dos des modules.
    const south = s.y + s.hd > 3.98 && s.y + s.hd < 4.02 && (s.x + s.hw < 14.01 || s.x - s.hw > 33.99) && s.hw > 0.3;
    if (south && (s.look === "facade" || s.look === "hotel")) {
      const from = s.look === "hotel" ? 3.36 : s.y - s.hd;
      out.push({ ...s, y: (from + 3.44) / 2, hd: (3.44 - from) / 2, z1: Math.min(4, s.z1) });
      if (s.z1 > 4) out.push({ ...s, z0: Math.max(4, s.z0) });
    }
    else if (front && s.hw === 0.3) out.push({ ...s, z0: 4 }, { ...s, y: 9 - 6.5, hd: 1.5 + 1, z1: 4 }, { ...s, y: (13 + def.d) / 2, hd: (def.d - 13) / 2, z1: 4 }, { ...s, x: s.x < 9 ? 0.02 : def.w - 0.02, hw: 0.02, y: 9, hd: 4, z1: 4 });
    else out.push(s);
  }
  for (const f of FRONTS) out.push(f.rot === Math.PI ? { x: f.x, y: 3.72, hw: 2, hd: 0.28, z0: 0, z1: 4, look: `front${f.kind}` } : { x: f.x, y: f.y, hw: 0.28, hd: 2, z0: 0, z1: 4, look: `front${f.kind}` });
  return out;
}

/** Un volume tel que le dessine cet écran, sans modèle de l'atelier : de quoi le comparer à ce qui arrête un tir. */
export function shapeOf(def: MapDef, s: Solid): THREE.BufferGeometry {
  const bag = new Bag();
  dress(bag, s, AMBIANCES[def.id]);
  return bag.build();
}

/** Un étage de façade ou un linteau n'a pas de soubassement. */
/** Niveaux où l'on marche : un mur qui en part a son soubassement, un linteau n'en a pas. */
const FLOORS = [PLATFORM, 3.6];
const def3 = (s: Solid): boolean => s.look === "facade" || s.look === "boutique";

/** `lamp` : la lampe la plus proche, pour les volumes qui luisent avec elle. */
function dress(bag: Bag, s: Solid, amb: Ambiance, lamp?: number): void {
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
    // Barreaux et deux lisses, dans un sens ou dans l'autre.
    const along = s.hw > s.hd;
    const [a0, a1] = along ? [x0, x1] : [y0, y1];
    const bar = (a: number, b: number, half: number, z0: number, z1: number): void => (along ? bag.box(a, s.y - half, b, s.y + half, z0, z1, skin, { under: true }) : bag.box(s.x - half, a, s.x + half, b, z0, z1, skin, { under: true }));
    const n = Math.max(1, Math.round((a1 - a0) / 0.16));
    for (let k = 0; k <= n; k++) bar(a0 + ((a1 - a0) * k) / n - 0.012, a0 + ((a1 - a0) * k) / n + 0.012, 0.012, s.z0, s.z1);
    bar(a0, a1, 0.03, s.z1 - 0.08, s.z1);
    bar(a0, a1, 0.025, s.z0 + 1.05, s.z0 + 1.13);
    return;
  }
  const plain = (color: number): Skin => ({ color, pat: Pat.Plain });
  const wide = s.hw >= s.hd;
  if (s.look === "kiosque") {
    // Un soubassement, un présentoir éclairé en retrait, un toit qui déborde.
    const dark = plain(0x2e3237);
    bag.box(x0, y0, x1, y1, s.z0, s.z0 + 0.95, { ...skin, pat: Pat.Stripes });
    bag.box(x0 - 0.04, y0 - 0.04, x1 + 0.04, y1 + 0.04, s.z0 + 0.95, s.z0 + 1.01, plain(0xe9dcc2), { under: true });
    bag.box(x0 + 0.16, y0 + 0.16, x1 - 0.16, y1 - 0.16, s.z0 + 1.01, s.z1 - 0.32, { color: 0xc9a86a, pat: Pat.Glow, ...(lamp === undefined ? {} : { lamp }) });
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
      if (s.look === "rayon") continue; // garni par le décor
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
  if (s.look === "souche") {
    // Une souche de cheminée : son couronnement, deux ou trois mitrons. Basse, c'est un bloc d'aération.
    const tall = s.z1 - s.z0 > 1.4;
    const cap = plain(tall ? 0xb7ab98 : 0x5c6773);
    bag.box(x0, y0, x1, y1, s.z0, s.z1 - 0.1, tall ? skin : { color: 0x8b949b, pat: Pat.Metal, alt: 0x727b82 });
    bag.box(x0 - 0.05, y0 - 0.05, x1 + 0.05, y1 + 0.05, s.z1 - 0.1, s.z1, cap, { under: true });
    if (tall) for (const k of [-0.5, 0.5]) bag.box(s.x + k * s.hw - 0.11, s.y - 0.11, s.x + k * s.hw + 0.11, s.y + 0.11, s.z1, s.z1 + 0.34, plain(0x9a5a42));
    return;
  }
  if (s.look === "pigeonnier") {
    // Des planches, un toit qui déborde, et ses trous d'envol sur deux faces.
    bag.box(x0, y0, x1, y1, s.z0, s.z1 - 0.14, skin);
    bag.box(x0 - 0.14, y0 - 0.14, x1 + 0.14, y1 + 0.14, s.z1 - 0.14, s.z1, plain(0x5c6773), { under: true });
    for (const y of [y0 - 0.015, y1 + 0.015]) for (let r = 0; r < 2; r++) for (let k = 0; k < 4; k++) bag.box(x0 + 0.24 + k * 0.36, y - 0.012, x0 + 0.42 + k * 0.36, y + 0.012, s.z0 + 1.05 + r * 0.42, s.z0 + 1.25 + r * 0.42, plain(0x17120f));
    return;
  }
  if (s.look === "reservoir") {
    // Une citerne de tôle sur quatre pieds courts, cerclée.
    bag.box(x0, y0, x1, y1, s.z0 + 0.12, s.z1 - 0.08, skin, { under: true });
    for (const z of [0.5, 1.1, 1.7]) bag.box(x0 - 0.025, y0 - 0.025, x1 + 0.025, y1 + 0.025, s.z0 + z, s.z0 + z + 0.07, plain(0x4d5762), { under: true });
    bag.box(x0 - 0.05, y0 - 0.05, x1 + 0.05, y1 + 0.05, s.z1 - 0.08, s.z1, plain(0x4d5762), { under: true });
    for (const px of [x0, x1 - 0.16]) for (const py of [y0, y1 - 0.16]) bag.box(px, py, px + 0.16, py + 0.16, s.z0, s.z0 + 0.12, plain(0x363a40));
    return;
  }
  if (s.look === "morris") {
    // Une colonne d'affiches : socle, fût octogonal rempli de papier, chapeau.
    const dark = plain(0x4a201e);
    bag.box(x0, y0, x1, y1, s.z0, s.z0 + 0.35, dark);
    bag.box(x0 + 0.04, y0 + 0.04, x1 - 0.04, y1 - 0.04, s.z0 + 0.35, s.z1 - 0.5, skin, { bare: true });
    const papers = [0xe9dcc2, 0xcfa042, 0x35627a, 0xb84336];
    [[s.x, y0, true], [s.x, y1, true], [x0, s.y, false], [x1, s.y, false]].forEach(([px, py, flat], k) => {
      for (const [z, h, c] of [[0.5, 1, papers[k]!], [1.56, 0.8, papers[(k + 2) % 4]!]] as const) {
        const [hx, hy] = flat ? [s.hw * 0.78, 0.045] : [0.045, s.hd * 0.78];
        bag.box((px as number) - hx, (py as number) - hy, (px as number) + hx, (py as number) + hy, s.z0 + z, s.z0 + z + h, plain(c));
      }
    });
    bag.box(x0 - 0.1, y0 - 0.1, x1 + 0.1, y1 + 0.1, s.z1 - 0.5, s.z1 - 0.36, dark, { under: true });
    bag.box(x0 + 0.1, y0 + 0.1, x1 - 0.1, y1 - 0.1, s.z1 - 0.36, s.z1 - 0.12, skin, { bare: true });
    bag.box(x0 + 0.26, y0 + 0.26, x1 - 0.26, y1 - 0.26, s.z1 - 0.12, s.z1 + 0.18, dark);
    return;
  }
  if (s.look === "cabine") {
    // Un photomaton : la caisse, un rideau à mi-hauteur d'un côté, un miroir et des bandes de portraits de l'autre.
    const north = s.y < 15.5 ? -1 : 1;
    bag.box(x0, y0, x1, y1, s.z0, s.z1 - 0.32, skin);
    bag.box(x0 - 0.04, y0 - 0.04, x1 + 0.04, y1 + 0.04, s.z1 - 0.32, s.z1, plain(0xe9dcc2), { under: true });
    for (const [x, k] of [[x0 - 0.012, 1], [x1 + 0.012, -1]] as const) {
      const at = (a: number, b: number, lo: number, hi: number, c: number): void => bag.box(x - 0.012, s.y + Math.min(north * a, north * b), x + 0.012, s.y + Math.max(north * a, north * b), s.z0 + lo, s.z0 + hi, plain(c), { under: true });
      if (k > 0) for (let i = 0; i < 5; i++) at(-0.7 + i * 0.14, -0.57 + i * 0.14, 0.55, 1.68, i % 2 ? 0x8c2a30 : 0x7a2228);
      else at(-0.7, 0, 0.75, 1.6, 0xb9c4c8);
      for (let i = 0; i < 3; i++) at(0.16 + i * 0.17, 0.28 + i * 0.17, 0.95, 1.55, [0xefe6d5, 0xcfa042, 0xefe6d5][i]!);
    }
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
  bag.box(x0, y0, x1, y1, s.z0, s.z1, skin, { under, bare: s.z0 > 0.2 && (def3(s) || !FLOORS.some((z) => Math.abs(s.z0 - z) < 0.03)) });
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
  /** La nouvelle salle est là : son ancien habillage s'efface. */
  roomReady(train: THREE.Object3D | null): void;
  /** Allume les enseignes des vitrines pleines, et celle qui suit une lampe. */
  boards(prizes: readonly { at: number }[]): void;
  dispose(): void;
}

const nearest = (def: MapDef, s: Solid): number => def.lamps.reduce((best, l, i) => (Math.hypot(l.x - s.x, l.y - s.y) < Math.hypot(def.lamps[best]!.x - s.x, def.lamps[best]!.y - s.y) ? i : best), 0);

const TILE = 13;
const ROOF = new Set(["dalle"]);

/** `furniture` : matière des modèles, partagée avec les objets. */
export function buildPlace(def: MapDef, space: Space, light: Light, furniture: THREE.Material, adopt?: (o: THREE.InstancedMesh) => void): Place {
  const amb = AMBIANCES[def.id];
  fineNow = !!light.surface;
  plasterNow = PLASTER[def.id];
  goldNow = def.id === "casino";
  const still = placeMaterial(light, { still: true });
  // Une vitre ne luit pas : dans le noir, à peine un voile.
  const glass = new THREE.MeshBasicMaterial({ color: 0x8a90a0, transparent: true, opacity: 0.022, depthWrite: false, side: THREE.DoubleSide });
  const group = new THREE.Group();
  const roofs = new THREE.Group();
  group.add(roofs);
  const bags = new Map<string, Bag>();
  const into = (x: number, y: number, roof: boolean): Bag => {
    // Les dalles tiennent en quelques centaines de triangles : d'un seul tenant, elles ne coûtent qu'un dessin.
    const key = roof ? "t" : `m${Math.floor(x / TILE)}:${Math.floor(y / TILE)}`;
    let b = bags.get(key);
    if (!b) bags.set(key, (b = new Bag()));
    return b;
  };
  const room = newRoom(def.id);
  /** Ce que la nouvelle salle remplacera une fois chargée. */
  const old = new Bag();
  // Le sol, par grandes dalles : le motif se dessine tout seul.
  for (let x = 0; x < def.w; x += TILE)
    for (let y = 0; y < def.d; y += TILE) {
      const [x1, y1] = [Math.min(def.w, x + TILE), Math.min(def.d, y + TILE)];
      const slab = (b: Bag, a0: number, b0: number, a1: number, b1: number): void => void (a1 > a0 && b1 > b0 && b.quad(three(a0, b0, 0), three(a1, b0, 0), three(a1, b1, 0), three(a0, b1, 0), amb.floor.color, amb.floor));
      if (!room) {
        slab(into(x, y, false), x, y, x1, y1);
        continue;
      }
      // La nouvelle salle a son propre sol : ici, seulement ce qui l'entoure. Une dalle se coupe à chaque bord.
      const ground = groundOf(def.id)!;
      const cuts = (lo: number, hi: number, at: number): number[] => [lo, ...[ground[at]!, ground[at + 2]!].filter((v) => v > lo && v < hi), hi];
      const [xs, ys] = [cuts(x, x1, 0), cuts(y, y1, 1)];
      const b = into(x, y, false);
      for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
        const [mx, my] = [(xs[i]! + xs[i + 1]!) / 2, (ys[j]! + ys[j + 1]!) / 2];
        slab(mx > ground[0] && mx < ground[2] && my > ground[1] && my < ground[3] ? old : b, xs[i]!, ys[j]!, xs[i + 1]!, ys[j + 1]!);
      }
    }
  // Veilleuses : une petite applique de laiton, une fente qui luit à peine.
  if (fineNow) for (const l of nightLamps(def)) {
    const box = (half: number, out: number, tall: number, skin: Skin): void => {
      const [x, y] = [l.x + (l.nx * out) / 2, l.y + (l.ny * out) / 2];
      const [hx, hy] = l.nx ? [out / 2, half] : [half, out / 2];
      into(l.x, l.y, false).box(x - hx, y - hy, x + hx, y + hy, l.z - tall, l.z + tall, skin, { under: true });
    };
    box(0.13, 0.025, 0.05, { color: 0xc89b3c, pat: Pat.Plain, kind: "laiton" });
    box(0.1, 0.032, 0.018, { color: 0xb8743a, pat: Pat.Glow });
  }
  const panes = new Bag();
  // Ce que remplace un modèle attend à part : on l'efface quand le modèle est posé.
  const waiting = new Map<string, Bag>(lots(def).flatMap((l) => (l.look ? [[l.look, new Bag()] as const] : [])));
  for (const s of facades(def)) {
    const spare = room && covered(s, def.id) ? old : waiting.get(s.look);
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
        dress(into(part.x, part.y, ROOF.has(s.look)), part, amb, s.look === "kiosque" ? nearest(def, s) : undefined);
      }
  }
  details(def, space, (x, y) => into(x, y, false));
  for (const [key, b] of bags) {
    const m = new THREE.Mesh(b.build(), still);
    (key[0] === "t" ? roofs : group).add(m);
  }
  const spares = new Map<string, THREE.Mesh>();
  if (old.pos.length) waiting.set("salle", old);
  for (const [look, b] of waiting) {
    if (!b.pos.length) continue;
    const m = new THREE.Mesh(b.build(), still);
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
    if (!room) for (let x = 4; x < def.w; x += 6) bag.box(x - 0.18, 0.6, x + 0.18, def.d - 0.6, top - 0.35, top, { color: skin.alt, pat: Pat.Plain }, { under: true });
    roofs.add(new THREE.Mesh(bag.build(), still));
  }
  if (panes.pos.length) group.add(new THREE.Mesh(panes.build(), glass));

  let gone = false;
  const ready = (look: string): void => {
    const m = spares.get(look);
    if (m) group.remove(m), m.geometry.dispose(), spares.delete(look);
  };
  void furnish(def, furniture, (o) => (gone ? (o as THREE.InstancedMesh).geometry.dispose() : (group.add(o), adopt?.(o as THREE.InstancedMesh))), ready);
  let rame: THREE.Group | null = null;
  let board: ((own: THREE.Object3D) => void) | null = null;
  if (def.event === "rame") {
    rame = new THREE.Group();
    const body = new Bag();
    const windows = new Bag();
    for (const s of train()) s.look === "vitre" ? windows.box(s.x - s.hw, s.y - s.hd, s.x + s.hw, s.y + s.hd, s.z0, s.z1, { color: 0xffffff, pat: 0 }) : dress(body, s, amb);
    const simple = new THREE.Mesh(body.build(), still);
    const panes = new THREE.Mesh(windows.build(), glass);
    rame.add(simple, panes);
    const cars = rame;
    if (!room) void model("wagon").then((parts) => {
      const geo = parts?.values().next().value;
      if (!geo || gone) return geo?.dispose();
      cars.remove(simple);
      const own = stand(geo, furniture, WAGONS);
      cars.add(own);
    });
    board = (own) => (cars.remove(simple), simple.geometry.dispose(), void cars.add(own));
    rame.visible = false;
    light.maps.rame = rame;
    group.add(rame);
  }
  const boards = signs(def);
  group.add(light.air.group);
  if (boards) group.add(boards.mesh);
  if (amb.sky) group.add(sky(amb.sky, def, amb.night.moon));
  return {
    group, roofs, train: rame, light, still, glass,
    boards: (prizes) => boards?.light(prizes, light.level),
    roomReady: (train) => (ready("salle"), train && board?.(train)),
    dispose() {
      gone = true;
      group.remove(light.air.group);
      group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        if (o instanceof THREE.InstancedMesh) o.dispose();
        for (const m of [o.material].flat() as THREE.MeshBasicMaterial[]) if (m !== furniture) m.map?.dispose(), m.dispose();
      });
      light.dispose();
    },
  };
}

/** Une source visible sous chaque lampe incassable : la lumière vient toujours de quelque part. */
function fixtures(def: MapDef, space: Space, into: (x: number, y: number) => Bag): void {
  const hung = (b: Bag, x: number, y: number, z: number, top: number, metal: Skin): void => {
    if (top - z > 0.12) b.box(x - 0.015, y - 0.015, x + 0.015, y + 0.015, z, top, metal);
  };
  for (const [lamp, l] of def.lamps.entries()) {
    if (def.own?.kind === "phares" && def.own.lamps.includes(lamp)) continue; // celles de la rame roulent avec elle
    // Celles qu'on peut casser sont des modèles : lamps.ts.
    if (!l.solid) continue;
    const glow: Skin = { color: l.color, pat: Pat.Glow, lamp };
    const b = into(l.x, l.y);
    const up = l.z + space.ray(l.x, l.y, l.z, l.x, l.y, l.z + 6, false);
    const roof = Math.min(up, def.ceiling);
    if (def.id === "metro") {
      const metal: Skin = { color: 0x596673, pat: Pat.Plain };
      const z = Math.min(roof - 0.1, l.z + 0.35);
      b.box(l.x - 1.5, l.y - 0.13, l.x + 1.5, l.y + 0.13, z, z + 0.09, metal);
      b.box(l.x - 1.42, l.y - 0.08, l.x + 1.42, l.y + 0.08, z - 0.05, z, glow, { under: true });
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
      // Le kiosque refait porte sa lampe sur le toit.
      if (newRoom(def.id) && def.solids.some((s) => s.look === "kiosque" && Math.abs(l.x - s.x) < s.hw && Math.abs(l.y - s.y) < s.hd)) continue;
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
  const flat = (x0: number, y0: number, x1: number, y1: number, z: number, c: number, kind?: Kind): void => into((x0 + x1) / 2, (y0 + y1) / 2).quad(three(x0, y0, z), three(x1, y0, z), three(x1, y1, z), three(x0, y1, z), c, { color: c, pat: 0, ...(kind ? { kind } : {}) });
  if (def.id === "metro") {
    // La station refaite a sa bordure de quai, ses rails et ses traverses.
    if (newRoom(def.id)) return;
    for (let x = 0.6; x < def.w - 1; x += 8) {
      const x1 = Math.min(def.w - 0.6, x + 8);
      if (x < 53) flat(x, 13.45, Math.min(53.6, x1), 13.8, PLATFORM + 0.006, METRO.edge);
      if (x1 > 2.4) flat(Math.max(2.4, x), 17.2, x1, 17.55, PLATFORM + 0.006, METRO.edge);
    }
    for (const y of [14.9, 16.1]) for (let x = 0.6; x < def.w - 1; x += 9) into(x, y).box(x, y - 0.05, Math.min(def.w - 0.6, x + 9), y + 0.05, 0.02, 0.16, { color: 0x9aa3aa, pat: Pat.Metal, alt: 0x828b92 });
    for (let x = 1.4; x < def.w - 1; x += 1.1) into(x, 15.5).box(x, 14.5, x + 0.26, 16.5, 0, 0.05, { color: 0x4d453e, pat: Pat.Plain });
  } else if (def.id === "rue") {
    // Passage piéton, bandes au sol du parking.
    for (let k = 0; k < 8; k++) flat(23.4, 5.5 + k * 0.76, 25.1, 5.9 + k * 0.76, 0.014, 0xe9e2d4);
    // La rue refaite a ses trottoirs, son hall et ses façades.
    if (!newRoom(def.id)) {
      // Trottoirs.
      // Assez sombre pour qu'au clair de lune il ne passe pas pour éclairé : `lumiere.ts --sols` le mesure.
      const [slab, stone] = fineNow ? [0x776f64, 0x625c53] : [0x857c70, 0];
      for (let x = 0.6; x < 47; x += 11.7) flat(x, 11.4, x + 11.7, 13, 0.012, slab, "beton"), flat(x, 4, x + 11.7, 5.2, 0.012, slab, "beton");
      // Une bordure de pierre, trois centimètres : on la voit, on ne la sent pas.
      if (stone) for (const y of [5.12, 11.48]) for (let x = 0.6; x < 47; x += 1.17) into(x, y).box(x + 0.004, y - 0.09, x + 1.166, y + 0.09, 0, 0.032, { color: stone, pat: Pat.Plain, kind: "beton" });
      for (const [x0, x1, y, dir, z] of [[1.6, 13, 4, 1, 4.75], [15.4, 33, 4, 1, 4.75], [35.4, 47, 4, 1, 4.75], [2, 46, 33.4, 3, 3.1]] as const) for (let x = x0, k = 0; x < x1; x += 2.75, k++) pane(into(x, y), x, y, z, dir, [0x4d7a5e, 0x35627a, 0x8a5f3c][Math.floor(x / 9) % 3]!);
      // Une porte au fond de chaque façade : bois plein en bas, vitre en haut.
      // Le hall de l'hôtel : un parquet, un tapis.
      const lobby = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, c: number): void => into(7, 2).box(x0, y0, x1, y1, z0, z1, { color: c, pat: Pat.Plain }, { under: true });
      // Derrière la réception : le tableau des clés, le registre ouvert, la sonnette ; au salon, une corniche et un cadre.
      lobby(6, 0.6, 8, 0.64, 1.35, 2.15, 0x4a3020);
      for (let r = 0; r < 3; r++) for (let k = 0; k < 8; k++) lobby(6.12 + k * 0.235, 0.64, 6.18 + k * 0.235, 0.665, 1.5 + r * 0.24, 1.61 + r * 0.24, (r * 5 + k) % 7 ? 0xc89b3c : 0x2a1c14);
      lobby(6.1, 2.02, 6.62, 2.38, 1.1, 1.13, 0xefe6d5), lobby(6.35, 2.02, 6.37, 2.38, 1.13, 1.135, 0x8a5f3c), lobby(7.4, 2.14, 7.54, 2.28, 1.1, 1.17, 0xc89b3c);
      lobby(10.6, 0.6, 12.6, 0.63, 1.5, 2.3, 0x8a5f3c), lobby(10.68, 0.63, 12.52, 0.645, 1.58, 2.22, 0x35506e);
      flat(0.6, 0.6, 13.7, 3.44, 0.012, 0x6b4a35), flat(1.1, 1.1, 4.4, 3.1, 0.016, 0x6e1f28), flat(10.2, 1.3, 13.2, 3.1, 0.016, 0x6e1f28);
      for (const f of FRONTS) {
        if (def.solids.some((q) => q.look === "hotel" && q.z0 > 2 && Math.abs(q.x - f.x) < 0.2 && f.rot === Math.PI)) continue; // ouverte
        const [dx, dy] = f.rot === Math.PI ? [0, -0.24] : [f.rot > 0 ? -0.24 : 0.24, 0];
        const [ax, ay] = dy ? [1, 0] : [0, 1];
        const leaf = (a0: number, a1: number, z0: number, z1: number, t: number, c: number): void => into(f.x, f.y).box(f.x + dx + ax * a0 - ay * t, f.y + dy + ay * a0 - ax * t, f.x + dx + ax * a1 + ay * t, f.y + dy + ay * a1 + ax * t, z0, z1, { color: c, pat: Pat.Plain });
        leaf(-0.95, 0.95, 0, 2.5, 0.03, [0x3f5a4c, 0x6b3d2a, 0x2f4a5c][f.kind - 1]!);
        for (const k of [-0.47, 0.47]) leaf(k - 0.32, k + 0.32, 1, 2.2, 0.045, 0xe8c98e), leaf(k - 0.32, k + 0.32, 0.2, 0.85, 0.045, [0x4c6b5b, 0x7d4a34, 0x3b5a6e][f.kind - 1]!);
        leaf(-0.06, 0.06, 0.95, 1.2, 0.07, 0xc99d4a);
      }
      for (let y = 6; y < 33; y += 3) pane(into(0, y), 0.6, y, 4.75, 0, 0x35627a), pane(into(47, y), 47.4, y, 4.75, 2, 0x4d7a5e);
    }
    for (let x = 26.4; x < 42; x += 3.6) flat(x, 29.6, x + 0.1, 33, 0.014, 0xe9e2d4);
  } else {
    // L'allée de marbre, de l'entrée au coffre.
    if (!newRoom(def.id)) for (let y = 8; y < 28; y += 5) flat(20.7, y, 20.8, y + 5, 0.008, 0xb68b40), flat(25.2, y, 25.3, y + 5, 0.008, 0xb68b40);
    const end = 16;
    if (!newRoom(def.id)) for (let y = 0.6; y < end; y += 5) into(23, y).quad(three(21, y, 0.01), three(25, y, 0.01), three(25, Math.min(end, y + 5), 0.01), three(21, Math.min(end, y + 5), 0.01), 0x85796a, { color: 0x85796a, alt: 0x6b6053, pat: Pat.Marble });
  }
}

/** Enseignes : un seul maillage, une seule image dessinée ici. */
/** Celles des vitrines pleines sont allumées : on les repère de loin, dans le noir. Les autres restent éteintes. */
function signs(def: MapDef): { mesh: THREE.Mesh; light(prizes: readonly { at: number }[], level: ArrayLike<number>): void } | null {
  if (!def.signs.length) return null;
  const W = 512;
  const H = 128;
  const cols = 2;
  // Un même mot ne se peint qu'une fois.
  const words = [...new Set(def.signs.map((s) => s.text))];
  const rows = Math.ceil(words.length / cols);
  const c = document.createElement("canvas");
  c.width = W * cols;
  c.height = H * rows;
  const g = c.getContext("2d")!;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const style = { rue: ["#2f3a44", "#fbe9c8"], casino: ["#231814", "#ffd98a"], metro: ["#1c2a3a", "#f2f8fc"] }[def.id] as [string, string];
  const pos: number[] = [];
  const uv: number[] = [];
  const lit: number[] = [];
  def.signs.forEach((s) => {
    const i = words.indexOf(s.text);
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
    // Au mur d'un lieu refait, une corniche dépasse : l'enseigne passe devant.
    const out = s.z > 2.5 && newRoom(def.id) ? 0.2 : 0.05;
    const at = (a: number, b: number): THREE.Vector3 => three(s.x + Math.cos(s.dir) * out - lx * a * hw, s.y + Math.sin(s.dir) * out - ly * a * hw, s.z + b * hh);
    const [p0, p1, p2, p3] = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
    const [u0, u1, v0, v1] = [x / c.width, (x + W) / c.width, 1 - (y + H) / c.height, 1 - y / c.height];
    for (const [p, u, v] of [[p0, u0, v0], [p1, u1, v0], [p2, u1, v1], [p0, u0, v0], [p2, u1, v1], [p3, u0, v1]] as const) pos.push(p.x, p.y, p.z), uv.push(u, v), lit.push(0.25, 0.25, 0.25);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uv), 2));
  const color = new THREE.BufferAttribute(new Float32Array(lit), 3);
  geo.setAttribute("color", color);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  let shown = -1;
  let glow = -1;
  const lamp = def.signs.find((s) => s.lamp !== undefined)?.lamp;
  return {
    mesh: new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t, vertexColors: true })),
    light(prizes, level) {
      const on = prizes.reduce((k, p) => k | (1 << p.at), 0);
      const now = lamp === undefined ? 0 : level[lamp]!;
      if (on === shown && now === glow) return;
      (shown = on), (glow = now);
      // Six sommets par enseigne.
      def.signs.forEach((s, i) => (color.array as Float32Array).fill(s.lamp !== undefined ? 0.12 + 1.25 * now : s.place !== undefined && on & (1 << s.place) ? 1 : 0.25, i * 18, i * 18 + 18));
      color.needsUpdate = true;
    },
  };
}

function sky(k: { top: number; mid: number; low: number }, def: MapDef, moon: Ambiance["night"]["moon"]): THREE.Mesh {
  const geo = new THREE.SphereGeometry(110, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const p = geo.attributes.position!;
  const c = new Float32Array(p.count * 3);
  const [top, mid, low, glow] = [new THREE.Color(k.top), new THREE.Color(k.mid), new THREE.Color(k.low), new THREE.Color(moon?.color ?? 0)];
  const sun = moon ? three(...moon.from).normalize() : null;
  const dir = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const [px, py, pz] = [p.getX(i), p.getY(i), p.getZ(i)];
    const h = Math.max(0, py / 110);
    col.copy(low).lerp(mid, Math.pow(Math.min(1, h * 2.1), 0.85)).lerp(top, Math.pow(Math.max(0, h * 1.35 - 0.22), 1.1));
    if (sun) {
      dir.set(px, py, pz).normalize();
      const s = Math.max(0, dir.dot(sun));
      col.lerp(glow, Math.pow(s, 9) * 0.22);
    }
    c.set([col.r, col.g, col.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(c, 3));
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  m.position.set(def.w / 2, -2, -def.d / 2);
  m.renderOrder = -10;
  return m;
}
