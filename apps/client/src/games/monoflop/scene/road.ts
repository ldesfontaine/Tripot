import * as THREE from "three";
import { canvasTexture, fbm, makeCanvas } from "../../common/three/textures.js";
import { GROUND, PATH } from "./layout.js";

/*
 * Le chemin qui relie les 38 cases : un seul ruban, qui change de matière en traversant le pays.
 * Piste de la Brousse, latérite de VKP, sable des Îles, route de Nouméa, promenade des Baies,
 * ponton de bois sur le lagon.
 */

const W = 4096;
const H = 128;
type Paint = (g: CanvasRenderingContext2D, x: number, w: number) => void;

const speckle = (g: CanvasRenderingContext2D, x: number, w: number, tones: string[], n: number, r: number) => {
  for (let k = 0; k < n; k++) {
    g.fillStyle = tones[k % tones.length]!;
    g.beginPath();
    g.arc(x + ((fbm(k * 1.71, x, 1, 3) * 7.7) % 1) * w, ((fbm(k * 2.37, x + 9, 1, 8) * 6.3) % 1) * H, r * (0.5 + (k % 4) / 3), 0, Math.PI * 2);
    g.fill();
  }
};

/** Piste : deux ornières claires, une bande d'herbe sèche au bord. */
const track = (base: string, edge: string, tones: string[]): Paint => (g, x, w) => {
  g.fillStyle = edge;
  g.fillRect(x, 0, w, H);
  g.fillStyle = base;
  g.fillRect(x, 7, w, H - 14);
  speckle(g, x, w, tones, w * 0.6, 2.2);
};

const asphalt: Paint = (g, x, w) => {
  g.fillStyle = "#d9cdb9";
  g.fillRect(x, 0, w, H);
  g.fillStyle = "#5a4d58";
  g.fillRect(x, 6, w, H - 12);
  g.fillStyle = "#f3e6cf";
  for (let k = 0; k < w; k += 30) for (const y of [11, H - 14]) g.fillRect(x + k, y, 17, 3);
};

const promenade: Paint = (g, x, w) => {
  g.fillStyle = "#f3e2c4";
  g.fillRect(x, 0, w, H);
  g.fillStyle = "#d98f63";
  for (let k = 0; k < w; k += 16) for (let y = 0; y < H; y += 16) if (((k + y) / 16) % 2 === 0) g.fillRect(x + k, y, 15, 15);
  g.fillStyle = "#fff6e6";
  g.fillRect(x, 0, w, 4);
  g.fillRect(x, H - 4, w, 4);
};

const deck: Paint = (g, x, w) => {
  for (let k = 0; k < w; k += 11) {
    g.fillStyle = ["#a8713f", "#96622f", "#b17c4a", "#8b5a30"][(k / 11 + Math.floor(k / 40)) % 4]!;
    g.fillRect(x + k, 0, 10, H);
    g.fillStyle = "#4d2e22";
    g.fillRect(x + k + 10, 0, 1, H);
  }
  g.fillStyle = "#6e4530";
  g.fillRect(x, 0, w, 6);
  g.fillRect(x, H - 6, w, 6);
};

const sand = track("#fae8c2", "#e2c691", ["rgba(190,150,96,.25)", "rgba(255,255,255,.6)"]);

const PIECES: [from: number, Paint][] = [
  [-0.5, asphalt],
  [0.55, track("#d8b06c", "#a8894c", ["rgba(120,84,40,.22)", "rgba(255,236,190,.25)"])],
  [7.5, track("#c0683e", "#8e4c31", ["rgba(90,34,24,.25)", "rgba(255,200,160,.18)"])],
  [13.5, sand],
  [14.5, deck],
  [15.5, sand],
  [17.5, deck],
  [18.55, track("#b14c2e", "#7a3022", ["rgba(80,24,20,.28)", "rgba(255,180,140,.16)"])],
  [19.5, track("#b14c2e", "#7a3022", ["rgba(80,24,20,.28)", "rgba(255,180,140,.16)"])],
  [23.5, asphalt],
  [29.5, promenade],
  [32.5, deck],
];

/** Demi-largeur du chemin : il dépasse des dalles de la même marge sur les flancs qu'en haut et en bas. */
const half = (nx: number, nz: number) => Math.hypot(nx * 0.86, nz * 0.72);

export function makeRoad(anisotropy: number): THREE.Mesh {
  const [c, g] = makeCanvas(W, H);
  const px = (t: number) => ((t + 0.5) / 38) * W;
  PIECES.forEach(([from, draw], k) => {
    const x = px(from);
    const w = px(PIECES[k + 1]?.[0] ?? 37.5) - x;
    g.save();
    g.beginPath();
    g.rect(x, 0, w, H);
    g.clip();
    draw(g, x, w);
    g.restore();
  });
  const map = canvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const n = PATH.length;
  for (let k = 0; k <= n; k++) {
    const p = PATH[k % n]!;
    const h = half(p.nx, p.nz);
    const u = ((k === n ? 38 : p.t) + 0.5) / 38;
    // Bord extérieur, dessus, bord intérieur : les tranches donnent son épaisseur au ponton.
    for (const [side, y, v] of [[-1, -0.03, 0.02], [-1, GROUND + 0.014, 0.01], [1, GROUND + 0.014, 0.99], [1, -0.03, 0.98]] as const) {
      pos.push(p.x + p.nx * h * side, y, p.z + p.nz * h * side);
      uv.push(u, v);
    }
  }
  for (let k = 0; k < n; k++)
    for (let j = 0; j < 3; j++) {
      const a = k * 4 + j;
      idx.push(a, a + 1, a + 4, a + 1, a + 5, a + 4);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const flat = geo.toNonIndexed();
  geo.dispose();
  flat.computeVertexNormals();
  const m = new THREE.Mesh(flat, new THREE.MeshStandardMaterial({ map, roughness: 0.88, side: THREE.DoubleSide }));
  m.receiveShadow = true;
  return m;
}
