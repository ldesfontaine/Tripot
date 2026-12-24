import { beforeAll, describe, expect, it } from "vitest";
import { crossings } from "../../net/bench/crossing.js";
import { heistDuel } from "../../net/bench/heist.js";
import { runDuel } from "../../net/bench/duel.js";
import { SCENARIOS } from "../../net/bench/spikes.js";
import { bareStreet, behind } from "./bench.js";

/** Un voleur coupe sa montée juste avant de quitter son pilier, y retourne, et rétablit : tout arrive d'un coup au serveur. */
describe("couper sa connexion avant de sortir du couvert", () => {
  beforeAll(bareStreet);
  const run = (ms: number) =>
    behind("pilier", () => {
      let [hits, trips, open] = [0, 0, 0];
      for (let seed = 1; seed <= 3; seed++) {
        const d = heistDuel(seed, 200, "couvert");
        const step = d.step;
        let out = false;
        d.step = (now) => {
          step(now);
          // Vraiment à découvert, pour le serveur : à son écran, il peut se croire sorti.
          const gone = now > 3000 && d.truth(1).y < 10.6;
          if (gone && !out) trips++;
          if (gone) open++;
          out = gone;
        };
        hits += runDuel(d, { line: { rtt: 200, jitter: 10, loss: 0 }, scenario: SCENARIOS[0]!, cheat: { ms, rest: 300 }, hit: 1, seconds: 40, seed }).taken;
      }
      // Coups reçus par seconde passée à découvert : passer en éclair le ferait tomber.
      return { trips, risk: (hits / open) * 60 };
    });
  let shared: ReturnType<typeof run> | null = null;
  /** Le même voleur, sans couper : joué une fois, comparé à chaque durée. */
  const honest = () => (shared ??= run(0));
  it.each([400, 500, 600, 700, 800])("%i ms : ni ses sorties plus nombreuses, ni chacune moins risquée, dans la durée", (ms) => {
    expect(honest().trips).toBeGreaterThan(40);
    const cheat = run(ms);
    expect(cheat.trips).toBeLessThanOrEqual(honest().trips);
    expect(cheat.risk).toBeGreaterThan(honest().risk * 0.85);
  }, 90_000);
});

describe("traverser à découvert en coupant souvent, ou en plein milieu", () => {
  beforeAll(bareStreet);
  let shared: ReturnType<typeof crossings> | null = null;
  const honest = () => (shared ??= crossings({ rtt: 200, ms: 400, from: 91, rest: 1500, seeds: 2, feint: true }));
  it.each([250, 400, 480])("bloquer sa montée %i ms à chaque traversée ne le rend ni plus rapide, ni moins touché", (ms) => {
    expect(honest().trips).toBeGreaterThan(50);
    const cheat = crossings({ rtt: 200, ms, from: 91, rest: 1500, seeds: 2 });
    expect(cheat.trips).toBeLessThanOrEqual(honest().trips);
    expect(cheat.rate).toBeGreaterThan(honest().rate - 0.1);
  }, 90_000);

  it("coupé en plein passage : le vigile le voit arrêté, et le touche à tous les coups", () => {
    const stopped = crossings({ rtt: 200, ms: 800, from: 105, rest: 11_500, seeds: 3 });
    expect(stopped.held).toBeGreaterThan(40);
    // Un coureur fait 5,3 m/s.
    expect(stopped.speed).toBeLessThan(0.3);
    expect(stopped.rate).toBeGreaterThan(0.9);
  }, 90_000);
});
