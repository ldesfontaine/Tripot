import * as THREE from "three";
import { lerp } from "../../common/three/ease.js";
import { assemble, ball, box, paint, slab, superellipse, tube, turned } from "../../common/three/shapes.js";
import { canvasTexture, fbm, makeCanvas, noise, normalTexture, pixelTexture } from "../../common/three/textures.js";
import { WATER } from "./layout.js";

/*
 * Le lieu : une table de terrasse en bord de lagon, en fin d'après-midi. Planches usées, natte
 * tressée sous le plateau, lanterne, cocos, savates, et la caisse en fer qui sert de banque.
 * L'ombre des palmes est peinte une fois (texture), pas calculée.
 */

/** La table déborde largement : on n'en voit jamais le bord, même caméra basse. */
const W = 69;
const H = 45;

/** Position de la caisse : c'est d'elle que partent les billets de la banque. */
export const BANK = new THREE.Vector3(-WATER.a - 0.2, 0, -WATER.b - 0.55);

function planks(): THREE.Mesh {
  const rows = 9;
  const map = pixelTexture(1024, 640, true, (u, v, out) => {
    const r = Math.floor(v * rows);
    const inRow = v * rows - r;
    const joint = noise(r * 7.3, 1.5, 4) * 0.7 + 0.15;
    const half = u > joint ? 1 : 0;
    const seed = r * 13 + half * 5;
    const grain = fbm(u * 7 + seed, inRow * 9 + seed, 4, seed);
    const fibre = noise(u * 26 + seed, inRow * 60, seed + 3);
    const wear = fbm(u * 5, v * 5, 3, 77);
    const gap = Math.min(inRow, 1 - inRow) < 0.022 || Math.abs(u - joint) < 0.0012 ? 0.25 : 1;
    const t = grain * 0.7 + fibre * 0.3;
    const tone = (0.78 + noise(seed, 3.1, 9) * 0.34) * gap * (0.82 + wear * 0.34);
    out[0] = lerp(104, 186, t) * tone;
    out[1] = lerp(70, 137, t) * tone;
    out[2] = lerp(50, 96, t) * tone;
  });
  const normal = normalTexture(256, 1.6, (u, v) => {
    const row = (v * 4) % 1;
    return Math.min(1, Math.min(row, 1 - row) * 14) * 1.2 + fbm(u * 3, v * 30, 3, 6, 3) * 0.5;
  });
  normal.repeat.set(3, (rows / 4) * 1.5);
  map.repeat.set(1.5, 1.5);
  map.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map, normalMap: normal, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.78 }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

/** Natte de pandanus : tressage dessus-dessous, bordure à chevrons. */
function mat(): THREE.Mesh {
  const NX = 208;
  const NY = 158;
  const px = 7;
  const rgb = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const straw = ["#a98457", "#b48f60", "#9c7850"].map(rgb);
  const red = rgb("#6e3b38");
  const plum = rgb("#54405a");
  // Chaque brin passe dessus puis dessous : une ombre d'un côté ou de l'autre. Une couleur par brin, sept nuances en travers.
  const shade = Array.from({ length: px }, (_, k) => {
    const t = (k + 0.5) / px;
    const dark = Math.max(0.42 * (1 - t / 0.3), 0.36 * ((t - 0.75) / 0.25), 0);
    return { dark, light: dark > 0 ? 0 : 0.08 };
  });
  const tone = (x: number, y: number) => {
    const edge = Math.min(x, y, NX - 1 - x, NY - 1 - y);
    const along = edge === y || edge === NY - 1 - y ? x : y;
    const zig = Math.abs(((along + 600) % 12) - 6);
    if (edge >= 4 && edge <= 14) {
      const d = Math.abs(edge - 9 - (zig - 3) * 1.1);
      if (d < 0.9) return red;
      if (d < 2) return plum;
    }
    return straw[(x * 7 + y * 13 + ((x * y) % 5)) % 3]!;
  };
  const tones = Array.from({ length: NX * NY }, (_, k) => tone(k % NX, Math.floor(k / NX)));
  const map = pixelTexture(NX * px, NY * px, true, (u, v, out) => {
    const i = Math.floor(u * NX * px + 0.5);
    const j = Math.floor(v * NY * px + 0.5);
    const x = Math.floor(i / px);
    const y = Math.floor(j / px);
    const c = tones[y * NX + x]!;
    const { dark, light } = shade[(x + y) % 2 ? j % px : i % px]!;
    out[0] = lerp(lerp(c[0]!, 40, dark), 255, light);
    out[1] = lerp(lerp(c[1]!, 18, dark), 236, light);
    out[2] = lerp(lerp(c[2]!, 24, dark), 200, light);
  });
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 8;
  const w = (WATER.a + 1.5) * 2;
  const h = (WATER.b + 1.35) * 2;
  const m = new THREE.Mesh(box(w, 0.035, h, 0.012), new THREE.MeshStandardMaterial({ map, roughness: 0.9 }));
  m.rotation.y = -0.035;
  return m;
}

