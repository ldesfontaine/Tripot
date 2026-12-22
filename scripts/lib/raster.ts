/*
 * Le pinceau de TheStick, peint sans navigateur : les mêmes triangles que ceux envoyés à la carte
 * graphique, remplis ici en mémoire et rangés dans un PNG. Sert à juger un mouvement image par image.
 */
import { deflateSync } from "node:zlib";
import type { Brush } from "../../apps/client/src/games/thestick/brush.ts";

export class Raster {
  private readonly big: Float32Array;
  constructor(
    readonly w: number,
    readonly h: number,
    readonly over = 2,
  ) {
    this.big = new Float32Array(w * h * over * over * 3);
  }

  /** `view` : centre et échelle (pixels par unité du monde). */
  paint(b: Brush, view: { x: number; y: number; z: number }, bg: number): void {
    const { big, over } = this;
    const W = this.w * over;
    const H = this.h * over;
    const [br, bgc, bb] = [(bg >> 16) & 255, (bg >> 8) & 255, bg & 255];
    for (let i = 0; i < W * H; i++) (big[i * 3] = br), (big[i * 3 + 1] = bgc), (big[i * 3 + 2] = bb);
    const z = view.z * over;
    const X = (i: number) => (b.floats[i * 3]! - view.x) * z + W / 2;
    const Y = (i: number) => (b.floats[i * 3 + 1]! - view.y) * z + H / 2;
    for (let q = 0; q < b.count; q += 3) {
      const [i, j, k] = [b.indices[q]!, b.indices[q + 1]!, b.indices[q + 2]!];
      const [ax, ay, bx, by, cx, cy] = [X(i), Y(i), X(j), Y(j), X(k), Y(k)];
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-6) continue;
      const [ca, cb, cc] = [b.colors[i * 3 + 2]!, b.colors[j * 3 + 2]!, b.colors[k * 3 + 2]!];
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
      const x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)));
      const y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const [sx, sy] = [x + 0.5, y + 0.5];
          const u = ((bx - sx) * (cy - sy) - (by - sy) * (cx - sx)) / area;
          const v = ((cx - sx) * (ay - sy) - (cy - sy) * (ax - sx)) / area;
          const w = 1 - u - v;
          if (u < 0 || v < 0 || w < 0) continue;
          const mix = (s: number) => ((ca >>> s) & 255) * u + ((cb >>> s) & 255) * v + ((cc >>> s) & 255) * w;
          const keep = 1 - mix(24) / 255;
          const o = (y * W + x) * 3;
          big[o] = Math.min(255, big[o]! * keep + mix(0));
          big[o + 1] = Math.min(255, big[o + 1]! * keep + mix(8));
          big[o + 2] = Math.min(255, big[o + 2]! * keep + mix(16));
        }
    }
  }

  /** Pixels rvb, vignettage et grain compris (les mêmes que dans le jeu). */
  pixels(vignette = 0.55, grain = 0.03): Uint8Array {
    const { w, h, over, big } = this;
    const out = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const dx = (x / w - 0.5) * 2;
        const dy = (y / h - 0.5) * 2;
        const r = Math.min(1, (dx * dx + dy * dy) / 2);
        const shade = 1 - vignette * r ** 1.3;
        const n = (Math.random() - 0.5) * grain * 255;
        for (let c = 0; c < 3; c++) {
          let s = 0;
          for (let j = 0; j < over; j++) for (let i = 0; i < over; i++) s += big[((y * over + j) * w * over + x * over + i) * 3 + c]!;
          out[(y * w + x) * 3 + c] = Math.max(0, Math.min(255, (s / (over * over)) * shade + n));
        }
      }
    return out;
  }
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]);
  let c = 0xffffffff;
  for (const v of body) c = CRC[(c ^ v) & 255]! ^ (c >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
}
export function png(rgb: Uint8Array, w: number, h: number): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw, { level: 6 })), chunk("IEND", new Uint8Array())]);
}
/** Assemble des images de même taille en une planche. */
export function sheet(list: Uint8Array[], w: number, h: number, cols: number, gap = 4): Buffer {
  const rows = Math.ceil(list.length / cols);
  const W = cols * w + (cols - 1) * gap;
  const H = rows * h + (rows - 1) * gap;
  const out = new Uint8Array(W * H * 3);
  list.forEach((img, k) => {
    const x0 = (k % cols) * (w + gap);
    const y0 = Math.floor(k / cols) * (h + gap);
    for (let y = 0; y < h; y++) out.set(img.subarray(y * w * 3, (y + 1) * w * 3), ((y0 + y) * W + x0) * 3);
  });
  return png(out, W, H);
}
