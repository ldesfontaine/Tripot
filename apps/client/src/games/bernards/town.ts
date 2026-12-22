import * as THREE from "three";
import { HALF_W, LIMITS, NORTH, QUAY_Y, Rng, zoneAt, type City, type Obstacle } from "@tripot/shared/bernards";
import { ball, rod, tube, turned } from "../common/three/shapes.js";
import { MAP, cityMaterial, type CityLight } from "./light.js";
import { fuse, part } from "./models.js";

/*
 * Le décor de la Basse-Ville, dérivé du même plan que les règles : ce qui bloque la vue dans le jeu la
 * bloque à l'écran. Tout est fondu en quelques géométries par quartier ; rien ne se crée en jeu.
 */

type G = THREE.BufferGeometry;
/** Arêtes vives pour le décor : des centaines de boîtes, douze triangles chacune. */
const box = (w: number, h: number, d: number, _r?: number): G => new THREE.BoxGeometry(w, h, d);
const WALLS = [0x5a3f66, 0x6b4656, 0x44486f, 0x72503f, 0x4d3a5c, 0x3e5068];
const AWNINGS = [0xd8432f, 0xf5b53d, 0x3f63d8, 0xff6f9c, 0xf07a32];
const NEON = [0xff4f8a, 0x46d2ff, 0xffb23e, 0xa87bff];
const WINDOW = 0xffc56e;

/** Enseignes : un atlas dessiné une fois. Les mots sont ceux de la Basse-Ville. */
const SIGNS = ["BIJOUTERIE", "LAVOMATIC", "CLÉS 24 H", "BAR", "PRESSING", "MACHINES", "FRITES", "HÔTEL", "CASINO", "PARI", "TABAC", "VIDÉO"] as const;
const COLS = 3;
const SIGN_W = 512;
const SIGN_H = 160;

