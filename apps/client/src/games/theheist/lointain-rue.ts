import * as THREE from "three";
import { AMBIANCES } from "./ambiance.js";

/*
 * Prototype de lointain nocturne pour la rue marchande (sans remplacer fonds.ts).
 * Compare trois approches sur les mêmes points de vue :
 *   - "cartes"      : ville détaillée cuite dans Blender (WebP couleur + normale/profondeur) sur plans courbes à parallaxe
 *   - "silhouettes" : vraies silhouettes 3D variées sur 3 distances + fenêtres à faux intérieur 3D + brume/lune + vie
 *   - "hybride"     : silhouettes 3D proches + fenêtres à faux intérieur 3D + couronnes Blender mi-distance/horizon + brume/lune + vie
 *
 * Budgets visés :
 *   - Cran haut : ≤ 6 appels de dessin, ≤ 25 000 triangles, ≤ 600 Ko (WebP externes, zéro blob:/WASM)
 *   - Cran bas  : ≤ 2 appels de dessin, ≤ 4 000 triangles, ≤ 150 Ko (animations coupées)
 * Règle de jeu : aucune interaction avec le champ lumineux des joueurs ; luminances lointaines plafonnées.
 */

export type LointainMode = "cartes" | "silhouettes" | "hybride";

export interface LointainStats {
  mode: LointainMode;
  low: boolean;
  calls: number;
  triangles: number;
  textures: string[];
}

export interface RueLointain {
  readonly group: THREE.Group;
  update(sec: number): void;
  setTime(t: number): void;
  stats(): LointainStats;
  dispose(): void;
}

const CALM = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
const gentle = (): boolean => !!CALM?.matches;

/** Coordonnées jeu (x est, y nord, z haut) → Three.js (x, z, -y). */
const tx = (x: number, y: number, z: number): [number, number, number] => [x, z, -y];

/** Générateur déterministe (Mulberry32) : aucune copie entre deux immeubles voisins. */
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
const UP = new THREE.Vector3(0, 1, 0);

