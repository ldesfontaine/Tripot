import * as THREE from "three";
import { CURRENCY, REGIONS, SUGAR_TAX, TILES, type Tile } from "@tripot/shared";
import { canvasTexture, fbm, makeCanvas } from "../../common/three/textures.js";
import { drawIcon, type IconName } from "./icons.js";
import { PEBBLE } from "./layout.js";

/*
 * Les 38 dalles : une pierre polie au contour légèrement irrégulier, coiffée de la couleur de sa
 * région. Tous les dessus tiennent dans un seul atlas, peint une fois ; l'état (propriétaire, gage,
 * survol) passe par des objets et des matériaux, jamais par un nouvel envoi de texture.
 */

const COLS = 8;
const CELL_W = 512;
const CELL_H = 416;
/** L'atlas déborde un peu de la dalle : le cerclage descend sur les flancs. */
const SPAN = 1.12;

/** Hauteur du bandeau de région : dessous, le nom et le prix ; dessus, le signe du propriétaire et les pions. */
const BAND = 0.32;

const INK = "#2a1b2c";
const CREAM = "#fbf1de";

interface Look {
  base: string;
  /** Bandeau du haut, à la couleur de la région. */
  band?: string;
  ring: string;
  ink: string;
  icon?: IconName;
}

const css = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

function lookOf(t: Tile): Look {
  switch (t.kind) {
    case "land":
      return { base: "#f6ead4", band: css(REGIONS[t.region!]!.color), ring: "#d9c4a2", ink: INK };
    case "tribe":
      return { base: "#5a3226", ring: "#d9a95b", ink: CREAM, icon: "hut" };
    case "airport":
      return { base: "#d96542", ring: "#fbf1de", ink: CREAM, icon: "plane" };
    case "event":
      return { base: "#edb84f", ring: "#7a3b1d", ink: INK, icon: "wave" };
    case "custom":
      return { base: "#69407b", ring: "#d9b6e6", ink: CREAM, icon: "knot" };
    case "tax":
      return { base: "#d8c6cf", ring: "#8c6474", ink: INK, icon: "stamp" };
    case "police":
      return { base: "#28304f", ring: "#8c9cff", ink: CREAM, icon: "siren" };
    case "camp":
      return { base: "#33262f", ring: "#a5949b", ink: CREAM, icon: "bars" };
    case "plaza":
      return { base: "#f0dcae", ring: "#c2417a", ink: INK, icon: "palm" };
  }
}

function footer(t: Tile): string {
  if (t.price !== undefined) return `${t.price.toLocaleString("fr-FR")} ${CURRENCY}`;
  if (t.kind === "tax") return { cafat: "par bien", tgc: "du plus cher", sugar: `${SUGAR_TAX} ${CURRENCY}`, ruamm: "solidarité" }[t.tax!];
  return "";
}

function lines(g: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of text.split(" ")) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && g.measureText(next).width > max) {
      out.push(cur);
      cur = w;
    } else cur = next;
  }
  return [...out, cur];
}

/** Contour d'une dalle en coordonnées locales, irrégulier mais toujours lisible. */
function contour(i: number, theta: number): { x: number; z: number } {
  const n = 2.75;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const wob = 1 + 0.016 * Math.sin(2 * theta + i * 1.7) + 0.013 * Math.sin(3 * theta + i * 2.9);
  return { x: Math.sign(c) * Math.abs(c) ** (2 / n) * PEBBLE.a * wob, z: Math.sign(s) * Math.abs(s) ** (2 / n) * PEBBLE.b * wob };
}

