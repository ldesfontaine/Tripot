import { describe, expect, it } from "vitest";
import { Governor, LEAST, plan, readMemory, type Memory, type Rung, type Setting } from "./governor.js";

/*
 * De fausses cartes graphiques devant la qualité automatique. Leur temps par image suit une part fixe et une part par pixel, réglées sur le relevé d'une vraie
 * puce intégrée (1,3 million de pixels en 4 ms, 5,18 en 14,5) ; puis plus rapides, plus lentes, irrégulières, chaudes, muettes.
 */
const HEIST: readonly Rung[] = [
  { weight: 1.35, floor: 2_200_000, blind: 2_600_000 },
  { weight: 1.2, floor: 1_600_000, blind: 2_100_000 },
  { weight: 1, floor: 1_200_000, blind: 1_300_000 },
  { weight: 0.93, floor: 1_100_000, blind: 1_300_000 },
  { weight: 0.87, floor: 1_000_000, blind: 1_300_000 },
  { weight: 0.82, floor: 0, blind: 1_300_000 },
];
const LAST = HEIST.length - 1;
/** Dalle de 2880 × 1800. */
const FULL = 5_184_000;
/** Part fixe et coût d'un million de pixels (ms), cran par cran, pour la carte de référence. */
const TRUE = [[1.6, 2.5], [1.3, 2.4], [1, 2.2], [1, 2.05], [1, 1.95], [1, 1.85]] as const;
const portable = (s: Setting, speed = 1): number => (TRUE[s.rung]![0] + (TRUE[s.rung]![1] * s.pixels) / 1e6) / speed;

interface Card {
  /** Temps d'une image (ms), à l'instant `t` (ms). */
  (s: Setting, t: number): number;
}
const real: Card = (s) => portable(s);
interface Run {
  sec: number;
  cap?: number;
  hz?: number;
  full?: number;
  /** Ce que le navigateur dit du temps de la carte ; par défaut, la vérité. */
  told?: (ms: number, frame: number) => number | null;
  cpu?: (s: Setting) => number;
}
interface Move extends Setting {
  t: number;
}

/** Fait tourner `sec` secondes de jeu. Rend les changements, et le temps de carte de chaque image. */
function play(g: Governor, card: Card, { sec, cap = 60, hz = 120, full = FULL, told = (ms) => ms, cpu = () => 1.2 }: Run, from = 0): { moves: Move[]; loads: number[]; slow: number } {
  const beat = 1000 / cap;
  const refresh = 1000 / hz;
  const moves: Move[] = [];
  const loads: number[] = [];
  const start = g.fit(HEIST.map(() => full), beat);
  g.moved(start);
  let slow = 0;
  for (let t = from, k = 0; t < from + sec * 1000; k++) {
    const now = { rung: g.rung, pixels: g.pixels };
    const ms = card(now, t);
    loads.push(ms);
    const dt = Math.max(beat, Math.ceil(Math.max(ms, cpu(now)) / refresh) * refresh);
    if (dt > beat * 1.2) slow++;
    t += dt;
    // Une image sur dix se mesure, une sur trois quand il cherche.
    const next = g.frame({ dt, paced: true, gpu: k % (g.searching ? 3 : 10) === 0 ? told(ms, k) : null, cpu: cpu(now) });
    if (next) g.moved(next), moves.push({ t: t - from, rung: next.rung, pixels: next.pixels });
  }
  return { moves, loads, slow };
}
const late = (loads: readonly number[]): number => loads.slice(-300).reduce((a, b) => a + b, 0) / 300;
/** Un tremblement qui se répète d'un essai à l'autre. */
const shaky = (part: number) => (ms: number, k: number) => ms * (1 + part * Math.sin(k * 12.9898) * Math.cos(k * 4.1414));

