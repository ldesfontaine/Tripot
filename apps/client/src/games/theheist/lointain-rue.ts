import { CALM } from "../common/calm.js";
import * as THREE from "three";
import { AMBIANCES } from "./ambiance.js";

/*
 * Prototype v2 de lointain nocturne pour la rue marchande (sans remplacer fonds.ts).
 * Modes comparables :
 *   - "cartes"        : ville détaillée 2048x512 cuite dans Blender (couleur + normale/profondeur) sur couronnes à parallaxe
 *   - "silhouettes"   : premier rang 3D riche (volets, balcons à barreaux, corniches, lucarnes, verrières) + faux intérieurs 3D
 *   - "hybride"       : (RETENU, brume lunaire froide) 1er rang 3D détaillé + faux intérieurs 3D + couronnes Blender 2048x512 + ciel/lune + fumée douce
 *   - "hybride_chaud" : variante à halo urbain ambré plus chaud et rebond de rue plus marqué sur les hauts de façades
 *
 * Cran bas (tous modes hybride/cartes) : cartes Blender 1024x256 courbes + ciel nocturne (2 appels, < 600 tris, < 100 Ko), zéro pignon plat maquette.
 * Budgets : Haute ≤ 6 appels / ≤ 25 000 tris / ≤ 600 Ko ; Basse ≤ 2 appels / ≤ 4 000 tris / ≤ 150 Ko.
 */

export type LointainMode = "cartes" | "silhouettes" | "hybride" | "hybride_chaud";

export interface LointainStats {
  mode: LointainMode;
  low: boolean;
  calls: number;
  triangles: number;
  textures: string[];
}

export interface RueLointain {
  readonly group: THREE.Group;
  setLow?(low: boolean): void;
  update(sec: number): void;
  setTime(t: number): void;
  stats(): LointainStats;
  dispose(): void;
}

const gentle = (): boolean => !!CALM?.matches;

/** Coordonnées jeu (x est, y nord, z haut) → Three.js (x, z, -y). */
const tx = (x: number, y: number, z: number): [number, number, number] => [x, z, -y];

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cTmp = new THREE.Color();
const vTmp = new THREE.Vector3();
const qTmp = new THREE.Quaternion();
const sTmp = new THREE.Vector3();
const mTmp = new THREE.Matrix4();

/** Collecteur léger de géométrie 3D (1 seul appel de dessin) avec canal de brillance `gloss` pour reflets de lune sur zinc/ardoise. */
class SkyBag {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  gloss: number[] = [];