function paintTop(g: CanvasRenderingContext2D, t: Tile, x0: number, y0: number): void {
  const look = lookOf(t);
  const px = (x: number) => x0 + (x / (PEBBLE.a * 2 * SPAN) + 0.5) * CELL_W;
  const py = (z: number) => y0 + (z / (PEBBLE.b * 2 * SPAN) + 0.5) * CELL_H;
  const trace = (k: number) => {
    g.beginPath();
    for (let j = 0; j <= 96; j++) {
      const p = contour(t.i, (j / 96) * Math.PI * 2);
      g.lineTo(px(p.x * k), py(p.z * k));
    }
    g.closePath();
  };
  g.save();
  g.beginPath();
  g.rect(x0, y0, CELL_W, CELL_H);
  g.clip();
  g.fillStyle = look.ring;
  g.fillRect(x0, y0, CELL_W, CELL_H);
  trace(0.905);
  g.fillStyle = "rgba(42, 20, 30, 0.35)";
  g.fill();
  trace(0.89);
  g.fillStyle = look.base;
  g.fill();
  if (look.band) {
    g.save();
    g.clip();
    g.fillStyle = look.band;
    g.fillRect(x0, y0, CELL_W, CELL_H * BAND);
    g.fillStyle = "rgba(42, 20, 30, 0.28)";
    g.fillRect(x0, y0 + CELL_H * BAND, CELL_W, 5);
    g.restore();
  }
  // Grain de la pierre : mouchetis discret, plus dense vers les bords.
  g.save();
  trace(0.89);
  g.clip();
  for (let k = 0; k < 420; k++) {
    const u = fbm(k * 1.37, t.i * 9.1, 1, 5);
    const v = fbm(k * 2.11, t.i * 4.7, 1, 9);
    g.fillStyle = k % 3 ? "rgba(70, 35, 40, 0.07)" : "rgba(255, 255, 255, 0.10)";
    g.beginPath();
    g.arc(x0 + ((u * 7.3) % 1) * CELL_W, y0 + ((v * 5.9) % 1) * CELL_H, 1.5 + (k % 5), 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  const cx = x0 + CELL_W / 2;
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.fillStyle = look.ink;
  if (look.icon) drawIcon(g, look.icon, x0 + CELL_W * (t.kind === "tribe" ? 0.5 : 0.32), y0 + CELL_H * 0.245, 60, look.ink, look.base);
  // Lu depuis la vue d'ensemble, sur un petit écran : aussi gros que le nom le permet.
  let size = look.icon ? 70 : 96;
  let text: string[] = [];
  for (; size > 40; size -= 2) {
    g.font = `800 ${size}px 'Bricolage Grotesque Variable', sans-serif`;
    text = lines(g, t.name, CELL_W * 0.8);
    // Deux lignes ne montent pas dans le bandeau de la région.
    if (text.length <= (size > 76 ? 1 : 2) && text.every((l) => g.measureText(l).width <= CELL_W * 0.8)) break;
  }
  const foot = footer(t);
  const lh = size * 0.94;
  const bottom = y0 + CELL_H * (foot ? (text.length > 1 ? 0.7 : 0.64) : 0.8);
  text.forEach((l, k) => g.fillText(l, cx, bottom - (text.length - 1 - k) * lh));
  if (foot) {
    // Un prix se lit de loin ; une petite phrase reste plus haut, loin du bord arrondi.
    const price = t.price !== undefined;
    g.font = `800 ${price ? 72 : 58}px 'DM Sans Variable', sans-serif`;
    g.fillText(foot, cx, y0 + CELL_H * (price ? 0.88 : 0.855), CELL_W * 0.72);
  }
  g.restore();
}

export function pebbleAtlas(anisotropy: number): THREE.CanvasTexture {
  const [c, g] = makeCanvas(COLS * CELL_W, Math.ceil(TILES.length / COLS) * CELL_H);
  for (const t of TILES) paintTop(g, t, (t.i % COLS) * CELL_W, Math.floor(t.i / COLS) * CELL_H);
  const tex = canvasTexture(c);
  tex.anisotropy = anisotropy;
  return tex;
}

/** Profil d'une dalle : (rayon relatif, hauteur relative), du centre du dessus vers le dessous. */
const PROFILE: [number, number][] = [
  [0, 1],
  [0.5, 1],
  [0.8, 0.995],
  [0.89, 0.97],
  [0.945, 0.91],
  [0.98, 0.8],
  [1, 0.62],
  [0.99, 0.2],
];

/** Galet complet, avec ses coordonnées dans l'atlas. */
export function pebbleGeometry(i: number): THREE.BufferGeometry {
  const seg = 48;
  const rows = Math.ceil(TILES.length / COLS);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  PROFILE.forEach(([r, y]) => {
    for (let j = 0; j <= seg; j++) {
      const p = contour(i, (j / seg) * Math.PI * 2);
      const x = p.x * r;
      const z = p.z * r;
      pos.push(x, y * PEBBLE.top, z);
      const u = x / (PEBBLE.a * 2 * SPAN) + 0.5;
      const v = z / (PEBBLE.b * 2 * SPAN) + 0.5;
      uv.push(((i % COLS) + u) / COLS, 1 - (Math.floor(i / COLS) + v) / rows);
    }
  });
  for (let k = 0; k < PROFILE.length - 1; k++)
    for (let j = 0; j < seg; j++) {
      const a = k * (seg + 1) + j;
      const b = a + seg + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Anneau du propriétaire : un boudin émaillé qui épouse le contour de la dalle. */
export function collarGeometry(i: number): THREE.BufferGeometry {
  const pts = Array.from({ length: 48 }, (_, j) => {
    const p = contour(i, (j / 48) * Math.PI * 2);
    const l = Math.hypot(p.x, p.z);
    const k = (l + 0.05) / l;
    return new THREE.Vector3(p.x * k, 0, p.z * k);
  });
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 44, 0.075, 6, true);
}

/** Le point (x, z), relatif au centre, est-il sur la dalle ? */
export function inPebble(x: number, z: number): boolean {
  return Math.abs(x / PEBBLE.a) ** 2.75 + Math.abs(z / PEBBLE.b) ** 2.75 <= 1;
}
