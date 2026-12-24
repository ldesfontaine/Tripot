import { describe, expect, it } from "vitest";
import { LagQueue, NO_LAG } from "./lag.js";

function harness(randoms: number[]) {
  let t = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const deps = {
    now: () => t,
    random: () => randoms.shift() ?? 0.5,
    setTimer: (fn: () => void, ms: number) => timers.push({ at: t + ms, fn }),
  };
  const advance = (ms: number) => {
    t += ms;
    timers.sort((a, b) => a.at - b.at);
    while (timers[0] && timers[0].at <= t) timers.shift()!.fn();
  };
  return { deps, advance };
}

describe("LagQueue", () => {
  it("est transparente sans simulation", () => {
    const out: number[] = [];
    new LagQueue(NO_LAG).push(() => out.push(1));
    expect(out).toEqual([1]);
  });

  it("retarde de la latence configurée", () => {
    const { deps, advance } = harness([0.5]);
    const q = new LagQueue({ latencyMs: 100, jitterMs: 0, loss: 0 }, deps);
    const out: number[] = [];
    q.push(() => out.push(1));
    advance(99);
    expect(out).toEqual([]);
    advance(1);
    expect(out).toEqual([1]);
  });

  it("préserve l'ordre malgré la gigue (comme TCP)", () => {
    // 1er message : +gigue max, 2e : -gigue max → le 2e ne doit pas doubler le 1er.
    const { deps, advance } = harness([1, 0]);
    const q = new LagQueue({ latencyMs: 100, jitterMs: 50, loss: 0 }, deps);
    const out: number[] = [];
    q.push(() => out.push(1));
    q.push(() => out.push(2));
    advance(500);
    expect(out).toEqual([1, 2]);
  });

  it("modélise la perte comme une retransmission (retard), jamais une suppression", () => {
    const { deps, advance } = harness([0.5, 0.0]);
    const q = new LagQueue({ latencyMs: 50, jitterMs: 0, loss: 0.1 }, deps);
    const out: number[] = [];
    q.push(() => out.push(1));
    advance(100);
    expect(out).toEqual([]);
    advance(200);
    expect(out).toEqual([1]);
  });

  it("garde l'ordre même si les minuteries se doublent", () => {
    const timers: (() => void)[] = [];
    const q = new LagQueue({ latencyMs: 40, jitterMs: 0, loss: 0 }, { now: () => 0, random: () => 0.5, setTimer: (fn) => timers.push(fn) });
    const out: string[] = [];
    q.push(() => out.push("salle"));
    q.push(() => out.push("partie"));
    timers.reverse().forEach((t) => t());
    expect(out).toEqual(["salle", "partie"]);
  });

  it("retard coupé en route : ce qui part ensuite ne double pas ce qui attend, puis tout redevient direct", () => {
    const { deps, advance } = harness([0.5]);
    const q = new LagQueue({ latencyMs: 450, jitterMs: 0, loss: 0 }, deps);
    const out: string[] = [];
    q.push(() => out.push("données"));
    q.config.latencyMs = 0;
    advance(100);
    q.push(() => out.push("fermeture"));
    expect(out).toEqual([]);
    advance(350);
    expect(out).toEqual(["données", "fermeture"]);
    q.push(() => out.push("après"));
    expect(out.at(-1)).toBe("après");
  });
});
