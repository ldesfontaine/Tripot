import { bc1, moitieCouleur, octetsBc1 } from "./bc1.js";
import { bc5, moitie, octetsBc5, type Canaux } from "./bc5.js";

/*
 * Une feuille reçue du réseau vers ce que garde la carte graphique : quatre tuiles grises dans un WebP, puis deux textures de deux canaux, à
 * toutes les tailles. Tourne dans un ouvrier (decode.worker.ts), servi par le site : rien à assouplir dans la CSP.
 */

/** Chaque tuile garde autour d'elle une marge de son propre motif : le filtre du WebP bave d'une tuile à l'autre. */
const MARGIN = 16;
export interface Decoded {
  /** De la plus grande taille à la plus petite : relief (x, y), puis (rugosité, mélange). */
  relief: Uint8Array<ArrayBuffer>[];
  grain: Uint8Array<ArrayBuffer>[];
}

export async function decode(url: string, side: number, blocks: boolean): Promise<Decoded> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Feuille ${url} : ${r.status}`);
  const im = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const w = (side + 2 * MARGIN) * 2;
  const g = new OffscreenCanvas(w, w).getContext("2d", { willReadFrequently: true })!;
  g.drawImage(im, 0, 0);
  im.close();
  const px = g.getImageData(0, 0, w, w).data;
  const tile = (right: boolean, low: boolean): Uint8Array => {
    const out = new Uint8Array(side * side);
    // L'image a son haut en premier, la texture son bas.
    for (let y = 0, o = 0; y < side; y++) for (let x = 0, i = (((low ? w / 2 : 0) + MARGIN + side - 1 - y) * w + (right ? w / 2 : 0) + MARGIN) * 4; x < side; x++, i += 4) out[o++] = px[i]!;
    return out;
  };
  let level: Canaux = [tile(false, false), tile(true, false), tile(false, true), tile(true, true)];
  const out: Decoded = { relief: [], grain: [] };
  for (let n = side; ; n >>= 1) {
    const [x, y, a, b] = level;
    const size = blocks ? octetsBc5(n) : n * n * 2;
    const [relief, grain] = [new Uint8Array(size), new Uint8Array(size)];
    if (blocks) bc5(x, y, n, relief), bc5(a, b, n, grain);
    else for (let i = 0; i < n * n; i++) (relief[i * 2] = x[i]!), (relief[i * 2 + 1] = y[i]!), (grain[i * 2] = a[i]!), (grain[i * 2 + 1] = b[i]!);
    out.relief.push(relief);
    out.grain.push(grain);
    if (n === 1) return out;
    level = moitie(level, n);
  }
}

/** Une image en couleur, à toutes les tailles : des blocs BC1, ou du RGBA tel quel. */
export async function decodeCouleur(url: string, side: number, blocks: boolean): Promise<Uint8Array<ArrayBuffer>[]> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Feuille ${url} : ${r.status}`);
  const im = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none", imageOrientation: "flipY" });
  const g = new OffscreenCanvas(side, side).getContext("2d", { willReadFrequently: true })!;
  g.drawImage(im, 0, 0);
  im.close();
  let level: Uint8Array | Uint8ClampedArray = g.getImageData(0, 0, side, side).data;
  const out: Uint8Array<ArrayBuffer>[] = [];
  for (let n = side; ; n >>= 1) {
    const to = new Uint8Array(blocks ? octetsBc1(n) : n * n * 4);
    blocks ? bc1(level, n, to) : to.set(level);
    out.push(to);
    if (n === 1) return out;
    level = moitieCouleur(level, n);
  }
}
