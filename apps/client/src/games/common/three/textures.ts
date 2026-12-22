import * as THREE from "three";
import { clamp01, lerp } from "./ease.js";

/*
 * Textures procédurales : aucun fichier image. Un bruit de valeur (pavable) sert de base au bois,
 * aux planches de la table et aux rides de l'eau ; tout est calculé une fois au chargement.
 */

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const wrap = (v: number, period: number) => (period ? ((v % period) + period) % period : v);

/** Bruit de valeur lissé dans [0, 1], pavable si `period` > 0. */
export function noise(x: number, y: number, seed = 0, period = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const x0 = wrap(xi, period);
  const x1 = wrap(xi + 1, period);
  const y0 = wrap(yi, period);
  const y1 = wrap(yi + 1, period);
  const a = hash(x0, y0, seed);
  const b = hash(x1, y0, seed);
  const c = hash(x0, y1, seed);
  const d = hash(x1, y1, seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

/** Bruit fractal (somme d'octaves), dans [0, 1]. */
export function fbm(x: number, y: number, octaves: number, seed = 0, period = 0): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let k = 0; k < octaves; k++) {
    sum += noise(x, y, seed + k, period) * amp;
    norm += amp;
    amp *= 0.5;
    x *= 2;
    y *= 2;
    period *= 2;
  }
  return sum / norm;
}

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  // Dessiné par le processeur : des milliers de petits traits y vont plus vite que sur la carte graphique.
  return [c, c.getContext("2d", { willReadFrequently: true })!];
}

/**
 * Texture tirée d'un dessin. Une fois sur la carte graphique, la copie en mémoire est rendue (`keep` : la
 * garder, si le dessin doit encore changer) : un plateau en portait une soixantaine de mégaoctets.
 */
export function canvasTexture(c: HTMLCanvasElement, color = true, keep = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.userData.size = c.width * c.height;
  if (!keep)
    t.onUpdate = () => {
      c.width = c.height = 0;
      t.onUpdate = null;
    };
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Remplit une texture pixel par pixel ; `fn` écrit [r, g, b] (0-255) à partir de (u, v) dans [0, 1). */
export function pixelTexture(w: number, h: number, color: boolean, fn: (u: number, v: number, out: [number, number, number]) => void): THREE.CanvasTexture {
  const [c, g] = makeCanvas(w, h);
  const img = g.createImageData(w, h);
  const out: [number, number, number] = [0, 0, 0];
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      fn(x / w, y / h, out);
      img.data[i] = out[0];
      img.data[i + 1] = out[1];
      img.data[i + 2] = out[2];
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = canvasTexture(c, color);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Carte de normales (pavable) à partir d'une fonction de hauteur. */
export function normalTexture(size: number, strength: number, height: (u: number, v: number) => number): THREE.CanvasTexture {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = height(x / size, y / size);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)]!;
  let px = -1;
  return pixelTexture(size, size, false, (_u, _v, out) => {
    px++;
    const x = px % size;
    const y = (px / size) | 0;
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
    const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    out[0] = 127.5 - (dx / l) * 127.5;
    out[1] = 127.5 + (dy / l) * 127.5;
    out[2] = 127.5 + (1 / l) * 127.5;
  });
}

/** Bois verni : veines étirées, cernes et pores. `grain` : fil du bois le long de U. */
export function woodTextures(dark: number, light: number): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const a = new THREE.Color(dark);
  const b = new THREE.Color(light);
  a.convertLinearToSRGB();
  b.convertLinearToSRGB();
  const tone = (u: number, v: number) => {
    const warp = fbm(u * 3, v * 5, 3, 7, 3) * 1.3;
    const rings = 0.5 + 0.5 * Math.sin((v * 9 + warp) * Math.PI * 2);
    const fibre = fbm(u * 6, v * 120, 3, 21, 6);
    return clamp01(rings * 0.45 + fibre * 0.75 - 0.12);
  };
  const map = pixelTexture(1024, 512, true, (u, v, out) => {
    const t = tone(u, v);
    const pore = noise(u * 40, v * 380, 33, 40) > 0.86 ? 0.72 : 1;
    out[0] = lerp(a.r, b.r, t) * 255 * pore;
    out[1] = lerp(a.g, b.g, t) * 255 * pore;
    out[2] = lerp(a.b, b.b, t) * 255 * pore;
  });
  const roughnessMap = pixelTexture(256, 256, false, (u, v, out) => {
    out[0] = out[1] = out[2] = 150 + fbm(u * 6, v * 60, 3, 5, 6) * 105;
  });
  return { map, roughnessMap };
}

/** Rides de l'eau, douces et pavables. */
export function rippleNormal(): THREE.CanvasTexture {
  return normalTexture(256, 5, (u, v) => fbm(u * 5, v * 5, 4, 11, 5));
}