describe("une carte qui dit son temps", () => {
  it("la carte du relevé : partie de « basse », la bonne taille en quelques secondes, autour de la moitié du temps, puis plus rien ne bouge", () => {
    const g = new Governor(HEIST, 2);
    const { moves, loads } = play(g, real, { sec: 12, told: shaky(0.1) });
    expect(moves.at(-1)!.t).toBeLessThan(5000);
    expect(moves.length).toBeLessThanOrEqual(4);
    expect(g.rung).toBe(0);
    expect(g.pixels).toBeGreaterThan(2_200_000);
    expect(late(loads)).toBeGreaterThan(6.8);
    expect(late(loads)).toBeLessThan(9.2);
    // Dix minutes de jeu, des scènes plus ou moins chargées d'un cinquième.
    const long = play(g, (s, t) => portable(s) * (1 + 0.2 * Math.sin(t / 9000)), { sec: 600, told: shaky(0.1) });
    expect(long.moves.length).toBeLessThanOrEqual(2);
    expect(Math.max(...long.loads)).toBeLessThan(1000 / 60);
  });

  it("d'où qu'on parte, on arrive au même endroit", () => {
    const ends = [0, 1, 2, LAST].map((start) => {
      const g = new Governor(HEIST, start);
      play(g, real, { sec: 15 });
      return g;
    });
    for (const g of ends) {
      expect(g.rung).toBe(0);
      expect(Math.abs(g.pixels / ends[0]!.pixels - 1)).toBeLessThan(0.2);
    }
  });

  it("une carte rapide : le plus beau cran à la pleine finesse, en deux secondes, et pour de bon", () => {
    for (const speed of [4, 12]) {
      const g = new Governor(HEIST, 2);
      const { moves } = play(g, (s) => portable(s, speed), { sec: 300 });
      expect({ rung: g.rung, pixels: g.pixels }).toEqual({ rung: 0, pixels: FULL });
      expect(moves.at(-1)!.t).toBeLessThan(3500);
    }
  });

  it("une carte faible : le plus léger, sans un essai de plus en une heure", () => {
    for (const start of [0, 2, LAST]) {
      const g = new Governor(HEIST, start);
      const { moves } = play(g, (s) => portable(s, 0.16), { sec: 20 });
      expect({ rung: g.rung, pixels: g.pixels }).toEqual({ rung: LAST, pixels: LEAST });
      if (start === 0) expect(moves[0]!.t).toBeLessThan(6000);
      expect(play(g, (s) => portable(s, 0.16), { sec: 3600 }).moves).toEqual([]);
    }
  });

  it("une carte un peu juste s'arrête entre les deux, et tient la cadence", () => {
    const g = new Governor(HEIST, 2);
    play(g, (s) => portable(s, 0.55), { sec: 15 });
    expect(g.rung).toBeGreaterThan(0);
    const { moves, slow, loads } = play(g, (s) => portable(s, 0.55), { sec: 600 });
    expect(moves.length).toBeLessThanOrEqual(1);
    expect(slow).toBe(0);
    expect(late(loads)).toBeLessThan(11.1);
  });

  it("une carte irrégulière : elle se juge sur ses mauvais moments, et l'image ne change pas sans cesse", () => {
    const g = new Governor(HEIST, 2);
    // De la moitié au double d'une image à l'autre, et un accroc de temps en temps.
    const told = (ms: number, k: number): number => (k % 130 === 0 ? 45 : ms * [0.6, 1, 1.5, 0.8, 1.25][(k * 7 + Math.floor(k / 10)) % 5]!);
    play(g, real, { sec: 15, told });
    const { moves } = play(g, real, { sec: 900, told });
    expect(moves.length).toBeLessThanOrEqual(3);
    expect(portable(g)).toBeLessThan(9.2);
  });

  it("une carte qui chauffe et ralentit : allégée à chaque palier, jamais longtemps au-delà ; refroidie, elle retrouve son image sans va-et-vient", () => {
    const g = new Governor(HEIST, 0);
    play(g, real, { sec: 15 });
    const before = g.pixels;
    // En dix minutes, presque deux fois plus lente ; puis dix minutes ainsi ; puis elle refroidit.
    const heat = (t: number): number => 1 / (1 + 0.9 * (t < 600_000 ? t / 600_000 : t < 1_200_000 ? 1 : Math.max(0, 1 - (t - 1_200_000) / 300_000)));
    const { moves, loads } = play(g, (s, t) => portable(s, heat(t)), { sec: 1200 });
    expect(moves.length).toBeLessThanOrEqual(6);
    expect(moves.every((m, i) => !i || m.pixels <= moves[i - 1]!.pixels)).toBe(true);
    expect(loads.filter((ms) => ms > 12).length / loads.length).toBeLessThan(0.01);
    const cooled = play(g, (s, t) => portable(s, heat(t)), { sec: 1500 }, 1_200_000);
    expect(cooled.moves.length).toBeLessThanOrEqual(6);
    expect(g.pixels).toBeGreaterThan(before * 0.75);
  });

  it("une carte qui se met au ralenti dès qu'on lui en demande peu : pas de descente en spirale", () => {
    // Peu occupée, elle baisse sa fréquence : le même travail prend jusqu'à moitié plus de temps.
    let busy = 0.3;
    const lazy: Card = (s) => {
      const ms = portable(s) * (1 + 0.5 * Math.max(0, 1 - busy / 0.7));
      busy += (ms / (1000 / 60) - busy) * 0.05;
      return ms;
    };
    const g = new Governor(HEIST, 2);
    play(g, lazy, { sec: 20 });
    expect(g.pixels).toBeGreaterThan(1_700_000);
    const end = g.pixels;
    expect(play(g, lazy, { sec: 600 }).moves.length).toBeLessThanOrEqual(1);
    expect(g.pixels).toBeGreaterThanOrEqual(end * 0.9);
  });

  it("un accroc isolé, ou une scène lourde qui passe, ne changent rien", () => {
    const g = new Governor(HEIST, 0);
    play(g, real, { sec: 15 });
    const { moves } = play(g, (s, t) => portable(s) * (t % 20_000 < 900 ? 1.6 : 1), { sec: 300 });
    expect(moves).toEqual([]);
  });

  it("un processeur à la peine : moins de choses à dessiner, pas moins de pixels", () => {
    const g = new Governor(HEIST, 0);
    const cpu = (s: Setting): number => (s.rung < 2 ? 15 : 6);
    play(g, (s) => portable(s, 6), { sec: 20, cpu });
    expect(g.rung).toBe(2);
    expect(g.pixels).toBeGreaterThan(4_000_000);
    expect(play(g, (s) => portable(s, 6), { sec: 600, cpu }).moves.length).toBeLessThanOrEqual(1);
  });
});

