import { describe, expect, it } from "vitest";
import { Tweens } from "./tweens.js";

/** Laisse passer les promesses en attente. */
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("file des animations", () => {
  it("dure le même temps à 30, 60 ou 144 images par seconde, même en enchaînant", async () => {
    for (const hz of [30, 60, 144]) {
      const q = new Tweens();
      let over = false;
      void (async () => {
        for (let k = 0; k < 10; k++) await q.play(130, () => {});
        over = true;
      })();
      let t = 0;
      while (!over) {
        q.update(1000 / hz);
        t += 1000 / hz;
        await settle();
      }
      expect(t).toBeGreaterThanOrEqual(1299);
      expect(t).toBeLessThan(1300 + 2000 / hz);
    }
  });

  it("change de vitesse en plein mouvement, sans saut", () => {
    const q = new Tweens();
    let at = 0;
    let jump = 0;
    void q.play(2000, (k) => ((jump = Math.max(jump, k - at)), (at = k)));
    for (let k = 0; k < 30; k++) q.update(16);
    q.speed = 4;
    for (let k = 0; k < 20; k++) q.update(16);
    expect(at).toBeGreaterThan(0.45);
    expect(jump).toBeLessThan(0.04);
  });

  it("finir mène tout au bout ; en instantané, plus rien n'attend", async () => {
    const q = new Tweens();
    const seen: number[] = [];
    void q.play(5000, (k) => seen.push(k));
    q.instant = true;
    q.finish();
    await q.play(5000, (k) => seen.push(k));
    expect(seen).toEqual([1, 1]);
    expect(q.busy).toBe(false);
  });

  it("une animation lancée pendant une autre n'est ni perdue ni jouée deux fois", () => {
    const q = new Tweens();
    let steps = 0;
    void q.play(10, () => {
      if (!steps) void q.play(100, () => steps++);
    });
    q.update(16);
    q.update(16);
    expect(steps).toBe(1);
    expect(q.busy).toBe(true);
  });

  it("une attente n'est pas un mouvement", () => {
    const q = new Tweens();
    void q.play(100, () => {}, false);
    expect(q.busy).toBe(true);
    expect(q.moving).toBe(false);
  });
});