function signAtlas(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = COLS * SIGN_W;
  c.height = Math.ceil(SIGNS.length / COLS) * SIGN_H;
  const g = c.getContext("2d")!;
  g.fillStyle = "#120c18";
  g.fillRect(0, 0, c.width, c.height);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  SIGNS.forEach((s, i) => {
    const x = (i % COLS) * SIGN_W;
    const y = Math.floor(i / COLS) * SIGN_H;
    const color = `#${NEON[i % NEON.length]!.toString(16)}`;
    g.strokeStyle = color;
    g.lineWidth = 7;
    g.beginPath();
    g.roundRect(x + 14, y + 14, SIGN_W - 28, SIGN_H - 28, i % 2 ? 60 : 16);
    g.stroke();
    g.font = "800 84px 'Bricolage Grotesque Variable'";
    const w = g.measureText(s).width;
    g.save();
    g.translate(x + SIGN_W / 2, y + SIGN_H / 2 + 5);
    g.scale(Math.min(1, (SIGN_W - 90) / w), 1);
    g.fillStyle = i % 3 === 1 ? "#fff3dc" : color;
    g.fillText(s, 0, 0);
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

interface Bag {
  solid: G[];
  signs: { i: number; x: number; y: number; z: number; w: number; tilt: number }[];
}

/** Façade percée de fenêtres, tournée vers le sud (la caméra) ou vers la rue. */
function windows(out: G[], rng: Rng, x: number, z: number, w: number, y0: number, y1: number, turn: number, lit: number): void {
  const cols = Math.max(1, Math.floor(w / 1.35));
  const rows = Math.max(1, Math.floor((y1 - y0) / 1.5));
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const off = (i - (cols - 1) / 2) * (w / cols);
      const on = rng.chance(lit);
      const color = on ? rng.pick([WINDOW, 0xff9a5c, 0x9fd8ff, WINDOW]) : 0x241b30;
      const g = new THREE.PlaneGeometry(0.72, 0.92);
      const at: [number, number, number] = [x + Math.cos(turn) * off, y0 + 0.75 + j * 1.5, z - Math.sin(turn) * off];
      out.push(part(g, color, at, [0, turn, 0], undefined, on ? rng.range(0.5, 1.15) : 0));
      if (on && rng.chance(0.2)) {
        // Quelqu'un est encore debout.
        out.push(part(new THREE.CircleGeometry(0.13, 10), 0x2a1830, [at[0] + Math.sin(turn) * 0.02, at[1] - 0.12, at[2] + Math.cos(turn) * 0.02], [0, turn, 0]), part(new THREE.PlaneGeometry(0.34, 0.3), 0x2a1830, [at[0] + Math.sin(turn) * 0.02, at[1] - 0.34, at[2] + Math.cos(turn) * 0.02], [0, turn, 0]));
      }
    }
}

function shop(bag: Bag, o: Obstacle, rng: Rng, height: number, front: "sud" | "deux"): void {
  const { x, y, hw, hd } = o;
  const z = -y;
  const wall = WALLS[o.v % WALLS.length]!;
  const s = bag.solid;
  s.push(part(box(hw * 2 - 0.08, height, hd * 2, 0.08), wall, [x, height / 2, z]));
  s.push(part(box(hw * 2 + 0.1, 0.22, hd * 2 + 0.2, 0.06), 0x2c2136, [x, height + 0.05, z]));
  // Le toit se voit d'en haut : climatiseurs, cheminées, trappes.
  for (let i = 0; i < 2 + (o.v % 3); i++) {
    const rx = x + rng.range(-hw + 0.6, hw - 0.6);
    const rz = z + rng.range(-hd + 0.6, hd - 0.6);
    s.push(part(box(0.8, 0.5, 0.7, 0.06), 0x6e6580, [rx, height + 0.4, rz]), part(rod(0.22, 0.06, 12), 0x2b2433, [rx, height + 0.67, rz]));
  }
  for (const dir of front === "deux" ? [1, -1] : [1]) {
    const f = z + dir * (hd + 0.02);
    const turn = dir > 0 ? 0 : Math.PI;
    const awning = AWNINGS[(o.v + (dir > 0 ? 0 : 2)) % AWNINGS.length]!;
    // Vitrine éclairée, porte, store rayé.
    s.push(part(new THREE.PlaneGeometry(hw * 1.15, 1.35), 0xffd08a, [x - hw * 0.25 * dir, 1.05, f], [0, turn, 0], undefined, 0.95));
    for (let i = 0; i < 4; i++) s.push(part(box(0.24, rng.range(0.25, 0.7), 0.1, 0.04), rng.pick([0x5a2f4a, 0x8a4a3a, 0x3f3a6a]), [x - hw * 0.25 * dir + (i - 1.5) * hw * 0.26, 0.62, f + dir * 0.03]));
    s.push(part(box(0.95, 1.9, 0.08, 0.03), 0x3b2a44, [x + hw * 0.62 * dir, 0.95, f]));
    s.push(part(ball(0.05, 8), 0xffc23e, [x + hw * 0.62 * dir - 0.3, 0.95, f + dir * 0.07]));
    const n = Math.max(3, Math.round(hw * 2.4));
    for (let i = 0; i < n; i++) s.push(part(box((hw * 1.9) / n, 0.06, 0.95, 0.02), i % 2 ? 0xf3e6cf : awning, [x + (i - (n - 1) / 2) * ((hw * 1.9) / n), 1.98, f + dir * 0.42], [dir * 0.42, 0, 0], undefined, 0.05));
    if (height > 3.4) windows(s, rng, x, f, hw * 1.8, 2.75, height - 0.3, turn, 0.55);
    if (dir > 0) bag.signs.push({ i: [0, 2, 3, 4, 6, 7, 10, 11][o.v % 8]!, x, y: 2.62, z: f + 0.12, w: Math.min(3.4, hw * 1.5), tilt: 0 });
  }
}

function stall(s: G[], o: Obstacle, rng: Rng): void {
  const { x, hw, hd } = o;
  const z = -o.y;
  const color = AWNINGS[o.v % AWNINGS.length]!;
  s.push(part(box(hw * 2, 0.85, hd * 1.5, 0.06), 0x8a5636, [x, 0.43, z]), part(box(hw * 2 + 0.1, 0.07, hd * 1.6, 0.02), 0xc98f5a, [x, 0.89, z]));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.push(part(rod(0.045, 2.3, 6), 0x5d3423, [x + sx * (hw - 0.08), 1.15, z + sz * (hd - 0.12)]));
  const n = 8;
  for (let i = 0; i < n; i++) {
    const px = x + (i - (n - 1) / 2) * ((hw * 2.2) / n);
    for (const side of [-1, 1]) s.push(part(box((hw * 2.2) / n, 0.05, hd * 1.35, 0.02), i % 2 ? 0xf3e6cf : color, [px, 2.4, z + side * hd * 0.58], [side * 0.38, 0, 0], undefined, 0.07));
  }
  // La marchandise.
  const goods = [0xff7a3c, 0xffc23e, 0x9be08a, 0xff6f9c, 0xe23b2a, 0xb48cff];
  for (let i = 0; i < 12; i++) {
    const c = goods[(o.v + Math.floor(i / 4)) % goods.length]!;
    s.push(part(ball(rng.range(0.1, 0.15), 8), c, [x + (i % 6 - 2.5) * hw * 0.3, 1.02, z + (i < 6 ? 0.25 : -0.12) + 0.1]));
  }
  // Ampoules sous l'auvent.
  for (let i = 0; i < 4; i++) s.push(part(ball(0.07, 8), 0xffc870, [x + (i - 1.5) * hw * 0.5, 2.02, z + hd * 1.05], undefined, undefined, 3));
}

function furniture(s: G[], o: Obstacle, rng: Rng): void {
  const { x, hw, hd } = o;
  const z = -o.y;
  switch (o.k) {
    case "table":
      s.push(part(rod(0.72, 0.06, 20), 0xe9dcc6, [x, 0.76, z]), part(rod(0.05, 0.75, 8), 0x3b3346, [x, 0.38, z]), part(rod(0.3, 0.05, 14), 0x3b3346, [x, 0.03, z]));
      s.push(part(ball(0.08, 8), 0xffb23e, [x, 0.9, z], undefined, [0.8, 1.3, 0.8], 2.4), part(rod(0.07, 0.16, 8), 0xff6f9c, [x + 0.35, 0.87, z + 0.15]), part(rod(0.16, 0.03, 12), 0xfbf6ee, [x - 0.3, 0.8, z - 0.2]));
      break;
    case "bac": {
      s.push(part(box(hw * 2, 0.55, hd * 2, 0.08), 0x6b5a78, [x, 0.28, z]), part(box(hw * 1.8, 0.06, hd * 1.7, 0.02), 0x2a1d26, [x, 0.55, z]));
      for (let i = 0; i < 9; i++) s.push(part(new THREE.IcosahedronGeometry(rng.range(0.28, 0.44), 1), rng.pick([0x4f3a78, 0x5c4488, 0x6d3f74, 0x3d3f74]), [x + rng.range(-hw * 0.75, hw * 0.75), rng.range(0.75, 1.15), z + rng.range(-hd * 0.5, hd * 0.5)]));
      for (let i = 0; i < 5; i++) s.push(part(ball(0.06, 6), rng.pick([0xff8fb4, 0xffc870]), [x + rng.range(-hw * 0.8, hw * 0.8), rng.range(1.15, 1.45), z + rng.range(-hd * 0.4, hd * 0.6)], undefined, undefined, 0.5));
      break;
    }
    case "lampadaire":
      s.push(part(rod(0.14, 0.3, 10, 0.1), 0x2c2438, [x, 0.15, z]), part(rod(0.05, 3.1, 8), 0x2c2438, [x, 1.75, z]), part(rod(0.16, 0.08, 10, 0.1), 0x2c2438, [x, 3.32, z]));
      s.push(part(ball(0.23, 12), zoneAt(o.y) === 1 ? 0xd6e4ff : 0xffd49a, [x, 3.55, z], undefined, undefined, 2.1), part(rod(0.05, 0.12, 8, 0.12), 0x2c2438, [x, 3.8, z]));
      break;
    case "banc":
      s.push(part(box(hw * 2, 0.08, 0.5, 0.03), 0xa8653c, [x, 0.48, z]), part(box(hw * 2, 0.34, 0.07, 0.03), 0xa8653c, [x, 0.82, z - 0.24], [-0.15, 0, 0]));
      for (const sx of [-0.75, 0.75]) s.push(part(box(0.08, 0.48, 0.46, 0.02), 0x2c2438, [x + sx, 0.24, z]));
      break;
    case "caisses":
      s.push(part(box(0.95, 0.8, 0.9, 0.04), 0x9a6a3e, [x - 0.25, 0.4, z + 0.1], [0, 0.15, 0]), part(box(0.7, 0.62, 0.7, 0.04), 0xb07d4a, [x + 0.45, 0.31, z - 0.2], [0, -0.3, 0]), part(box(0.72, 0.62, 0.7, 0.04), 0xb88a55, [x - 0.12, 1.12, z], [0, 0.5, 0]));
      s.push(part(box(0.74, 0.08, 0.1, 0.01), 0x6d4526, [x - 0.12, 1.12, z + 0.36], [0, 0.5, 0]));
      break;
    case "fontaine": {
      s.push(part(turned([[0, 0.02], [2.45, 0.02], [2.5, 0.5], [2.3, 0.56], [2.2, 0.3], [0, 0.3]], 40, false), 0x8c82a2, [x, 0, z]));
      s.push(part(new THREE.CircleGeometry(2.24, 36), 0x3aa8e0, [x, 0.4, z], [-Math.PI / 2, 0, 0], undefined, 0.35));
      s.push(part(turned([[0, 0.3], [0.45, 0.32], [0.2, 0.8], [0.16, 1.4], [1.0, 1.62], [1.05, 1.72], [0.1, 1.66], [0.12, 2.2], [0, 2.3]], 28), 0x9d92b4, [x, 0, z]));
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        s.push(part(tube([[x + Math.cos(a) * 0.12, 2.3, z + Math.sin(a) * 0.12], [x + Math.cos(a) * 0.7, 2.5, z + Math.sin(a) * 0.7], [x + Math.cos(a) * 1.35, 0.42, z + Math.sin(a) * 1.35]], (t) => 0.045 * (1 - t * 0.4), 10, 5), 0x9fe4ff, undefined, undefined, undefined, 0.45));
      }
      break;
    }
    case "kiosque": {
      s.push(part(rod(1.75, 2.1, 8, 1.75), 0x4a3a78, [x, 1.05, z], [0, 0.39, 0], [1.1, 1, 0.84]), part(new THREE.ConeGeometry(2.25, 0.9, 8), 0xf5b53d, [x, 2.55, z], [0, 0.39, 0], [1.1, 1, 0.84]), part(ball(0.16, 10), 0xff4f8a, [x, 3.1, z], undefined, undefined, 2));
      s.push(part(new THREE.PlaneGeometry(1.5, 0.8), 0xffd08a, [x, 1.25, z + 1.42], undefined, undefined, 1.1), part(box(1.8, 0.08, 0.4, 0.02), 0xc98f5a, [x, 0.82, z + 1.5]));
      break;
    }
  }
}

/** Les immeubles qui bordent la ville, à l'est et à l'ouest : hors du jeu, mais c'est eux qui font la rue. */
function edges(bags: Bag[], rng: Rng): void {
  for (const side of [-1, 1])
    for (let y = 1; y < NORTH + 2; ) {
      const w = rng.range(6, 9.5);
      const h = rng.range(6.5, 13);
      const depth = 7;
      const bag = bags[y < 35 ? 0 : y < 63 ? 1 : 2]!;
      const x = side * (HALF_W + 0.35 + depth / 2);
      const z = -(y + w / 2);
      const color = rng.pick(WALLS);
      bag.solid.push(part(box(depth, h, w - 0.12, 0.1), color, [x, h / 2, z]), part(box(depth + 0.3, 0.3, w + 0.1, 0.08), 0x2c2136, [x, h, z]));
      windows(bag.solid, rng, side * (HALF_W + 0.32), z, w * 0.9, 2.6, h - 0.4, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0.5);
      windows(bag.solid, rng, x, z + w / 2 - 0.03, depth * 0.9, 2.6, h - 0.4, 0, 0.4);
      bag.solid.push(part(box(0.06, 1.6, w * 0.5, 0.03), 0xffc27a, [side * (HALF_W + 0.33), 1.05, z], undefined, undefined, 0.75));
      bag.solid.push(part(box(1.0, 0.07, w * 0.7, 0.02), rng.pick(AWNINGS), [side * (HALF_W - 0.05), 2.15, z], [0, 0, side * 0.32]));
      // Néons verticaux qui débordent sur la rue.
      if (rng.chance(0.75)) {
        const c = rng.pick(NEON);
        const ny = rng.range(3.4, h - 2);
        bag.solid.push(part(box(0.7, 2.2, 0.16, 0.05), 0x1b1424, [side * (HALF_W - 0.1), ny, z + w * 0.32]), part(box(0.5, 0.1, 0.2, 0.03), c, [side * (HALF_W - 0.1), ny + 0.85, z + w * 0.32], undefined, undefined, 3), part(rod(0.18, 0.2, 14), c, [side * (HALF_W - 0.1), ny + 0.35, z + w * 0.32], [Math.PI / 2, 0, 0], undefined, 2.4), part(box(0.1, 0.9, 0.2, 0.03), c, [side * (HALF_W - 0.1), ny - 0.4, z + w * 0.32], undefined, undefined, 3));
      }
      y += w;
    }
}

function casino(bag: Bag, o: Obstacle): void {
  const z = -o.y + o.hd;
  const s = bag.solid;
  s.push(part(box(o.hw * 2, 8, 5, 0.1), 0x5b2f63, [0, 4, z - 2.5]), part(box(18, 11, 4, 0.2), 0x6b3873, [0, 5.5, z - 2.8]));
  for (let i = -4; i <= 4; i++) s.push(part(rod(0.34, 5.4, 16), 0xf3e0c0, [i * 2.4, 2.7, z + 0.35]), part(box(0.95, 0.24, 0.95, 0.05), 0xd9a13e, [i * 2.4, 5.45, z + 0.35]));
  s.push(part(box(21, 0.5, 1.6, 0.08), 0xd9a13e, [0, 5.85, z + 0.2]));
  for (let i = 0; i < 44; i++) s.push(part(ball(0.11, 8), i % 2 ? 0xffd37a : 0xff6f9c, [-10.2 + i * 0.475, 5.85, z + 1.05], undefined, undefined, 3.2));
  for (let i = -3; i <= 3; i++) s.push(part(new THREE.PlaneGeometry(1.5, 3.2), 0xffb866, [i * 2.4 + 1.2, 1.9, z + 0.04], undefined, undefined, 1.05));
  bag.signs.push({ i: 8, x: 0, y: 7.4, z: z + 0.6, w: 9, tilt: -0.1 });
}

/** La bouche d'égout, le quai et ses pavés : chez les Bernards. */
function quay(s: G[], rng: Rng): void {
  const z = -QUAY_Y;
  s.push(part(box(HALF_W * 2 + 16, 1.6, 0.7, 0.1), 0x5a4f6c, [0, -0.72, z + 0.35]));
  for (let i = -12; i <= 12; i++) s.push(part(box(1.72, 0.2, 0.8, 0.05), 0x786c8c, [i * 1.85, 0.06, z + 0.3]));
  for (const x of [-18, -12, 12, 18]) s.push(part(rod(0.18, 0.5, 12, 0.14), 0x2c2438, [x, 0.4, z + 0.25]), part(ball(0.2, 10), 0x2c2438, [x, 0.7, z + 0.25], undefined, [1, 0.6, 1]));
  // Grande plaque de fonte et lueur : la porte de chez nous.
  s.push(part(rod(3.05, 0.05, 48), 0x3a3048, [0, 0.0, -0.5]), part(new THREE.TorusGeometry(3.0, 0.09, 6, 56), 0xff9a4a, [0, 0.05, -0.5], [Math.PI / 2, 0, 0], undefined, 1.5));
  s.push(part(new THREE.CircleGeometry(1.25, 36), 0x120b16, [0, 0.035, -0.5], [-Math.PI / 2, 0, 0]), part(new THREE.TorusGeometry(1.25, 0.1, 6, 36), 0x6e6480, [0, 0.05, -0.5], [Math.PI / 2, 0, 0]));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    s.push(part(box(0.95, 0.035, 0.12, 0.01), 0x564a68, [Math.cos(a) * 2.05, 0.03, -0.5 + Math.sin(a) * 2.05], [0, -a, 0]));
  }
  // Le couvercle, poussé sur le côté.
  s.push(part(rod(1.3, 0.03, 32), 0x6e6480, [-3.6, 0.018, 2.3]), part(new THREE.RingGeometry(0.78, 0.86, 28), 0x564a68, [-3.6, 0.045, 2.3], [-Math.PI / 2, 0, 0]));
  for (let i = 0; i < 10; i++) s.push(part(box(rng.range(0.3, 0.7), 0.05, rng.range(0.3, 0.6), 0.02), 0x4a3f5c, [rng.range(-20, 20), 0.02, rng.range(-6, 2)], [0, rng.range(0, 3), 0]));
}