  quad(a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number], hex: number, shade = 1, g = 0): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    cTmp.setHex(hex).multiplyScalar(shade);
    for (const p of [a, b, c, a, c, d]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(cTmp.r, cTmp.g, cTmp.b);
      this.gloss.push(g);
    }
  }

  tri(a: [number, number, number], b: [number, number, number], c: [number, number, number], hex: number, shade = 1, g = 0): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    cTmp.setHex(hex).multiplyScalar(shade);
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(cTmp.r, cTmp.g, cTmp.b);
      this.gloss.push(g);
    }
  }

  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, hex: number, yaw = 0, shade = 1, g = 0): void {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const co = Math.cos(yaw), si = Math.sin(yaw);
    const pt = (lx: number, ly: number, lz: number): [number, number, number] => tx(cx + lx * co - ly * si, cy + lx * si + ly * co, cz + lz);
    const p000 = pt(-hx, -hy, -hz), p100 = pt(hx, -hy, -hz), p110 = pt(hx, hy, -hz), p010 = pt(-hx, hy, -hz);
    const p001 = pt(-hx, -hy, hz), p101 = pt(hx, -hy, hz), p111 = pt(hx, hy, hz), p011 = pt(-hx, hy, hz);
    this.quad(p000, p100, p101, p001, hex, shade, g);
    this.quad(p100, p110, p111, p101, hex, shade * 0.96, g);
    this.quad(p110, p010, p011, p111, hex, shade * 0.92, g);
    this.quad(p010, p000, p001, p011, hex, shade * 0.96, g);
    this.quad(p001, p101, p111, p011, hex, shade * 1.06, g);
  }

  /** Face frontale fine (2 tris au lieu de 10) pour volets, barreaux de balcon, appuis, moulures : économise 80 % des triangles ! */
  frontPlate(cx: number, cy: number, cz: number, w: number, h: number, yaw: number, hex: number, shade = 1, g = 0): void {
    const rx = Math.cos(yaw), ry = Math.sin(yaw);
    const hw = w * 0.5, hh = h * 0.5;
    const p0 = tx(cx - rx * hw, cy - ry * hw, cz - hh);
    const p1 = tx(cx + rx * hw, cy + ry * hw, cz - hh);
    const p2 = tx(cx + rx * hw, cy + ry * hw, cz + hh);
    const p3 = tx(cx - rx * hw, cy - ry * hw, cz + hh);
    this.quad(p0, p1, p2, p3, hex, shade, g);
  }

  mansard(cx: number, cy: number, z0: number, sx: number, sy: number, h: number, inset: number, hex: number, yaw = 0, g = 0.7): void {
    const hx = sx * 0.5, hy = sy * 0.5;
    const ix = Math.max(0.3, hx - inset), iy = Math.max(0.3, hy - inset);
    const co = Math.cos(yaw), si = Math.sin(yaw);
    const pt = (lx: number, ly: number, lz: number): [number, number, number] => tx(cx + lx * co - ly * si, cy + lx * si + ly * co, lz);
    const b0 = pt(-hx, -hy, z0), b1 = pt(hx, -hy, z0), b2 = pt(hx, hy, z0), b3 = pt(-hx, hy, z0);
    const t0 = pt(-ix, -iy, z0 + h), t1 = pt(ix, -iy, z0 + h), t2 = pt(ix, iy, z0 + h), t3 = pt(-ix, iy, z0 + h);
    this.quad(b0, b1, t1, t0, hex, 1.0, g);
    this.quad(b1, b2, t2, t1, hex, 0.95, g);
    this.quad(b2, b3, t3, t2, hex, 0.90, g);
    this.quad(b3, b0, t0, t3, hex, 0.95, g);
    this.quad(t0, t1, t2, t3, hex, 1.08, g);
  }

  gable(cx: number, cy: number, z0: number, sx: number, sy: number, h: number, hex: number, yaw = 0, ridgeAlongX = true, g = 0.45): void {
    const hx = sx * 0.5, hy = sy * 0.5;
    const co = Math.cos(yaw), si = Math.sin(yaw);
    const pt = (lx: number, ly: number, lz: number): [number, number, number] => tx(cx + lx * co - ly * si, cy + lx * si + ly * co, lz);
    const b0 = pt(-hx, -hy, z0), b1 = pt(hx, -hy, z0), b2 = pt(hx, hy, z0), b3 = pt(-hx, hy, z0);
    if (ridgeAlongX) {
      const r0 = pt(-hx, 0, z0 + h), r1 = pt(hx, 0, z0 + h);
      this.quad(b0, b1, r1, r0, hex, 1.02, g);
      this.quad(b2, b3, r0, r1, hex, 0.92, g);
      this.tri(b0, r0, b3, hex, 0.96, 0);
      this.tri(b1, b2, r1, hex, 0.96, 0);
    } else {
      const r0 = pt(0, -hy, z0 + h), r1 = pt(0, hy, z0 + h);
      this.quad(b0, r0, r1, b3, hex, 0.98, g);
      this.quad(b1, b2, r1, r0, hex, 0.94, g);
      this.tri(b0, b1, r0, hex, 1.0, 0);
      this.tri(b2, b3, r1, hex, 0.9, 0);
    }
  }

  spire(cx: number, cy: number, z0: number, r: number, h: number, segs: number, hex: number, g = 0.6): void {
    const tip = tx(cx, cy, z0 + h);
    for (let k = 0; k < segs; k++) {
      const a0 = (k / segs) * Math.PI * 2;
      const a1 = ((k + 1) / segs) * Math.PI * 2;
      const p0 = tx(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, z0);
      const p1 = tx(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, z0);
      this.tri(p0, p1, tip, hex, 0.94 + 0.08 * Math.cos(a0), g);
    }
  }

  /** Houppier d'arbre organique à facettes (double couronne + sommet bombé, zéro cube vert). */
  crown(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, hex: number, rot = 0): void {
    const seg = 7;
    const ring = (zr: number, sr: number, ph: number): [number, number, number][] =>
      Array.from({ length: seg }, (_, k) => {
        const a = (k / seg) * Math.PI * 2 + rot + ph;
        const wob = 0.88 + 0.22 * Math.sin(a * 3 + cx);
        return tx(cx + Math.cos(a) * rx * sr * wob, cy + Math.sin(a) * ry * sr * wob, cz + rz * zr);
      });
    const bot = tx(cx, cy, cz - rz * 0.72);
    const top = tx(cx, cy, cz + rz * 1.05);
    const r0 = ring(-0.22, 0.92, 0);
    const r1 = ring(0.42, 0.78, 0.42);
    for (let k = 0; k < seg; k++) {
      const n = (k + 1) % seg;
      const sh = 0.88 + 0.16 * Math.cos((k / seg) * Math.PI * 2);
      this.tri(bot, r0[n]!, r0[k]!, hex, sh * 0.8);
      this.quad(r0[k]!, r0[n]!, r1[n]!, r1[k]!, hex, sh);
      this.tri(r1[k]!, r1[n]!, top, hex, sh * 1.12);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute("aGloss", new THREE.BufferAttribute(new Float32Array(this.gloss), 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** Collecteur des fenêtres à faux intérieur 3D (Interior Mapping analytique en 1 appel de dessin). */
class WindowBag {
  pos: number[] = [];
  uv: number[] = [];
  nor: number[] = [];
  tan: number[] = [];
  seed: number[] = [];
  room: number[] = [];

  add(cx: number, cy: number, cz: number, w: number, h: number, yaw: number, seed: number, lit: number, tint: number, depth: number): void {
    const rx = Math.cos(yaw), ry = Math.sin(yaw);
    const nx = Math.sin(yaw), ny = -Math.cos(yaw);
    const hw = w * 0.5, hh = h * 0.5;
    const p0 = tx(cx - rx * hw, cy - ry * hw, cz - hh);
    const p1 = tx(cx + rx * hw, cy + ry * hw, cz - hh);
    const p2 = tx(cx + rx * hw, cy + ry * hw, cz + hh);
    const p3 = tx(cx - rx * hw, cy - ry * hw, cz + hh);
    const n3 = tx(nx, ny, 0);
    const t3 = tx(rx, ry, 0);
    const uvs: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]];
    const pts = [p0, p1, p2, p0, p2, p3];
    for (let i = 0; i < 6; i++) {
      this.pos.push(pts[i]![0], pts[i]![1], pts[i]![2]);
      this.uv.push(uvs[i]![0], uvs[i]![1]);
      this.nor.push(n3[0], n3[1], n3[2]);
      this.tan.push(t3[0], t3[1], t3[2]);
      this.seed.push(seed);
      this.room.push(lit, tint, depth);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute("aTan", new THREE.BufferAttribute(new Float32Array(this.tan), 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(new Float32Array(this.seed), 1));
    g.setAttribute("aRoom", new THREE.BufferAttribute(new Float32Array(this.room), 3));
    g.computeBoundingSphere();
    return g;
  }
}

// -------------------------------------------------------------------------------------------------
// Shaders nocturnes (légers, zéro allocation par image, 100 % conformes CSP)
// -------------------------------------------------------------------------------------------------

/** Silhouettes 3D proches et repères : lune + reflets lunaires sur zinc/ardoise + rebond chaud de la rue en bas + brume stratifiée. */
function makeNightSkylineMaterial(warmVariant: boolean): THREE.ShaderMaterial {
  const moon = AMBIANCES.rue.night.moon!;
  const mDir = new THREE.Vector3(...tx(...moon.from)).normalize();
  return new THREE.ShaderMaterial({
    uniforms: {
      uMoonDir: { value: mDir },
      uFogCol: { value: new THREE.Color(warmVariant ? 0x1a2236 : 0x15223a) },
      uWarmHorizon: { value: new THREE.Color(warmVariant ? 0x52392e : 0x362c30) },
      uBounce: { value: warmVariant ? 0.54 : 0.38 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute float aGloss;
      varying vec3 vCol;
      varying vec3 vNor;
      varying vec3 vWorld;
      varying float vGloss;
      void main() {
        vCol = color;
        vGloss = aGloss;
        vNor = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uMoonDir;
      uniform vec3 uFogCol;
      uniform vec3 uWarmHorizon;
      uniform float uBounce;
      varying vec3 vCol;
      varying vec3 vNor;
      varying vec3 vWorld;
      varying float vGloss;
      void main() {
        vec3 n = normalize(vNor);
        vec3 V = normalize(cameraPosition - vWorld);
        float ndl = max(dot(n, uMoonDir), 0.0);
        float skyAmt = 0.5 + 0.5 * n.y;
        // Préserve les couleurs architecturales des volets/pierres au 1er rang tout en restant nocturne
        vec3 base = mix(vec3(dot(vCol, vec3(0.3, 0.55, 0.15))), vCol, 0.62);
        vec3 lit = base * (mix(vec3(0.14, 0.17, 0.24), vec3(0.26, 0.34, 0.52), skyAmt) + vec3(0.42, 0.52, 0.72) * ndl);
        // Reflet spéculaire bleuté de la lune sur les toits en zinc / ardoise / verrières
        vec3 H = normalize(uMoonDir + V);
        float spec = pow(max(dot(n, H), 0.0), 22.0) * vGloss;
        lit += vec3(0.42, 0.56, 0.78) * spec * 0.55;
        // Rebond chaud des lampadaires sur le haut de la grande rue (z = 6..13 m, uniquement sur le 1er rang)
        float dist = length(vWorld - cameraPosition);
        float streetNear = 1.0 - smoothstep(26.0, 48.0, dist);
        float lowGlow = exp(-max(vWorld.y - 6.0, 0.0) * 0.18) * (1.0 - max(n.y, 0.0)) * streetNear;
        lit += base * vec3(0.95, 0.64, 0.34) * lowGlow * uBounce;
        // Brume aérienne stratifiée qui sépare le 1er rang des repères mi-distance (grue, clocher)
        // Il commence avant les premières façades : la ville reste un fond, moins net que la rue où l'on joue.
        float fogD = 0.22 + 0.78 * smoothstep(20.0, 90.0, dist);
        float hBand = exp(-max(vWorld.y - 4.0, 0.0) * 0.065);
        vec3 fogTint = mix(uFogCol, uWarmHorizon, hBand * 0.42);
        vec3 outCol = mix(lit, fogTint, fogD * 0.86);
        gl_FragColor = vec4(outCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Interior Mapping analytique 3D : rideaux plissés, lampe suspendue, étagère à livres, tableau, bascule on/off et silhouette qui passe. */
function makeInteriorWindowMaterial(timeU: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeU,
      uFogCol: { value: new THREE.Color(0x162238) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aTan;
      attribute float aSeed;
      attribute vec3 aRoom;
      varying vec2 vUv;
      varying vec3 vNor;
      varying vec3 vTan;
      varying vec3 vWorld;
      varying float vSeed;
      varying vec3 vRoom;
      void main() {
        vUv = uv;
        vNor = normalize(mat3(modelMatrix) * normal);
        vTan = normalize(mat3(modelMatrix) * aTan);
        vSeed = aSeed;
        vRoom = aRoom;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFogCol;
      varying vec2 vUv;
      varying vec3 vNor;
      varying vec3 vTan;
      varying vec3 vWorld;
      varying float vSeed;
      varying vec3 vRoom;

      float hash1(float x) { return fract(sin(x * 127.1 + 311.7) * 43758.5453); }

      void main() {
        vec3 N = normalize(vNor);
        vec3 T = normalize(vTan);
        vec3 B = normalize(cross(N, T));
        vec3 V = normalize(vWorld - cameraPosition);
        vec3 d = vec3(dot(V, T), dot(V, B), -dot(V, N));
        d.z = max(d.z, 0.16);

        float depth = vRoom.z; // 0.75 .. 1.35
        float tx = d.x > 0.001 ? (1.0 - vUv.x) / d.x : (d.x < -0.001 ? -vUv.x / d.x : 99.0);
        float ty = d.y > 0.001 ? (1.0 - vUv.y) / d.y : (d.y < -0.001 ? -vUv.y / d.y : 99.0);
        float tz = depth / d.z;
        float tHit = min(tz, min(tx, ty));
        vec3 p = vec3(vUv, 0.0) + d * tHit;

        // État allumé / éteint : quelques fenêtres basculent lentement (cycle 25-45 s)
        float baseLit = vRoom.x;
        float cycle = sin(uTime * (0.14 + 0.08 * hash1(vSeed + 3.0)) + vSeed * 6.283);
        float dynamicToggle = hash1(vSeed + 11.0) > 0.76 ? smoothstep(0.05, 0.35, cycle) : 1.0;
        float isLit = baseLit * dynamicToggle;

        float tint = vRoom.y;
        vec3 lampCol = tint < 0.62 ? vec3(1.00, 0.74, 0.40)
                     : tint < 0.86 ? vec3(0.92, 0.80, 0.56)
                     : vec3(0.48, 0.68, 0.94);
        vec3 wallHue = mix(vec3(0.76, 0.66, 0.54), vec3(0.52, 0.58, 0.64), hash1(vSeed + 19.0));

        vec3 roomCol = wallHue;
        if (abs(tHit - ty) < 0.002) {
          roomCol = d.y > 0.0 ? wallHue * 1.15 : wallHue * 0.38;
          // Plafonnier / abat-jour lumineux bien visible au plafond
          if (d.y > 0.0) {
            float cDist = length(p.xz - vec2(0.5, depth * 0.45));
            roomCol += lampCol * (exp(-cDist * cDist * 28.0) * 1.45 + smoothstep(0.14, 0.08, cDist) * 0.9);
          }
        } else if (abs(tHit - tx) < 0.002) {
          roomCol = wallHue * 0.72;
          // Étagères / bibliothèque avec tranches de livres sur les murs latéraux
          float sh = smoothstep(0.028, 0.008, abs(p.y - 0.64)) + smoothstep(0.028, 0.008, abs(p.y - 0.40)) + smoothstep(0.028, 0.008, abs(p.y - 0.18));
          float books = step(0.18, p.y) * step(p.y, 0.64) * step(0.2, fract(p.z * 9.0 + hash1(floor(p.y * 5.0) + vSeed)));
          roomCol *= (1.0 - clamp(sh * 0.55 + books * 0.22, 0.0, 0.7));
        } else {
          // Mur du fond : cône de lampe suspendue, tableau encadré + meuble bas + silhouette qui passe
          float lx = 0.35 + 0.30 * hash1(vSeed + 7.0);
          float backPool = 0.55 + 0.75 * exp(-length(vec2(p.x - lx, (p.y - 0.68) * 1.3)) * 2.6);
          roomCol = wallHue * backPool;
          // Lampe suspendue (fil + abat-jour visible devant le mur du fond)
          float cord = smoothstep(0.014, 0.004, abs(p.x - lx)) * step(0.76, p.y);
          float shade = step(abs(p.x - lx), 0.11 * (1.0 + (0.78 - p.y) * 2.5)) * step(0.68, p.y) * step(p.y, 0.78);
          roomCol = mix(roomCol, vec3(0.18, 0.14, 0.12), cord * 0.85);
          roomCol = mix(roomCol, lampCol * 1.55, shade);
          // Tableau encadré + étagère murale
          float pic = step(0.16, p.x) * step(p.x, 0.42) * step(0.42, p.y) * step(p.y, 0.70);
          float picIn = step(0.19, p.x) * step(p.x, 0.39) * step(0.45, p.y) * step(p.y, 0.67);
          if (hash1(vSeed + 29.0) > 0.35) {
            roomCol = mix(roomCol, vec3(0.20, 0.14, 0.10), (pic - picIn) * 0.85);
            roomCol = mix(roomCol, wallHue * 0.62, picIn * 0.65);
          }
          // Meuble bas / étagère de fond
          float desk = step(p.y, 0.24) * step(0.12, p.x) * step(p.x, 0.88);
          roomCol = mix(roomCol, vec3(0.24, 0.16, 0.11), desk * 0.75);
          // Silhouette humaine douce qui traverse la pièce sur ~30 % des fenêtres allumées
          if (hash1(vSeed + 41.0) > 0.68) {
            float sx = fract(uTime * 0.09 + vSeed * 0.37) * 1.6 - 0.3;
            float head = smoothstep(0.09, 0.05, length(vec2((p.x - sx) * 1.15, p.y - 0.56)));
            float torso = smoothstep(0.14, 0.08, abs(p.x - sx)) * smoothstep(0.50, 0.40, p.y) * smoothstep(0.05, 0.16, p.y);
            float sil = clamp(head + torso, 0.0, 1.0);
            roomCol *= (1.0 - sil * 0.78);
          }
        }

        // Occlusion douce vers le fond de la pièce
        roomCol *= mix(1.0, 0.56, clamp(p.z / depth, 0.0, 1.0));

        // Rideaux plissés verticaux (au plan de la vitre) ou store vénitien en haut
        float curW = 0.10 + hash1(vSeed + 53.0) * 0.22;
        float pleat = 0.85 + 0.15 * sin(vUv.x * 58.0);
        float curL = smoothstep(curW + 0.025, curW - 0.01, vUv.x);
        float curR = smoothstep(1.0 - curW - 0.025, 1.0 - curW + 0.01, vUv.x);
        float curMask = clamp(curL + curR, 0.0, 1.0);
        float blindH = hash1(vSeed + 67.0) > 0.62 ? (0.68 + 0.18 * hash1(vSeed + 71.0)) : 1.05;
        float slats = 0.75 + 0.25 * sin(vUv.y * 90.0);
        float blindMask = smoothstep(blindH - 0.015, blindH + 0.015, vUv.y);

        // Fenêtre éteinte : léger reflet bleu-argent de la lune sur la vitre
        float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 3.0);
        vec3 offGlass = vec3(0.03, 0.05, 0.085) + vec3(0.11, 0.16, 0.26) * fresnel;
        // Fenêtre allumée : rideaux translucides éclairés par derrière, luminance plafonnée pour ne jamais concurrencer la rue
        vec3 litRoom = roomCol * lampCol * 0.68;
        vec3 curCol = lampCol * vec3(0.45, 0.34, 0.26) * pleat;
        vec3 litGlass = mix(litRoom, curCol, curMask * 0.76);
        litGlass = mix(litGlass, lampCol * 0.18 * slats, blindMask * 0.82);
        vec3 col = mix(offGlass, litGlass, isLit);

        // Croisillons de fenêtre bois sombre
        float mullV = smoothstep(0.038, 0.016, abs(vUv.x - 0.5));
        float mullH = smoothstep(0.032, 0.014, abs(vUv.y - 0.58));
        float border = step(vUv.x, 0.055) + step(0.945, vUv.x) + step(vUv.y, 0.045) + step(0.955, vUv.y);
        col = mix(col, vec3(0.05, 0.06, 0.08), clamp(mullV + mullH + border, 0.0, 1.0));

        float dist = length(vWorld - cameraPosition);
        col = mix(col, uFogCol, (0.18 + 0.82 * smoothstep(20.0, 90.0, dist)) * 0.86);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Couronnes courbes cuites dans Blender (2048x512 haute / 1024x256 basse) : parallaxe profondeur + relief normal + reflets de lune + brume. */
function makeBlenderRingMaterial(
  colTex: THREE.Texture,
  ndTex: THREE.Texture | null,
  hazeStrength: number,
  parallaxStrength: number,
  uvRepeatX: number,
  warmVariant: boolean,
): THREE.ShaderMaterial {
  const moon = AMBIANCES.rue.night.moon!;
  const mDir = new THREE.Vector3(...tx(...moon.from)).normalize();
  return new THREE.ShaderMaterial({
    uniforms: {
      uCol: { value: colTex },
      uNd: { value: ndTex },
      uUseNd: { value: ndTex ? 1.0 : 0.0 },
      uMoonDir: { value: mDir },
      uHaze: { value: hazeStrength },
      uParallax: { value: parallaxStrength },
      uRepeatX: { value: uvRepeatX },
      uFogCol: { value: new THREE.Color(warmVariant ? 0x1a2236 : 0x15223a) },
      uWarmHorizon: { value: new THREE.Color(warmVariant ? 0x52392e : 0x362c30) },
    },
    side: THREE.BackSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vNormalW = normalize(-mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uCol;
      uniform sampler2D uNd;
      uniform float uUseNd;
      uniform vec3 uMoonDir;
      uniform float uHaze;
      uniform float uParallax;
      uniform float uRepeatX;
      uniform vec3 uFogCol;
      uniform vec3 uWarmHorizon;
      varying vec2 vUv;
      varying vec3 vWorld;
      varying vec3 vNormalW;

      void main() {
        // Pas de fract() : GL_REPEAT matériel préserve dFdx/dFdy et supprime toute couture verticale de mipmap
        vec2 uv = vec2(vUv.x * uRepeatX, vUv.y);
        vec3 N = normalize(vNormalW);
        vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N));
        vec3 B = vec3(0.0, 1.0, 0.0);
        vec3 V = normalize(cameraPosition - vWorld);

        vec2 pUv = uv;
        vec3 bakedN = N;
        float roofSlope = 0.0;
        if (uUseNd > 0.5) {
          vec3 nd = texture2D(uNd, uv).rgb;
          float depth = nd.b;
          float vx = clamp(dot(V, T), -0.65, 0.65);
          float vy = clamp(dot(V, B), -0.45, 0.45);
          pUv.x = uv.x - vx * (depth - 0.35) * uParallax;
          pUv.y = clamp(uv.y - vy * (depth - 0.35) * uParallax * 0.42, 0.002, 0.998);
          vec3 nd2 = texture2D(uNd, pUv).rgb;
          float nx = nd2.r * 2.0 - 1.0;
          float ny = nd2.g * 2.0 - 1.0;
          float nz = sqrt(max(0.05, 1.0 - nx * nx - ny * ny));
          bakedN = normalize(T * nx + B * ny + N * nz);
          roofSlope = smoothstep(0.25, 0.72, ny);
        }

        vec4 tex = texture2D(uCol, pUv);
        if (tex.a < 0.42) discard;

        // Relief nocturne + reflet bleuté de la lune sur les pans de toits inclinés
        float ndl = max(dot(bakedN, uMoonDir), 0.0);
        vec3 H = normalize(uMoonDir + V);
        float roofSpec = pow(max(dot(bakedN, H), 0.0), 18.0) * roofSlope;
        vec3 col = tex.rgb * (0.90 + 0.32 * ndl) + vec3(0.28, 0.38, 0.56) * roofSpec * 0.45;

        // Brume aérienne stratifiée qui détache nettement ce plan
        float hBand = exp(-max(vWorld.y - 4.0, 0.0) * 0.075);
        vec3 fogTint = mix(uFogCol, uWarmHorizon, hBand * 0.48);
        col = mix(col, fogTint, uHaze);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Dôme céleste nocturne : lune nette + double halo + nuages lents + bande urbaine + étoiles fines. */
function makeNightSkyDome(timeU: { value: number }, low: boolean, warmVariant: boolean): THREE.Mesh {
  const moon = AMBIANCES.rue.night.moon!;
  const mDir = new THREE.Vector3(...tx(...moon.from)).normalize();
  const geo = new THREE.SphereGeometry(128, low ? 20 : 32, low ? 12 : 18, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeU,
      uMoonDir: { value: mDir },
      uLow: { value: low ? 1.0 : 0.0 },
      uWarmGlow: { value: warmVariant ? 1.55 : 1.0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uMoonDir;
      uniform float uLow;
      uniform float uWarmGlow;
      varying vec3 vDir;

      float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(vec3(0.11, 0.16, 0.27), vec3(0.055, 0.095, 0.185), pow(min(1.0, h * 2.2), 0.85));
        col = mix(col, vec3(0.02, 0.035, 0.075), pow(max(0.0, h * 1.35 - 0.18), 1.1));
        col += vec3(0.16, 0.10, 0.07) * uWarmGlow * exp(-h * 9.0);

        float md = dot(d, uMoonDir);
        float haloWide = pow(max(0.0, md), 14.0) * 0.20;
        float haloTight = pow(max(0.0, md), 180.0) * 0.38;
        float disc = smoothstep(0.9990, 0.9995, md);
        col += vec3(0.48, 0.62, 0.88) * haloWide + vec3(0.76, 0.85, 1.0) * haloTight;
        col = mix(col, vec3(0.94, 0.96, 1.0), disc);

        if (uLow < 0.5 && h > 0.04) {
          vec2 cuv = d.xz / (h + 0.18) * 1.6 + vec2(uTime * 0.006, uTime * 0.002);
          float cl = vnoise(cuv) * 0.6 + vnoise(cuv * 2.3 + 4.1) * 0.4;
          float cloudBand = smoothstep(0.50, 0.82, cl) * smoothstep(0.04, 0.25, h) * smoothstep(0.92, 0.40, h);
          col = mix(col, vec3(0.15, 0.21, 0.34) + vec3(0.24, 0.30, 0.44) * haloWide * 3.0, cloudBand * 0.42);
          vec2 sg = d.xz / (h + 0.25) * 185.0;
          vec2 si = floor(sg), sf = fract(sg) - 0.5;
          float star = step(0.9945, hash2(si)) * smoothstep(0.20, 0.04, length(sf)) * smoothstep(0.28, 0.62, h) * (1.0 - cloudBand);
          col += vec3(0.62, 0.72, 0.90) * star * 0.45;
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(24, -2, -17);
  mesh.renderOrder = -9;
  mesh.name = "lointain-ciel";
  return mesh;
}

/**
 * Shader doux à billboards pour la vie lointaine (1 seul InstancedMesh) :
 *   type 0 = fumée de cheminée vaporeuse et progressive (zéro pastille !),
 *   type 1 = balise rouge de grue à halo doux,
 *   type 2 = silhouette d'oiseau nocturne à ailes courbes battantes,
 *   type 3 = lueur diffuse de phares lointains dans la brume.
 */
function makeSoftLiveMaterial(timeU: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: timeU },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 aMeta; // x=type (0..3), y=alpha, z=seed, w=size
      varying vec2 vUv;
      varying vec4 vMeta;
      varying vec3 vColor;
      void main() {
        vUv = uv;
        vMeta = aMeta;
        vColor = instanceColor;
        // Billboard sphérique centré sur la position de l'instance (colonne 3 d'instanceMatrix)
        vec3 center = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        float sx = length(instanceMatrix[0].xyz);
        float sy = length(instanceMatrix[1].xyz);
        vec3 wp = center + right * (position.x * sx) + up * (position.y * sy);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec4 vMeta;
      varying vec3 vColor;

      float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
      }

      void main() {
        vec2 q = vUv * 2.0 - 1.0;
        float r = length(q);
        float kind = vMeta.x;
        float alpha = 0.0;
        vec3 col = vColor;

        if (kind < 0.5) {
          // Fumée vaporeuse organique (double octave douce + fondu radial progressif, zéro disque dur)
          float n = vnoise(q * 2.4 + vec2(vMeta.z * 7.0, -uTime * 0.45)) * 0.65 + vnoise(q * 5.0 - vec2(uTime * 0.25, vMeta.z * 3.0)) * 0.35;
          float radial = pow(smoothstep(1.0, 0.0, r), 2.1);
          alpha = radial * smoothstep(0.22, 0.82, n) * vMeta.y;
        } else if (kind < 1.5) {
          // Balise rouge de grue (point fin + halo doux)
          float core = exp(-r * r * 24.0);
          float halo = exp(-r * r * 4.5) * 0.55;
          alpha = (core + halo) * vMeta.y;
          col = mix(vColor, vec3(1.0, 0.65, 0.55), core * 0.6);
        } else if (kind < 2.5) {
          // Oiseau nocturne en V souple qui bat lentement des ailes
          float flap = sin(uTime * 4.8 + vMeta.z * 6.0) * 0.22;
          float wingY = abs(q.x) * (0.28 + flap) - 0.14 * q.x * q.x;
          float thick = mix(0.11, 0.025, clamp(abs(q.x), 0.0, 1.0));
          float bird = smoothstep(thick, thick * 0.3, abs(q.y - wingY)) * step(abs(q.x), 0.92);
          alpha = bird * vMeta.y;
        } else {
          // Phares lointains très tamisés dans la brume du boulevard
          alpha = exp(-r * r * 6.0) * vMeta.y;
        }

        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

// -------------------------------------------------------------------------------------------------
// Constructeur du 1er rang 3D détaillé (niveau fond_immeuble_a/b/c, ZÉRO copie) + repères 2e rang
// -------------------------------------------------------------------------------------------------

interface LiveAnchors {
  chimneys: [number, number, number][];
  craneTip: [number, number, number];
  craneMast: [number, number, number];
}

function buildDetailedFirstRingAndLandmarks(includeFar3D: boolean): { solid: THREE.BufferGeometry; windows: THREE.BufferGeometry; anchors: LiveAnchors } {
  const rng = mulberry(20261224);
  const bag = new SkyBag();
  const win = new WindowBag();
  const anchors: LiveAnchors = { chimneys: [], craneTip: [12, 56, 32], craneMast: [12, 56, 36] };

  // Palettes architecturales riches (calquées sur l'harmonie fond_immeuble_a/b/c : pierre craie, ocre, brique, bleu-gris atelier)
  const wallPal = [0x9e9588, 0x988269, 0x7c574b, 0x77767a, 0x8d7b6b, 0x82848c];
  const roofPal = [0x3c485a, 0x2c3442, 0x643c32];
  // Ni vert, ni bleu canard : du brun, du gris et de la lie-de-vin, comme les devantures d'en bas.
  const shutterPal = [0x64574a, 0x4a4e5a, 0x454a54, 0x5e3f3a];
  const trimCol = 0x948c80;
  const gutterCol = 0x5c6674;
  const ironCol = 0x22262e;
  const chimCol = 0x6d473d;
  const potCol = 0x8a503a;
  const clothPal = [0xb6b2a8, 0x86423a, 0x9c8248];

  type Strip = { x0: number; y0: number; dx: number; dy: number; len: number; baseZ: number; yaw: number; gap?: [number, number] };
  const strips: Strip[] = [
    // Sud (y = -2.2, regarde +Y → yaw = PI) : haut de la grande rue bien sculpté
    { x0: 47.5, y0: -1.8, dx: -1, dy: 0, len: 47, baseZ: 6.2, yaw: Math.PI },
    // Nord (y = 37.2, regarde -Y → yaw = 0, trouée centrale [14.5..33.5] ouverte sur le square et la ville Blender !)
    { x0: 0.5, y0: 37.2, dx: 1, dy: 0, len: 47, baseZ: 4.8, yaw: 0, gap: [14.5, 33.5] },
    // Ouest (x = -2.6, regarde +X → yaw = PI/2)
    { x0: -2.6, y0: 2.0, dx: 0, dy: 1, len: 31, baseZ: 6.2, yaw: Math.PI / 2 },
    // Est (x = 50.6, regarde -X → yaw = -PI/2)
    { x0: 50.6, y0: 33.0, dx: 0, dy: -1, len: 31, baseZ: 6.2, yaw: -Math.PI / 2 },
  ];

  let bIdx = 0;
  let prevW = -1;
  let prevR = -1;
  for (const st of strips) {
    let u = 0;
    while (u < st.len - 1.5) {
      const w = Math.min(st.len - u, 5.8 + rng() * 3.0);
      const midU = u + w * 0.5;
      u += w;
      if (st.gap && midU > st.gap[0] && midU < st.gap[1]) continue;

      const wi = [0, 1, 2, 3, 4, 5].filter((k) => k !== prevW)[Math.floor(rng() * 5)]!;
      const ri = [0, 1, 2].filter((k) => k !== prevR)[Math.floor(rng() * 2)]!;
      prevW = wi; prevR = ri;
      const wCol = wallPal[wi]!;
      const rCol = roofPal[ri]!;
      const shCol = shutterPal[(bIdx + wi) % shutterPal.length]!;
      const isLoft = bIdx % 5 === 3;

      const hAbove = isLoft ? 5.6 + rng() * 2.2 : 5.4 + rng() * 5.2;
      const zTop = st.baseZ + hAbove;
      const depth = 5.4 + rng() * 2.4;
      const setback = rng() * 0.9;
      const nx = Math.sin(st.yaw), ny = -Math.cos(st.yaw);
      const cx = st.x0 + st.dx * midU - nx * (depth * 0.5 + setback);
      const cy = st.y0 + st.dy * midU - ny * (depth * 0.5 + setback);
      const faceX = cx + nx * (depth * 0.5);
      const faceY = cy + ny * (depth * 0.5);

      // Corps principal + chaînages d'angle + corniche débordante + chéneau zinc + descente d'eau
      bag.box(cx, cy, zTop * 0.5, w - 0.12, depth, zTop, wCol, st.yaw);
      for (const s of [-1, 1]) {
        const qx = faceX + st.dx * (s * (w * 0.5 - 0.24)) + nx * 0.04;
        const qy = faceY + st.dy * (s * (w * 0.5 - 0.24)) + ny * 0.04;
        bag.frontPlate(qx, qy, (st.baseZ + zTop) * 0.5, 0.36, zTop - st.baseZ, st.yaw, isLoft ? chimCol : trimCol, 1.04);
      }
      bag.box(faceX + nx * 0.14, faceY + ny * 0.14, zTop - 0.12, w + 0.1, 0.32, 0.24, trimCol, st.yaw);
      bag.box(faceX + nx * 0.30, faceY + ny * 0.30, zTop + 0.04, w + 0.14, 0.12, 0.12, gutterCol, st.yaw, 1.0, 0.8);
      // Gouttière verticale le long d'un angle
      bag.box(faceX - st.dx * (w * 0.5 - 0.12) + nx * 0.1, faceY - st.dy * (w * 0.5 - 0.12) + ny * 0.1, (st.baseZ + zTop) * 0.5, 0.09, 0.09, zTop - st.baseZ, gutterCol, st.yaw, 1.0, 0.7);

      const floors = Math.max(2, Math.floor((zTop - st.baseZ - 0.4) / 2.85));
      for (let fl = 1; fl < floors; fl++) {
        const bz = st.baseZ + fl * 2.85;
        bag.box(faceX + nx * 0.08, faceY + ny * 0.08, bz, w, 0.18, 0.15, trimCol, st.yaw);
      }

      if (isLoft) {
        // Atelier à grandes verrières (niveau fond_immeuble_c) + poulie de levage
        for (let fl = 0; fl < floors; fl++) {
          const fz = st.baseZ + 1.45 + fl * 2.85;
          for (const side of [-0.25, 0.25]) {
            const wx = faceX + st.dx * (side * w) + nx * 0.04;
            const wy = faceY + st.dy * (side * w) + ny * 0.04;
            const vw = w * 0.38;
            bag.frontPlate(wx - nx * 0.01, wy - ny * 0.01, fz, vw + 0.14, 2.02, st.yaw, ironCol);
            const lit = rng() < 0.24 ? 1 : 0;
            win.add(wx + nx * 0.02, wy + ny * 0.02, fz, vw, 1.88, st.yaw, bIdx * 23 + fl * 7 + (side > 0 ? 1 : 0), lit, rng(), 1.15);
          }
        }
        bag.box(faceX + nx * 0.25, faceY + ny * 0.25, zTop - 0.45, 0.14, 0.45, 0.14, ironCol, st.yaw);
      } else {
        const cols = Math.max(2, Math.floor((w - 1.0) / 1.95));
        for (let fl = 0; fl < floors; fl++) {
          const fz = st.baseZ + 1.45 + fl * 2.85;
          // Balcon filant ou individuel avec vrais barreaux en fer forgé !
          const hasBalc = fl === floors - 1 || (fl === 1 && bIdx % 2 === 0);
          if (hasBalc) {
            const bw = fl === floors - 1 ? w - 0.7 : w * 0.46;
            const bu = fl === floors - 1 ? 0 : (bIdx % 2 ? -w * 0.2 : w * 0.2);
            const bx = faceX + st.dx * bu;
            const by = faceY + st.dy * bu;
            bag.box(bx + nx * 0.30, by + ny * 0.30, fz - 0.92, bw, 0.60, 0.12, trimCol, st.yaw);
            bag.box(bx + nx * 0.56, by + ny * 0.56, fz - 0.18, bw, 0.05, 0.05, ironCol, st.yaw);
            const bars = Math.max(5, Math.min(12, Math.round(bw / 0.46)));
            for (let k = 0; k <= bars; k++) {
              const pu = -bw * 0.5 + (bw * k) / bars;
              bag.frontPlate(bx + st.dx * pu + nx * 0.56, by + st.dy * pu + ny * 0.56, fz - 0.54, 0.045, 0.72, st.yaw, ironCol);
            }
          }
          for (let c = 0; c < cols; c++) {
            const cu = -w * 0.5 + (c + 0.5) * (w / cols);
            const wx = faceX + st.dx * cu + nx * 0.04;
            const wy = faceY + st.dy * cu + ny * 0.04;
            // Appui + linteau pierre + volets ouverts colorés + fenêtre Interior Mapping 3D
            // Plus de fenêtres allumées au 1er rang de la grande rue (sud & est) pour la rendre vivante
            const litRate = st.yaw === Math.PI || st.yaw === -Math.PI / 2 ? 0.36 : 0.24;
            bag.box(wx + nx * 0.05, wy + ny * 0.05, fz - 0.86, 1.12, 0.16, 0.10, trimCol, st.yaw);
            bag.frontPlate(wx, wy, fz + 0.84, 1.12, 0.14, st.yaw, trimCol);
            const isLit = rng() < litRate ? 1 : 0;
            win.add(wx + nx * 0.01, wy + ny * 0.01, fz, 0.92, 1.56, st.yaw, bIdx * 17 + fl * 5 + c * 13 + 1, isLit, rng(), 0.78 + rng() * 0.55);
            if ((c + fl + bIdx) % 4 !== 0) {
              for (const s of [-1, 1]) {
                bag.frontPlate(wx + st.dx * (s * 0.64) + nx * 0.03, wy + st.dy * (s * 0.64) + ny * 0.03, fz, 0.34, 1.54, st.yaw, shCol);
              }
            }
          }
        }
        // Linge étendu sur une fenêtre haute (clin d'œil fond_immeuble_b, varié)
        if (bIdx % 4 === 1) {
          const lz = st.baseZ + 1.1 + (floors - 1) * 2.85;
          bag.box(faceX + nx * 0.32, faceY + ny * 0.32, lz + 0.35, 1.55, 0.025, 0.025, ironCol, st.yaw);
          for (let k = 0; k < 3; k++) {
            const lu = -0.45 + k * 0.45;
            bag.frontPlate(faceX + st.dx * lu + nx * 0.32, faceY + st.dy * lu + ny * 0.32, lz + 0.05, 0.32, 0.54, st.yaw, clothPal[(k + bIdx) % 3]!);
          }
        }
      }

      // Toitures variées avec reflets lunaires sur zinc/ardoise + lucarnes + lanterneau + citerne
      const roofStyle = isLoft ? 3 : (bIdx + Math.floor(rng() * 2)) % 3;
      let peakZ = zTop;
      if (roofStyle === 0) {
        const rh = 2.2 + rng() * 1.1;
        bag.mansard(cx, cy, zTop, w - 0.08, depth, rh, 0.95, rCol, st.yaw, 0.85);
        peakZ = zTop + rh;
        const dCount = Math.max(1, Math.floor((w - 1.2) / 2.4));
        for (let d = 0; d < dCount; d++) {
          const du = -w * 0.5 + (d + 0.5) * (w / dCount);
          const dx = faceX + st.dx * du - nx * 0.55;
          const dy = faceY + st.dy * du - ny * 0.55;
          bag.box(dx, dy, zTop + rh * 0.44, 1.02, 1.1, 1.38, trimCol, st.yaw);
          bag.box(dx, dy, zTop + rh * 0.44 + 0.74, 1.24, 1.26, 0.16, rCol, st.yaw, 1.0, 0.85);
          win.add(dx + nx * 0.57, dy + ny * 0.57, zTop + rh * 0.44, 0.66, 0.92, st.yaw, bIdx * 31 + d * 7 + 90, rng() < 0.25 ? 1 : 0, rng(), 0.75);
        }
      } else if (roofStyle === 1) {
        const rh = 2.0 + rng() * 1.4;
        bag.gable(cx, cy, zTop, w - 0.08, depth, rh, rCol, st.yaw, true, 0.55);
        peakZ = zTop + rh;
      } else if (roofStyle === 2) {
        const rh = 2.4 + rng() * 1.4;
        bag.gable(cx, cy, zTop, w - 0.08, depth, rh, rCol, st.yaw, false, 0.55);
        for (let k = 0; k < 3; k++) {
          bag.box(faceX - nx * 0.18, faceY - ny * 0.18, zTop + 0.5 + k * 0.82, (w - 0.45) * (1 - k * 0.25), 0.36, 0.86, wCol, st.yaw);
        }
        peakZ = zTop + rh;
      } else {
        // Atelier : toit zinc bas + lanterneau vitré + citerne bois sur pilotis
        bag.mansard(cx, cy, zTop, w - 0.08, depth, 0.9, 0.55, rCol, st.yaw, 0.85);
        bag.box(cx - st.dx * 1.1, cy - st.dy * 1.1, zTop + 1.25, 2.8, 1.5, 0.72, trimCol, st.yaw);
        bag.gable(cx - st.dx * 1.1, cy - st.dy * 1.1, zTop + 1.61, 3.0, 1.7, 0.65, 0x3f5b70, st.yaw, true, 0.95);
        bag.box(cx + st.dx * 1.5, cy + st.dy * 1.5, zTop + 2.05, 1.35, 1.35, 1.25, 0x6b4e38, st.yaw);
        bag.spire(cx + st.dx * 1.5, cy + st.dy * 1.5, zTop + 2.68, 0.95, 0.55, 6, rCol, 0.8);
        peakZ = zTop + 1.6;
      }

      // Cheminées brique + mitrons terre cuite + antennes TV
      for (let k = 0; k < 1 + (bIdx % 2); k++) {
        const chU = (rng() - 0.5) * w * 0.55;
        const chX = cx + st.dx * chU + nx * (rng() * 1.1);
        const chY = cy + st.dy * chU + ny * (rng() * 1.1);
        const chH = 1.2 + rng() * 1.2;
        bag.box(chX, chY, peakZ - 0.25 + chH * 0.5, 0.72, 0.52, chH, chimCol, st.yaw);
        bag.box(chX - st.dx * 0.18, chY - st.dy * 0.18, peakZ - 0.25 + chH + 0.18, 0.16, 0.16, 0.36, potCol, st.yaw);
        bag.box(chX + st.dx * 0.18, chY + st.dy * 0.18, peakZ - 0.25 + chH + 0.18, 0.16, 0.16, 0.36, potCol, st.yaw);
        if (anchors.chimneys.length < 4 && (st.yaw === 0 || st.yaw === -Math.PI / 2)) {
          anchors.chimneys.push([chX, chY, peakZ + chH + 0.3]);
        }
      }
      if (bIdx % 3 === 1) {
        const ax = cx + st.dx * ((rng() - 0.5) * w * 0.28);
        const ay = cy + st.dy * ((rng() - 0.5) * w * 0.28);
        bag.box(ax, ay, peakZ + 1.4, 0.055, 0.055, 2.9, ironCol, st.yaw);
        bag.box(ax, ay, peakZ + 2.4, 1.45, 0.045, 0.045, ironCol, st.yaw);
        bag.box(ax, ay, peakZ + 1.9, 1.0, 0.045, 0.045, ironCol, st.yaw);
      }
      bIdx++;
    }
  }

  // Arbres organiques à silhouettes découpées dans le square au nord (troncs effilés + houppiers polylobés, zéro cube vert)
  for (const [ax, ay, sc, tint] of [
    [18.0, 40.5, 1.05, 0x2d302b],
    [23.8, 43.0, 1.30, 0x34372f],
    [29.6, 41.0, 0.95, 0x282b27],
    [21.2, 47.8, 1.18, 0x2f322c],
    [27.2, 47.2, 1.10, 0x383a32],
  ] as const) {
    bag.spire(ax, ay, 0, 0.32 * sc, 5.2 * sc, 6, 0x3d2e26, 0);
    bag.crown(ax, ay, 4.9 * sc, 2.0 * sc, 1.9 * sc, 1.75 * sc, tint, ax * 0.7);
    bag.crown(ax + 0.85 * sc, ay - 0.4 * sc, 5.9 * sc, 1.45 * sc, 1.35 * sc, 1.3 * sc, tint + 0x050806, ax * 1.3);
    bag.crown(ax - 0.75 * sc, ay + 0.45 * sc, 5.4 * sc, 1.3 * sc, 1.25 * sc, 1.15 * sc, tint - 0x030403, ax * 2.1);
  }

  // Deuxième rang 3D : repères élancés (clocher + grue treillis) pour une vraie parallaxe avec la ville Blender derrière
  bag.box(31.8, 58.0, 11.5, 5.2, 5.2, 23.0, 0x5c6474);
  bag.box(31.8, 58.0, 24.5, 3.9, 3.9, 3.8, 0x4e5668);
  bag.spire(31.8, 58.0, 26.4, 2.15, 9.5, 8, 0x2c364a, 0.75);
  win.add(31.8, 55.35, 20.5, 1.5, 1.5, 0, 999, 1, 0.35, 0.5);

  const gx = 11.8, gy = 55.0;
  bag.box(gx - 0.55, gy, 15.0, 0.22, 0.22, 30.0, 0x3b4250);
  bag.box(gx + 0.55, gy, 15.0, 0.22, 0.22, 30.0, 0x3b4250);
  for (let z = 9; z <= 29; z += 3) bag.box(gx, gy, z, 1.3, 0.18, 0.14, 0x3b4250);
  bag.box(gx + 4.8, gy, 29.2, 20.0, 0.65, 0.8, 0x484f5e, 0.18, 1.0, 0.5);
  bag.box(gx - 5.2, gy, 28.8, 2.8, 1.2, 1.3, 0x2e3440, 0.18);
  bag.spire(gx, gy, 29.6, 0.75, 4.2, 4, 0x3b4250);
  anchors.craneMast = [gx, gy, 34.0];
  anchors.craneTip = [gx + 14.5 * Math.cos(0.18), gy + 14.5 * Math.sin(0.18), 29.9];

  if (includeFar3D) {
    const rFar = mulberry(918273);
    for (let k = 0; k < 28; k++) {
      const ang = (k / 28) * Math.PI * 2 + 0.1;
      const dist = 56 + rFar() * 34;
      const fx = 24 + Math.cos(ang) * dist;
      const fy = 17 + Math.sin(ang) * dist;
      const fw = 9 + rFar() * 9;
      const fh = 16 + rFar() * 18;
      bag.box(fx, fy, fh * 0.5, fw, 8, fh, k % 2 ? 0x323d52 : 0x283246, ang + Math.PI / 2);
      if (k % 3 === 0) bag.mansard(fx, fy, fh, fw, 8, 3.2, 1.2, 0x222a3a, ang + Math.PI / 2, 0.5);
      else if (k % 3 === 1) bag.gable(fx, fy, fh, fw, 8, 3.6, 0x222a3a, ang + Math.PI / 2, true, 0.4);
    }
  }

  return { solid: bag.build(), windows: win.build(), anchors };
}

// -------------------------------------------------------------------------------------------------
// Fabrique principale
// -------------------------------------------------------------------------------------------------

const TEX_BASE = "/textures/theheist/lointain";

function loadWebp(url: string, srgb: boolean): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(
      url,
      (t) => {
        t.wrapS = THREE.RepeatWrapping;
        t.wrapT = THREE.ClampToEdgeWrapping;
        t.anisotropy = 4;
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        resolve(t);
      },
      undefined,
      reject,
    );
  });
}

export async function buildRueLointain(mode: LointainMode, low: boolean): Promise<RueLointain> {
  const group = new THREE.Group();
  group.name = `lointain-rue-${mode}-${low ? "basse" : "haute"}`;
  const timeU = { value: 0 };
  const disposables: { dispose(): void }[] = [];
  const usedTextures: string[] = [];
  const warmVariant = mode === "hybride_chaud";

  const addRing = (r: number, h: number, yBase: number, segs: number, mat: THREE.ShaderMaterial, name: string, rotY = 0): void => {
    const geo = new THREE.CylinderGeometry(r, r, h, segs, 1, true);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(24, yBase + h * 0.5, -17);
    mesh.rotation.y = rotY;
    mesh.name = name;
    group.add(mesh);
    disposables.push(geo, mat);
  };

  // CRAN BAS (tous modes hybride/cartes) : 2 appels de dessin (couronne Blender 1024x256 bien cadrée + ciel/lune), zéro maquette 3D plate !
  if (low && mode !== "silhouettes") {
    const skyLow = makeNightSkyDome(timeU, true, warmVariant);
    group.add(skyLow);
    disposables.push(skyLow.geometry, skyLow.material as THREE.Material);

    const tLow = await loadWebp(`${TEX_BASE}/ville_basse_col.webp`, true);
    usedTextures.push("ville_basse_col.webp");
    disposables.push(tLow);
    // Rotation calibrée (0.72 rad) pour cadrer la grue et le clocher au centre de la vue terrasse sans bord coupé
    addRing(46, 26, 3.0, 28, makeBlenderRingMaterial(tLow, null, 0.34, 0, 2, warmVariant), "ring-blender-basse", 0.72);

    return {
      group,
      update(): void {},
      setTime(t: number): void { timeU.value = t; },
      stats(): LointainStats {
        let calls = 0, triangles = 0;
        group.traverse((o) => {
          if (o instanceof THREE.Mesh && o.visible) {
            calls++;
            const g = o.geometry;
            triangles += g.index ? g.index.count / 3 : (g.attributes.position?.count ?? 0) / 3;
          }
        });
        return { mode, low, calls, triangles: Math.round(triangles), textures: usedTextures };
      },
      dispose(): void { for (const d of disposables) d.dispose(); },
    };
  }

  // CRAN HAUT (ou mode silhouettes seul) : dôme ciel nocturne + lune + nuages
  const skyDome = makeNightSkyDome(timeU, low, warmVariant);
  group.add(skyDome);
  disposables.push(skyDome.geometry, skyDome.material as THREE.Material);

  if (mode === "cartes") {
    const [tMid, tNd, tFar] = await Promise.all([
      loadWebp(`${TEX_BASE}/ville_mid_col.webp`, true),
      loadWebp(`${TEX_BASE}/ville_mid_nd.webp`, false),
      loadWebp(`${TEX_BASE}/ville_far_col.webp`, true),
    ]);
    usedTextures.push("ville_mid_col.webp", "ville_mid_nd.webp", "ville_far_col.webp");
    disposables.push(tMid, tNd, tFar);
    addRing(35, 20, 4.0, 32, makeBlenderRingMaterial(tMid, tNd, 0.22, 0.024, 2, false), "ring-proche");
    addRing(58, 30, 3.0, 32, makeBlenderRingMaterial(tMid, tNd, 0.46, 0.018, 3, false), "ring-mid");
    addRing(92, 42, 2.0, 32, makeBlenderRingMaterial(tFar, null, 0.66, 0.0, 3, false), "ring-far");
  }

  let anchors: LiveAnchors | null = null;
  if (mode === "silhouettes" || mode === "hybride" || mode === "hybride_chaud") {
    const built = buildDetailedFirstRingAndLandmarks(mode === "silhouettes");
    anchors = built.anchors;
    const solidMat = makeNightSkylineMaterial(warmVariant);
    const solidMesh = new THREE.Mesh(built.solid, solidMat);
    solidMesh.name = "lointain-silhouettes-3d";
    group.add(solidMesh);
    disposables.push(built.solid, solidMat);

    if (!low) {
      const winMat = makeInteriorWindowMaterial(timeU);
      const winMesh = new THREE.Mesh(built.windows, winMat);
      winMesh.name = "lointain-fenetres-interieur";
      group.add(winMesh);
      disposables.push(built.windows, winMat);
    } else {
      built.windows.dispose();
    }

    if (mode === "hybride" || mode === "hybride_chaud") {
      const [tMid, tNd, tFar] = await Promise.all([
        loadWebp(`${TEX_BASE}/ville_mid_col.webp`, true),
        loadWebp(`${TEX_BASE}/ville_mid_nd.webp`, false),
        loadWebp(`${TEX_BASE}/ville_far_col.webp`, true),
      ]);
      usedTextures.push("ville_mid_col.webp", "ville_mid_nd.webp", "ville_far_col.webp");
      disposables.push(tMid, tNd, tFar);
      addRing(62, 32, 3.0, 32, makeBlenderRingMaterial(tMid, tNd, 0.40, 0.020, 3, warmVariant), "ring-hybride-mid");
      addRing(94, 44, 2.0, 32, makeBlenderRingMaterial(tFar, null, 0.64, 0.0, 3, warmVariant), "ring-hybride-far");
    }
  }

  // Petits mouvements lointains à billboards doux (fumée vaporeuse sans pastille, balises, oiseaux, phares lointains)
  let liveMesh: THREE.InstancedMesh | null = null;
  let metaAttr: THREE.InstancedBufferAttribute | null = null;
  const liveCount = 18; // 10 volutes de fumée douce + 2 balises grue + 4 oiseaux + 2 phares lointains
  if (!low && anchors) {
    const liveGeo = new THREE.PlaneGeometry(1, 1);
    const metaArr = new Float32Array(liveCount * 4);
    metaAttr = new THREE.InstancedBufferAttribute(metaArr, 4);
    liveGeo.setAttribute("aMeta", metaAttr);
    const liveMat = makeSoftLiveMaterial(timeU);
    liveMesh = new THREE.InstancedMesh(liveGeo, liveMat, liveCount);
    liveMesh.name = "lointain-vie";
    liveMesh.frustumCulled = false;
    liveMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(liveCount * 3), 3);
    for (let i = 0; i < 10; i++) {
      liveMesh.setColorAt(i, cTmp.setHex(0x6c7d96));
      metaAttr.setXYZW(i, 0, 0.22, i * 0.37, 1);
    }
    for (let i = 10; i < 12; i++) {
      liveMesh.setColorAt(i, cTmp.setHex(0xe83b2e));
      metaAttr.setXYZW(i, 1, 0.85, i, 1);
    }
    for (let i = 12; i < 16; i++) {
      liveMesh.setColorAt(i, cTmp.setHex(0x0c111c));
      metaAttr.setXYZW(i, 2, 0.72, i * 0.7, 1);
    }
    for (let i = 16; i < 18; i++) {
      liveMesh.setColorAt(i, cTmp.setHex(0xb8935c));
      metaAttr.setXYZW(i, 3, 0.28, i, 1);
    }
    liveMesh.instanceColor.needsUpdate = true;
    group.add(liveMesh);
    disposables.push(liveGeo, liveMat, liveMesh);
  }

  const poseLive = (t: number): void => {
    if (!liveMesh || !metaAttr || !anchors) return;
    if (gentle()) {
      liveMesh.visible = false;
      return;
    }
    liveMesh.visible = true;
    const ch = anchors.chimneys.length ? anchors.chimneys : ([[20, 39, 16]] as [number, number, number][]);
    // 0..9 : fumée vaporeuse très douce qui se dilate et s'efface en montant
    for (let i = 0; i < 10; i++) {
      const src = ch[i % ch.length]!;
      const p = (t * 0.12 + i * 0.1) % 1;
      vTmp.set(...tx(src[0] + p * 3.2 + Math.sin(t * 0.7 + i) * 0.45, src[1] + p * 1.1, src[2] + p * 5.8));
      const sc = 1.4 + p * 4.4;
      sTmp.set(sc, sc * 0.85, 1);
      liveMesh.setMatrixAt(i, mTmp.compose(vTmp, qTmp.identity(), sTmp));
      const fade = Math.sin(p * Math.PI) * (1.0 - p * 0.55);
      metaAttr.setY(i, 0.24 * fade);
    }
    // 10..11 : balises rouges lentes sur la grue
    const pulse = 0.45 + 0.55 * Math.sin(t * 2.4);
    vTmp.set(...tx(...anchors.craneMast));
    sTmp.set(0.9, 0.9, 1);
    liveMesh.setMatrixAt(10, mTmp.compose(vTmp, qTmp.identity(), sTmp));
    metaAttr.setY(10, 0.9 * pulse);
    vTmp.set(...tx(...anchors.craneTip));
    sTmp.set(0.75, 0.75, 1);
    liveMesh.setMatrixAt(11, mTmp.compose(vTmp, qTmp.identity(), sTmp));
    metaAttr.setY(11, 0.78 * pulse);
    // 12..15 : oiseaux nocturnes planant haut au-dessus du square
    for (let i = 0; i < 4; i++) {
      const a = t * 0.20 + i * 0.42;
      vTmp.set(...tx(24 + Math.cos(a) * (15 + i * 2.5), 48 + Math.sin(a) * 9, 20 + i * 1.4 + Math.sin(t * 2.1 + i) * 0.35));
      sTmp.set(1.15, 0.65, 1);
      liveMesh.setMatrixAt(12 + i, mTmp.compose(vTmp, qTmp.identity(), sTmp));
    }
    // 16..17 : phares lointains tamisés derrière le square (y = 66, hors jeu)
    for (let i = 0; i < 2; i++) {
      const p = (t * 0.08 + i * 0.5) % 1;
      vTmp.set(...tx(-10 + p * 70, 66, 3.0));
      sTmp.set(2.4, 1.0, 1);
      liveMesh.setMatrixAt(16 + i, mTmp.compose(vTmp, qTmp.identity(), sTmp));
    }
    liveMesh.instanceMatrix.needsUpdate = true;
    metaAttr.needsUpdate = true;
  };
  poseLive(0);

  return {
    group,
    update(sec: number): void {
      if (gentle() || low) return;
      timeU.value += sec;
      poseLive(timeU.value);
    },
    setTime(t: number): void {
      timeU.value = t;
      poseLive(t);
    },
    stats(): LointainStats {
      let calls = 0;
      let triangles = 0;
      group.traverse((o) => {
        if (o instanceof THREE.Mesh && o.visible) {
          calls++;
          const g = o.geometry;
          const baseTris = g.index ? g.index.count / 3 : (g.attributes.position?.count ?? 0) / 3;
          triangles += o instanceof THREE.InstancedMesh ? baseTris * o.count : baseTris;
        }
      });
      return { mode, low, calls, triangles: Math.round(triangles), textures: usedTextures };
    },
    dispose(): void {
      for (const d of disposables) d.dispose();
    },
  };
}
