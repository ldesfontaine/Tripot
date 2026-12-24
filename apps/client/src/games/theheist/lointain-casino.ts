import { CALM } from "../common/calm.js";
import * as THREE from "three";
import { newRoom } from "./salle/plan.js";

/*
 * Lointain nocturne du Casino (hors jeu, zéro collision, 100 % conforme CSP) :
 *   1. Huit baies de l'étage (fond_baie) : horizon urbain nocturne à vraie parallaxe de regard
 *      (réutilise les textures WebP cuites dans Blender pour la rue → 0 Ko supplémentaires !).
 *   2. Grande verrière centrale (fond_verriere) : ciel nocturne étoilé à nuages lents et halo lunaire,
 *      placé juste derrière les éventails de laiton (z = 6,792 m) et caché avec `roofs` en vue d'en haut.
 *   3. Quatre portes vitrées de salons privés VIP à l'étage (cran haut/moyen uniquement) :
 *      Interior Mapping 3D (salons feutrés profonds de 4,5 m, lustres tamisés, colonnades, rideaux).
 *
 * Budgets : Haute = 3 appels / ~48 tris / 0 Ko neufs (textures partagées) ; Basse = 2 appels / ~32 tris / 0 Ko.
 */

export interface CasinoLointain {
  readonly group: THREE.Group;
  readonly roofs: THREE.Group;
  setLow(low: boolean): void;
  update(sec: number): void;
  dispose(): void;
}

const gentle = (): boolean => !!CALM?.matches;

/** Coordonnées jeu (x est, y nord, z haut) → Three.js (x, z, -y). */
const tx = (x: number, y: number, z: number): [number, number, number] => [x, z, -y];

const TEX_BASE = "/textures/theheist/lointain";

function loadWebp(url: string): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(
      url,
      (t) => {
        t.wrapS = THREE.RepeatWrapping;
        t.wrapT = THREE.ClampToEdgeWrapping;
        t.anisotropy = 4;
        t.colorSpace = THREE.SRGBColorSpace;
        resolve(t);
      },
      undefined,
      reject,
    );
  });
}

/**
 * Baies vitrées de l'étage : coordonnées exactes de CASINO.fond_baie dans fonds.ts.
 * En repère local de fond_baie, les anciens toits plats sont à -0,048 m et les meneaux noyer devant à -0,015 m :
 * on pose le portail à -0,033 m (devant les toits plats, derrière les meneaux et rideaux de velours).
 */
const BAY_SPOTS: readonly [x: number, y: number, z: number, nx: number, ny: number, seed: number][] = [
  [7, 0.72, 4.5, 0, 1, 0.08],
  [15, 0.72, 4.5, 0, 1, 0.24],
  [31, 0.72, 4.5, 0, 1, 0.42],
  [39, 0.72, 4.5, 0, 1, 0.61],
  [0.72, 8, 4.5, 1, 0, 0.77],
  [0.72, 24, 4.5, 1, 0, 0.91],
  [45.28, 11, 4.5, -1, 0, 0.33],
  [45.28, 26.4, 4.5, -1, 0, 0.55],
];

/** 4 portes vitrées de salons VIP à l'étage (hors passages, cadres et appliques de details-casino.ts). */
const VIP_DOORS: readonly [x: number, y: number, z: number, nx: number, ny: number, seed: number][] = [
  [19.0, 0.67, 4.82, 0, 1, 1.3],
  [27.0, 0.67, 4.82, 0, 1, 2.7],
  [15.3, 30.88, 4.82, 0, -1, 4.1],
  [32.0, 30.88, 4.82, 0, -1, 5.9],
];

