import { beforeAll, describe, expect, it } from "vitest";
import * as net from "../../games/thestick/net.js";
import * as robot from "../../games/thestick/robot.js";
import { bareStreet } from "../../games/theheist/bench.js";
import { report, runDuel, type Duel, type Plan, type Pose } from "./duel.js";
import { heistDuel } from "./heist.js";
import { SCENARIOS, type Scenario } from "./spikes.js";
import { stickDuel } from "./stick.js";

const named = (name: string): Scenario => SCENARIOS.find((s) => s.name === name)!;
const plan = (o: Partial<Plan>): Plan => ({ line: { rtt: 200, jitter: 0, loss: 0 }, scenario: named("calme"), hit: 0, seconds: 21, seed: 3, ...o });

/** Jeu naïf : chacun court, l'écran montre la dernière position reçue. On connaît d'avance ses défauts. */
function naive(jumpy = false): Duel {
  const real = [0, 0];
  const mine = [0, 0];
  const seen = [0, 0];
  const pose = (x: number): Pose => ({ x, y: 0, z: 0, vx: 1, vy: 0, vz: 0, free: true });
  const d: Duel = {
    pace: 1,
    unit: "pas",
    marks: [],
    presses: [],
    look: (k) => ({ me: pose(mine[k]!), foe: pose(seen[k]!) }),
    play(k, now, t) {
      mine[k]! += jumpy && t % 60 === 0 ? 11 : 1;
      if (t % 30 === 0) d.presses.push({ who: k, seq: t, at: now, played: -1 });
      return { bytes: new Uint8Array(new Uint32Array([t]).buffer), dir: { x: 1, y: 0 }, able: true };
    },
    receive: (k, bytes) => void (seen[k] = new Uint32Array(bytes.buffer)[0]!),
    corrections: () => [0],
    input(k, bytes, now) {
      const t = new Uint32Array(bytes.buffer)[0]!;
      for (const p of d.presses) if (p.who === k && p.seq === t) p.played = now;
    },
    step: () => void (real[0]!++, real[1]!++),
    fresh: () => true,
    snapshot: (k) => new Uint8Array(new Uint32Array([real[1 - k]!]).buffer),
    truth: (k) => pose(real[k]!),
    tempting: () => true,
    over: () => false,
  };
  return d;
}

describe("banc commun : le mètre dit vrai", () => {
  it("lien calme : rien de figé, aucun bond, aucun geste perdu", () => {
    const r = report(runDuel(naive(), plan({})), 1);
    expect(r).toMatchObject({ foeFrozen: 0, foeJumps: 0, selfJumps: 0, lost: 0, windows: 3 });
    // 100 ms de trajet, un tick de lecture.
    expect(r.foeGap).toBeLessThanOrEqual(8);
    expect(r.wait).toBeGreaterThan(95);
    expect(r.wait).toBeLessThan(120);
  });

  it("un gel d'une seconde se lit : autre figé une seconde, puis un seul bond de soixante pas", () => {
    const r = report(runDuel(naive(), plan({ scenario: named("gel 1 s") })), 1);
    expect(r.foeFrozen).toBeGreaterThan(960);
    expect(r.foeFrozen).toBeLessThan(1060);
    expect(r.foeJumps).toBeCloseTo(1, 5);
    expect(r.foeWorst).toBeGreaterThan(55);
    expect(r.foeWorst).toBeLessThan(65);
    // Le voisin, lui, a un lien calme.
    expect(r.nearFrozen).toBe(0);
    expect(r.lost).toBe(0);
  });

  it("une connexion tombée perd les gestes faits pendant la coupure", () => {
    expect(report(runDuel(naive(), plan({ scenario: named("coupure 1 s") })), 1).lost).toBeGreaterThan(0.3);
  });

  it("voit les bonds de mon propre personnage", () => {
    const r = report(runDuel(naive(true), plan({})), 1);
    expect(r.selfJumps).toBeGreaterThanOrEqual(1);
    expect(r.slide).toBeCloseTo(10, 5);
  });
});

describe("banc commun : les deux jeux", () => {
  beforeAll(bareStreet);
  const games: [string, () => Duel][] = [
    ["TheStick", () => stickDuel({ net, robot }, "toits", 3, 200)],
    ["TheHeist", () => heistDuel(3, 200)],
  ];
  it.each(games)("%s : lien calme, réponse immédiate, aucun geste perdu ; même graine, mêmes chiffres", (_n, make) => {
    const raw = runDuel(make(), plan({}));
    const d = make();
    const r = report(runDuel(d, plan({})), d.pace);
    expect(r).toEqual(report(raw, d.pace));
    expect(r.presses).toBeGreaterThan(0);
    expect(r.lost).toBe(0);
    expect(r.reaction).toBeLessThan(300);
    expect(r.seen).toBeGreaterThan(0);
  }, 60_000);

  it.each(games)("%s : le banc voit un gel d'une seconde", (_n, make) => {
    const calm = report(runDuel(make(), plan({})), 1);
    const hit = report(runDuel(make(), plan({ scenario: named("gel 1 s") })), 1);
    // Le module se retient d'envoyer : moins de messages que de ticks de gel.
    expect(hit.flood).toBeGreaterThan(25);
    expect(hit.foeGap).toBeGreaterThan(calm.foeGap);
  }, 60_000);
});
