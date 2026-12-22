/*
 * Étude 3D : compresse deux canaux en BC5 (RGTC) dans la page, en JavaScript simple. Ni WebAssembly, ni blob: : la CSP du
 * site reste entière. On télécharge un petit WebP, la carte graphique garde des blocs quatre fois plus légers que du RGBA.
 * BC5 est lu par toutes les cartes de PC depuis DirectX 10 ; sans l'extension, on envoie les deux canaux tels quels.
 */

/** Un bloc de 4 × 4 valeurs : deux bornes, puis seize rangs de trois bits. */
function bloc(src: Uint8Array, at: number, row: number, out: Uint8Array, o: number): void {
  let lo = 255;
  let hi = 0;
  for (let y = 0, i = at; y < 4; y++, i += row) for (let x = 0; x < 4; x++) {
    const v = src[i + x]!;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  out[o] = hi;
  out[o + 1] = lo;
  if (hi === lo) {
    out.fill(0, o + 2, o + 8);
    return;
  }
  const k = 7 / (hi - lo);
  // Rang 0 : la borne haute ; 1 : la basse ; 2 à 7 : entre les deux, de haut en bas.
  let a = 0;
  let b = 0;
  for (let y = 0, i = at, n = 0; y < 4; y++, i += row) for (let x = 0; x < 4; x++, n++) {
    const t = 7 - ((src[i + x]! - lo) * k + 0.5 | 0);
    const r = t === 0 ? 0 : t === 7 ? 1 : t + 1;
    if (n < 8) a |= r << (n * 3);
    else b |= r << ((n - 8) * 3);
  }
  out[o + 2] = a;
  out[o + 3] = a >> 8;
  out[o + 4] = a >> 16;
  out[o + 5] = b;
  out[o + 6] = b >> 8;
  out[o + 7] = b >> 16;
}

/** Deux images de `n` × `n` vers des blocs BC5, à partir de `o`. */
export function bc5(a: Uint8Array, b: Uint8Array, n: number, out: Uint8Array, o = 0): void {
  if (n < 4) {
    // Les plus petites tailles tiennent dans un seul bloc : on répète leurs pixels.
    const big = (s: Uint8Array): Uint8Array => Uint8Array.from({ length: 16 }, (_, i) => s[(((i >> 2) * n) >> 2) * n + (((i & 3) * n) >> 2)]!);
    bloc(big(a), 0, 4, out, o);
    bloc(big(b), 0, 4, out, o + 8);
    return;
  }
  for (let y = 0; y < n; y += 4) for (let x = 0; x < n; x += 4, o += 16) {
    bloc(a, y * n + x, n, out, o);
    bloc(b, y * n + x, n, out, o + 8);
  }
}
export const octetsBc5 = (n: number): number => Math.max(1, n >> 2) ** 2 * 16;

/** Une matière décodée : relief x, relief y, rugosité, mélange. */
export type Canaux = [Uint8Array, Uint8Array, Uint8Array, Uint8Array];

/**
 * La taille du dessous. Le relief moyen d'un pixel lointain est plus plat, mais la surface n'est pas plus lisse : ce que le relief
 * perd passe dans la rugosité (Toksvig, 2005). C'est ce qui évite le scintillement au loin.
 */
export function moitie(c: Canaux, n: number): Canaux {
  const m = n >> 1;
  const out = [0, 1, 2, 3].map(() => new Uint8Array(m * m)) as Canaux;
  const [x, y, r, g] = c;
  for (let j = 0, o = 0; j < m; j++) for (let i = 0; i < m; i++, o++) {
    const p = j * 2 * n + i * 2;
    let sx = 0, sy = 0, sz = 0, sr = 0, sg = 0;
    for (const q of [p, p + 1, p + n, p + n + 1]) {
      const a = x[q]! / 127.5 - 1;
      const b = y[q]! / 127.5 - 1;
      sx += a;
      sy += b;
      sz += Math.sqrt(Math.max(0, 1 - a * a - b * b));
      const t = r[q]! / 255;
      sr += t * t * t * t;
      sg += g[q]!;
    }
    const l = Math.hypot(sx, sy, sz) / 4;
    out[0][o] = (sx / 4 / l + 1) * 127.5 + 0.5;
    out[1][o] = (sy / 4 / l + 1) * 127.5 + 0.5;
    const etale = Math.min(0.18, (1 - l) / Math.max(l, 0.1));
    out[2][o] = Math.min(1, sr / 4 + etale) ** 0.25 * 255 + 0.5;
    out[3][o] = sg / 4 + 0.5;
  }
  return out;
}
