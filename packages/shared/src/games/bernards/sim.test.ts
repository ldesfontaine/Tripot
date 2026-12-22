import { describe, expect, it } from "vitest";
import { LIMITS, NEST, ZONES, findPath, lineOfSight, makeCity, spawnProps, walkable, straight } from "./city.js";
import { CrabSt, Key, PropSt, capacity, carrySpeed, toTurn, type Input } from "./crab.js";
import { Hk, Hs, newHuman, type Human } from "./humans.js";
import { mueIndex } from "./mues.js";
import { FAMILIES, GUEST_FAMILIES, PROPS, propIndex } from "./props.js";
import { Robot } from "./robot.js";
import { Rng } from "./rng.js";
import { HIST, MAX_HUMANS, Phase, createWorld, levelAt, playInput, startNight, stepWorld, titlesOf, type BernardsSettings, type World } from "./sim.js";

const SET: BernardsSettings = { maxPlayers: 6, nights: 3, nightSec: 300, crowd: "normaux" };
const still: Input = { b: 0, dir: 0, aim: 0, choice: 0 };
const go = (rad: number, extra = 0): Input => ({ b: Key.Move | extra, dir: toTurn(rad), aim: toTurn(rad), choice: 0 });
const press = (b: number, aim = 0): Input => ({ b, dir: 0, aim: toTurn(aim), choice: 0 });

/** Une rue vide : ni humains, ni objets, ni décor fragile, un ou plusieurs crabes au milieu. */
function empty(players = 1): World {
  const w = createWorld(Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: 0 })), SET, 11);
  w.humans.forEach((h) => (h.st = Hs.Gone));
  w.props.forEach((p) => (p.st = PropSt.Home));
  w.broken.fill(1);
  w.grid = walkable(w.city, w.broken);
  w.crabs.forEach((c, i) => Object.assign(c, { x: i * 2, y: 20 }));
  // En pleine lumière, sauf mention contraire.
  w.city.lamps = [{ x: 0, y: 20, r: 300, color: 0xffffff }];
  return w;
}
function put(w: World, id: string, x: number, y: number): number {
  const home = w.props.findIndex((p) => p.st === PropSt.Home);
  const n = home < 0 ? 0 : home;
  Object.assign(w.props[n]!, { k: propIndex(id), x, y, st: PropSt.Rest, on: 0, guest: -1, cool: 0 });
  w.homes[n] = { x, y };
  return n;
}
function someone(w: World, k: number, x: number, y: number, dir: number, st: number = Hs.Idle): Human {
  const i = w.humans.findIndex((h) => h.st === Hs.Gone);
  const h = newHuman(k as Human["k"], x, y, dir, w.crabs.length);
  h.st = st as Human["st"];
  h.until = 1e6;
  w.humans[i] = h;
  for (let t = 0; t < HIST; t++) w.hist.set([x, y, dir, st], (t * MAX_HUMANS + i) * 4);
  return h;
}
/** Avance de `n` ticks avec ces gestes (par crabe). */
function run(w: World, n: number, ...inputs: Input[]): void {
  for (let t = 0; t < n; t++) {
    w.crabs.forEach((_, i) => playInput(w, i, inputs[i] ?? still, w.tick));
    stepWorld(w);
  }
}
/** S'installe dans l'objet à portée. */
function settle(w: World, slot = 0): void {
  const inputs = w.crabs.map((_, i) => (i === slot ? press(Key.Use) : still));
  run(w, 1, ...inputs);
  run(w, 14);
}
const heard = (w: World, e: string) => w.events.some((x) => x.e === e);