/** Collecteur léger de géométrie 3D à couleurs par sommet (1 seul appel de dessin). */
class SkyBag {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];

  quad(a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number], hex: number, shade = 1): void {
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
    }
  }

  tri(a: [number, number, number], b: [number, number, number], c: [number, number, number], hex: number, shade = 1): void {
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
    }
  }

  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, hex: number, yaw = 0, shade = 1): void {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const co = Math.cos(yaw), si = Math.sin(yaw);
    const pt = (lx: number, ly: number, lz: number): [number, number, number] => tx(cx + lx * co - ly * si, cy + lx * si + ly * co, cz + lz);
    const p000 = pt(-hx, -hy, -hz), p100 = pt(hx, -hy, -hz), p110 = pt(hx, hy, -hz), p010 = pt(-hx, hy, -hz);
    const p001 = pt(-hx, -hy, hz), p101 = pt(hx, -hy, hz), p111 = pt(hx, hy, hz), p011 = pt(-hx, hy, hz);
    this.quad(p000, p100, p101, p001, hex, shade);
    this.quad(p100, p110, p111, p101, hex, shade * 0.96);
    this.quad(p110, p010, p011, p111, hex, shade * 0.92);
    this.quad(p010, p000, p001, p011, hex, shade * 0.96);
    this.quad(p001, p101, p111, p011, hex, shade * 1.06);
  }

  mansard(cx: number, cy: number, z0: number, sx: number, sy: number, h: number, inset: number, hex: number, yaw = 0): void {
    const hx = sx * 0.5, hy = sy * 0.5;
    const ix = Math.max(0.3, hx - inset), iy = Math.max(0.3, hy - inset);
    const co = Math.cos(yaw), si = Math.sin(yaw);
    const pt = (lx: number, ly: number, lz: number): [number, number, number] => tx(cx + lx * co - ly * si, cy + lx * si + ly * co, lz);
    const b0 = pt(-hx, -hy, z0), b1 = pt(hx, -hy, z0), b2 = pt(hx, hy, z0), b3 = pt(-hx, hy, z0);
    const t0 = pt(-ix, -iy, z0 + h), t1 = pt(ix, -iy, z0 + h), t2 = pt(ix, iy, z0 + h), t3 = pt(-ix, iy, z0 + h);
    this.quad(b0, b1, t1, t0, hex, 1.0);
    this.quad(b1, b2, t2, t1, hex, 0.95);
    this.quad(b2, b3, t3, t2, hex, 0.9);
    this.quad(b3, b0, t0, t3, hex, 0.95);
    this.quad(t0, t1, t2, t3, hex, 1.08);
  }

  gable(cx: number, cy: number, z0: number, sx: number, sy: number, h: number, hex: number, yaw = 0, ridgeAlongX = true): void {
    const hx = sx * 0.5, hy = sy * 0.5;
    const co = Math.cos(yaw), si = Math.sin(yaw);
    const pt = (lx: number, ly: number, lz: number): [number, number, number] => tx(cx + lx * co - ly * si, cy + lx * si + ly * co, lz);
    const b0 = pt(-hx, -hy, z0), b1 = pt(hx, -hy, z0), b2 = pt(hx, hy, z0), b3 = pt(-hx, hy, z0);
    if (ridgeAlongX) {
      const r0 = pt(-hx, 0, z0 + h), r1 = pt(hx, 0, z0 + h);
      this.quad(b0, b1, r1, r0, hex, 1.02);
      this.quad(b2, b3, r0, r1, hex, 0.92);
      this.tri(b0, r0, b3, hex, 0.96);
      this.tri(b1, b2, r1, hex, 0.96);
    } else {
      const r0 = pt(0, -hy, z0 + h), r1 = pt(0, hy, z0 + h);
      this.quad(b0, r0, r1, b3, hex, 0.98);
      this.quad(b1, b2, r1, r0, hex, 0.94);
      this.tri(b0, b1, r0, hex, 1.0);
      this.tri(b2, b3, r1, hex, 0.9);
    }
  }

  spire(cx: number, cy: number, z0: number, r: number, h: number, segs: number, hex: number): void {
    const tip = tx(cx, cy, z0 + h);
    for (let k = 0; k < segs; k++) {
      const a0 = (k / segs) * Math.PI * 2;
      const a1 = ((k + 1) / segs) * Math.PI * 2;
      const p0 = tx(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, z0);
      const p1 = tx(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, z0);
      this.tri(p0, p1, tip, hex, 0.94 + 0.08 * Math.cos(a0));
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.col), 3));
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

  /** Ajoute une fenêtre orientée selon `yaw` (normale sortante = (sin(yaw), -cos(yaw)) en jeu → vers -Y si yaw=0). */
  add(cx: number, cy: number, cz: number, w: number, h: number, yaw: number, seed: number, lit: number, tint: number, depth: number): void {
    // Repère local de la façade : right = (cos yaw, sin yaw, 0), up = (0, 0, 1), out = (sin yaw, -cos yaw, 0)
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
// Shaders dédiés (légers, zéro allocation par image, conformes CSP)
// -------------------------------------------------------------------------------------------------

/** Matériau des silhouettes 3D nocturnes : lune bleutée + rebond chaud urbain + brume stratifiée par distance et hauteur. */
function makeNightSkylineMaterial(): THREE.ShaderMaterial {
  const moon = AMBIANCES.rue.night.moon!;
  const mDir = new THREE.Vector3(...tx(...moon.from)).normalize();
  return new THREE.ShaderMaterial({
    uniforms: {
      uMoonDir: { value: mDir },
      uFogCol: { value: new THREE.Color(0x162238) },
      uWarmHorizon: { value: new THREE.Color(0x3b2f2d) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      varying vec3 vCol;
      varying vec3 vNor;
      varying vec3 vWorld;
      void main() {
        vCol = color;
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
      varying vec3 vCol;
      varying vec3 vNor;
      varying vec3 vWorld;
      void main() {
        vec3 n = normalize(vNor);
        // Éclairage nocturne sobre (calibré pour ne jamais concurrencer la rue)
        float ndl = max(dot(n, uMoonDir), 0.0);
        float skyAmt = 0.5 + 0.5 * n.y;
        vec3 base = mix(vec3(dot(vCol, vec3(0.3, 0.55, 0.15))), vCol, 0.72);
        vec3 lit = base * (mix(vec3(0.09, 0.12, 0.19), vec3(0.19, 0.26, 0.42), skyAmt) + vec3(0.30, 0.38, 0.56) * ndl);
        // Légère lueur chaude venant de la ville en bas des façades
        float lowGlow = exp(-max(vWorld.y - 5.0, 0.0) * 0.16) * (1.0 - max(n.y, 0.0));
        lit += base * vec3(0.22, 0.14, 0.08) * lowGlow;
        // Brume aérienne stratifiée qui sépare nettement proche / mi-distance / horizon
        float dist = length(vWorld - cameraPosition);
        float fogD = smoothstep(24.0, 102.0, dist);
        float hBand = exp(-max(vWorld.y - 4.0, 0.0) * 0.065);
        vec3 fogTint = mix(uFogCol, uWarmHorizon, hBand * 0.38);
        vec3 outCol = mix(lit, fogTint, fogD * 0.88);
        gl_FragColor = vec4(outCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Shader d'Interior Mapping analytique 3D : faux intérieurs en profondeur, uniques par fenêtre, lumières & ombres vivantes. */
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
        // Rayon vue dans le repère de la pièce virtuelle (x,y dans [0,1], z dans [0, depth])
        vec3 V = normalize(vWorld - cameraPosition);
        vec3 d = vec3(dot(V, T), dot(V, B), -dot(V, N));
        // Évite toute singularité en incidence rasante
        d.z = max(d.z, 0.14);

        float depth = vRoom.z; // 0.65 .. 1.35 (profondeur de la pièce)
        // Intersection analytique avec la boîte [0..1] x [0..1] x [0..depth]
        float tx = d.x > 0.001 ? (1.0 - vUv.x) / d.x : (d.x < -0.001 ? -vUv.x / d.x : 99.0);
        float ty = d.y > 0.001 ? (1.0 - vUv.y) / d.y : (d.y < -0.001 ? -vUv.y / d.y : 99.0);
        float tz = depth / d.z;
        float tHit = min(tz, min(tx, ty));
        vec3 p = vec3(vUv, 0.0) + d * tHit;

        // État allumé / éteint avec bascule lente sur quelques fenêtres
        float baseLit = vRoom.x;
        float cycle = sin(uTime * (0.09 + 0.08 * hash1(vSeed + 3.0)) + vSeed * 6.283);
        float dynamicToggle = hash1(vSeed + 11.0) > 0.78 ? smoothstep(0.15, 0.45, cycle) : 1.0;
        float isLit = baseLit * dynamicToggle;

        // Palette de pièce unique par fenêtre (chaud ambré, lampe douce, salon pâle, lueur TV discrète)
        float tint = vRoom.y;
        vec3 lampCol = tint < 0.55 ? vec3(0.92, 0.64, 0.34)
                     : tint < 0.82 ? vec3(0.84, 0.72, 0.50)
                     : vec3(0.42, 0.58, 0.80);
        // Teinte de mur unique par graine
        vec3 wallHue = mix(vec3(0.68, 0.60, 0.52), vec3(0.46, 0.52, 0.58), hash1(vSeed + 19.0));

        // Shading intérieur de la boîte 3D (plafond plus clair, sol plus sombre, mur du fond avec cadre/étagère)
        vec3 roomCol = wallHue;
        if (abs(tHit - ty) < 0.002) {
          roomCol = d.y > 0.0 ? wallHue * 1.18 : wallHue * 0.45; // Plafond vs sol
          // Plafonnier doux au centre du plafond
          if (d.y > 0.0) {
            float cDist = length(p.xz - vec2(0.5, depth * 0.5));
            roomCol += lampCol * exp(-cDist * cDist * 14.0) * 0.75;
          }
        } else if (abs(tHit - tx) < 0.002) {
          roomCol = wallHue * 0.78; // Murs latéraux
          // Étagère / plinthe sur mur latéral
          float shelf = smoothstep(0.02, 0.0, abs(p.y - 0.55)) + smoothstep(0.02, 0.0, abs(p.y - 0.28));
          roomCol *= (1.0 - shelf * 0.35);
        } else {
          // Mur du fond : tableau / bibliothèque / dégradé de lampe
          float backGlow = 0.65 + 0.45 * exp(-length(p.xy - vec2(0.35 + 0.3 * hash1(vSeed + 7.0), 0.62)) * 2.4);
          roomCol = wallHue * backGlow;
          float frame = step(0.35, p.x) * step(p.x, 0.68) * step(0.42, p.y) * step(p.y, 0.76);
          if (hash1(vSeed + 29.0) > 0.45) roomCol = mix(roomCol, wallHue * 0.52, frame * 0.55);
          // Ombre douce d'un occupant qui passe sur ~15 % des fenêtres allumées
          if (hash1(vSeed + 41.0) > 0.84) {
            float sx = fract(uTime * 0.07 + vSeed) * 1.8 - 0.4;
            float sil = exp(-pow((p.x - sx) * 5.2, 2.0)) * smoothstep(0.76, 0.45, p.y);
            roomCol *= (1.0 - sil * 0.68);
          }
        }

        // Assombrissement progressif vers le fond (AO de la pièce)
        roomCol *= mix(1.0, 0.58, clamp(p.z / depth, 0.0, 1.0));

        // Rideaux / stores tirés différemment selon la fenêtre
        float curW = hash1(vSeed + 53.0) * 0.28;
        float curMask = smoothstep(curW + 0.03, curW, vUv.x) + smoothstep(1.0 - curW - 0.03, 1.0 - curW, vUv.x);
        float blindH = hash1(vSeed + 67.0) > 0.65 ? (0.72 + 0.18 * hash1(vSeed + 71.0)) : 1.05;
        float blindMask = smoothstep(blindH - 0.02, blindH + 0.02, vUv.y);
        float shadeCurtain = clamp(curMask * 0.58 + blindMask * 0.65, 0.0, 0.82);

        // Fenêtre éteinte : léger reflet bleu nuit du ciel sur le carreau
        float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 3.0);
        vec3 offGlass = vec3(0.03, 0.045, 0.075) + vec3(0.08, 0.12, 0.20) * fresnel;
        // Fenêtre allumée : luminance volontairement mesurée (≤ 0.48) pour ne jamais concurrencer la rue
        vec3 litGlass = roomCol * lampCol * (0.44 * (1.0 - shadeCurtain * 0.72));
        vec3 col = mix(offGlass, litGlass, isLit);

        // Meneaux (croisillons fins de fenêtre)
        float mullV = smoothstep(0.035, 0.015, abs(vUv.x - 0.5));
        float mullH = smoothstep(0.03, 0.012, abs(vUv.y - 0.58));
        float border = step(vUv.x, 0.05) + step(0.95, vUv.x) + step(vUv.y, 0.04) + step(0.96, vUv.y);
        float frameMask = clamp(mullV + mullH + border, 0.0, 1.0);
        col = mix(col, vec3(0.045, 0.055, 0.075), frameMask);

        float dist = length(vWorld - cameraPosition);
        float fogD = smoothstep(26.0, 102.0, dist);
        col = mix(col, uFogCol, fogD * 0.82);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Shader des couronnes courbes cuites dans Blender : parallaxe par profondeur + relief normal sous lune + brume nocturne. */
function makeBlenderRingMaterial(
  colTex: THREE.Texture,
  ndTex: THREE.Texture | null,
  hazeStrength: number,
  parallaxStrength: number,
  uvRepeatX: number,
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
      uFogCol: { value: new THREE.Color(0x162238) },
      uWarmHorizon: { value: new THREE.Color(0x3a2e2c) },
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
        // Normale tournée vers l'intérieur du cylindre (vers la rue)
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
        vec2 uv = vec2(fract(vUv.x * uRepeatX), vUv.y);
        vec3 N = normalize(vNormalW);
        vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N));
        vec3 B = vec3(0.0, 1.0, 0.0);
        vec3 V = normalize(cameraPosition - vWorld);

        vec2 pUv = uv;
        vec3 bakedN = N;
        if (uUseNd > 0.5) {
          vec3 nd = texture2D(uNd, uv).rgb;
          float depth = nd.b; // 0 = immeuble proche, 1 = immeuble en retrait
          // Parallaxe bornée : les immeubles arrière glissent subtilement quand on court ou saute
          float vx = clamp(dot(V, T), -0.65, 0.65);
          float vy = clamp(dot(V, B), -0.45, 0.45);
          pUv.x = fract(uv.x - vx * (depth - 0.35) * uParallax);
          pUv.y = clamp(uv.y - vy * (depth - 0.35) * uParallax * 0.45, 0.002, 0.998);
          vec3 nd2 = texture2D(uNd, pUv).rgb;
          float nx = nd2.r * 2.0 - 1.0;
          float ny = nd2.g * 2.0 - 1.0;
          float nz = sqrt(max(0.05, 1.0 - nx * nx - ny * ny));
          bakedN = normalize(T * nx + B * ny + N * nz);
        }

        vec4 tex = texture2D(uCol, pUv);
        if (tex.a < 0.42) discard;

        // Relief nocturne subtil sous la lune (amplifie les pans de toits et lucarnes)
        float ndl = max(dot(bakedN, uMoonDir), 0.0);
        vec3 col = tex.rgb * (0.86 + 0.34 * ndl);

        // Brume stratifiée : sépare nettement ce plan des immeubles proches et du ciel
        float hBand = exp(-max(vWorld.y - 4.0, 0.0) * 0.075);
        vec3 fogTint = mix(uFogCol, uWarmHorizon, hBand * 0.45);
        col = mix(col, fogTint, uHaze);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Dôme céleste nocturne enrichi : lune nette + double halo atmosphérique + bande urbaine chaude + nuages discrets. */
function makeNightSkyDome(timeU: { value: number }, low: boolean): THREE.Mesh {
  const moon = AMBIANCES.rue.night.moon!;
  const mDir = new THREE.Vector3(...tx(...moon.from)).normalize();
  const geo = new THREE.SphereGeometry(128, low ? 20 : 32, low ? 12 : 18, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeU,
      uMoonDir: { value: mDir },
      uLow: { value: low ? 1.0 : 0.0 },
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
        // Dégradé nocturne profond (zénith bleu nuit -> mi-ciel ardoise -> horizon brumeux + halo urbain chaud très doux)
        vec3 col = mix(vec3(0.11, 0.16, 0.27), vec3(0.06, 0.10, 0.19), pow(min(1.0, h * 2.2), 0.85));
        col = mix(col, vec3(0.02, 0.035, 0.08), pow(max(0.0, h * 1.35 - 0.18), 1.1));
        // Lueur urbaine sodium très discrète au ras des toits (sépare les silhouettes lointaines)
        col += vec3(0.16, 0.10, 0.07) * exp(-h * 9.5);

        // Lune pleine légèrement voilée + double halo atmosphérique
        float md = dot(d, uMoonDir);
        float haloWide = pow(max(0.0, md), 14.0) * 0.18;
        float haloTight = pow(max(0.0, md), 180.0) * 0.35;
        float disc = smoothstep(0.9990, 0.9995, md);
        col += vec3(0.48, 0.62, 0.88) * haloWide + vec3(0.75, 0.84, 1.0) * haloTight;
        col = mix(col, vec3(0.92, 0.94, 0.98), disc);

        // Voiles de nuages nocturnes lents + étoiles discrètes (cran haut uniquement)
        if (uLow < 0.5 && h > 0.04) {
          vec2 cuv = d.xz / (h + 0.18) * 1.6 + vec2(uTime * 0.006, uTime * 0.002);
          float cl = vnoise(cuv) * 0.6 + vnoise(cuv * 2.3 + 4.1) * 0.4;
          float cloudBand = smoothstep(0.52, 0.82, cl) * smoothstep(0.04, 0.25, h) * smoothstep(0.92, 0.4, h);
          col = mix(col, vec3(0.15, 0.21, 0.34) + vec3(0.22, 0.28, 0.42) * haloWide * 3.0, cloudBand * 0.38);
          vec2 sg = d.xz / (h + 0.25) * 180.0;
          vec2 si = floor(sg), sf = fract(sg) - 0.5;
          float star = step(0.994, hash2(si)) * smoothstep(0.22, 0.04, length(sf)) * smoothstep(0.28, 0.62, h) * (1.0 - cloudBand);
          col += vec3(0.62, 0.72, 0.90) * star * 0.48;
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

// -------------------------------------------------------------------------------------------------
// Constructeur des vraies silhouettes 3D variées (Plan 1 proche + repères mi-distance)
// -------------------------------------------------------------------------------------------------

interface LiveAnchors {
  chimneys: [number, number, number][];
  craneTip: [number, number, number];
  craneMast: [number, number, number];
}

function buildNearAndLandmarks(low: boolean, includeFar3D: boolean): { solid: THREE.BufferGeometry; windows: THREE.BufferGeometry; anchors: LiveAnchors } {
  const rng = mulberry(20261222);
  const bag = new SkyBag();
  const win = new WindowBag();
  const anchors: LiveAnchors = { chimneys: [], craneTip: [12, 56, 32], craneMast: [12, 56, 36] };

  const wallPal = [0x787472, 0x736c66, 0x624c46, 0x5c6674, 0x6e625a, 0x646064];
  const roofPal = [0x2a3444, 0x222936, 0x3b2d2b];
  const trimCol = 0x86827c;
  const ironCol = 0x1c2028;
  const chimCol = 0x4e3934;

  // Quatre côtés entourant la rue [0..48] x [0..34] : chaque immeuble est unique
  type Strip = { x0: number; y0: number; dx: number; dy: number; len: number; baseZ: number; yaw: number; gap?: [number, number] };
  const strips: Strip[] = [
    // Sud (y = -3.8, regarde +Y → yaw = PI)
    { x0: 47.5, y0: -3.2, dx: -1, dy: 0, len: 47, baseZ: 6.2, yaw: Math.PI },
    // Nord (y = 37.8, regarde -Y → yaw = 0, trouée centrale [15..33] ouverte sur le square et l'horizon !)
    { x0: 0.5, y0: 37.8, dx: 1, dy: 0, len: 47, baseZ: 4.8, yaw: 0, gap: [14.5, 33.5] },
    // Ouest (x = -3.6, regarde +X → yaw = PI/2)
    { x0: -3.6, y0: 2.0, dx: 0, dy: 1, len: 31, baseZ: 6.2, yaw: Math.PI / 2 },
    // Est (x = 51.6, regarde -X → yaw = -PI/2)
    { x0: 51.6, y0: 33.0, dx: 0, dy: -1, len: 31, baseZ: 6.2, yaw: -Math.PI / 2 },
  ];

  let bIdx = 0;
  let prevW = -1;
  let prevR = -1;
  for (const st of strips) {
    let u = 0;
    while (u < st.len - 1.5) {
      const w = Math.min(st.len - u, 5.6 + rng() * 3.4);
      const midU = u + w * 0.5;
      u += w;
      if (st.gap && midU > st.gap[0] && midU < st.gap[1]) continue;

      const wi = [0, 1, 2, 3, 4, 5].filter((k) => k !== prevW)[Math.floor(rng() * 5)]!;
      const ri = [0, 1, 2].filter((k) => k !== prevR)[Math.floor(rng() * 2)]!;
      prevW = wi; prevR = ri;
      const wCol = wallPal[wi]!;
      const rCol = roofPal[ri]!;

      const hAbove = 4.6 + rng() * 6.8; // 11..18 m total
      const zTop = st.baseZ + hAbove;
      const depth = 5.4 + rng() * 2.8;
      // Recul léger aléatoire (évite l'alignement monotone)
      const setback = rng() * 1.1;
      const nx = Math.sin(st.yaw), ny = -Math.cos(st.yaw); // vers la rue
      const cx = st.x0 + st.dx * midU - nx * (depth * 0.5 + setback);
      const cy = st.y0 + st.dy * midU - ny * (depth * 0.5 + setback);

      // Corps principal + corniche de toit
      bag.box(cx, cy, zTop * 0.5, w - 0.14, depth, zTop, wCol, st.yaw);
      bag.box(cx + nx * (depth * 0.5 + 0.1), cy + ny * (depth * 0.5 + 0.1), zTop - 0.15, w + 0.08, 0.28, 0.28, trimCol, st.yaw);

      // Toitures variées : mansarde + lucarnes, deux pans, pignon à gradins, terrasse Art déco
      const roofStyle = (bIdx + Math.floor(rng() * 2)) % 4;
      let peakZ = zTop;
      if (roofStyle === 0) {
        const rh = 2.4 + rng() * 1.4;
        bag.mansard(cx, cy, zTop, w - 0.1, depth, rh, 1.0, rCol, st.yaw);
        peakZ = zTop + rh;
        if (!low) {
          const dCount = Math.max(1, Math.floor((w - 1.4) / 2.6));
          for (let d = 0; d < dCount; d++) {
            const du = -w * 0.5 + (d + 0.5) * (w / dCount);
            const dx = cx + st.dx * du + nx * (depth * 0.5 - 0.45);
            const dy = cy + st.dy * du + ny * (depth * 0.5 - 0.45);
            bag.box(dx, dy, zTop + rh * 0.42, 0.95, 1.0, 1.35, rCol, st.yaw);
            win.add(dx + nx * 0.52, dy + ny * 0.52, zTop + rh * 0.42, 0.62, 0.88, st.yaw, bIdx * 31 + d * 7 + 90, rng() < 0.28 ? 1 : 0, rng(), 0.75);
          }
        }
      } else if (roofStyle === 1) {
        const rh = 2.5 + rng() * 1.6;
        bag.gable(cx, cy, zTop, w - 0.1, depth, rh, rCol, st.yaw, true);
        peakZ = zTop + rh;
      } else if (roofStyle === 2) {
        const rh = 2.6 + rng() * 1.8;
        bag.gable(cx, cy, zTop, w - 0.1, depth, rh, rCol, st.yaw, false);
        // Pignon crénelé en façade
        for (let k = 0; k < 3; k++) {
          bag.box(cx + nx * (depth * 0.5 - 0.18), cy + ny * (depth * 0.5 - 0.18), zTop + 0.55 + k * 0.9, (w - 0.5) * (1 - k * 0.26), 0.36, 0.95, wCol, st.yaw);
        }
        peakZ = zTop + rh;
      } else {
        const rh = 1.8 + rng() * 1.2;
        bag.box(cx - nx * 0.8, cy - ny * 0.8, zTop + rh * 0.5, w * 0.65, depth * 0.68, rh, wCol, st.yaw);
        peakZ = zTop + rh;
      }

      // Fenêtres à faux intérieur 3D + balcons + cheminées + antennes (cran haut)
      const floors = Math.max(1, Math.floor((zTop - st.baseZ - 0.6) / 3.0));
      const cols = Math.max(2, Math.floor((w - 1.1) / 1.85));
      for (let fl = 0; fl < floors; fl++) {
        const fz = st.baseZ + 1.55 + fl * 3.0;
        if (!low && (fl === floors - 1 || (fl === 0 && bIdx % 3 === 0))) {
          // Balcon filant en fer forgé
          bag.box(cx + nx * (depth * 0.5 + 0.32), cy + ny * (depth * 0.5 + 0.32), fz - 0.88, w - 0.7, 0.62, 0.12, trimCol, st.yaw);
          bag.box(cx + nx * (depth * 0.5 + 0.58), cy + ny * (depth * 0.5 + 0.58), fz - 0.42, w - 0.72, 0.06, 0.8, ironCol, st.yaw);
        }
        for (let c = 0; c < cols; c++) {
          const cu = -w * 0.5 + (c + 0.5) * (w / cols);
          const wx = cx + st.dx * cu + nx * (depth * 0.5 + 0.03);
          const wy = cy + st.dy * cu + ny * (depth * 0.5 + 0.03);
          const isLit = rng() < 0.34 ? 1 : 0;
          const tint = rng();
          if (low) {
            // Cran bas : fenêtres fusionnées dans le même maillage 3D (0 appel de dessin en plus)
            const wHex = isLit ? (tint < 0.7 ? 0xd8a862 : 0x7b98ba) : 0x161d2c;
            bag.box(wx + nx * 0.02, wy + ny * 0.02, fz, 0.88, 0.06, 1.38, wHex, st.yaw, isLit ? 2.1 : 0.8);
          } else {
            win.add(wx, wy, fz, 0.92, 1.48, st.yaw, bIdx * 17 + fl * 5 + c * 13 + 1, isLit, tint, 0.7 + rng() * 0.6);
            bag.box(wx + nx * 0.04, wy + ny * 0.04, fz - 0.79, 1.08, 0.16, 0.1, trimCol, st.yaw);
          }
        }
      }

      // Cheminées + mitrons + antennes TV
      const chCount = low ? 1 : 1 + Math.floor(rng() * 2);
      for (let k = 0; k < chCount; k++) {
        const chU = (rng() - 0.5) * w * 0.55;
        const chX = cx + st.dx * chU + nx * (rng() * 1.4);
        const chY = cy + st.dy * chU + ny * (rng() * 1.4);
        const chH = 1.4 + rng() * 1.5;
        bag.box(chX, chY, peakZ - 0.3 + chH * 0.5, 0.65 + rng() * 0.4, 0.55, chH, chimCol, st.yaw);
        if (!low && anchors.chimneys.length < 4 && (st.yaw === 0 || st.yaw === -Math.PI / 2)) {
          anchors.chimneys.push([chX, chY, peakZ - 0.2 + chH]);
        }
      }
      if (!low && bIdx % 3 === 1) {
        const ax = cx + st.dx * ((rng() - 0.5) * w * 0.3);
        const ay = cy + st.dy * ((rng() - 0.5) * w * 0.3);
        bag.box(ax, ay, peakZ + 1.5, 0.06, 0.06, 3.1, ironCol, st.yaw);
        bag.box(ax, ay, peakZ + 2.5, 1.5, 0.05, 0.05, ironCol, st.yaw);
        bag.box(ax, ay, peakZ + 2.0, 1.0, 0.05, 0.05, ironCol, st.yaw);
      }
      bIdx++;
    }
  }

  // Arbres asymétriques du square au nord (remplacent les 5 boules identiques)
  for (const [ax, ay, sc] of [[18.5, 40.5, 1.0], [24.2, 43.0, 1.25], [29.8, 41.2, 0.92], [21.5, 48.0, 1.15]] as const) {
    bag.box(ax, ay, 2.2 * sc, 0.42, 0.42, 4.4 * sc, 0x45352c);
    bag.box(ax, ay, 5.2 * sc, 2.9 * sc, 2.6 * sc, 2.4 * sc, 0x263c32, ax * 0.4);
    if (!low) bag.box(ax + 0.8 * sc, ay - 0.5 * sc, 6.4 * sc, 2.1 * sc, 1.9 * sc, 1.9 * sc, 0x2f483a, ax * 0.9);
  }

  // Repères 3D mi-distance emblématiques (visibles depuis la terrasse et la grande rue) :
  // 1. Clocher / tour horloge élancée au nord-est (31.5, 58)
  bag.box(31.5, 58.0, 11.5, 5.4, 5.4, 23.0, 0x5c6270);
  bag.box(31.5, 58.0, 24.5, 4.0, 4.0, 3.8, 0x4e5666);
  bag.spire(31.5, 58.0, 26.4, 2.2, 9.5, low ? 6 : 8, 0x2a3344);
  win.add(31.5, 55.25, 20.5, 1.5, 1.5, 0, 999, 1, 0.35, 0.5); // Cadran lumineux discret

  // 2. Grue de chantier en treillis au nord-ouest (11.5, 55)
  const gx = 11.5, gy = 55.0;
  bag.box(gx - 0.55, gy, 15.0, 0.22, 0.22, 30.0, 0x3b404c);
  bag.box(gx + 0.55, gy, 15.0, 0.22, 0.22, 30.0, 0x3b404c);
  for (let z = 9; z <= 29; z += low ? 5 : 3) bag.box(gx, gy, z, 1.3, 0.2, 0.16, 0x3b404c);
  bag.box(gx + 4.8, gy, 29.2, 20.0, 0.65, 0.8, 0x464b58, 0.18);
  bag.box(gx - 5.2, gy, 28.8, 2.8, 1.2, 1.3, 0x2e333d, 0.18);
  bag.spire(gx, gy, 29.6, 0.75, 4.2, 4, 0x3b404c);
  anchors.craneMast = [gx, gy, 34.0];
  anchors.craneTip = [gx + 14.5 * Math.cos(0.18), gy + 14.5 * Math.sin(0.18), 29.9];

  // Si mode "silhouettes" pur (sans cartes Blender) : ajoute des blocs horizon 3D sur la 2e/3e distance
  if (includeFar3D) {
    const rFar = mulberry(918273);
    for (let k = 0; k < 28; k++) {
      const ang = (k / 28) * Math.PI * 2 + 0.1;
      const dist = 56 + rFar() * 34;
      const fx = 24 + Math.cos(ang) * dist;
      const fy = 17 + Math.sin(ang) * dist;
      const fw = 9 + rFar() * 9;
      const fh = 16 + rFar() * 18;
      const col = k % 2 ? 0x323d52 : 0x283246;
      bag.box(fx, fy, fh * 0.5, fw, 8, fh, col, ang + Math.PI / 2);
      if (k % 3 === 0) bag.mansard(fx, fy, fh, fw, 8, 3.2, 1.2, 0x222a3a, ang + Math.PI / 2);
      else if (k % 3 === 1) bag.gable(fx, fy, fh, fw, 8, 3.6, 0x222a3a, ang + Math.PI / 2, true);
    }
  }

  return { solid: bag.build(), windows: win.build(), anchors };
}

// -------------------------------------------------------------------------------------------------
// Fabrique principale du prototype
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

/** Construit le prototype de lointain nocturne de la rue sans toucher à `fonds.ts`. */
export async function buildRueLointain(mode: LointainMode, low: boolean): Promise<RueLointain> {
  const group = new THREE.Group();
  group.name = `lointain-rue-${mode}-${low ? "basse" : "haute"}`;
  const timeU = { value: 0 };
  const disposables: { dispose(): void }[] = [];
  const usedTextures: string[] = [];

  // 1. Ciel, lune, halos et brume stratifiée (sauf en basse hybride où on garde ≤ 2 appels)
  if (!low) {
    const skyDome = makeNightSkyDome(timeU, false);
    group.add(skyDome);
    disposables.push(skyDome.geometry, skyDome.material as THREE.Material);
  }

  // 2. Couronnes Blender cuites (WebP externes, zéro blob:/WASM)
  const addRing = (r: number, h: number, yBase: number, segs: number, mat: THREE.ShaderMaterial, name: string): void => {
    const geo = new THREE.CylinderGeometry(r, r, h, segs, 1, true);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(24, yBase + h * 0.5, -17);
    mesh.name = name;
    group.add(mesh);
    disposables.push(geo, mat);
  };

  if (mode === "cartes") {
    if (low) {
      const tLow = await loadWebp(`${TEX_BASE}/ville_basse_col.webp`, true);
      usedTextures.push("ville_basse_col.webp");
      disposables.push(tLow);
      addRing(52, 26, 2.5, 24, makeBlenderRingMaterial(tLow, null, 0.35, 0, 2), "ring-basse");
      const skyLow = makeNightSkyDome(timeU, true);
      group.add(skyLow);
      disposables.push(skyLow.geometry, skyLow.material as THREE.Material);
    } else {
      const [tMid, tNd, tFar] = await Promise.all([
        loadWebp(`${TEX_BASE}/ville_mid_col.webp`, true),
        loadWebp(`${TEX_BASE}/ville_mid_nd.webp`, false),
        loadWebp(`${TEX_BASE}/ville_far_col.webp`, true),
      ]);
      usedTextures.push("ville_mid_col.webp", "ville_mid_nd.webp", "ville_far_col.webp");
      disposables.push(tMid, tNd, tFar);
      // Trois plans décalés en profondeur (parallaxe + relief normal sur les deux premiers)
      addRing(35, 20, 4.0, 32, makeBlenderRingMaterial(tMid, tNd, 0.22, 0.024, 2), "ring-proche");
      addRing(58, 30, 3.0, 32, makeBlenderRingMaterial(tMid, tNd, 0.48, 0.018, 3), "ring-mid");
      addRing(92, 42, 2.0, 32, makeBlenderRingMaterial(tFar, null, 0.68, 0.0, 3), "ring-far");
    }
  }

  let anchors: LiveAnchors | null = null;
  if (mode === "silhouettes" || mode === "hybride") {
    const built = buildNearAndLandmarks(low, mode === "silhouettes");
    anchors = built.anchors;
    const solidMat = makeNightSkylineMaterial();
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

    if (mode === "hybride") {
      if (low) {
        // Cran bas hybride : exactement 2 appels de dessin (1 silhouettes 3D + 1 couronne Blender 512x128)
        const tLow = await loadWebp(`${TEX_BASE}/ville_basse_col.webp`, true);
        usedTextures.push("ville_basse_col.webp");
        disposables.push(tLow);
        addRing(68, 34, 2.0, 24, makeBlenderRingMaterial(tLow, null, 0.50, 0, 3), "ring-hybride-basse");
      } else {
        const [tMid, tNd, tFar] = await Promise.all([
          loadWebp(`${TEX_BASE}/ville_mid_col.webp`, true),
          loadWebp(`${TEX_BASE}/ville_mid_nd.webp`, false),
          loadWebp(`${TEX_BASE}/ville_far_col.webp`, true),
        ]);
        usedTextures.push("ville_mid_col.webp", "ville_mid_nd.webp", "ville_far_col.webp");
        disposables.push(tMid, tNd, tFar);
        addRing(62, 32, 3.0, 32, makeBlenderRingMaterial(tMid, tNd, 0.44, 0.020, 3), "ring-hybride-mid");
        addRing(94, 44, 2.0, 32, makeBlenderRingMaterial(tFar, null, 0.66, 0.0, 3), "ring-hybride-far");
      }
    }
  }

  // 3. Petits mouvements lointains (1 seul InstancedMesh, cran haut uniquement, coupé si réduire les animations)
  let liveMesh: THREE.InstancedMesh | null = null;
  const liveCount = 14; // 6 fumées + 2 balises grue + 4 oiseaux + 2 phares lointains brumeux
  if (!low && anchors) {
    const liveGeo = new THREE.IcosahedronGeometry(0.28, 1);
    const liveMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.62, depthWrite: false });
    liveMesh = new THREE.InstancedMesh(liveGeo, liveMat, liveCount);
    liveMesh.name = "lointain-vie";
    liveMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(liveCount * 3), 3);
    for (let i = 0; i < 6; i++) liveMesh.setColorAt(i, cTmp.setHex(0x52627c)); // Fumée de cheminée
    liveMesh.setColorAt(6, cTmp.setHex(0xd4382c)); // Balise rouge sommet grue
    liveMesh.setColorAt(7, cTmp.setHex(0xd4382c)); // Balise rouge bout de flèche
    for (let i = 8; i < 12; i++) liveMesh.setColorAt(i, cTmp.setHex(0x141b28)); // Oiseaux nocturnes
    for (let i = 12; i < 14; i++) liveMesh.setColorAt(i, cTmp.setHex(0x8c724c)); // Phares lointains très tamisés
    liveMesh.instanceColor.needsUpdate = true;
    group.add(liveMesh);
    disposables.push(liveGeo, liveMat, liveMesh);
  }

  const poseLive = (t: number): void => {
    if (!liveMesh || !anchors) return;
    if (gentle()) {
      liveMesh.visible = false;
      return;
    }
    liveMesh.visible = true;
    // 0..5 : panaches de fumée qui montent doucement des cheminées
    const ch = anchors.chimneys.length ? anchors.chimneys : ([[20, 39, 16]] as [number, number, number][]);
    for (let i = 0; i < 6; i++) {
      const src = ch[i % ch.length]!;
      const p = (t * 0.16 + i * 0.17) % 1;
      vTmp.set(...tx(src[0] + p * 2.2 + Math.sin(t + i) * 0.35, src[1] + p * 0.8, src[2] + p * 4.5));
      qTmp.identity();
      const sc = 0.7 + p * 2.6;
      sTmp.set(sc, sc * 0.7, sc);
      liveMesh.setMatrixAt(i, mTmp.compose(vTmp, qTmp, sTmp));
    }
    // 6..7 : balises rouges lentes en haut de la grue
    const pulse = 0.55 + 0.55 * Math.sin(t * 2.6);
    vTmp.set(...tx(...anchors.craneMast));
    sTmp.setScalar(0.8 * pulse);
    liveMesh.setMatrixAt(6, mTmp.compose(vTmp, qTmp.identity(), sTmp));
    vTmp.set(...tx(...anchors.craneTip));
    sTmp.setScalar(0.65 * pulse);
    liveMesh.setMatrixAt(7, mTmp.compose(vTmp, qTmp.identity(), sTmp));
    // 8..11 : oiseaux qui planent loin au-dessus du square
    for (let i = 0; i < 4; i++) {
      const a = t * 0.22 + i * 0.35;
      const bx = 24 + Math.cos(a) * (15 + i * 2.5);
      const by = 48 + Math.sin(a) * 9;
      const bz = 19 + i * 1.4 + Math.sin(t * 2.5 + i) * 0.4;
      vTmp.set(...tx(bx, by, bz));
      qTmp.setFromAxisAngle(UP, -a);
      sTmp.set(1.6, 0.18, 0.55);
      liveMesh.setMatrixAt(8 + i, mTmp.compose(vTmp, qTmp, sTmp));
    }
    // 12..13 : phares très doux passant sur un boulevard lointain derrière le square (y = 64, hors jeu)
    for (let i = 0; i < 2; i++) {
      const p = (t * 0.08 + i * 0.5) % 1;
      const carX = -10 + p * 70;
      vTmp.set(...tx(carX, 64, 3.2));
      qTmp.identity();
      sTmp.set(1.8, 0.6, 0.6);
      liveMesh.setMatrixAt(12 + i, mTmp.compose(vTmp, qTmp, sTmp));
    }
    liveMesh.instanceMatrix.needsUpdate = true;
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