function buildQuadBatch(
  spots: readonly [x: number, y: number, z: number, nx: number, ny: number, seed: number][],
  w: number,
  h: number,
  zCenterOff: number,
  normalPush: number,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const nor: number[] = [];
  const tan: number[] = [];
  const seed: number[] = [];
  const hw = w * 0.5;
  const hh = h * 0.5;

  for (const [x, y, z, nx, ny, sd] of spots) {
    // Vecteur droite (T) en repère jeu (x est, y nord) tel qu'en Three.js (x, z, -y) cross(T, B=+Y) = N (vers la salle)
    const rx = -ny;
    const ry = nx;
    const cx = x + nx * normalPush;
    const cy = y + ny * normalPush;
    const cz = z + zCenterOff;
    const p0 = tx(cx - rx * hw, cy - ry * hw, cz - hh);
    const p1 = tx(cx + rx * hw, cy + ry * hw, cz - hh);
    const p2 = tx(cx + rx * hw, cy + ry * hw, cz + hh);
    const p3 = tx(cx - rx * hw, cy - ry * hw, cz + hh);
    const n3 = tx(nx, ny, 0);
    const t3 = tx(rx, ry, 0);
    const pts = [p0, p1, p2, p0, p2, p3];
    const uvs: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]];
    for (let i = 0; i < 6; i++) {
      pos.push(pts[i]![0], pts[i]![1], pts[i]![2]);
      uv.push(uvs[i]![0], uvs[i]![1]);
      nor.push(n3[0], n3[1], n3[2]);
      tan.push(t3[0], t3[1], t3[2]);
      seed.push(sd);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute("aTan", new THREE.BufferAttribute(new Float32Array(tan), 3));
  g.setAttribute("aSeed", new THREE.BufferAttribute(new Float32Array(seed), 1));
  g.computeBoundingSphere();
  return g;
}