/** Bouche d'égout d'un quartier : la même lueur que chez nous, en petit. */
function manhole(s: G[], x: number, y: number): void {
  s.push(part(new THREE.CircleGeometry(0.85, 28), 0x120b16, [x, 0.03, -y], [-Math.PI / 2, 0, 0]), part(new THREE.TorusGeometry(0.92, 0.09, 6, 32), 0x6e6480, [x, 0.04, -y], [Math.PI / 2, 0, 0]), part(new THREE.TorusGeometry(1.12, 0.045, 6, 36), 0xff9a4a, [x, 0.04, -y], [Math.PI / 2, 0, 0], undefined, 1.6));
  s.push(part(rod(0.86, 0.07, 28), 0x6e6480, [x + 1.55, 0.05, -y - 0.5], [0.04, 0, 0.05]));
}

/** Peinture au sol : pavés, dalles, tapis rouge, passages piétons, taches. */
function groundTexture(city: City): THREE.CanvasTexture {
  const PX = 26;
  const c = document.createElement("canvas");
  c.width = Math.round(MAP.w * PX);
  c.height = Math.round(MAP.h * PX);
  const g = c.getContext("2d")!;
  const X = (x: number) => (x - MAP.x) * PX;
  const Y = (y: number) => (-y - MAP.z) * PX;
  const rng = new Rng(city.seed ^ 77);
  g.fillStyle = "#3a3146";
  g.fillRect(0, 0, c.width, c.height);
  const cell = (x: number, y: number, w: number, h: number, base: [number, number, number], spread: number) => {
    const k = 1 + rng.range(-spread, spread);
    g.fillStyle = `rgb(${base.map((v) => Math.round(v * k)).join()})`;
    g.beginPath();
    g.roundRect(X(x) + 1, Y(y) + 1, w * PX - 2, h * PX - 2, 4);
    g.fill();
  };
  // Marché : pavés en rangs décalés.
  for (let y = 9; y < 34; y += 0.42) for (let x = -HALF_W - 1 - (Math.round(y / 0.42) % 2) * 0.3; x < HALF_W + 1; x += 0.62) cell(x, y, 0.62, 0.42, [122, 102, 122], 0.14);
  // Quai : grandes dalles usées.
  for (let y = QUAY_Y; y < 9; y += 1.05) for (let x = -HALF_W - 1 - (Math.round(y) % 2) * 0.8; x < HALF_W + 1; x += 1.6) cell(x, y + 1.05, 1.6, 1.05, [108, 96, 128], 0.1);
  // Place : damier de carreaux, plus clair autour de la fontaine.
  for (let y = 38; y < 62; y += 0.9) for (let x = -HALF_W - 1; x < HALF_W + 1; x += 0.9) cell(x, y + 0.9, 0.9, 0.9, (Math.round(x / 0.9) + Math.round(y / 0.9)) % 2 ? [118, 112, 146] : [88, 82, 118], 0.07);
  // Parvis : marbre sombre à losanges, et le tapis rouge jusqu'aux marches.
  for (let y = 66; y < 90; y += 1.3) for (let x = -HALF_W - 1; x < HALF_W + 1; x += 1.3) cell(x, y + 1.3, 1.3, 1.3, [122, 90, 120], 0.06);
  g.fillStyle = "rgb(214 160 92 / 0.5)";
  for (let y = 66; y < 90; y += 2.6) for (let x = -HALF_W; x < HALF_W; x += 2.6) {
    g.beginPath();
    g.moveTo(X(x), Y(y) - 7);
    g.lineTo(X(x) + 7, Y(y));
    g.lineTo(X(x), Y(y) + 7);
    g.lineTo(X(x) - 7, Y(y));
    g.fill();
  }
  g.fillStyle = "#a02a38";
  g.fillRect(X(-2.4), Y(89.5), 4.8 * PX, 20 * PX);
  g.fillStyle = "#e0a64a";
  for (const x of [-2.4, 2.25]) g.fillRect(X(x), Y(89.5), 0.15 * PX, 20 * PX);
  // Passages entre les rangées de boutiques : clous blancs.
  city.gates.forEach((row, i) => {
    for (const x of row) {
      const y = i ? 65.6 : 37.6;
      g.fillStyle = "rgb(236 224 206 / 0.55)";
      for (let k = 0; k < 5; k++) g.fillRect(X(x - 2 + k * 0.86), Y(y), 0.5 * PX, 4 * PX);
    }
  });
  // Usure : taches, traces, joints noircis.
  for (let i = 0; i < 420; i++) {
    const x = rng.range(-HALF_W, HALF_W);
    const y = rng.range(QUAY_Y, NORTH);
    const r = rng.range(0.3, 1.7) * PX;
    const grad = g.createRadialGradient(X(x), Y(y), 0, X(x), Y(y), r);
    const dark = rng.chance(0.7);
    grad.addColorStop(0, dark ? "rgb(20 12 28 / 0.34)" : "rgb(210 190 200 / 0.1)");
    grad.addColorStop(1, "rgb(20 12 28 / 0)");
    g.fillStyle = grad;
    g.fillRect(X(x) - r, Y(y) - r, r * 2, r * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.flipY = false;
  return t;
}

/** Un décor assez haut pour cacher un crabe : on le rend transparent quand il le fait. */
export interface Screen {
  mesh: THREE.Mesh;
  /** Emprise au sol (coordonnées de jeu) et hauteur. */
  x: number;
  y: number;
  hw: number;
  hd: number;
  h: number;
  alpha: number;
}

export interface Town {
  screens: Screen[];
  /** Matériau opaque commun à tout le décor. */
  solid: THREE.Material;
  group: THREE.Group;
  /** Décor fragile : un groupe d'instances n'aurait pas la même forme deux fois, donc un maillage chacun. */
  soft: Map<number, THREE.Mesh>;
  /** Barrages entre les quartiers, un par nuit. */
  gates: THREE.Mesh[];
  water: THREE.ShaderMaterial;
  dispose(): void;
}

export function buildTown(city: City, light: CityLight): Town {
  const group = new THREE.Group();
  const rng = new Rng(city.seed ^ 4242);
  const bags: Bag[] = [0, 1, 2].map(() => ({ solid: [], signs: [] }));
  const mat = cityMaterial(light);
  const soft = new Map<number, THREE.Mesh>();
  const screens: Screen[] = [];
  const HEIGHTS: Partial<Record<Obstacle["k"], number>> = { etal: 2.7, bac: 1.5, caisses: 1.5, kiosque: 3.2, table: 1 };
  /** Un bâtiment à lui seul, pour pouvoir s'effacer. */
  const building = (o: Obstacle, bag: Bag, height: number) => {
    const own: Bag = { solid: [], signs: bag.signs };
    shop(own, o, rng, height, "deux");
    const m = new THREE.Mesh(fuse(own.solid), mat);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    screens.push({ mesh: m, x: o.x, y: o.y, hw: o.hw, hd: o.hd, h: height + 0.6, alpha: 1 });
  };
  const zone = (o: Obstacle) => bags[zoneAt(o.y)]!;
  for (const o of city.obstacles) {
    if (o.k === "boutique") building(o, o.y < 50 ? bags[0]! : bags[1]!, 3.2 + (o.v % 3) * 0.7);
    else if (o.k === "laverie" || o.k === "salle") {
      building(o, zone(o), 4.2);
      bags[1]!.signs.at(-1)!.i = o.k === "laverie" ? 1 : 5;
    } else if (o.k === "casino") casino(bags[2]!, o);
    else if (o.soft) {
      const parts: G[] = [];
      if (o.k === "etal") stall(parts, o, rng);
      else furniture(parts, o, rng);
      const g = fuse(parts);
      // Origine au pied de l'objet : il s'écrase sur place.
      g.translate(-o.x, 0, o.y);
      const m = new THREE.Mesh(g, mat);
      m.position.set(o.x, 0, -o.y);
      m.castShadow = m.receiveShadow = true;
      soft.set(o.id, m);
      const h = HEIGHTS[o.k];
      if (h) screens.push({ mesh: m, x: o.x, y: o.y, hw: o.hw + (o.k === "etal" ? 0.4 : 0), hd: o.hd + (o.k === "etal" ? 0.6 : 0), h, alpha: 1 });
      group.add(m);
    } else furniture(zone(o).solid, o, rng);
  }
  edges(bags, rng);
  quay(bags[0]!.solid, rng);
  city.exits.forEach((e, i) => manhole(bags[i + 1]!.solid, e.x, e.y));

  // Guirlandes d'ampoules au-dessus du marché.
  for (let i = 0; i < 3; i++) {
    const y = 13 + i * 8;
    const pts = 24;
    let before: THREE.Vector3 | null = null;
    for (let k = 0; k <= pts; k++) {
      const t = k / pts;
      const x = (t - 0.5) * HALF_W * 2;
      const sag = Math.sin(t * Math.PI * 3) ** 2 * 0.8;
      const at = new THREE.Vector3(x, 4.6 - sag, -y - Math.sin(t * 7 + i) * 0.4);
      bags[0]!.solid.push(part(ball(0.075, 6), [0xffc870, 0xff8a5c, 0xffc870][k % 3]!, [at.x, at.y - 0.12, at.z], undefined, undefined, 2.8));
      if (before) {
        const wire = rod(0.018, at.distanceTo(before), 4);
        wire.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), at.clone().sub(before).normalize()));
        const mid = at.clone().add(before).multiplyScalar(0.5);
        bags[0]!.solid.push(part(wire, 0x3a2f48, [mid.x, mid.y, mid.z]));
      }
      before = at;
    }
  }

  for (const b of bags) {
    const m = new THREE.Mesh(fuse(b.solid), mat);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }

  // Enseignes : un seul maillage texturé, qui brille.
  const atlas = signAtlas();
  const rows = Math.ceil(SIGNS.length / COLS);
  const quads = bags.flatMap((b) => b.signs).map((s) => {
    const g = new THREE.PlaneGeometry(s.w, s.w * (SIGN_H / SIGN_W));
    const uv = g.attributes.uv!;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ((s.i % COLS) + uv.getX(i)) / COLS, 1 - (Math.floor(s.i / COLS) + 1 - uv.getY(i)) / rows);
    g.rotateX(s.tilt);
    g.translate(s.x, s.y, s.z);
    return g;
  });
  const signGeo = quads.reduce<G[]>((l, g) => (l.push(g.toNonIndexed()), g.dispose(), l), []);
  const signs = new THREE.Mesh(mergePlain(signGeo), new THREE.MeshBasicMaterial({ map: atlas, color: new THREE.Color(2.1, 2.1, 2.1) }));
  group.add(signs);

  const ground = groundTexture(city);
  const floor = new THREE.PlaneGeometry(MAP.w, NORTH + 8 - QUAY_Y);
  floor.rotateX(-Math.PI / 2);
  floor.translate(MAP.x + MAP.w / 2, 0, -(NORTH + 8 + QUAY_Y) / 2);
  const fp = floor.attributes.position!;
  const fuv = floor.attributes.uv!;
  for (let i = 0; i < fp.count; i++) fuv.setXY(i, (fp.getX(i) - MAP.x) / MAP.w, (fp.getZ(i) - MAP.z) / MAP.h);
  const paving = new THREE.Mesh(floor, cityMaterial(light, { wet: true, glow: false, map: ground }));
  paving.receiveShadow = true;
  group.add(paving);

  // Le canal : eau noire où traînent les lumières de la rive.
  const water = new THREE.ShaderMaterial({
    uniforms: { uTime: light.time, uPower: light.power, uDawn: { value: 0 } },
    vertexShader: `varying vec3 vP; void main() { vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`,
    fragmentShader: `
      uniform float uTime; uniform float uPower; uniform float uDawn; varying vec3 vP;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
      void main() {
        vec2 p = vP.xz;
        float w = n(p * vec2(0.9, 2.6) + vec2(uTime * 0.35, uTime * 0.12)) * 0.6 + n(p * vec2(2.3, 6.0) - vec2(uTime * 0.5, 0.0)) * 0.4;
        vec3 c = mix(vec3(0.012, 0.010, 0.035), vec3(0.05, 0.05, 0.13), w);
        float far = clamp((vP.z - 3.6) / 9.0, 0.0, 1.0);
        for (int i = 0; i < 9; i++) {
          float x = -21.0 + float(i) * 5.3;
          float s = exp(-pow((p.x - x + (w - 0.5) * 2.2) / 0.55, 2.0)) * smoothstep(0.35, 0.75, w) * (1.0 - far * 0.7);
          vec3 k = i % 3 == 0 ? vec3(1.0, 0.25, 0.45) : i % 3 == 1 ? vec3(1.0, 0.62, 0.2) : vec3(0.2, 0.7, 1.0);
          c += k * s * 0.55 * uPower;
        }
        c += vec3(0.55, 0.5, 0.7) * smoothstep(0.80, 0.86, w) * 0.25;
        c += vec3(0.5, 0.2, 0.15) * uDawn * (0.4 + w * 0.5);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sea = new THREE.PlaneGeometry(MAP.w + 30, 26);
  sea.rotateX(-Math.PI / 2);
  const canal = new THREE.Mesh(sea, water);
  canal.position.set(0, -1.0, -QUAY_Y + 13);
  group.add(canal);

  // Barrages : ils tombent quand la nuit suivante ouvre le quartier.
  const gates = [0, 1].map((i) => {
    const parts: G[] = [];
    for (const x of city.gates[i]!)
      for (let k = -1; k <= 1; k++) {
        const px = x + k * 1.5;
        const z = -(LIMITS[i]! + 0.5);
        parts.push(part(box(1.4, 0.24, 0.08, 0.02), 0xf07a32, [px, 0.95, z], undefined, undefined, 0.25), part(box(1.4, 0.24, 0.08, 0.02), 0xfbf6ee, [px, 0.55, z], undefined, undefined, 0.15));
        for (const s of [-0.55, 0.55]) parts.push(part(box(0.07, 1.15, 0.07, 0.02), 0x3b3346, [px + s, 0.55, z]), part(box(0.07, 0.06, 0.6, 0.02), 0x3b3346, [px + s, 0.04, z]));
        parts.push(part(ball(0.1, 8), 0xffb01f, [px, 1.18, z], undefined, undefined, 2.6));
      }
    const m = new THREE.Mesh(fuse(parts), mat);
    m.castShadow = true;
    group.add(m);
    return m;
  });

  return {
    group,
    solid: mat,
    screens,
    soft,
    gates,
    water,
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose();
      });
      atlas.dispose();
      ground.dispose();
    },
  };
}

function mergePlain(list: G[]): G {
  const count = list.reduce((n, g) => n + g.attributes.position!.count, 0);
  const pos = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  let at = 0;
  for (const g of list) {
    pos.set(g.attributes.position!.array, at * 3);
    uv.set(g.attributes.uv!.array, at * 2);
    at += g.attributes.position!.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return out;
}