describe("la ville", () => {
  it("est la même partout pour une graine, différente pour une autre", () => {
    expect(JSON.stringify(makeCity(5).obstacles)).toBe(JSON.stringify(makeCity(5).obstacles));
    expect(JSON.stringify(makeCity(5).obstacles)).not.toBe(JSON.stringify(makeCity(6).obstacles));
  });

  it("laisse un chemin de l'égout à chaque objet, et le retour d'une voiture, sur 24 villes", () => {
    for (let seed = 0; seed < 24; seed++) {
      const city = makeCity(seed * 991);
      const none = new Uint8Array(city.obstacles.length);
      const feet = walkable(city, none);
      const car = walkable(city, none, 1.2, true);
      for (let night = 0; night < 3; night++)
        for (const p of spawnProps(city, night, 1, false)) {
          expect(p.y).toBeLessThan(LIMITS[night]!);
          const big = PROPS[p.k]!.size >= 5;
          const path = findPath(big ? car : feet, NEST.x, 4, p.x, p.y, LIMITS[night]!);
          expect(path.length, `ville ${seed}, nuit ${night}, ${PROPS[p.k]!.id} en ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).toBeGreaterThan(0);
        }
    }
  }, 20_000);

  it("dit si l'on peut marcher tout droit : la flèche ne vise jamais à travers une boutique", () => {
    const city = makeCity(3);
    const grid = walkable(city, new Uint8Array(city.obstacles.length));
    const o = city.obstacles.find((x) => x.k === "boutique")!;
    expect(straight(grid, o.x, o.y - o.hd - 1.2, o.x, o.y + o.hd + 1.2)).toBe(false);
    expect(straight(grid, o.x, o.y - o.hd - 1.2, o.x + 1, o.y - o.hd - 1.2)).toBe(true);
  });

  it("offre chaque nuit de quoi grandir, et garde des objets pour la prochaine partie", () => {
    const seen = new Set<number>();
    for (let seed = 0; seed < 30; seed++) {
      const city = makeCity(seed);
      const kinds = new Set([0, 1, 2].flatMap((n) => spawnProps(city, n, 1, false).map((p) => p.k)));
      kinds.forEach((k) => seen.add(k));
      expect(kinds.size).toBeLessThan(PROPS.length);
      expect(spawnProps(city, 2, 1, false).filter((p) => PROPS[p.k]!.size === 6).length).toBeGreaterThan(0);
    }
    expect(seen.size).toBe(PROPS.length);
  });
});

describe("la coquille", () => {
  it("s'enfile, se porte et rapporte du butin à la planque", () => {
    const w = empty();
    const n = put(w, "casserole", 0.6, 20);
    settle(w);
    expect(w.crabs[0]!.shell).toBe(n);
    run(w, 60, go(-Math.PI / 2));
    expect(w.props[n]!.y).toBeLessThan(18);
    run(w, 400, go(-Math.PI / 2));
    expect(w.crabs[0]!.shell).toBe(-1);
    expect(w.total).toBeGreaterThanOrEqual(FAMILIES[1]);
    expect(w.loot).toHaveLength(1);
  });

  it("refuse ce qui dépasse de plus d'une taille", () => {
    const w = empty();
    put(w, "tele", 0.9, 20);
    settle(w);
    expect(w.crabs[0]!.shell).toBe(-1);
    expect(heard(w, "toobig")).toBe(true);
    w.level = 2;
    settle(w);
    expect(w.crabs[0]!.shell).toBeGreaterThanOrEqual(0);
  });

  it("s'attrape au passage en gardant la touche, sans se remettre dedans en sortant", () => {
    const w = empty();
    const n = put(w, "seau", 3, 20);
    run(w, 90, go(0, Key.Use));
    expect(w.crabs[0]!.shell).toBe(n);
    run(w, 1, go(0));
    run(w, 60, go(0, Key.Use));
    expect(w.crabs[0]!.shell).toBe(-1);
  });

  it("ralentit avec le poids, et moins sur roues", () => {
    expect(carrySpeed(1, 3, false)).toBeGreaterThan(carrySpeed(3, 3, false));
    expect(carrySpeed(3, 3, false)).toBeGreaterThan(carrySpeed(4, 3, false));
    expect(carrySpeed(6, 5, true)).toBeGreaterThan(carrySpeed(6, 5, false));
  });

  it("se porte à deux : une taille de plus, chacun tire de son côté", () => {
    const w = empty(2);
    w.level = 2;
    const n = put(w, "frigo", 1, 20);
    expect(capacity(w.crabs[0]!, 2, 0)).toBe(2);
    w.crabs[1]!.x = 9;
    settle(w, 0);
    expect(w.crabs[0]!.shell).toBe(-1); // taille 4 : trop pour un seul
    w.crabs[1]!.x = 2;
    settle(w, 0);
    expect(w.crabs[0]!.shell).toBe(n); // un équipier tout près : on commence à soulever
    run(w, 1, press(Key.Use));
    run(w, 20);
    Object.assign(w.crabs[0]!, { x: 0, y: 20 });
    const t = put(w, "tele", 1, 20.5);
    w.props[n]!.st = PropSt.Home;
    settle(w, 0);
    settle(w, 1);
    expect([w.crabs[0]!.shell, w.crabs[1]!.shell]).toEqual([t, t]);
    const from = w.props[t]!.y;
    run(w, 60, go(Math.PI / 2), go(Math.PI / 2));
    const both = w.props[t]!.y - from;
    expect(both).toBeGreaterThan(2);
    const x = w.props[t]!.x;
    run(w, 60, go(0), go(Math.PI));
    expect(Math.abs(w.props[t]!.x - x)).toBeLessThan(0.6);
    expect(w.crabs[0]!.x).toBeCloseTo(w.props[t]!.x, 5);
  });

  it("pousse ce qui traîne quand elle est assez grosse, au lieu de s'y accrocher", () => {
    const w = empty();
    w.level = 4;
    put(w, "frigo", 0.6, 20);
    settle(w);
    const t = put(w, "tele", 4, 20);
    run(w, 100, go(0));
    expect(w.crabs[0]!.x).toBeGreaterThan(4);
    expect(w.props[t]!.x).toBeGreaterThan(5);
  });

  it("ressort, les mains vides, par la bouche d'égout du dernier quartier ouvert", () => {
    const w = empty();
    w.crabs[0]!.y = 0.5;
    run(w, 1, press(Key.Use));
    expect(w.crabs[0]!.y).toBeLessThan(2); // première nuit : pas encore
    startNight(w, 2);
    w.props.forEach((p) => (p.st = PropSt.Home));
    run(w, 2);
    run(w, 1, press(Key.Use));
    expect(w.crabs[0]!.y).toBeGreaterThan(66);
    for (let seed = 0; seed < 40; seed++) {
      const city = makeCity(seed);
      for (const e of city.exits) expect(city.obstacles.every((o) => Math.hypot(Math.max(0, Math.abs(e.x - o.x) - o.hw), Math.max(0, Math.abs(e.y - o.y) - o.hd)) > 0.6), `ville ${seed}`).toBe(true);
    }
  });

  it("passe sous les tables tant qu'elle est petite", () => {
    const w = empty();
    const o = w.city.obstacles.find((x) => x.k === "table")!;
    const through = (id: string | null) => {
      w.broken[o.id] = 0;
      Object.assign(w.crabs[0]!, { x: o.x - 1.7, y: o.y, shell: -1, vx: 0, vy: 0, prev: 0 });
      if (id) put(w, id, o.x - 1.9, o.y), settle(w);
      run(w, 60, go(0));
      return Math.abs(w.crabs[0]!.x - o.x) < 0.7 || w.crabs[0]!.x > o.x + 0.7 ? Math.abs(w.crabs[0]!.y - o.y) < 0.05 : false;
    };
    expect(through(null)).toBe(true);
    expect(through("seau")).toBe(true);
    // Trop grosse pour passer dessous : la table n'y résiste pas.
    w.level = 3;
    through("tele");
    expect(w.broken[o.id]).toBe(1);
  });

  it("glisse vers le bord d'un étal au lieu de buter dessus", () => {
    const w = empty();
    w.level = 3;
    const o = w.city.obstacles.find((x) => x.k === "etal")!;
    w.broken[o.id] = 0;
    Object.assign(w.crabs[0]!, { x: o.x + 0.4, y: o.y + 2.6 });
    put(w, "tele", o.x + 0.4, o.y + 2.4);
    settle(w);
    run(w, 240, go(-Math.PI / 2));
    expect(w.crabs[0]!.y).toBeLessThan(o.y - 1.5);
  });

  it("de taille 5 écrase le décor fragile et le laisse écrasé", () => {
    const w = empty();
    w.level = 5;
    const o = w.city.obstacles.find((x) => x.k === "etal")!;
    w.broken[o.id] = 0;
    Object.assign(w.crabs[0]!, { x: o.x, y: o.y + 4 });
    put(w, "piano", o.x, o.y + 3.6);
    settle(w);
    run(w, 120, go(-Math.PI / 2));
    expect(w.broken[o.id]).toBe(1);
    expect(heard(w, "crush")).toBe(true);
  });

  it("compte double une fois pour la cible prioritaire, et cinq de plus avec un passager", () => {
    const w = empty();
    const a = put(w, "chaise", 0.8, 4.4);
    w.whim = propIndex("chaise");
    w.whimDone = false;
    const h = someone(w, Hk.Fetard, 0.8, 4.4, 0, Hs.Sit);
    h.prop = a;
    w.props[a]!.guest = w.humans.indexOf(h);
    w.crabs[0]!.y = 4.4;
    settle(w);
    run(w, 90, go(-Math.PI / 2));
    expect(w.total).toBe(FAMILIES[2] * 2 + GUEST_FAMILIES);
    expect(h.st).toBe(Hs.Guest);
    expect(w.whimDone).toBe(true);
  });

  it("compte les améliorations de tous les porteurs, quel que soit celui qui arrive le premier", () => {
    const w = empty(2);
    const a = put(w, "piano", 0.5, 4.4);
    w.level = 5;
    w.whimDone = true;
    w.crabs[1]!.mues = 1 << mueIndex("deco");
    for (const c of w.crabs) Object.assign(c, { x: 0.5, y: 4.4, shell: a });
    w.props[a]!.st = PropSt.Worn;
    run(w, 120, go(-Math.PI / 2));
    expect(w.total).toBe(Math.round(FAMILIES[5] * 1.34));
  });

  it("propose une cible que l'équipe peut porter, et allège vraiment l'objectif après un échec", () => {
    for (const [level, players] of [[1, 1], [2, 2], [5, 1]] as const)
      for (let seed = 1; seed < 12; seed++) {
        const w = createWorld(Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: "P", color: 0 })), SET, seed);
        w.level = level;
        w.results.push({ gained: 20, goal: 47 });
        startNight(w, 2);
        // Un niveau gagné dans la nuit, l'aide d'un équipier, et l'effort d'une taille de plus.
        expect(PROPS[w.whim]!.size).toBeLessThanOrEqual(level + 1 + (players > 1 ? 1 : 0) + 1);
        expect(w.goal).toBeLessThan(47);
      }
  });

  it("à la planque, la touche aide un équipier chargé au lieu d'emmener par l'égout", () => {
    const w = empty(2);
    startNight(w, 1);
    w.humans.forEach((h) => (h.st = Hs.Gone));
    w.props.forEach((p) => (p.st = PropSt.Home));
    const a = put(w, "chaise", 2.5, 3);
    w.props[a]!.st = PropSt.Worn;
    Object.assign(w.crabs[1]!, { x: 2.5, y: 3, shell: a });
    Object.assign(w.crabs[0]!, { x: 0, y: 0.5 });
    run(w, 1, press(Key.Use));
    expect(w.crabs[0]!.y).toBeLessThan(10);
    Object.assign(w.crabs[1]!, { shell: -1 });
    run(w, 1);
    run(w, 1, press(Key.Use));
    expect(w.crabs[0]!.y).toBeGreaterThan(20);
  });

  it("fait grandir toute l'équipe au seuil annoncé", () => {
    const w = empty();
    w.total = levelAt(2, 1) - 1;
    put(w, "casserole", 0.5, 4.2);
    w.crabs[0]!.y = 4.2;
    settle(w);
    run(w, 90, go(-Math.PI / 2));
    expect(w.level).toBe(2);
    expect(heard(w, "grow")).toBe(true);
    expect(levelAt(2, 4)).toBeGreaterThan(levelAt(2, 1));
  });
});

describe("le regard", () => {
  const watched = (inp: Input, id = "seau", ticks = 90): number => {
    const w = empty();
    w.night = 1; // la première nuit commence plus doucement
    put(w, id, 0.4, 20);
    settle(w);
    const h = someone(w, Hk.Passant, 0, 24, -Math.PI / 2);
    h.look = -Math.PI / 2;
    let top = 0;
    for (let t = 0; t < ticks; t++) {
      run(w, 1, inp);
      top = Math.max(top, h.gauge[0]!);
    }
    return top;
  };

  it("ne remarque pas un objet immobile, repère un objet qui court, hésite devant un objet qui rampe", () => {
    expect(watched(press(Key.Duck))).toBe(0);
    const running = watched(go(0), "seau", 40);
    const creeping = watched(go(0, Key.Soft), "seau", 40);
    expect(running).toBeGreaterThan(0.3);
    expect(creeping).toBeGreaterThan(0);
    expect(creeping).toBeLessThan(running * 0.6);
  });

  it("se méfie moins d'un buste, et ne voit pas à travers un mur", () => {
    expect(watched(go(0), "buste", 40)).toBeLessThan(watched(go(0), "poubelle", 40));
    const city = makeCity(3);
    const wall = city.obstacles.find((o) => o.k === "laverie")!;
    expect(lineOfSight(city, wall.x, wall.y - 6, wall.x, wall.y + 6, new Uint8Array(city.obstacles.length))).toBe(false);
  });

  it("juge un joueur lointain avec l'humain tel qu'il le voyait", () => {
    const w = empty();
    put(w, "seau", 0.4, 20);
    settle(w);
    const h = someone(w, Hk.Passant, 0, 24, Math.PI / 2);
    h.look = Math.PI / 2;
    const seenAt = w.tick;
    // L'humain se retourne d'un coup ; le joueur, 400 ms plus loin, le voit encore de dos.
    h.dir = h.look = -Math.PI / 2;
    for (let t = 0; t < 22; t++) {
      playInput(w, 0, go(0), seenAt);
      stepWorld(w);
    }
    expect(h.gauge[0]).toBe(0);
    for (let t = 0; t < 30; t++) {
      playInput(w, 0, go(0), w.tick);
      stepWorld(w);
    }
    expect(h.gauge[0]).toBeGreaterThan(0);
  });
});

describe("les gens", () => {
  it("attrapent qui fuit tout droit, tombent quand on fait un pas de côté", () => {
    const attempt = (inp: Input): World => {
      const w = empty();
      put(w, "seau", 0.4, 20);
      settle(w);
      const h = someone(w, Hk.Passant, 0.4, 21.4, -Math.PI / 2, Hs.Chase);
      Object.assign(h, { t: 60, until: 900, target: 0, last: { x: 0.4, y: 20 } });
      run(w, 70, inp);
      return w;
    };
    const straight = attempt(still);
    expect(heard(straight, "caught")).toBe(true);
    expect(straight.crabs[0]!.st).toBe(CrabSt.Flung);
    const aside = attempt(go(0));
    expect(heard(aside, "miss")).toBe(true);
    expect(aside.crabs[0]!.st).toBe(CrabSt.Free);
  });

  it("laissent filer une fois, et une seule, qui a pris Insaisissable entre deux nuits", () => {
    const w = empty();
    w.crabs[0]!.mues = 1 << mueIndex("savon");
    startNight(w, 1);
    w.humans.forEach((h) => (h.st = Hs.Gone));
    w.props.forEach((p) => (p.st = PropSt.Home));
    w.broken.fill(1);
    Object.assign(w.crabs[0]!, { x: 0, y: 20 });
    const grab = (): string[] => {
      w.humans.forEach((h) => (h.st = Hs.Gone));
      const { x, y } = w.crabs[0]!;
      const h = someone(w, Hk.Passant, x, y + 1.4, -Math.PI / 2, Hs.Chase);
      Object.assign(h, { t: 60, until: 900, target: 0, last: { x, y } });
      w.events.length = 0;
      run(w, 70);
      return ["slippery", "caught"].filter((e) => heard(w, e as "caught"));
    };
    expect(grab()).toEqual(["slippery"]);
    expect(w.crabs[0]!.st).toBe(CrabSt.Free);
    expect(grab()).toEqual(["caught"]);
  });

  it("vous lancent dans le canal, d'où l'on revient tout nu en trois secondes", () => {
    const w = empty();
    put(w, "seau", 0.4, 20);
    settle(w);
    const h = someone(w, Hk.Vigile, 0.4, 21.2, -Math.PI / 2, Hs.Chase);
    Object.assign(h, { t: 60, until: 900, target: 0, last: { x: 0.4, y: 20 } });
    run(w, 60);
    expect(w.crabs[0]!.st).toBe(CrabSt.Flung);
    run(w, 200);
    expect(w.crabs[0]!.st).toBe(CrabSt.Free);
    expect(w.crabs[0]!.shell).toBe(-1);
    expect(w.crabs[0]!.y).toBeLessThan(0);
  });

  it("trébuchent en courant sur ce qui traîne, et lâchent ce qu'ils portent", () => {
    const w = empty();
    put(w, "seau", 4, 20);
    const h = someone(w, Hk.Chic, 0, 20, 0, Hs.Flee);
    h.goal = { x: 9, y: 20 };
    h.until = 600;
    run(w, 90);
    expect(heard(w, "trip")).toBe(true);
    expect(h.st).toBe(Hs.Down);
  });

  it("glissent sur une flaque, dansent sur la musique, suivent une télé, contournent un cône", () => {
    const w = empty();
    w.level = 4;
    put(w, "enceinte", 0.7, 20);
    settle(w);
    const a = someone(w, Hk.Passant, 3, 22, 0);
    const b = someone(w, Hk.Vigile, -14, 28, 0);
    run(w, 1, press(Key.Power));
    expect([a.st, b.st]).toEqual([Hs.Dance, Hs.Idle]);
    run(w, 1, press(Key.Use));
    run(w, 40, go(Math.PI));
    const t = put(w, "tele", w.crabs[0]!.x - 1, w.crabs[0]!.y);
    settle(w);
    run(w, 1, press(Key.Power));
    expect(a.st).toBe(Hs.Charm);
    const d = Math.hypot(a.x - w.props[t]!.x, a.y - w.props[t]!.y);
    run(w, 180);
    expect(Math.hypot(a.x - w.props[t]!.x, a.y - w.props[t]!.y)).toBeLessThan(d);

    const c = empty();
    put(c, "cone", 4, 20);
    const h = someone(c, Hk.Passant, 0, 20, 0, Hs.Walk);
    h.goal = { x: 8, y: 20 };
    h.until = 900;
    let closest = 9;
    for (let k = 0; k < 400; k++) {
      run(c, 1);
      closest = Math.min(closest, Math.hypot(h.x - 4, h.y - 20));
    }
    expect(closest).toBeGreaterThan(1.6);
  });

  it("rangent ce qui n'est pas à sa place, avec le crabe dedans, qui peut sauter", () => {
    const w = empty();
    const n = put(w, "glaciere", 0.6, 20);
    w.homes[n] = { x: 12, y: 28 };
    settle(w);
    someone(w, Hk.Agent, 3, 20, Math.PI, Hs.Walk).goal = { x: -6, y: 20 };
    w.humans.find((h) => h.k === Hk.Agent && h.st === Hs.Walk)!.until = 900;
    run(w, 420, press(Key.Duck));
    expect(w.props[n]!.st).toBe(PropSt.Taken);
    expect(w.crabs[0]!.st).toBe(CrabSt.Carried);
    run(w, 1, press(Key.Use));
    expect(w.crabs[0]!.st).toBe(CrabSt.Free);
    expect(w.crabs[0]!.shell).toBe(-1);
    expect(w.props[n]!.st).toBe(PropSt.Rest);
  });

  it("s'assoient sur un crabe, se laissent emporter doucement, tombent au galop", () => {
    const ride = (inp: Input) => {
      const w = empty();
      w.level = 4;
      const n = put(w, "chaise", 0.6, 20);
      settle(w);
      const h = someone(w, Hk.Fetard, 0.6, 20, 0, Hs.Sit);
      h.prop = n;
      w.props[n]!.guest = w.humans.indexOf(h);
      run(w, 150, inp);
      return h.st;
    };
    expect(ride(go(0, Key.Soft))).toBe(Hs.Sit);
    expect(ride(go(0))).toBe(Hs.Down);
  });

  it("sautent sur un pied quand on les pince, même vus avec du retard", () => {
    const w = empty();
    const h = someone(w, Hk.Passant, 0.9, 20, 0);
    playInput(w, 0, press(Key.Power), w.tick - 18);
    expect(h.st).toBe(Hs.Hop);
  });
});

describe("un même vol, plusieurs façons", () => {
  /** Une télé sous un réverbère, un vigile planté devant. Réussi : la sortir de la rue sans être poursuivi. */
  const heist = (plan: (w: World, tv: number) => void): "réussi" | "repéré" | "raté" => {
    const w = empty();
    w.night = 1;
    w.level = 4;
    w.city.lamps = [{ x: 0, y: 24, r: 5, color: 0xffffff, post: 0 }];
    w.broken[0] = 0;
    const guard = someone(w, Hk.Vigile, 0, 29.5, -Math.PI / 2);
    guard.look = -Math.PI / 2;
    const tv = put(w, "tele", 0, 24);
    Object.assign(w.crabs[0]!, { x: 0.4, y: 22.6 });
    let spotted = false;
    const step = w.events.push.bind(w.events);
    w.events.push = (...e) => ((spotted ||= e.some((x) => x.e === "spotted")), step(...e));
    plan(w, tv);
    const c = w.crabs[0]!;
    return spotted ? "repéré" : c.shell === tv && c.y < 14 ? "réussi" : "raté";
  };
  const flee = (w: World, extra = 0, ticks = 900) => {
    for (let t = 0; t < ticks && w.crabs[0]!.y > 13.5; t++) run(w, 1, go(-Math.PI / 2, extra));
  };
  const from = (w: World, id: string, x: number, y: number) => {
    const n = put(w, id, x, y);
    Object.assign(w.crabs[0]!, { x: x + 0.2, y, shell: -1 });
    settle(w);
    return n;
  };
  const back = (w: World) => {
    run(w, 1, press(Key.Use));
    run(w, 3);
    Object.assign(w.crabs[0]!, { x: 0.4, y: 22.6, vx: 0, vy: 0 });
    settle(w);
  };

  it("en fonçant sous le nez du vigile, on se fait repérer", () => {
    expect(heist((w) => (settle(w), flee(w)))).toBe("repéré");
  });

  it.each<[string, (w: World, tv: number) => void]>([
    ["en avançant dès qu'il se détourne, immobile sinon", (w) => {
      settle(w);
      for (let t = 0; t < 4000 && w.crabs[0]!.y > 13.5; t++) run(w, 1, w.humans.some((h) => h.st !== Hs.Gone && h.gauge[0]! > 0.25) ? press(Key.Duck) : go(-Math.PI / 2, Key.Soft));
    }],
    ["en l'attirant ailleurs avec du bruit", (w) => {
      from(w, "casserole", 10, 25);
      run(w, 1, press(Key.Power));
      run(w, 150, press(Key.Duck));
      back(w);
      flee(w);
    }],
    ["en l'éblouissant", (w) => {
      from(w, "gyrophare", 0, 24.6);
      run(w, 1, press(Key.Power));
      back(w);
      flee(w);
    }],
    ["en le faisant danser", (w) => {
      from(w, "enceinte", 3.4, 25.5);
      run(w, 1, press(Key.Power));
      back(w);
      flee(w);
    }],
    ["avec la télé elle-même, qui l'hypnotise", (w) => {
      settle(w);
      run(w, 1, press(Key.Power));
      flee(w);
    }],
    ["derrière un écran de fumée", (w) => {
      from(w, "grille-pain", 0, 26);
      run(w, 1, press(Key.Power));
      back(w);
      flee(w);
    }],
    ["en le pinçant avant de filer", (w) => {
      Object.assign(w.crabs[0]!, { x: 0, y: 28.6 });
      run(w, 1, press(Key.Power, Math.PI / 2));
      Object.assign(w.crabs[0]!, { x: 0.4, y: 22.6, vx: 0, vy: 0 });
      settle(w);
      for (let t = 0; t < 130; t++) run(w, 1, go(-Math.PI / 2));
      flee(w, 0, 200);
    }],
  ])("%s", (_name, plan) => {
    expect(heist(plan)).toBe("réussi");
  });

  it("l'ombre aide : un passant doute moitié moins vite, et un réverbère écrasé en fait", () => {
    const doubt = (dark: boolean) => {
      const w = empty();
      w.night = 1;
      w.city.lamps = [{ x: 0, y: 20, r: 8, color: 0, post: 0 }];
      w.broken[0] = dark ? 1 : 0;
      put(w, "seau", 0.4, 20);
      settle(w);
      const h = someone(w, Hk.Passant, 0, 24, -Math.PI / 2);
      h.look = -Math.PI / 2;
      run(w, 24, go(0));
      return h.gauge[0]!;
    };
    expect(doubt(true)).toBeLessThan(doubt(false) * 0.6);
  });
});

describe("la partie", () => {
  it("enchaîne nuits et mues ; un absent ne retient personne", () => {
    const w = createWorld([{ id: "a", name: "A", color: 0 }, { id: "b", name: "B", color: 0 }], { ...SET, nightSec: 180 }, 3);
    // B ne donne plus signe de vie.
    const alone = (n: number, inp: Input = still) => {
      for (let t = 0; t < n; t++) {
        playInput(w, 0, inp, w.tick);
        stepWorld(w);
      }
    };
    alone(180 * 60 + 2);
    expect(w.phase).toBe(Phase.Moult);
    expect(w.crabs[1]!.away).toBe(true);
    expect(w.offers[0]).toHaveLength(3);
    // Entre deux nuits, on ne rapporte plus rien.
    const before = w.total;
    put(w, "casserole", w.crabs[0]!.x, w.crabs[0]!.y);
    alone(3, press(Key.Use));
    alone(3);
    expect([w.crabs[0]!.shell, w.total]).toEqual([-1, before]);
    alone(2, { ...still, choice: 2 });
    expect(w.crabs[0]!.mues).toBe(1 << w.offers[0]![1]!);
    alone(170);
    expect([w.phase, w.night]).toEqual([Phase.Night, 1]);
    // Absent, il a tout de même mué ; de retour, il rejoue aussitôt.
    expect(w.crabs[1]!.mues).not.toBe(0);
    playInput(w, 1, go(Math.PI / 2), w.tick);
    expect(w.crabs[1]!.away).toBe(false);
    expect(w.results).toHaveLength(1);
  });

  it("laisse finir une nuit réussie quand tout le monde dort à l'égout, jamais avant", () => {
    const w = empty(2);
    w.crabs.forEach((c, i) => Object.assign(c, { x: i, y: 0.5 }));
    run(w, 200, press(Key.Duck), press(Key.Duck));
    expect(w.phase).toBe(Phase.Night);
    w.gained = w.goal;
    run(w, 200, press(Key.Duck), still);
    expect(w.phase).toBe(Phase.Night);
    run(w, 200, press(Key.Duck), press(Key.Duck));
    expect(w.phase).toBe(Phase.Moult);
  });

  it("devient plus indulgente après une prise, et ne poursuit pas un crabe tout nu", () => {
    const gaugeAfter = (mercy: number) => {
      const w = empty();
      w.night = 1;
      w.crabs[0]!.mercy = mercy;
      put(w, "seau", 0.4, 20);
      settle(w);
      const h = someone(w, Hk.Passant, 0, 25, -Math.PI / 2);
      h.look = -Math.PI / 2;
      run(w, 24, go(0));
      return h.gauge[0]!;
    };
    expect(gaugeAfter(2000)).toBeLessThan(gaugeAfter(0) * 0.7);
    const w = empty();
    w.night = 1;
    const h = someone(w, Hk.Passant, 0, 23, -Math.PI / 2);
    h.look = -Math.PI / 2;
    let chased = false;
    for (let t = 0; t < 400; t++) {
      run(w, 1, go(t % 60 < 30 ? 0 : Math.PI));
      chased ||= h.st === Hs.Chase;
    }
    expect(heard(w, "startled")).toBe(true);
    expect(chased).toBe(false);
  });

  it("laisse la recharge à l'objet : en sortir et y rentrer ne la raccourcit pas", () => {
    const w = empty();
    put(w, "enceinte", 0.7, 20);
    settle(w);
    run(w, 1, press(Key.Power));
    const left = w.crabs[0]!.cd;
    run(w, 1, press(Key.Use));
    run(w, 2);
    settle(w);
    expect(w.crabs[0]!.shell).toBeGreaterThanOrEqual(0);
    expect(w.crabs[0]!.cd).toBeGreaterThan(left - 60);
  });

  it("regarnit la rue quand il n'y a plus rien à voler, jamais sous les yeux d'un crabe", () => {
    const w = empty();
    const before = w.props.filter((p) => p.st === PropSt.Rest).length;
    run(w, 1800);
    const fresh = w.props.filter((p) => p.st === PropSt.Rest);
    expect(fresh.length).toBeGreaterThan(before + 2);
    for (const p of fresh) {
      expect(PROPS[p.k]!.size).toBeLessThanOrEqual(w.level + 1);
      expect(Math.hypot(p.x - w.crabs[0]!.x, p.y - w.crabs[0]!.y)).toBeGreaterThan(8);
    }
  });

  it("applique les mues", () => {
    const w = empty();
    w.crabs[0]!.mues = 1 << mueIndex("haltere");
    put(w, "tele", 0.9, 20);
    settle(w);
    expect(w.crabs[0]!.shell).toBeGreaterThanOrEqual(0);
  });

  it("se termine toujours, sans objet perdu ni crabe fantôme, avec 1, 3 et 6 robots", () => {
    for (const players of [1, 3, 6]) {
      const w = createWorld(Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: 0 })), { ...SET, nightSec: 70 }, 900 + players);
      const bots = w.crabs.map((_, i) => new Robot(new Rng(i + 5), { lag: 12, bold: i % 2 ? 0.5 : 2 }));
      const rng = new Rng(77);
      while (w.phase !== Phase.Over) {
        w.crabs.forEach((c, i) => {
          const input = rng.chance(0.03)
            ? { b: rng.int(64), dir: rng.int(256), aim: rng.int(256), choice: rng.int(4) }
            : bots[i]!.think({ city: w.city, broken: w.broken, limit: w.limit, level: w.level, me: c, props: w.props, humans: w.humans.map((h) => ({ x: h.x, y: h.y, dir: h.dir, st: h.st, gauge: Math.max(...h.gauge), who: h.target })), left: w.phaseEnd - w.tick, whim: w.whim, mates: w.crabs, offers: w.offers[i]!.length });
          playInput(w, i, input, w.tick - rng.int(20));
        });
        stepWorld(w);
        w.events.length = 0;
        if (w.tick % 30) continue;
        w.props.forEach((p, n) => {
          const riders = w.crabs.filter((c) => c.shell === n);
          if (p.st === PropSt.Worn) expect(riders.length, `objet ${n} porté par personne au tick ${w.tick}`).toBeGreaterThan(0);
          if (p.st === PropSt.Rest || p.st === PropSt.Home) expect(riders, `objet ${n} au repos mais habité`).toHaveLength(0);
          if (p.st === PropSt.Taken) expect(w.humans.some((h) => h.st === Hs.Carry && h.prop === n)).toBe(true);
          if (p.guest >= 0) expect(w.humans[p.guest]!.prop).toBe(n);
          expect(Number.isFinite(p.x + p.y)).toBe(true);
        });
        for (const c of w.crabs) {
          expect(Number.isFinite(c.x + c.y)).toBe(true);
          expect(Math.abs(c.x)).toBeLessThanOrEqual(23);
          if (c.shell >= 0 && riderless(w, c.shell)) throw new Error("objet partagé trop petit");
        }
      }
      expect(w.results).toHaveLength(3);
      expect(w.total).toBe(w.results.reduce((n, r) => n + r.gained, 0));
      expect(titlesOf(w.crabs).every(Boolean)).toBe(true);
    }
  }, 60_000);

  it("rejoue la même nuit pour la même graine et les mêmes gestes", () => {
    const play = () => {
      const w = createWorld([{ id: "a", name: "A", color: 0 }], SET, 21);
      startNight(w, 1);
      const rng = new Rng(4);
      for (let t = 0; t < 1500; t++) {
        playInput(w, 0, { b: rng.int(64), dir: rng.int(256), aim: rng.int(256), choice: 0 }, w.tick);
        stepWorld(w);
      }
      return JSON.stringify([w.crabs, w.props, w.humans]);
    };
    expect(play()).toBe(play());
  });

  it("garde tous les quartiers dans la limite de la nuit", () => {
    for (const [i, z] of ZONES.entries()) expect(z[1]).toBeLessThanOrEqual(LIMITS[i]!);
  });
});

const riderless = (w: World, n: number): boolean => w.crabs.filter((c) => c.shell === n).length > 1 && PROPS[w.props[n]!.k]!.size < 3;