/** Ombre portée des palmes au-dessus de la terrasse. */
function palmShade(): THREE.Mesh {
  const [sharp, g] = makeCanvas(768, 512);
  g.fillStyle = "#fff";
  const frond = (x: number, y: number, a: number, len: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.fillRect(0, -3, len, 6);
    for (let k = 0; k < 26; k++) {
      const t = k / 26;
      const l = len * 0.34 * Math.sin(Math.PI * (0.15 + t * 0.8));
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(t * len, 0);
        g.quadraticCurveTo(t * len + l * 0.45, s * l * 0.5, t * len + l * 0.75, s * l);
        g.quadraticCurveTo(t * len + l * 0.3, s * l * 0.55, t * len + 7, 0);
        g.fill();
      }
    }
    g.restore();
  };
  frond(-30, 30, 0.42, 420);
  frond(-20, -10, 0.05, 460);
  frond(790, 60, 2.55, 400);
  frond(800, 0, 2.95, 380);
  frond(-40, 420, -0.35, 330);
  // Un seul flou, sur le dessin fini.
  const [c, soft] = makeCanvas(768, 512);
  soft.filter = "blur(7px)";
  soft.drawImage(sharp, 0, 0);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(33, 23.4), new THREE.MeshBasicMaterial({ color: 0x1a0c18, alphaMap: canvasTexture(c, false), transparent: true, opacity: 0.4, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

/** Lanterne : le métal rejoint les objets de la table, le verre et la flamme restent à part. */
function lantern(): { metal: THREE.BufferGeometry; light: THREE.Group } {
  const g = new THREE.Group();
  const metal = assemble([
      paint(turned([[0, 0], [0.46, 0], [0.48, 0.05], [0.42, 0.22], [0.22, 0.3], [0, 0.3]], 36), 0x5a3a2e),
      paint(turned([[0.2, 0], [0.25, 0.03], [0.2, 0.08]], 32), 0xd8a65a, [0, 0.3, 0]),
      paint(turned([[0.24, 0], [0.27, 0.05], [0.16, 0.2], [0.12, 0.34], [0, 0.36]], 32), 0x5a3a2e, [0, 1.12, 0]),
      ...[-1, 1].map((s) => paint(tube([[s * 0.34, 0.2, 0], [s * 0.44, 0.7, 0], [s * 0.3, 1.25, 0], [s * 0.12, 1.36, 0]], () => 0.028, 24, 8), 0x4a2f27)),
      paint(tube([[-0.36, 1.05, 0], [-0.3, 1.62, 0.1], [0.3, 1.62, 0.1], [0.36, 1.05, 0]], () => 0.014, 28, 6), 0xd8a65a),
    ]);
  const glass = new THREE.Mesh(turned([[0.18, 0], [0.27, 0.2], [0.29, 0.38], [0.2, 0.68], [0.18, 0.76]], 32), new THREE.MeshPhysicalMaterial({ color: 0xffe2b8, transparent: true, opacity: 0.28, roughness: 0.08, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }));
  glass.position.y = 0.37;
  const flame = new THREE.Mesh(turned([[0, 0], [0.055, 0.08], [0.04, 0.2], [0, 0.34]], 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffcf86).multiplyScalar(2) }));
  flame.position.y = 0.42;
  g.add(glass, flame);
  return { metal, light: g };
}

