import { runDuel } from "./duel.js";
import { betweenPillars, heistDuel } from "./heist.js";
import { SCENARIOS } from "./spikes.js";

/**
 * Le voleur court d'un pilier à l'autre et coupe sa montée `ms` au tick `from` de sa traversée, au plus une fois toutes les `rest` ms. Le témoin
 * (`feint`) fait la même feinte sans couper : il s'arrête au même endroit, aussi longtemps. S'arrêter à moitié caché n'est pas tricher.
 */
export interface Crossing {
  rtt: number;
  ms: number;
  from: number;
  /** 11 500 : son crédit est plein à chaque fois, c'est le mieux qu'il puisse faire. 1 500 : à chaque traversée. */
  rest: number;
  seeds: number;
  feint?: boolean;
}
export function crossings({ rtt, ms, from, rest, seeds, feint = false }: Crossing) {
  return betweenPillars(() => {
    let [trips, touched, drift, held] = [0, 0, 0, 0];
    for (let seed = 1; seed <= seeds; seed++) {
      let [cut, clock] = [-1e9, 0];
      const d = heistDuel(seed, rtt, "traversée", () => feint && clock - cut < ms);
      const { step, look, play } = d;
      let trip: { hit: boolean; out: number; mine: boolean } | null = null;
      let last: { x: number; y: number } | null = null;
      d.tempting = () => clock - cut > rest && Math.round(clock / (1000 / 60)) % 120 === from && ((cut = clock), true);
      d.play = (k, now, t) => {
        if (feint && k === 1 && now > 3000) d.tempting(1);
        return play(k, now, t);
      };
      d.look = (k, now) => {
        const s = look(k, now);
        // Ce que voit le vigile une fois la nouvelle arrivée, jusqu'à la fin de la coupure.
        if (k === 0) {
          if (last && s.foe && now > cut + rtt + 250 && now < cut + ms) (drift += Math.hypot(s.foe.x - last.x, s.foe.y - last.y)), held++;
          last = s.foe;
        }
        return s;
      };
      d.step = (now) => {
        clock = now;
        const known = d.marks.length;
        step(now);
        const y = d.truth(1).y;
        const open = y > 9.3 && y < 11.8;
        if (open && !trip) trip = { hit: false, out: 0, mine: !ms || now - cut < ms + 700 };
        if (!trip) return;
        trip.hit ||= d.marks.slice(known).some((m) => m.what === "landed" && m.who === 0);
        if (open || ++trip.out < 45) return;
        if (trip.mine && now > 3000) trips++, (touched += trip.hit ? 1 : 0);
        trip = null;
      };
      runDuel(d, { line: { rtt, jitter: 10, loss: 0 }, scenario: SCENARIOS[0]!, ...(feint ? {} : { cheat: { ms, rest: 300 } }), hit: 1, seconds: 64, seed });
    }
    return { trips, rate: touched / trips, speed: held ? (drift / held) * 60 : 0, held };
  });
}
