import { describe, expect, it } from "vitest";
import { Brush, glow, pack } from "./brush.js";
import { Effects, Shake } from "./fx.js";

/** Surface couverte par les triangles écrits (un même point couvert deux fois compte deux fois). */
function area(b: Brush): number {
  let sum = 0;
  for (let k = 0; k < b.count; k += 3) {
    const [i, j, l] = [b.indices[k]! * 3, b.indices[k + 1]! * 3, b.indices[k + 2]! * 3];
    sum += Math.abs((b.floats[j]! - b.floats[i]!) * (b.floats[l + 1]! - b.floats[i + 1]!) - (b.floats[j + 1]! - b.floats[i + 1]!) * (b.floats[l]! - b.floats[i]!)) / 2;
  }
  return sum;
}
const fresh = () => {
  const b = new Brush();
  b.begin();
  return b;
};

describe("pinceau", () => {
  it("remplit exactement un contour creux, dans les deux sens de parcours", () => {
    // Un L : 3 carrés de 10.
    const pts = [0, 0, 20, 0, 20, 10, 10, 10, 10, 20, 0, 20];
    const back = [0, 0, 0, 20, 10, 20, 10, 10, 20, 10, 20, 0];
    for (const p of [pts, back]) expect(area(fresh().points(p).fill(0xffffff))).toBeCloseTo(300, 3);
  });

  it("tourne et agrandit autour du repère", () => {
    const b = fresh().at(100, 50, Math.PI / 2, 2).rect(0, 0, 10, 4, 0xffffff);
    expect(area(b)).toBeCloseTo(160, 3);
    const xs = Array.from({ length: b.verts }, (_, k) => b.floats[k * 3]!);
    expect(Math.min(...xs)).toBeCloseTo(92, 3);
    expect(Math.max(...xs)).toBeCloseTo(100, 3);
  });

  it("un trait transparent ne se recouvre pas lui-même", () => {
    const b = fresh().move(0, 0).line(50, 0).line(100, 0).stroke(10, 0xffffff, 0.5);
    expect(area(b)).toBeCloseTo(1000, 1);
  });

  it("prémultiplie les couleurs ; une lueur n'a pas d'opacité", () => {
    expect(pack(0xff8000, 1)).toBe(0xff0080ff);
    expect(pack(0xffffff, 0)).toBe(0);
    expect(glow(0xff0000, 1) >>> 24).toBe(0);
    expect(glow(0xff0000, 1) & 255).toBe(255);
  });

  it("plein, il ignore la suite au lieu de déborder", () => {
    const b = fresh();
    for (let k = 0; k < 30_000; k++) b.disc(k, 0, 30, 0xffffff).move(0, 0).line(9, 9).stroke(4, 0xffffff);
    expect(b.verts).toBeLessThanOrEqual(60_000);
    expect(b.count).toBeLessThanOrEqual(180_000);
    expect(Math.max(...b.indices.subarray(0, 999))).toBeLessThan(b.verts);
  });
});

describe("effets", () => {
  it("s'éteignent tout seuls, et leur nombre est borné", () => {
    const fx = new Effects();
    for (let k = 0; k < 200; k++) fx.hit(0, 0, 1, 0, 2, 0xffffff);
    const b = fresh();
    fx.draw(b, 16);
    expect(b.count).toBeGreaterThan(0);
    for (let k = 0; k < 120; k++) fx.draw(b, 16);
    b.begin();
    fx.draw(b, 16);
    expect(b.count).toBe(0);
  });

  it("la secousse retombe en moins d'une demi-seconde, et se coupe", () => {
    const s = new Shake();
    s.add(1);
    s.update(16);
    expect(Math.hypot(s.x, s.y)).toBeGreaterThan(1);
    expect(Math.hypot(s.x, s.y)).toBeLessThan(20);
    for (let k = 0; k < 30; k++) s.update(16);
    expect(Math.hypot(s.x, s.y)).toBeLessThan(0.5);
    s.strength = 0;
    s.add(1);
    s.update(16);
    expect(s.x + s.y).toBe(0);
  });
});