describe("cent soixante cartes au hasard", () => {
  it("toutes finissent dans la bonne bande, ou au bout de l'échelle, sans jamais s'agiter", () => {
    let seed = 7;
    const rnd = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let k = 0; k < 160; k++) {
      // Parts fixe et par pixel, crans qui pèsent plus ou moins que prévu, écran, tremblement : tout varie.
      const speed = 0.15 * 80 ** rnd();
      const base = 0.4 + 2.5 * rnd();
      const steps = HEIST.reduceRight<number[]>((l, _, i) => (l.unshift(i === LAST ? 1.8 : l[0]! * (0.97 + 0.25 * rnd())), l), []);
      const full = [1_049_088, 2_073_600, 3_686_400, FULL, 8_294_400][Math.floor(rnd() * 5)]!;
      const card: Card = (s) => (base + (steps[s.rung]! * s.pixels) / 1e6) / speed;
      const told = shaky(0.2 * rnd());
      const g = new Governor(HEIST, Math.floor(rnd() * HEIST.length));
      const first = play(g, card, { sec: 15, full, told });
      const { moves } = play(g, card, { sec: 120, full, told });
      const name = `carte ${k} : ${speed.toFixed(2)} fois, ${full} pixels, cran ${g.rung}, ${Math.round(g.pixels)}`;
      const load = card(g, 0) / (1000 / 60);
      expect(first.moves.length, name).toBeLessThanOrEqual(6);
      expect(moves.length, name).toBeLessThanOrEqual(2);
      const top = g.rung === 0 && g.pixels >= full * 0.99;
      // À un rien du plus léger : plus de quoi toucher à l'image.
      const bottom = g.rung === LAST && g.pixels <= LEAST * 1.08;
      if (!top && !bottom) expect(load, name).toBeGreaterThan(0.3);
      if (!bottom) expect(load, name).toBeLessThan(0.7);
    }
  });
});

describe("la limite d'images et l'écran", () => {
  it("120 images demandées : la moitié d'un temps deux fois plus court ; revenu à 60, la même image qu'avant", () => {
    const g = new Governor(HEIST, 2);
    play(g, real, { sec: 12 });
    const at60 = g.pixels;
    const fast = play(g, real, { sec: 10, cap: 120 });
    expect(late(fast.loads)).toBeGreaterThan(2.8);
    expect(late(fast.loads)).toBeLessThan(5.6);
    expect(fast.slow).toBe(0);
    play(g, real, { sec: 10 });
    expect(Math.abs(g.pixels / at60 - 1)).toBeLessThan(0.2);
  });

  it("à trente images par seconde, plus de temps donc plus fin", () => {
    const g = new Governor(HEIST, 2);
    const { loads } = play(g, real, { sec: 15, cap: 30 });
    expect(g.pixels).toBe(FULL);
    expect(late(loads)).toBeLessThan(20);
  });

  it("une petite fenêtre n'a pas besoin de millions de pixels pour mériter le plus beau cran", () => {
    const g = new Governor(HEIST, 2);
    play(g, real, { sec: 10, full: 1_000_000 });
    expect({ rung: g.rung, pixels: g.pixels }).toEqual({ rung: 0, pixels: 1_000_000 });
  });
});

