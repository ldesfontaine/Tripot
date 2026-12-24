import { describe, expect, it } from "vitest";
import { Btn } from "../../binary.js";
import "./flat-ground.js";
import { BrClient, BrHost, TICK_MS } from "./net.js";

/** Un quart de seconde de course lancée ; écart (px) entre la plus longue et la plus courte avancée d'une image. `early` : la minuterie en retard passe avant l'image. */
function spread(hz: number, timer: number, early: boolean): number {
  const host = new BrHost(["a", "b"].map((id) => ({ id, name: id, color: 0 })), { mode: "ffa", lives: 9, roundSec: 600, items: false, arena: "banc" }, 7);
  const net = new BrClient(0, "banc");
  let [last, acc] = [0, 0];
  const tick = (now: number): void => {
    acc += now - last;
    last = now;
    while (acc >= TICK_MS) {
      acc -= TICK_MS;
      host.input("a", net.tickInput(now > 300 ? Btn.Left : 0, now, now - acc));
      host.step();
      const s = host.snapshotFor("a");
      if (s) net.onSnapshot(s, now);
    }
  };
  const seen: number[] = [];
  let next = 3;
  for (let n = 1; n * (1000 / hz) < 950; n++) {
    const now = n * (1000 / hz);
    for (; next <= now; next += timer) tick(next);
    if (early && acc + now - last >= TICK_MS) tick(now);
    const me = net.render(now)?.fighters.find((f) => f.slot === 0);
    if (me && now > 700) seen.push(me.x);
  }
  const steps = seen.slice(1).map((x, i) => Math.abs(x - seen[i]!));
  // Il court vraiment.
  expect(Math.min(...steps)).toBeGreaterThan(1);
  return Math.max(...steps) - Math.min(...steps);
}

describe("la course de TheStick à l'écran", () => {
  it.each([60, 100, 144])("avance d'autant à chaque image, à %i images par seconde, minuterie lente comprise", (hz) => {
    expect(spread(hz, 8, true)).toBeLessThan(0.6);
  });
  it("arrêté pendant un gel, il ne tremble pas", () => {
    const host = new BrHost(["a", "b"].map((id) => ({ id, name: id, color: 0 })), { mode: "ffa", lives: 9, roundSec: 600, items: false, arena: "banc" }, 7);
    const net = new BrClient(0, "banc");
    const xs: number[] = [];
    for (let q = 0; q < 200 * 4; q++) {
      const now = (q * TICK_MS) / 4;
      if (q % 4 === 0) {
        const bytes = net.tickInput(q > 400 ? Btn.Left : 0, now);
        // Plus rien ne passe après deux secondes.
        if (q < 480) {
          host.input("a", bytes);
          host.step();
          const s = host.snapshotFor("a");
          if (s) net.onSnapshot(s, now);
        }
      }
      const me = net.render(now)?.fighters[0];
      if (me && q > 720) xs.push(me.x);
    }
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.01);
  });
});
