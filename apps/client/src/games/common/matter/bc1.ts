/*
 * Compresse une image en couleur en BC1 (DXT1) dans la page : un demi-octet par pixel sur la carte graphique, huit fois moins que du RGBA. Même
 * esprit que bc5.ts : ni WebAssembly, ni blob:. Deux bornes par bloc, sur la diagonale où les couleurs s'étalent le plus.
 */

const to565 = (r: number, g: number, b: number): number => (((r * 31 + 127) / 255) << 11) | (((g * 63 + 127) / 255) << 5) | ((b * 31 + 127) / 255 | 0);

/** Un bloc de 4 × 4 pixels RGBA, à partir de l'octet `at` ; `row` : octets par rangée. */
function bloc(src: Uint8Array | Uint8ClampedArray, at: number, row: number, out: Uint8Array, o: number): void {
  let [r0, g0, b0, r1, g1, b1] = [255, 255, 255, 0, 0, 0];
  let [mr, mg, mb] = [0, 0, 0];
  for (let y = 0, i = at; y < 4; y++, i += row) for (let x = 0; x < 16; x += 4) {
    const [r, g, b] = [src[i + x]!, src[i + x + 1]!, src[i + x + 2]!];
    if (r < r0) r0 = r;
    if (r > r1) r1 = r;
    if (g < g0) g0 = g;
    if (g > g1) g1 = g;
    if (b < b0) b0 = b;
    if (b > b1) b1 = b;
    (mr += r), (mg += g), (mb += b);
  }
  (mr /= 16), (mg /= 16), (mb /= 16);
  // Le vert sert de repère : un canal qui baisse quand il monte change de sens.
  let [cr, cb] = [0, 0];
  for (let y = 0, i = at; y < 4; y++, i += row) for (let x = 0; x < 16; x += 4) {
    const g = src[i + x + 1]! - mg;
    (cr += (src[i + x]! - mr) * g), (cb += (src[i + x + 2]! - mb) * g);
  }
  // Un rien en dedans : les bornes extrêmes sont rares, les teintes du milieu fréquentes.
  const [ir, ig, ib] = [(r1 - r0) / 18, (g1 - g0) / 18, (b1 - b0) / 18];
  (r0 += ir), (r1 -= ir), (g0 += ig), (g1 -= ig), (b0 += ib), (b1 -= ib);
  if (cr < 0) [r0, r1] = [r1, r0];
  if (cb < 0) [b0, b1] = [b1, b0];
  let hi = to565(r1, g1, b1);
  let lo = to565(r0, g0, b0);
  if (hi === lo) {
    // Une seule teinte : tous les rangs à zéro donnent la première borne.
    out[o] = hi, out[o + 1] = hi >> 8, out[o + 2] = lo, out[o + 3] = lo >> 8;
    out.fill(0, o + 4, o + 8);
    return;
  }
  // La plus grande d'abord : c'est ce qui choisit quatre teintes sans transparence.
  if (hi < lo) ([hi, lo] = [lo, hi]), ([r0, r1] = [r1, r0]), ([g0, g1] = [g1, g0]), ([b0, b1] = [b1, b0]);
  out[o] = hi;
  out[o + 1] = hi >> 8;
  out[o + 2] = lo;
  out[o + 3] = lo >> 8;
  const [dr, dg, db] = [r1 - r0, g1 - g0, b1 - b0];
  const k = 3 / Math.max(1, dr * dr + dg * dg + db * db);
  for (let y = 0, i = at; y < 4; y++, i += row) {
    let bits = 0;
    for (let x = 0; x < 4; x++) {
      const t = ((src[i + x * 4]! - r0) * dr + (src[i + x * 4 + 1]! - g0) * dg + (src[i + x * 4 + 2]! - b0) * db) * k + 0.5;
      // 0 : la borne haute ; 1 : la basse ; 2 et 3 : entre les deux.
      const q = t >= 3 ? 0 : t >= 2 ? 2 : t >= 1 ? 3 : 1;
      bits |= q << (x * 2);
    }
    out[o + 4 + y] = bits;
  }
}

export const octetsBc1 = (n: number): number => Math.max(1, n >> 2) ** 2 * 8;

/** Une image RGBA de `n` × `n` vers des blocs BC1. */
export function bc1(src: Uint8Array | Uint8ClampedArray, n: number, out: Uint8Array): void {
  if (n < 4) {
    const big = Uint8Array.from({ length: 64 }, (_, i) => src[((((i >> 4) * n) >> 2) * n + ((((i >> 2) & 3) * n) >> 2)) * 4 + (i & 3)]!);
    return bloc(big, 0, 16, out, 0);
  }
  for (let y = 0, o = 0; y < n; y += 4) for (let x = 0; x < n; x += 4, o += 8) bloc(src, (y * n + x) * 4, n * 4, out, o);
}

const LIN = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const SRGB = Uint8Array.from({ length: 4096 }, (_, i) => Math.round(255 * (i / 4095 <= 0.0031308 ? (i / 4095) * 12.92 : 1.055 * (i / 4095) ** (1 / 2.4) - 0.055)));

/** La taille du dessous, moyennée en lumière : un filet d'or sur fond sombre garde sa clarté au loin. */
export function moitieCouleur(src: Uint8Array | Uint8ClampedArray, n: number): Uint8Array {
  const m = n >> 1;
  const out = new Uint8Array(m * m * 4);
  for (let y = 0, o = 0; y < m; y++) for (let x = 0; x < m; x++, o += 4) {
    const p = (y * 2 * n + x * 2) * 4;
    for (let c = 0; c < 3; c++) out[o + c] = SRGB[((LIN[src[p + c]!]! + LIN[src[p + 4 + c]!]! + LIN[src[p + n * 4 + c]!]! + LIN[src[p + n * 4 + 4 + c]!]!) / 4) * 4095 + 0.5 | 0]!;
    out[o + 3] = 255;
  }
  return out;
}
