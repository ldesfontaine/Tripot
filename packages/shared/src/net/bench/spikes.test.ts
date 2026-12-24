import { describe, expect, it } from "vitest";
import { quantile } from "./duel.js";
import { SCENARIOS, SpikeQueue, homeWifi, schedule, seeded, silenceEnd, type Spike } from "./spikes.js";

/** Un paquet toutes les 10 ms pendant 6 s ; rend l'heure d'arrivée de chacun (-1 : jamais). */
function send(spikes: Spike[], way: "up" | "down" = "up", noise?: (t: number) => number): number[] {
  let now = 0;
  const timers: { at: number; k: number; fn: () => void }[] = [];
  let k = 0;
  const q = new SpikeQueue({ latencyMs: 100, jitterMs: 0, loss: 0 }, way, spikes, { now: () => now, random: seeded(1), setTimer: (fn, ms) => timers.push({ at: now + ms, k: k++, fn }) }, noise);
  const got = new Array<number>(600).fill(-1);
  for (now = 0; now < 12_000; now++) {
    timers.sort((a, b) => a.at - b.at || a.k - b.k);
    while (timers[0] && timers[0].at <= now) timers.shift()!.fn();
    const i = now / 10;
    if (Number.isInteger(i) && i < 600) q.push(() => (got[i] = now));
  }
  return got;
}
const spike = (o: Partial<Spike>): Spike => ({ at: 1000, ms: 500, kind: "hold", way: "both", ...o });
const near = (v: number, want: number) => expect(Math.abs(v - want)).toBeLessThanOrEqual(1);

describe("pics de lag", () => {
  it("gel : rien n'arrive pendant la panne, puis tout d'un coup, dans l'ordre", () => {
    const got = send([spike({})]);
    near(got[80]!, 900);
    // En route quand la panne commence : retenu lui aussi.
    near(got[95]!, 1500);
    near(got[120]!, 1500);
    near(got[139]!, 1500);
    near(got[150]!, 1600);
    expect(got.every((t, i) => i === 0 || t >= got[i - 1]!)).toBe(true);
  });

  it("un sens peut geler sans l'autre", () => {
    near(send([spike({ way: "down" })], "up")[120]!, 1300);
    near(send([spike({ way: "down" })], "down")[120]!, 1500);
  });

  it("pertes : TCP double son attente, le silence dépasse la panne", () => {
    // Aller-retour 200 + marge 200 : essais à 400 puis 1200 ms ; la panne de 500 ms coûte 1200 ms.
    expect(silenceEnd(spike({ kind: "cut" }), 200)).toBe(2200);
    const got = send([spike({ kind: "cut" })]);
    near(got[120]!, 2300);
    near(got[215]!, 2300);
    near(got[230]!, 2400);
  });

  it("file saturée : le retard monte, redescend, et personne ne double", () => {
    const got = send([spike({ kind: "swell", ms: 3000, peak: 400 })]);
    near(got[300]! - 3000, 500);
    near(got[450]! - 4500, 100);
    expect(got.every((t, i) => i === 0 || t >= got[i - 1]!)).toBe(true);
  });

  it("connexion tombée : ce qui était en route est perdu, le reste repart après la reconnexion", () => {
    const got = send([spike({ kind: "reset" })]);
    expect(got[95]).toBe(-1);
    expect(got[150]).toBe(-1);
    const end = silenceEnd(spike({ kind: "reset" }), 200);
    expect(got[Math.ceil(end / 10) + 1]).toBeGreaterThan(end);
  });

  it("wifi : retrouve les mesures publiées (20 ms une fois sur deux, 100 ms une fois sur dix)", () => {
    const wifi = homeWifi(seeded(4));
    // Le saut compte l'aller et le retour.
    const list = Array.from({ length: 40_000 }, (_, i) => 2 * wifi(i * 100));
    expect(quantile(list, 0.5)).toBeGreaterThan(17);
    expect(quantile(list, 0.5)).toBeLessThan(23);
    expect(quantile(list, 0.9)).toBeGreaterThan(80);
    expect(quantile(list, 0.9)).toBeLessThan(120);
    expect(quantile(list, 0.99)).toBeGreaterThan(260);
    expect(quantile(list, 0.99)).toBeLessThan(480);
  });

  it("même graine, mêmes pics", () => {
    const plan = (seed: number) => schedule(SCENARIOS.find((s) => s.gap)!, 3000, 30_000, 6000, seeded(seed));
    expect(plan(5)).toEqual(plan(5));
    expect(plan(5)).not.toEqual(plan(6));
    expect(plan(5).spikes).toHaveLength(plan(5).starts.length * 5);
  });
});
