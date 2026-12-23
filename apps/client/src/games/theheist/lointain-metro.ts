import * as THREE from "three";

/*
 * Lointain souterrain du Métro (hors jeu, zéro collision, 100 % conforme CSP) :
 * Remplace les plaques peintes plates `fond_tunnel_vert` (x = 0,7) et `fond_tunnel_rouge` (x = 55,3) par :
 *   1. Deux portiques de tunnel 3D en béton + signaux ferroviaires vert (ouest) / rouge (est) (1 appel).
 *   2. Deux portails à lancer de rayon analytique dans un vrai tunnel voûté courbe de 42 m (1 appel),
 *      habillés par la travée cuite dans Blender (tunnel_col.webp + tunnel_nd.webp), avec rails,
 *      traverses, lueur d'une station suivante au bout de la courbe et rame lointaine aux feux arrière
 *      rouges discrets qui s'éloigne dans la brume (coupée au cran bas et si prefers-reduced-motion).
 *
 * Budgets : Haute = 2 appels / ~420 tris / ~110 Ko ; Basse = 2 appels / ~420 tris / ~25 Ko.
 */

export interface MetroLointain {
  readonly group: THREE.Group;
  setLow(low: boolean): void;
  update(sec: number): void;
  dispose(): void;
}

const CALM = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
const gentle = (): boolean => !!CALM?.matches;

/** Coordonnées jeu (x est, y nord, z haut) → Three.js (x, z, -y). */
const tx = (x: number, y: number, z: number): [number, number, number] => [x, z, -y];

const TEX_BASE = "/textures/theheist/lointain";
const cTmp = new THREE.Color();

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

/** Collecteur léger compatible avec le matériau du lieu (position, normal, color, glow, tint). */
class FrameBag {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  glow: number[] = [];
  tint: number[] = [];