/** La banque : une boîte à biscuits en fer, ouverte, pleine de liasses. */
function cashBox(): THREE.BufferGeometry {
  const parts = [
    paint(box(1.5, 0.05, 0.95, 0.02), 0x5b2f78, [0, 0.025, 0]),
    ...[-1, 1].map((s) => paint(box(1.5, 0.42, 0.04, 0.015), 0x69407b, [0, 0.21, s * 0.46])),
    ...[-1, 1].map((s) => paint(box(0.04, 0.42, 0.95, 0.015), 0x5b2f78, [s * 0.735, 0.21, 0])),
    paint(box(1.5, 0.05, 0.95, 0.02), 0x7d5191, [0, 0.62, -0.78], [1.15, 0, 0]),
    ...[-1, 1].map((s) => paint(box(1.52, 0.03, 0.05, 0.01), 0xd8a65a, [0, 0.42, s * 0.465])),
  ];
  for (let k = 0; k < 4; k++) {
    const x = -0.52 + k * 0.35;
    parts.push(paint(box(0.3, 0.28 + (k % 2) * 0.05, 0.66, 0.012), 0xf2ddb2, [x, 0.2, 0], [0, 0.03 * (k - 1.5), 0]));
    parts.push(paint(box(0.31, 0.3 + (k % 2) * 0.05, 0.12, 0.012), 0xd96542, [x, 0.2, 0], [0, 0.03 * (k - 1.5), 0]));
  }
  return assemble(parts);
}

function coconuts(): THREE.BufferGeometry {
  const shell = (x: number, z: number, a: number) => [
    paint(turned([[0, 0], [0.24, 0.03], [0.42, 0.2], [0.46, 0.4], [0.44, 0.41]], 32), 0x5c3726, [x, 0, z], [a, 0, 0]),
    paint(turned([[0.44, 0.4], [0.4, 0.41], [0.36, 0.3], [0.2, 0.12], [0, 0.09]], 32), 0xfbf1de, [x, 0, z], [a, 0, 0]),
  ];
  const whole = turned([[0, 0], [0.3, 0.04], [0.5, 0.32], [0.44, 0.66], [0.16, 0.92], [0, 0.95]], 32);
  return assemble([...shell(0, 0, 0.32), ...shell(0.95, 0.35, 0), paint(whole, 0x8a5a34, [-0.75, 0.02, -0.5], [0.4, 0.3, 1.1])]);
}

function shells(): THREE.BufferGeometry {
  const spiral = (x: number, z: number, s: number, c: number, r: number) => {
    const pts: [number, number, number][] = Array.from({ length: 16 }, (_, k) => {
      const a = (k / 15) * Math.PI * 5;
      const q = 1 - k / 15;
      return [Math.cos(a) * 0.12 * q, (1 - q) * 0.34, Math.sin(a) * 0.12 * q];
    });
    return paint(tube(pts, (t) => 0.1 * (1 - t) + 0.006, 80, 12), c, [x, 0.1 * s, z], [1.25, r, 0], s);
  };
  return assemble([spiral(0, 0, 1.3, 0xf3cfae, 0.4), spiral(0.62, 0.3, 0.95, 0xe79a86, 2.2), paint(ball(0.16, 20), 0xc9a3cf, [-0.5, 0.06, 0.36], undefined, [1.2, 0.5, 0.9])]);
}

