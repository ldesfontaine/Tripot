import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { fautifs, lirePng } from "./image.mjs";

/** Une image de 700 × 110, peinte point par point. */
const image = (peindre: (x: number, y: number) => number) => {
  const [l, h, n] = [700, 110, 3];
  const px = new Uint8Array(l * h * n);
  for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) px.fill(Math.max(0, Math.min(255, peindre(x, y))), (y * l + x) * n, (y * l + x) * n + n);
  return { l, h, n, px };
};
const halo = (x: number, y: number, cx: number, cy: number): number => 20 + 230 * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 60);

describe("la recherche de taches", () => {
  it("trouve un point noir au milieu d'un halo", () => {
    const r = fautifs(image((x, y) => (Math.abs(x - 300) < 1 && Math.abs(y - 55) < 1 ? 0 : halo(x, y, 300, 55))));
    expect(r.nombre).toBe(1);
    expect(r.ou[0]).toEqual([300, 55]);
  });
  it("trouve une arête en pointillés sous une traînée claire", () => {
    const r = fautifs(image((x, y) => (y === 55 && x > 200 && x < 420 && x % 4 < 2 ? 0 : x > 190 && x < 430 ? 20 + 230 * Math.exp(-((y - 55) ** 2) / 60) : 20)));
    expect(r.nombre).toBeGreaterThan(4);
  });
  it("ne prend pour une tache ni une tige, ni une lettre, ni un cristal, ni le noir", () => {
    expect(fautifs(image((x, y) => (Math.abs(x - 300) < 2 ? 0 : halo(x, 55, 300, 55) + y * 0))).nombre).toBe(0);
    expect(fautifs(image((x, y) => (Math.abs(x - 300) < 8 && Math.abs(y - 55) < 20 ? 0 : Math.abs(x - 300) < 14 && Math.abs(y - 55) < 26 ? 220 : 0))).nombre).toBe(0);
    expect(fautifs(image((x, y) => (Math.hypot(x - 300, y - 55) < 20 ? ((x * 7 + y * 13) % 5) * 60 : 5))).nombre).toBe(0);
    expect(fautifs(image(() => 0)).nombre).toBe(0);
  });
});

it("lit un PNG, quel que soit son filtre", () => {
  const [l, h] = [6, 5];
  const vrai = Uint8Array.from({ length: l * h * 3 }, (_, i) => (i * 37) % 256);
  const pas = l * 3;
  const brut = Buffer.alloc((pas + 1) * h);
  for (let y = 0; y < h; y++) {
    brut[y * (pas + 1)] = y;
    for (let x = 0; x < pas; x++) {
      const at = (dx: number, dy: number): number => (x - dx < 0 || y - dy < 0 ? 0 : vrai[(y - dy) * pas + x - dx]!);
      const [g, d, c] = [at(3, 0), at(0, 1), at(3, 1)];
      const q = g + d - c;
      const paeth = Math.abs(q - g) <= Math.abs(q - d) && Math.abs(q - g) <= Math.abs(q - c) ? g : Math.abs(q - d) <= Math.abs(q - c) ? d : c;
      brut[y * (pas + 1) + 1 + x] = vrai[y * pas + x]! - [0, g, d, (g + d) >> 1, paeth][y]!;
    }
  }
  const bloc = (nom: string, data: Buffer): Buffer => { const t = Buffer.alloc(8); t.writeUInt32BE(data.length); t.write(nom, 4, "latin1"); return Buffer.concat([t, data, Buffer.alloc(4)]); };
  const tete = Buffer.alloc(13);
  tete.writeUInt32BE(l), tete.writeUInt32BE(h, 4), (tete[8] = 8), (tete[9] = 2);
  expect([...lirePng(Buffer.concat([Buffer.alloc(8), bloc("IHDR", tete), bloc("IDAT", deflateSync(brut)), bloc("IEND", Buffer.alloc(0))])).px]).toEqual([...vrai]);
});