describe("sans temps de carte", () => {
  const mute = (): null => null;
  it("jamais de mesure : la cadence décide, des crans connus, et une machine qui rame finit au plus léger", () => {
    const g = new Governor(HEIST, 0);
    play(g, (s) => portable(s, 0.16), { sec: 120, told: mute });
    expect(g.blind).toBe(true);
    expect({ rung: g.rung, pixels: g.pixels }).toEqual({ rung: LAST, pixels: 1_300_000 });
  });

  it("jamais de mesure, machine à l'aise : elle remonte sans hâte, jusqu'à la taille permise sans savoir", () => {
    const g = new Governor(HEIST, 2);
    const { moves } = play(g, (s) => portable(s, 3), { sec: 120, told: mute });
    expect(moves.every((m, i) => m.rung >= (i ? moves[i - 1]!.rung : 2) - 1)).toBe(true);
    expect({ rung: g.rung, pixels: g.pixels }).toEqual({ rung: 0, pixels: 2_600_000 });
  });

  it("une mesure qui ment (toujours presque rien, et le jeu rame) n'est plus crue", () => {
    const g = new Governor(HEIST, 0);
    const { moves } = play(g, (s) => portable(s, 0.12), { sec: 60, told: () => 0.2 });
    expect(g.blind).toBe(true);
    expect(g.rung).toBe(LAST);
    expect(moves.find((m) => m.rung > 0)!.t).toBeLessThan(15_000);
  });

  it("un navigateur bridé à trente images n'est pas une carte faible", () => {
    const g = new Governor(HEIST, 2);
    // L'économiseur du navigateur : une image sur deux, quoi qu'il arrive.
    for (let t = 0, k = 0; t < 60_000; t += 33.3, k++) {
      if (!k) g.moved(g.fit(HEIST.map(() => FULL), 1000 / 60));
      const next = g.frame({ dt: 33.3, paced: true, gpu: k % 3 === 0 ? portable(g) : null, cpu: 1.2 });
      if (next) g.moved(next);
    }
    expect(g.blind).toBe(false);
    expect(g.rung).toBe(0);
    expect(g.pixels).toBeGreaterThan(2_200_000);
  });
});

describe("d'une partie à l'autre", () => {
  const found = (): Memory => {
    const g = new Governor(HEIST, 2);
    expect(g.recall()).toBeNull();
    play(g, real, { sec: 12 });
    return readMemory(JSON.stringify(g.recall()), HEIST.length)!;
  };

  it("la fois suivante part de là où l'on était, et ne bouge pas", () => {
    const memory = found();
    const g = new Governor(HEIST, 2, memory);
    const { moves, loads } = play(g, real, { sec: 120 });
    expect(moves).toEqual([]);
    expect(late(loads.slice(0, 300))).toBeGreaterThan(6.3);
  });

  it("un souvenir pris à 60 images sert aussi à 120", () => {
    const g = new Governor(HEIST, 2, found());
    const { moves, loads } = play(g, real, { sec: 20, cap: 120 });
    expect(moves.length).toBeLessThanOrEqual(3);
    expect(Math.max(...loads)).toBeLessThan(1000 / 120);
  });

  it("un souvenir d'une machine bien plus rapide se corrige en une seconde ou deux", () => {
    const g = new Governor(HEIST, 2, { rung: 0, pixels: FULL, cost: 7.5, beat: 1000 / 60, weights: HEIST.map((r) => r.weight) });
    const { moves } = play(g, (s) => portable(s, 0.4), { sec: 20 });
    expect(moves[0]!.t).toBeLessThan(2000);
    expect(portable(g, 0.4)).toBeLessThan(11.1);
  });

  it("un souvenir illisible, trafiqué ou d'une autre échelle de crans ne compte pas", () => {
    for (const bad of [null, "", "{", "3", "null", '{"rung":0}', JSON.stringify({ ...found(), rung: 9 }), JSON.stringify({ ...found(), pixels: -1 }), JSON.stringify({ ...found(), weights: [1, 2] }), JSON.stringify({ ...found(), cost: "x" })]) expect(readMemory(bad, HEIST.length)).toBeNull();
    expect(found().rung).toBe(0);
  });
});

describe("le plan", () => {
  const room = HEIST.map(() => FULL);
  const weights = HEIST.map((r) => r.weight);
  it("plus de travail donne toujours un cran au moins aussi beau, et jamais plus de pixels que l'écran n'en a", () => {
    let was = LAST;
    for (let work = 100_000; work < 12_000_000; work *= 1.05) {
      const s = plan(work, HEIST, weights, room);
      expect(s.rung).toBeLessThanOrEqual(was);
      expect(s.pixels).toBeLessThanOrEqual(FULL);
      expect(s.pixels).toBeGreaterThanOrEqual(LEAST);
      was = s.rung;
    }
    expect(was).toBe(0);
  });
  it("à la frontière de deux crans, on garde celui qu'on a", () => {
    const work = HEIST[0]!.floor * HEIST[0]!.weight;
    for (const k of [0.95, 1, 1.05]) expect([plan(work * k, HEIST, weights, room, 0).rung, plan(work * k, HEIST, weights, room, 1).rung]).toEqual([0, 1]);
  });
});