/** Une savate à plat, talon vers +z. */
function savateGeometry(c: number, shade: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, -0.245);
  s.bezierCurveTo(0.1, -0.25, 0.092, -0.11, 0.08, -0.04);
  s.bezierCurveTo(0.082, 0.06, 0.135, 0.12, 0.115, 0.2);
  s.bezierCurveTo(0.09, 0.285, -0.07, 0.285, -0.1, 0.2);
  s.bezierCurveTo(-0.125, 0.11, -0.075, 0.04, -0.082, -0.04);
  s.bezierCurveTo(-0.1, -0.13, -0.095, -0.245, 0, -0.245);
  return assemble([
    paint(slab(s, 0.036, 0.012, 4), shade, [0, 0, 0]),
    paint(slab(s, 0.034, 0.012, 4), c, [0, 0.034, 0]),
    paint(tube([[0.01, 0.06, -0.15], [0.055, 0.125, -0.07], [0.09, 0.06, 0.045]], () => 0.017, 18, 10), 0xfff3dc),
    paint(tube([[0.01, 0.06, -0.15], [-0.045, 0.125, -0.07], [-0.082, 0.06, 0.045]], () => 0.017, 18, 10), 0xfff3dc),
    paint(ball(0.024, 14), 0xfff3dc, [0.01, 0.075, -0.15]),
  ]);
}

export interface Terrace {
  group: THREE.Group;
  live(now: number): void;
  detail(low: boolean): void;
}

/** `y` : hauteur du dessus de la table. */
export function makeTerrace(y: number): Terrace {
  const group = new THREE.Group();
  const table = planks();
  table.position.y = y - 0.035;
  const rug = mat();
  rug.position.y = y - 0.018;
  const shade = palmShade();
  shade.position.set(0, y + 0.012, 0);
  const { metal, light } = lantern();
  const spot = new THREE.Vector3(WATER.a + 0.95, y, -WATER.b - 0.75);
  light.position.copy(spot);
  const glow = new THREE.PointLight(0xffb56b, 9, 11, 1.7);
  glow.position.set(spot.x, y + 0.85, spot.z);
  // Tout ce qui est posé sur la table ne bouge jamais : un seul maillage, un seul appel de dessin.
  const slippers = assemble([savateGeometry(0xe0568a, 0x7a2347).rotateY(0.5), savateGeometry(0xe0568a, 0x7a2347).rotateY(0.18).translate(0.33, 0, 0.12)]);
  const things = new THREE.Mesh(
    assemble([
      metal.translate(spot.x, y, spot.z),
      cashBox().rotateY(0.28).translate(BANK.x, y, BANK.z),
      coconuts().translate(-WATER.a - 1.4, y, WATER.b * 0.35),
      shells().translate(-WATER.a + 0.4, y, WATER.b + 0.9),
      slippers.scale(4.6, 4.6, 4.6).translate(WATER.a - 0.4, y, WATER.b + 1.5),
      paint(slab(new THREE.Shape(superellipse(0.62, 0.62, 2, 40)), 0.03, 0.01), 0x6b2f2a, [spot.x, y, spot.z]),
      stem().translate(-2.4, y + 0.06, -WATER.b - 1.5),
    ]),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58, side: THREE.DoubleSide }),
  );
  things.castShadow = things.receiveShadow = true;
  for (const m of [table, rug]) m.receiveShadow = true;
  group.add(table, rug, shade, light, glow, things);
  return {
    group,
    detail(low) {
      group.traverse((o) => {
        o.userData.casts ??= o.castShadow;
        o.castShadow = !low && (o.userData.casts as boolean);
      });
    },
    live(now) {
      const t = now / 1000;
      // La flamme respire, les palmes bougent à peine.
      glow.intensity = 9 + Math.sin(t * 7.3) * 0.8 + Math.sin(t * 13.7) * 0.5;
      shade.position.x = Math.sin(t * 0.32) * 0.22;
      shade.rotation.z = Math.sin(t * 0.24) * 0.012;
    },
  };
}

/** Une brindille de bois flotté, pour casser la symétrie. */
function stem(): THREE.BufferGeometry {
  return paint(tube([[0, 0, 0], [0.7, 0.06, 0.12], [1.3, 0.02, -0.05], [1.9, 0.1, 0.1]], (t) => 0.075 - t * 0.045, 24, 8), 0xa88a78);
}