/** Shader des 8 baies de l'étage : horizon nocturne urbain Blender à vraie parallaxe de regard + ciel étoilé + reflet vitre. */
function makeBaySkylineMaterial(cityTex: THREE.Texture, timeU: { value: number }, lowU: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCity: { value: cityTex },
      uTime: timeU,
      uLow: lowU,
    },
    vertexShader: /* glsl */ `
      attribute vec3 aTan;
      attribute float aSeed;
      varying vec2 vUv;
      varying vec3 vNor;
      varying vec3 vTan;
      varying vec3 vWorld;
      varying float vSeed;
      void main() {
        vUv = uv;
        vNor = normalize(mat3(modelMatrix) * normal);
        vTan = normalize(mat3(modelMatrix) * aTan);
        vSeed = aSeed;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uCity;
      uniform float uTime;
      uniform float uLow;
      varying vec2 vUv;
      varying vec3 vNor;
      varying vec3 vTan;
      varying vec3 vWorld;
      varying float vSeed;

      float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

      void main() {
        vec3 N = normalize(vNor);
        vec3 T = normalize(vTan);
        vec3 B = vec3(0.0, 1.0, 0.0);
        vec3 V = normalize(vWorld - cameraPosition);
        // Composantes du rayon de vue dans le repère de la baie (profondeur vers l'extérieur = -dot(V, N))
        float vx = dot(V, T);
        float vy = dot(V, B);
        float vz = max(-dot(V, N), 0.22);

        // Ciel nocturne profond au-dessus de la ville (parallaxe douce)
        float skyH = clamp(vUv.y + (vy / vz) * 0.28, 0.0, 1.0);
        vec3 sky = mix(vec3(0.11, 0.14, 0.24), vec3(0.03, 0.055, 0.12), pow(skyH, 0.85));
        sky += vec3(0.18, 0.11, 0.07) * exp(-skyH * 5.2); // halo urbain chaud bas d'horizon

        if (uLow < 0.5) {
          vec2 sg = vec2(vUv.x + (vx / vz) * 0.35 + vSeed * 3.0, skyH) * 58.0;
          vec2 si = floor(sg), sf = fract(sg) - 0.5;
          float star = step(0.992, hash2(si)) * smoothstep(0.22, 0.04, length(sf)) * smoothstep(0.42, 0.78, skyH);
          sky += vec3(0.68, 0.78, 0.96) * star * 0.6;
        }

        // Deux plans de ville Blender à parallaxe (GL_REPEAT sans fract() pour zéro couture mipmap)
        vec2 uvFar = vec2(vSeed * 1.7 + vUv.x * 0.42 + (vx / vz) * 0.14, clamp(vUv.y * 1.12 - 0.04 + (vy / vz) * 0.16, 0.01, 0.99));
        vec4 farCity = texture2D(uCity, uvFar);
        vec3 col = mix(sky, mix(farCity.rgb * 0.62, vec3(0.13, 0.16, 0.26), 0.48), farCity.a * 0.92);

        if (uLow < 0.5) {
          vec2 uvNear = vec2(vSeed * 2.3 + 0.37 + vUv.x * 0.52 + (vx / vz) * 0.26, clamp(vUv.y * 1.32 - 0.12 + (vy / vz) * 0.24, 0.01, 0.99));
          vec4 nearCity = texture2D(uCity, uvNear);
          col = mix(col, mix(nearCity.rgb * 0.88, vec3(0.14, 0.15, 0.22), 0.24), nearCity.a);
        }

        // Légère réflexion chaude intérieure du casino sur le carreau (fresnel doux)
        float fres = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.8);
        col += vec3(0.18, 0.12, 0.07) * fres * 0.45;
        // Vignettage discret des bords de baie sous les rideaux
        float vig = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x) * smoothstep(0.0, 0.08, vUv.y);
        col *= 0.72 + 0.28 * vig;

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Shader de la grande verrière : ciel étoilé nocturne + nuages lents éclairés par la lune + vitrage en losanges subtils. */
function makeVerriereSkyMaterial(timeU: { value: number }, lowU: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeU,
      uLow: lowU,
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uLow;
      varying vec2 vUv;
      varying vec3 vWorld;

      float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
      }

      void main() {
        // Direction réelle de regard vers le ciel au-dessus de la verrière : vraie parallaxe en marchant en dessous !
        vec3 d = normalize(vWorld - cameraPosition);
        float h = clamp(d.y, 0.18, 1.0);
        vec2 skyPos = d.xz / (h + 0.15);

        vec3 col = mix(vec3(0.06, 0.10, 0.19), vec3(0.02, 0.038, 0.085), smoothstep(0.2, 0.95, h));
        // Halo lunaire doux décalé au nord-est au-dessus de la verrière
        vec3 moonDir = normalize(vec3(0.36, 0.84, -0.40));
        float md = max(dot(d, moonDir), 0.0);
        col += vec3(0.36, 0.50, 0.76) * pow(md, 10.0) * 0.28 + vec3(0.70, 0.80, 0.98) * pow(md, 96.0) * 0.42;

        if (uLow < 0.5) {
          vec2 cuv = skyPos * 1.15 + vec2(uTime * 0.014, uTime * 0.005);
          float cl = vnoise(cuv) * 0.62 + vnoise(cuv * 2.35 + 3.7) * 0.38;
          float band = smoothstep(0.46, 0.80, cl);
          vec3 cloudCol = vec3(0.11, 0.16, 0.28) + vec3(0.28, 0.36, 0.54) * pow(md, 5.0);
          col = mix(col, cloudCol, band * 0.54);

          vec2 sg = skyPos * 72.0;
          vec2 si = floor(sg), sf = fract(sg) - 0.5;
          float tw = 0.72 + 0.28 * sin(uTime * 1.6 + hash2(si) * 6.28);
          float star = step(0.988, hash2(si)) * smoothstep(0.20, 0.03, length(sf)) * (1.0 - band * 0.85);
          col += vec3(0.76, 0.85, 1.0) * star * 0.75 * tw;
        }

        // Légère teinte bleutée de verre cathédrale et reflet ambré très discret du casino en contrebas
        float edge = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x) * smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
        col = col * (0.72 + 0.28 * edge) + vec3(0.06, 0.035, 0.02) * (1.0 - edge);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Interior Mapping 3D pour les 4 portes vitrées de salons VIP à l'étage : pièces feutrées de 4,5 m derrière croisillons laiton. */
function makeVipSalonMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute vec3 aTan;
      attribute float aSeed;
      varying vec2 vUv;
      varying vec3 vNor;
      varying vec3 vTan;
      varying vec3 vWorld;
      varying float vSeed;
      void main() {
        vUv = uv;
        vNor = normalize(mat3(modelMatrix) * normal);
        vTan = normalize(mat3(modelMatrix) * aTan);
        vSeed = aSeed;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNor;
      varying vec3 vTan;
      varying vec3 vWorld;
      varying float vSeed;

      float hash1(float x) { return fract(sin(x * 127.1 + 311.7) * 43758.5453); }

      void main() {
        vec3 N = normalize(vNor);
        vec3 T = normalize(vTan);
        vec3 B = vec3(0.0, 1.0, 0.0);
        vec3 V = normalize(vWorld - cameraPosition);
        vec3 d = vec3(dot(V, T), dot(V, B), max(-dot(V, N), 0.18));

        // Salon profond (ratio profondeur/largeur = 2.2) derrière la porte vitrée
        float depth = 2.2;
        float tx = d.x > 0.001 ? (1.0 - vUv.x) / d.x : (d.x < -0.001 ? -vUv.x / d.x : 99.0);
        float ty = d.y > 0.001 ? (1.0 - vUv.y) / d.y : (d.y < -0.001 ? -vUv.y / d.y : 99.0);
        float tz = depth / d.z;
        float tHit = min(tz, min(tx, ty));
        vec3 p = vec3(vUv, 0.0) + d * tHit;

        vec3 wallCol = mix(vec3(0.32, 0.14, 0.16), vec3(0.16, 0.26, 0.22), step(0.5, hash1(vSeed)));
        vec3 trimCol = vec3(0.72, 0.56, 0.26);
        vec3 roomCol = wallCol;

        if (abs(tHit - ty) < 0.003) {
          if (d.y > 0.0) {
            // Plafond à caissons + lustre chaud au centre du salon VIP
            float ch = length(p.xz - vec2(0.5, depth * 0.48));
            roomCol = vec3(0.24, 0.18, 0.14) + vec3(1.0, 0.78, 0.44) * (exp(-ch * ch * 18.0) * 1.3 + smoothstep(0.16, 0.08, ch) * 0.8);
          } else {
            // Moquette sombre bordée d'or + tapis de table verte au centre
            float rug = step(0.22, p.x) * step(p.x, 0.78) * step(0.45, p.z) * step(p.z, 1.65);
            roomCol = mix(vec3(0.18, 0.08, 0.10), vec3(0.10, 0.28, 0.20), rug);
          }
        } else if (abs(tHit - tx) < 0.003) {
          // Boiseries verticales et cimaise laiton sur les murs latéraux
          float wainscot = step(p.y, 0.34);
          float rail = smoothstep(0.025, 0.008, abs(p.y - 0.35));
          float pilaster = smoothstep(0.06, 0.02, abs(fract(p.z * 0.9) - 0.5));
          roomCol = mix(wallCol * 0.82, vec3(0.20, 0.12, 0.09), wainscot);
          roomCol = mix(roomCol, trimCol * 0.7, clamp(rail + pilaster * 0.45, 0.0, 1.0));
        } else {
          // Mur du fond : applique chaude + cadre doré + table basse silhouettée
          float pool = 0.42 + 0.75 * exp(-length(vec2(p.x - 0.5, (p.y - 0.64) * 1.2)) * 2.4);
          roomCol = wallCol * pool;
          float pic = step(0.28, p.x) * step(p.x, 0.72) * step(0.46, p.y) * step(p.y, 0.78);
          float picIn = step(0.32, p.x) * step(p.x, 0.68) * step(0.50, p.y) * step(p.y, 0.74);
          roomCol = mix(roomCol, trimCol * 0.85, pic - picIn);
          roomCol = mix(roomCol, vec3(0.12, 0.14, 0.20), picIn * 0.65);
          float tbl = step(p.y, 0.26) * step(0.24, p.x) * step(p.x, 0.76);
          roomCol = mix(roomCol, vec3(0.14, 0.09, 0.07), tbl * 0.82);
        }

        // Occlusion douce vers le fond (luminance volontairement feutrée pour ne jamais éclipser la grande salle)
        roomCol *= mix(0.62, 0.26, clamp(p.z / depth, 0.0, 1.0));

        // Cadre noyer, soubassement bois (bas 0..0.28) et croisillons laiton Art Déco
        float panelBot = step(vUv.y, 0.26);
        float border = step(vUv.x, 0.07) + step(0.93, vUv.x) + step(vUv.y, 0.04) + step(0.95, vUv.y);
        float midV = smoothstep(0.032, 0.015, abs(vUv.x - 0.5));
        float barsH = smoothstep(0.022, 0.01, abs(vUv.y - 0.27)) + smoothstep(0.018, 0.008, abs(vUv.y - 0.62)) + smoothstep(0.018, 0.008, abs(vUv.y - 0.82));
        vec3 col = mix(roomCol, vec3(0.14, 0.08, 0.06), clamp(panelBot + border + midV, 0.0, 1.0));
        col = mix(col, trimCol * 0.55, clamp(barsH * (1.0 - border), 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export async function buildCasinoLointain(low: boolean): Promise<CasinoLointain> {
  const group = new THREE.Group();
  group.name = "lointain-casino";
  const roofs = new THREE.Group();
  roofs.name = "lointain-casino-roofs";

  const timeU = { value: 0 };
  const lowU = { value: low ? 1.0 : 0.0 };
  const disposables: { dispose(): void }[] = [];

  const cityTex = await loadWebp(`${TEX_BASE}/${low ? "ville_basse_col.webp" : "ville_mid_col.webp"}`);
  disposables.push(cityTex);

  // 1. Les 8 baies vitrées de l'étage (1 appel de dessin)
  const bayGeo = buildQuadBatch(BAY_SPOTS, 2.36, 1.91, 1.045, -0.033);
  const bayMat = makeBaySkylineMaterial(cityTex, timeU, lowU);
  const bayMesh = new THREE.Mesh(bayGeo, bayMat);
  bayMesh.name = "casino-lointain-baies";
  group.add(bayMesh);
  disposables.push(bayGeo, bayMat);

  // 2. Grande verrière centrale (1 appel de dessin, dans roofs pour disparaître en vue d'en haut)
  const verGeo = new THREE.PlaneGeometry(20.56, 13.36);
  verGeo.rotateX(Math.PI / 2); // regarde vers le bas (-Y Three.js)
  const verMat = makeVerriereSkyMaterial(timeU, lowU);
  const verMesh = new THREE.Mesh(verGeo, verMat);
  verMesh.position.set(23, 6.792, -(0.6 + 5.06 * 3.5));
  verMesh.name = "casino-lointain-verriere";
  // La nouvelle salle a des vitraux à cette place.
  if (!newRoom("casino")) roofs.add(verMesh);
  disposables.push(verGeo, verMat);

  // 3. Quatre portes vitrées de salons privés VIP (1 appel, masquées au cran bas pour tenir ≤ 2 appels)
  const vipGeo = buildQuadBatch(VIP_DOORS, 1.38, 2.32, 0, 0.012);
  const vipMat = makeVipSalonMaterial();
  const vipMesh = new THREE.Mesh(vipGeo, vipMat);
  vipMesh.name = "casino-lointain-salons-vip";
  vipMesh.visible = !low;
  group.add(vipMesh);
  disposables.push(vipGeo, vipMat);

  let isLow = low;

  return {
    group,
    roofs,
    setLow(next: boolean): void {
      isLow = next;
      lowU.value = next ? 1.0 : 0.0;
      vipMesh.visible = !next;
    },
    update(sec: number): void {
      if (isLow || gentle()) return;
      timeU.value += sec;
    },
    dispose(): void {
      for (const d of disposables) d.dispose();
    },
  };
}