  private pushGeo(geo: THREE.BufferGeometry, x: number, y: number, z: number, color: number, yaw: number, glow = 0): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.attributes.position!;
    const n = g.attributes.normal!;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    cTmp.setHex(color);
    const [ox, oy, oz] = tx(x, y, z);
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
      this.pos.push(ox + px * cy + pz * sy, oy + py, oz - px * sy + pz * cy);
      const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
      this.nor.push(nx * cy + nz * sy, ny, -nx * sy + nz * cy);
      this.col.push(cTmp.r, cTmp.g, cTmp.b);
      this.glow.push(glow);
      this.tint.push(0);
    }
    if (g !== geo) g.dispose();
  }

  box(x: number, y: number, z: number, dx: number, dy: number, dz: number, color: number, yaw = 0, glow = 0): void {
    const g = new THREE.BoxGeometry(dx, dz, dy);
    this.pushGeo(g, x, y, z, color, yaw, glow);
    g.dispose();
  }

  cyl(x: number, y: number, z: number, r: number, h: number, seg: number, color: number, glow = 0, rz = 0): void {
    const g = new THREE.CylinderGeometry(r, r, h, seg);
    if (rz) g.rotateZ(rz);
    this.pushGeo(g, x, y, z, color, 0, glow);
    g.dispose();
  }

  quad(a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number], color: number, glow = 0): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    cTmp.setHex(color);
    for (const p of [a, b, c, a, c, d]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(cTmp.r, cTmp.g, cTmp.b);
      this.glow.push(glow);
      this.tint.push(0);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute("glow", new THREE.BufferAttribute(new Float32Array(this.glow), 1));
    g.setAttribute("tint", new THREE.BufferAttribute(new Float32Array(this.tint), 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** Contour (u = latéral, z = hauteur) d'une bouche de tunnel en anse de panier (largeur 2,96 m, hauteur 4,70 m). */
function archRing(w: number, h: number, n = 14): [number, number][] {
  const pts: [number, number][] = [[w * 0.5, 0]];
  for (let i = 0; i <= n; i++) {
    const a = (Math.PI * i) / n;
    pts.push([w * 0.5 * Math.cos(a), h * 0.52 + h * 0.48 * Math.sin(a)]);
  }
  pts.push([-w * 0.5, 0]);
  return pts;
}

/** Construit les deux portiques 3D en béton (tympan rectangulaire plein percé d'une arche) + signaux vert/rouge. */
function buildTunnelFrames(): THREE.BufferGeometry {
  const bag = new FrameBag();
  const n = 14;
  const inner = archRing(2.84, 4.58, n);
  // Contour extérieur rectangulaire (largeur 3,10 m, hauteur 4,88 m) qui couvre proprement les écoinçons noirs
  const outer: [number, number][] = [[1.55, 0]];
  for (let i = 0; i <= n; i++) {
    const a = (Math.PI * i) / n;
    const c = Math.cos(a);
    const s = Math.sin(a);
    // Projette l'angle sur le rectangle [-1.55..1.55] x [2.38..4.88]
    const tx_ = Math.abs(c) > 0.001 ? 1.55 / Math.abs(c) : 99;
    const tz_ = s > 0.001 ? 2.50 / s : 99;
    const k = Math.min(tx_, tz_);
    outer.push([c * k, 2.38 + s * k]);
  }
  outer.push([-1.55, 0]);

  const concrete = 0x5c646b;
  const darkRim = 0x262c32;
  const boxBlack = 0x14181d;

  for (const [px, dirX, green] of [[0.64, 1, true], [55.36, -1, false]] as const) {
    const xFront = px + dirX * 0.22;
    const xBack = px;
    // Face avant béton + intrados sombre (même enroulement pour ouest et est car dirX inverse X et Z ensemble)
    for (let i = 0; i < outer.length - 1; i++) {
      const [ou0, oz0] = outer[i]!;
      const [ou1, oz1] = outer[i + 1]!;
      const [iu0, iz0] = inner[i]!;
      const [iu1, iz1] = inner[i + 1]!;
      const yOf = (u: number): number => 15.5 + u * dirX;
      bag.quad(tx(xFront, yOf(ou0), oz0), tx(xFront, yOf(ou1), oz1), tx(xFront, yOf(iu1), iz1), tx(xFront, yOf(iu0), iz0), concrete);
      bag.quad(tx(xFront, yOf(iu0), iz0), tx(xFront, yOf(iu1), iz1), tx(xBack, yOf(iu1), iz1), tx(xBack, yOf(iu0), iz0), darkRim);
    }

    // Boîtier de signalisation ferroviaire fixé sur le piédroit droit (côté quai A ou B)
    const sigX = px + dirX * 0.28;
    const sigY = 15.5 - 1.62 * dirX;
    bag.box(sigX, sigY, 2.75, 0.14, 0.34, 0.74, boxBlack);
    bag.box(sigX + dirX * 0.06, sigY, 3.06, 0.16, 0.30, 0.04, darkRim); // Visière haute
    bag.box(sigX + dirX * 0.06, sigY, 2.72, 0.16, 0.30, 0.04, darkRim); // Visière basse
    // Feu vert (haut) & feu rouge (bas)
    bag.cyl(sigX + dirX * 0.075, sigY, 2.92, 0.105, 0.04, 10, green ? 0x3cc96e : 0x262b30, green ? 1.5 : 0, Math.PI / 2);
    bag.cyl(sigX + dirX * 0.075, sigY, 2.58, 0.105, 0.04, 10, green ? 0x262b30 : 0xe0483e, green ? 0 : 1.5, Math.PI / 2);
  }
  return bag.build();
}

/** Construit les deux bouches en éventail (arche exacte) pour le lancer de rayon du tunnel profond. */
function buildTunnelPortals(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const tan: number[] = [];
  const localPos: number[] = [];
  const meta: number[] = []; // x = curveSign (-1 ou +1), y = phase rame

  const ring = archRing(2.90, 4.62, 16);
  const centerU = 0;
  const centerZ = 1.65;

  for (const [px, dirX, curveSign, phase] of [[0.72, 1, 1.0, 0.0], [55.28, -1, -1.0, 0.52]] as const) {
    // Repère local : T = droite en regardant dans le tunnel (perpendiculaire à N vers la station), B = +Z (haut), N = vers la station
    const n3 = tx(dirX, 0, 0);
    const t3 = tx(0, dirX, 0);
    const yOf = (u: number): number => 15.5 + u * dirX;

    const pushV = (u: number, z: number): void => {
      const p = tx(px, yOf(u), z);
      pos.push(p[0], p[1], p[2]);
      nor.push(n3[0], n3[1], n3[2]);
      tan.push(t3[0], t3[1], t3[2]);
      localPos.push(u, z);
      meta.push(curveSign, phase);
    };

    // Même enroulement (center, u0, u1) pour ouest et est : cross(p0-c, p1-c) pointe toujours vers +dirX
    for (let i = 0; i < ring.length - 1; i++) {
      const [u0, z0] = ring[i]!;
      const [u1, z1] = ring[i + 1]!;
      pushV(centerU, centerZ);
      pushV(u0, z0);
      pushV(u1, z1);
    }
    // Triangle bas pour fermer le bas de la fosse
    const [uFirst, zFirst] = ring[0]!;
    const [uLast, zLast] = ring[ring.length - 1]!;
    pushV(centerU, centerZ);
    pushV(uLast, zLast);
    pushV(uFirst, zFirst);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute("aTan", new THREE.BufferAttribute(new Float32Array(tan), 3));
  g.setAttribute("aLocal", new THREE.BufferAttribute(new Float32Array(localPos), 2));
  g.setAttribute("aMeta", new THREE.BufferAttribute(new Float32Array(meta), 2));
  g.computeBoundingSphere();
  return g;
}

/**
 * Shader de tunnel courbe profond (42 m) à vraie parallaxe 3D :
 *   - Parois & voûte en voussoirs/arcs/câbles cuits dans Blender (GL_REPEAT sans couture)
 *   - Ballast, traverses bois et double rail acier avec reflets froids
 *   - Lueur d'une station suivante au loin dans la courbe
 *   - Rame lointaine s'éloignant avec deux feux arrière rouges discrets (zéro confusion avec lampe torche !)
 */
function makeTunnelPortalMaterial(
  colTex: THREE.Texture,
  ndTex: THREE.Texture | null,
  timeU: { value: number },
  lowU: { value: number },
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCol: { value: colTex },
      uNd: { value: ndTex },
      uUseNd: { value: ndTex ? 1.0 : 0.0 },
      uTime: timeU,
      uLow: lowU,
    },
    vertexShader: /* glsl */ `
      attribute vec3 aTan;
      attribute vec2 aLocal;
      attribute vec2 aMeta;
      varying vec3 vNor;
      varying vec3 vTan;
      varying vec3 vWorld;
      varying vec2 vLocal;
      varying vec2 vMeta;
      void main() {
        vNor = normalize(mat3(modelMatrix) * normal);
        vTan = normalize(mat3(modelMatrix) * aTan);
        vLocal = aLocal;
        vMeta = aMeta;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uCol;
      uniform sampler2D uNd;
      uniform float uUseNd;
      uniform float uTime;
      uniform float uLow;
      varying vec3 vNor;
      varying vec3 vTan;
      varying vec3 vWorld;
      varying vec2 vLocal;
      varying vec2 vMeta;

      // Distance signée intérieure du profil du tunnel (négatif = dedans, positif = paroi touchée)
      float tunnelSDF(vec2 q) {
        // Largeur ±1.46 m, piédroits droits jusqu'à y = 2.40 m, voûte demi-elliptique jusqu'à y = 4.62 m
        float wallX = abs(q.x) - 1.46;
        if (q.y <= 2.40) return wallX;
        vec2 e = vec2(q.x / 1.46, (q.y - 2.40) / 2.22);
        return (length(e) - 1.0) * 1.65;
      }

      void main() {
        vec3 N = normalize(vNor);
        vec3 T = normalize(vTan);
        vec3 B = vec3(0.0, 1.0, 0.0);
        vec3 V = normalize(vWorld - cameraPosition);

        // Direction du rayon dans le repère du tunnel : x=latéral, y=haut, z=profondeur (>0)
        float dx = dot(V, T);
        float dy = dot(V, B);
        float dz = max(-dot(V, N), 0.14);
        vec2 slope = vec2(dx, dy) / dz;

        float curv = vMeta.x * 0.0038;
        float maxD = 42.0;

        // Intersection sol de la voie (y = 0)
        float tFloor = slope.y < -0.001 ? clamp(-vLocal.y / slope.y, 0.0, maxD + 1.0) : maxD + 1.0;

        // Marche rapide vers la paroi courbe (14 pas haute, 9 pas basse) + 3 bissections
        float tWall = maxD;
        bool hitWall = false;
        float tPrev = 0.0;
        int steps = uLow < 0.5 ? 14 : 9;
        for (int i = 1; i <= 14; i++) {
          if (i > steps) break;
          float frac = float(i) / float(steps);
          float t = maxD * frac * frac * 0.65 + maxD * frac * 0.35;
          vec2 p = vLocal + slope * t;
          p.x -= curv * t * t;
          if (tunnelSDF(p) >= 0.0) {
            float lo = tPrev, hi = t;
            for (int j = 0; j < 3; j++) {
              float mid = 0.5 * (lo + hi);
              vec2 pm = vLocal + slope * mid;
              pm.x -= curv * mid * mid;
              if (tunnelSDF(pm) >= 0.0) hi = mid; else lo = mid;
            }
            tWall = 0.5 * (lo + hi);
            hitWall = true;
            break;
          }
          tPrev = t;
        }

        float tHit = min(tFloor, tWall);
        bool isFloor = tFloor < tWall && tFloor <= maxD;
        vec2 pHit = vLocal + slope * tHit;
        pHit.x -= curv * tHit * tHit;

        vec3 fogCol = vec3(0.032, 0.052, 0.068);
        vec3 col = fogCol;

        if (isFloor) {
          // Ballast sombre, traverses bois tous les 1,10 m et double rail acier à ±0,60 m (alignés au cm sur place.ts !)
          float sleeper = smoothstep(0.16, 0.09, abs(fract(tHit / 1.10) - 0.5)) * step(abs(pHit.x), 1.00);
          float grain = fract(sin(dot(floor(vec2(pHit.x * 16.0, tHit * 12.0)), vec2(12.9898, 78.233))) * 43758.5453);
          vec3 ballast = mix(vec3(0.055, 0.065, 0.072), vec3(0.088, 0.092, 0.098), grain);
          col = mix(ballast, vec3(0.095, 0.075, 0.060), sleeper * 0.8);
          float rail = smoothstep(0.062, 0.028, abs(abs(pHit.x) - 0.60));
          float railGlint = rail * (0.38 + 0.45 * exp(-tHit * 0.06));
          col = mix(col, vec3(0.24, 0.30, 0.34), railGlint);
          // Reflet de la station proche & des veilleuses froides le long des rails
          float lampPool = 0.5 + 0.5 * cos(tHit * 0.5236);
          col += vec3(0.05, 0.09, 0.12) * rail * lampPool * exp(-tHit * 0.05);
        } else if (hitWall) {
          // Développé angulaire V [0..1] : 0=bas gauche → 0.5=clé de voûte → 1=bas droit
          float v;
          if (pHit.y <= 2.40) {
            float f = clamp(pHit.y / 2.40, 0.0, 1.0) * 0.28;
            v = pHit.x < 0.0 ? f : 1.0 - f;
          } else {
            float ang = atan(max(0.0, pHit.y - 2.40) / 2.22, -pHit.x / 1.46); // 0 à gauche → PI à droite
            v = 0.28 + (ang / 3.14159265) * 0.44;
          }
          // GL_REPEAT matériel sur U (12 m par tuile, zéro fract() → zéro couture mipmap)
          vec2 uv = vec2(tHit / 12.0, clamp(v, 0.005, 0.995));
          vec3 tex = texture2D(uCol, uv).rgb;
          if (uUseNd > 0.5 && uLow < 0.5) {
            vec3 nd = texture2D(uNd, uv).rgb;
            float ridge = clamp(nd.r * 2.0 - 1.0, -1.0, 1.0);
            // Légère prise de lumière rasante sur les arcs et chemins de câbles
            tex *= 0.88 + 0.26 * max(0.0, ridge * (pHit.x < 0.0 ? -1.0 : 1.0));
          }
          // Lumière de la station qui s'atténue sur les 10 premiers mètres + ambiance de secours
          float entryLight = exp(-tHit * 0.14) * 0.85;
          col = tex * (0.48 + entryLight);
        }

        // Lueur douce de la station suivante au bout de la courbe (t = 28..42 m)
        float nextDist = smoothstep(22.0, 41.0, tHit);
        float curveGlow = exp(-pow((pHit.x - curv * 180.0) * 0.55, 2.0)) * smoothstep(0.0, 1.2, pHit.y);
        vec3 stationGlow = vec3(0.11, 0.20, 0.25) * nextDist * (0.55 + 0.45 * curveGlow);

        // Rame lointaine qui s'éloigne (cran haut uniquement, coupée au cran bas et si calme)
        // Deux feux arrière rouges tamisés + bande de fenêtres bleutées très douces dans la brume (jamais de faisceau blanc !)
        if (uLow < 0.5) {
          float cyc = fract(uTime * 0.055 + vMeta.y);
          if (cyc < 0.62) {
            float prog = cyc / 0.62;
            float tTrain = mix(11.0, 39.0, prog * prog * 0.45 + prog * 0.55);
            if (tTrain < tHit) {
              vec2 pt = vLocal + slope * tTrain;
              pt.x -= curv * tTrain * tTrain;
              if (abs(pt.x) < 1.18 && pt.y > 0.32 && pt.y < 3.45) {
                float fade = smoothstep(0.0, 0.12, prog) * smoothstep(1.0, 0.72, prog) * exp(-tTrain * 0.042);
                // Silhouette sombre de la voiture de queue
                vec3 car = vec3(0.035, 0.048, 0.062);
                // Fenêtre arrière centrale très discrète
                float rearWin = step(abs(pt.x), 0.52) * step(1.75, pt.y) * step(pt.y, 2.72);
                car += vec3(0.14, 0.22, 0.26) * rearWin * 0.55;
                // Deux feux arrière rouges de fin de convoi (à ±0.66 m, z = 1.38 m)
                float l1 = length(pt - vec2(-0.66, 1.38));
                float l2 = length(pt - vec2(0.66, 1.38));
                float tail = exp(-l1 * l1 * 55.0) + exp(-l2 * l2 * 55.0);
                float halo = (exp(-l1 * l1 * 6.5) + exp(-l2 * l2 * 6.5)) * 0.35;
                car += vec3(0.92, 0.16, 0.12) * (tail * 1.15 + halo);
                col = mix(col, car, clamp(0.88 * fade, 0.0, 0.92));
              }
            }
          }
        }

        // Brume souterraine progressive qui fond la profondeur dans le noir bleuté du métro
        float fogAmt = 1.0 - exp(-tHit * 0.058);
        col = mix(col, fogCol, fogAmt) + stationGlow * (1.0 - fogAmt * 0.35);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export async function buildMetroLointain(inside: THREE.Material, low: boolean): Promise<MetroLointain> {
  const group = new THREE.Group();
  group.name = "lointain-metro";
  const timeU = { value: 0 };
  const lowU = { value: low ? 1.0 : 0.0 };
  const disposables: { dispose(): void }[] = [];

  const [colTex, ndTex] = await Promise.all([
    loadWebp(`${TEX_BASE}/${low ? "tunnel_basse_col.webp" : "tunnel_col.webp"}`, true),
    low ? Promise.resolve(null) : loadWebp(`${TEX_BASE}/tunnel_nd.webp`, false).catch(() => null),
  ]);
  disposables.push(colTex);
  if (ndTex) disposables.push(ndTex);

  // 1. Portiques béton + signaux vert/rouge (1 appel, utilise la matière du lieu)
  const frameGeo = buildTunnelFrames();
  const frameMesh = new THREE.Mesh(frameGeo, inside);
  frameMesh.name = "metro-lointain-portiques";
  group.add(frameMesh);
  disposables.push(frameGeo);

  // 2. Portails de tunnel profond à lancer de rayon (1 appel)
  const portalGeo = buildTunnelPortals();
  const portalMat = makeTunnelPortalMaterial(colTex, ndTex, timeU, lowU);
  const portalMesh = new THREE.Mesh(portalGeo, portalMat);
  portalMesh.name = "metro-lointain-tunnels";
  group.add(portalMesh);
  disposables.push(portalGeo, portalMat);

  let isLow = low;

  return {
    group,
    setLow(next: boolean): void {
      isLow = next;
      lowU.value = next ? 1.0 : 0.0;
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
