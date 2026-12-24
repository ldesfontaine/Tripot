import { beforeAll, describe, expect, it } from "vitest";
import { crossings } from "../../net/bench/crossing.js";
import { bareStreet } from "./bench.js";

/**
 * Une seule coupure toutes les douze secondes : son crédit est plein, c'est le mieux qu'il puisse faire. Il coupe juste avant de partir ou
 * juste après. Le témoin ne coupe rien : il n'a pas de crédit à attendre, et feinte à chaque traversée.
 */
describe("traverser à découvert pendant une coupure", () => {
  beforeAll(bareStreet);
  // Trop vite rattrapé, il passait en un dixième de seconde : à 300 ms, touché 0 à 2 fois sur 20. Il a fallu ralentir le rattrapage.
  // À 300 ms il garde un avantage : quand le tir du vigile arrive, la règle d'abri (sim.ts, COVER) le refuse une fois sur trois ou
  // plus. Elle protège aussi l'honnête joueur ; on surveille seulement qu'il ne redevienne pas intouchable.
  const cases = [100, 200, 300].flatMap((rtt) => ([[450, 91], [700, 85], [700, 91]] as const).map(([ms, from]) => ({ rtt, ms, from })));
  it.each(cases)("à $rtt ms, coupé $ms ms au tick $from : pas intouchable", ({ rtt, ms, from }) => {
    // À 300 ms, le résultat varie : 15 passages ne suffisaient pas à le lire.
    const cheat = crossings({ rtt, ms, from, rest: 11_500, seeds: rtt < 300 ? 3 : 8 });
    const honest = crossings({ rtt, ms, from, rest: 1500, seeds: rtt < 300 ? 1 : 3, feint: true });
    expect(cheat.trips).toBeGreaterThan(8);
    expect(honest.trips).toBeGreaterThan(20);
    expect(honest.rate).toBeGreaterThan(0.85);
    expect(cheat.rate).toBeGreaterThan(rtt < 300 ? honest.rate - 0.15 : 0.35);
  }, 180_000);
});
