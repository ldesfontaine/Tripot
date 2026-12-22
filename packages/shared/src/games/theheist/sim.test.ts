import { describe, expect, it } from "vitest";
import { Key, SHOTS, SHOT_TICKS, St, Team, aimedThing, newBody, stepBody, toTurn, type Env, type Input } from "./body.js";
import { DECOR, MAP_IDS, before, dress, loadMap } from "./maps.js";
import { PROPS, propIndex } from "./props.js";
import { Rng } from "./rng.js";
import { Phase, SQUAD, Train, createWorld, guardsOf, playInput, startRound, stepWorld, titlesOf, type HeistSettings, type World } from "./sim.js";
import { Space, thingGap, type Thing } from "./space.js";

const SET: HeistSettings = { maxPlayers: 6, mode: "chasse", map: "rue", rounds: 4, roundSec: 150, guards: "normale" };
const none: Input = { b: 0, dir: 0, yaw: 0, pitch: 0 };
const go = (a: number, b = 0): Input => ({ b: Key.Move | b, dir: Math.round((a / (2 * Math.PI)) * 256) & 255, yaw: toTurn(a), pitch: 0 });

/** Une partie où seuls les joueurs du test agissent. */
function world(humans = 2, o: Partial<HeistSettings> = {}, round = 0): World {
  const w = createWorld(Array.from({ length: humans }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: 0 })), { ...SET, ...o }, 5);
  if (round) startRound(w, round);
  hush(w);
  w.phase = Phase.Play;
  w.phaseEnd = w.tick + 9000;
  return w;
}
const hush = (w: World): void => w.actors.forEach((a) => a.bot && ((a.bot as unknown as { think: () => Input }).think = () => none));
/** Vide l'espace autour d'un point, pour que rien d'autre ne compte. */
function clear(w: World, x: number, y: number, r = 8): void {
  for (const t of w.things) if (Math.hypot(t.x - x, t.y - y) < r) t.k = -1;
}
function run(w: World, n: number, inputs: Record<number, Input>): void {
  for (let i = 0; i < n; i++) {
    for (const a of w.actors) if (!a.bot) playInput(w, a.slot, inputs[a.slot] ?? none, w.tick);
    stepWorld(w);
  }
}
const heard = (w: World, e: string): boolean => w.events.some((x) => x.e === e);
const put = (w: World, slot: number, x: number, y: number, o: object = {}): void => void Object.assign(w.actors[slot]!.body, { x, y, z: 0, vx: 0, vy: 0, vz: 0, k: -1, st: St.Free, t: 0, ...o });

describe("le corps", () => {
  const env = (space: Space, o: Partial<Env> = {}): Env => ({ space, things: [], team: Team.Thief, carry: false, bag: false, loots: [], frozen: false, emit: () => {}, ...o });
  const flat = new Space(40, 40, [
    { x: 20, y: 20, hw: 1, hd: 1, z0: 0, z1: 0.9, look: "" },
    { x: 30, y: 20, hw: 0.1, hd: 4, z0: 1.02, z1: 3, look: "" },
    { x: 10, y: 20, hw: 3, hd: 1, z0: 0, z1: 3, ramp: 1, look: "" },
  ]);

  it("court, et saute sur une caisse qui l'arrêtait", () => {
    const b = Object.assign(newBody(), { x: 16, y: 20 });
    for (let i = 0; i < 90; i++) stepBody(b, go(0), env(flat));
    expect(b.x).toBeLessThan(18.8);
    // Il revient, prend son élan, saute.
    b.x = 16.5;
    for (let i = 0; i < 40; i++) stepBody(b, go(0, i > 14 && i < 18 ? Key.Jump : 0), env(flat));
    expect(b.z).toBeCloseTo(0.9, 1);
  });

  it("glisse sous un rideau à demi baissé, où l'on ne passe pas debout", () => {
    const stand = Object.assign(newBody(), { x: 27, y: 20 });
    for (let i = 0; i < 90; i++) stepBody(stand, go(0), env(flat));
    expect(stand.x).toBeLessThan(29.8);
    const slide = Object.assign(newBody(), { x: 26, y: 20 });
    for (let i = 0; i < 70; i++) stepBody(slide, go(0, i > 25 ? Key.Duck : 0), env(flat));
    expect(slide.x).toBeGreaterThan(30.6);
  });

  it("monte une rampe sans sauter, et la redescend en gardant pied", () => {
    const b = Object.assign(newBody(), { x: 6, y: 20 });
    for (let i = 0; i < 80; i++) stepBody(b, go(0), env(flat));
    expect(b.z).toBeGreaterThan(2.5);
    for (let i = 0; i < 95; i++) {
      stepBody(b, go(Math.PI), env(flat));
      expect(b.ground).toBe(1);
    }
    expect(b.z).toBeLessThan(0.3);
  });

  it("n'est jamais projeté par ce qui le repousse", () => {
    const b = Object.assign(newBody(), { x: 20.4, y: 20.2, z: 0 });
    for (let i = 0; i < 60; i++) {
      stepBody(b, none, env(flat));
      expect(Math.hypot(b.vx, b.vy)).toBeLessThan(0.01);
    }
  });

  it("va d'autant moins vite que l'objet est gros", () => {
    const speed = (id: string): number => {
      const b = Object.assign(newBody(), { x: 5, y: 30, k: propIndex(id) });
      for (let i = 0; i < 60; i++) stepBody(b, go(0), env(flat));
      return b.x - 5;
    };
    expect(speed("cone")).toBeGreaterThan(speed("poubelle"));
    expect(speed("poubelle")).toBeGreaterThan(speed("frigo"));
  });
});

describe("les maps", () => {
  it.each(MAP_IDS)("%s : tout ce qui compte s'atteint à pied, dans les deux sens", (id) => {
    const { def, nav } = loadMap(id);
    const from = nav.at(def.guards[0]!.x, def.guards[0]!.y, def.guards[0]!.z);
    for (const s of [...def.thieves, ...def.guards, ...def.loots.map(before), ...def.exits]) {
      const n = nav.at(s.x, s.y, s.z);
      expect(n, JSON.stringify(s)).toBeGreaterThanOrEqual(0);
      expect(nav.path(from, n), `aller ${JSON.stringify(s)}`).not.toBeNull();
      expect(nav.path(n, from), `retour ${JSON.stringify(s)}`).not.toBeNull();
    }
  });

  it.each(MAP_IDS)("%s : meublé sans objet dans un mur, dans un autre, ni sur une issue, sur dix tirages", (id) => {
    const { def } = loadMap(id);
    for (let seed = 1; seed <= 10; seed++) {
      const list = dress(id, new Rng(seed));
      expect(list.length).toBeGreaterThan(DECOR * 0.8);
      const wrong: string[] = [];
      const name = (o: Thing): string => PROPS[o.k]!.id;
      list.forEach((t, i) => {
        const inside = def.solids.find((s) => t.z + 0.2 > s.z0 && t.z + 0.2 < s.z1 && !s.ramp && Math.abs(t.x - s.x) < s.hw && Math.abs(t.y - s.y) < s.hd);
        if (inside) wrong.push(`${name(t)} dans ${inside.look}`);
        for (const o of list.slice(i + 1)) if (Math.abs(o.z - t.z) < 1 && thingGap(o, t.x, t.y) <= 0) wrong.push(`${name(t)} dans ${name(o)}`);
        for (const e of def.exits) if (Math.abs(e.z - t.z) < 1 && Math.hypot(e.x - t.x, e.y - t.y) <= e.r) wrong.push(`${name(t)} sur une issue`);
      });
      expect(wrong).toEqual([]);
    }
  });
});

/** Ce qu'une main très rapide ne doit pas obtenir, et ce qui ne doit jamais la freiner. */
describe("les gestes en rafale", () => {
  const lane = new Space(400, 12, []);
  const env = (o: Partial<Env> = {}): Env => ({ space: lane, things: [], team: Team.Thief, carry: false, bag: false, loots: [], frozen: false, emit: () => {}, ...o });
  /** Vitesse moyenne sur vingt secondes, en martelant ces touches à cette période. */
  const pace = (team: number, keys: number[], every: number, o: Partial<Env> = {}): number => {
    const b = Object.assign(newBody(), { x: 2, y: 6 });
    for (let i = 0; i < 1200; i++) stepBody(b, go(0, keys.reduce((n, k, j) => n | ((i + j * 3) % every < every / 2 ? k : 0), 0)), env({ team, ...o }));
    return (b.x - 2) / 20;
  };
  const periods = [2, 3, 5, 8, 14, 22, 43, 70, 90, 133, 140];

  it("glisser et sauter sans arrêt ne bat jamais un vigile à la course", () => {
    const guard = pace(Team.Guard, [], 2);
    for (const keys of [[Key.Duck], [Key.Jump], [Key.Duck, Key.Jump], [Key.Jump, Key.Duck]]) for (const every of periods) expect(pace(Team.Thief, keys, every), `${keys} toutes les ${every}`).toBeLessThan(guard);
  });

  it("enchaîner les prises ne fait pas courir un vigile plus vite", () => {
    const run = pace(Team.Guard, [], 2);
    for (const keys of [[Key.Use], [Key.Main], [Key.Use, Key.Jump], [Key.Use, Key.Main]]) for (const every of periods) expect(pace(Team.Guard, keys, every, { prey: () => true }), `${keys} toutes les ${every}`).toBeLessThan(run + 0.03);
  });

  it("changer d'objet : le premier est immédiat, la rafale se paie", () => {
    const seen: number[] = [];
    let tick = 0;
    const b = Object.assign(newBody(), { x: 20, y: 6 });
    const things: Thing[] = [{ k: propIndex("cone"), x: 22, y: 6, z: 0, dir: 0 }];
    const e = env({ things, emit: (k) => void (k === "swap" && seen.push(tick)) });
    for (; tick < 1200; tick++) stepBody(b, { b: tick % 2 ? Key.Use : 0, dir: 0, yaw: 0, pitch: toTurn(-0.35) }, e);
    expect(seen[0]).toBeLessThan(3);
    expect(seen[1]! - seen[0]!).toBeLessThan(45);
    // Vingt secondes de martèlement : pas plus d'un changement toutes les deux secondes environ.
    expect(seen.length).toBeLessThan(11);
  });

  it("tirer et scanner en rafale : trois charges, puis une toutes les sept secondes", () => {
    let shots = 0;
    let scans = 0;
    const b = Object.assign(newBody(), { x: 20, y: 6 });
    // Dans le jeu, un tir manqué coûte sa charge : on la retire comme le serveur.
    const e = env({ team: Team.Guard, emit: (k) => (k === "shot" ? (shots++, (b.charge -= SHOT_TICKS)) : k === "scan" ? scans++ : 0) });
    for (let i = 0; i < 1800; i++) stepBody(b, { ...none, b: i % 2 ? Key.Main | Key.Alt : 0 }, e);
    expect(shots).toBeLessThanOrEqual(7);
    expect(scans).toBeLessThanOrEqual(3);
  });

  it("une touche pressée un peu trop tôt n'est pas perdue", () => {
    let shots = 0;
    const g = Object.assign(newBody(), { x: 20, y: 6 });
    const e = env({ team: Team.Guard, emit: (k) => void (k === "shot" && shots++) });
    for (let i = 0; i < 40; i++) stepBody(g, { ...none, b: i === 1 || i === 21 ? Key.Main : 0 }, e);
    expect(shots).toBe(2);
  });

  it("on devient un objet en pleine glissade", () => {
    const b = Object.assign(newBody(), { x: 14, y: 6 });
    const e = env({ things: [{ k: propIndex("cone"), x: 22, y: 6, z: 0, dir: 0 }] });
    for (let i = 0; i < 60; i++) stepBody(b, go(0, i > 40 ? Key.Duck : 0), e);
    expect(b.st).toBe(St.Slide);
    for (let i = 0; i < 40 && b.k < 0; i++) stepBody(b, { ...go(0, Key.Duck | (i % 2 ? Key.Use : 0)), pitch: toTurn(-0.3) }, e);
    expect(b.k).toBe(propIndex("cone"));
    expect(b.st).toBe(St.Free);
  });

  it("cribler un voleur ne le cloue pas sur place, et se redéguiser sous ses yeux ne redonne pas un sprint", () => {
    const w = world();
    const v = w.actors[1]!;
    clear(w, 24, 6.4, 14);
    put(w, 0, 20, 6.4);
    put(w, 1, 25, 6.4);
    let slowed = 0;
    for (let i = 0; i < 600; i++) {
      Object.assign(v.body, { x: 25, y: 6.4 });
      run(w, 1, { 0: { b: i % 2 ? Key.Main : 0, dir: 0, yaw: 0, pitch: toTurn(-0.08) } });
      if (v.body.slow > 0) slowed++;
    }
    expect(slowed).toBeGreaterThan(50);
    expect(slowed / 600).toBeLessThan(0.36);
    const boosts: boolean[] = [];
    for (let n = 0; n < 2; n++) {
      Object.assign(v.body, { k: propIndex("frigo"), boost: 0, x: 25, y: 6.4 });
      run(w, 40, {});
      run(w, 3, { 0: { b: Key.Main, dir: 0, yaw: 0, pitch: toTurn(-0.1) } });
      expect(v.body.k).toBe(-1);
      boosts.push(v.body.boost > 0);
    }
    expect(boosts).toEqual([true, false]);
  });
});

describe("la Chasse", () => {
  it("compose toujours quatre voleurs et deux vigiles, et fait tourner les rôles", () => {
    for (let n = 1; n <= 6; n++) {
      const times = new Array<number>(n).fill(0);
      const w = world(n, { rounds: 6 });
      for (let r = 0; r < 6; r++) {
        if (r) startRound(w, r);
        expect(w.actors.filter((a) => a.team === Team.Thief)).toHaveLength(SQUAD.thieves);
        expect(w.actors.filter((a) => a.team === Team.Guard)).toHaveLength(SQUAD.guards);
        for (const g of guardsOf(n, r)) times[g]!++;
      }
      expect(Math.max(...times) - Math.min(...times), `${n} joueurs`).toBeLessThanOrEqual(1);
    }
  });

  it("un voleur prend l'apparence de l'objet visé, puis en change aussitôt", () => {
    const w = world();
    const t = w.actors[1]!;
    clear(w, 24, 6.4);
    put(w, 1, 24, 6.4);
    w.things[0] = { k: propIndex("frigo"), x: 26, y: 6.4, z: 0, dir: 2, fake: 0 };
    w.things[1] = { k: propIndex("cone"), x: 24, y: 5, z: 0, dir: 1, fake: 0 };
    const at = (yaw: number, pitch: number, b = 0): Input => ({ b, dir: 0, yaw: toTurn(yaw), pitch: toTurn(pitch) });
    expect(aimedThing(t.body, at(0, -0.3), { space: w.space, things: w.things })).toBe(0);
    run(w, 2, { 1: at(0, -0.3, Key.Use) });
    expect(t.body.k).toBe(propIndex("frigo"));
    expect(w.things[0]!.k).toBe(propIndex("frigo"));
    run(w, 45, {});
    run(w, 2, { 1: at(-Math.PI / 2, -0.8, Key.Use) });
    expect(t.body.k).toBe(propIndex("cone"));
  });

  it("vide une vitrine à visage découvert, sort le sac, et marque", () => {
    const w = world();
    const l = w.loots[0]!;
    clear(w, l.x, l.y);
    put(w, 1, l.x, l.y - 1.2);
    run(w, 100, { 1: { ...none, b: Key.Use } });
    expect(l.full).toBe(true);
    run(w, 130, { 1: { ...none, b: Key.Use } });
    expect(l.full).toBe(false);
    expect(w.actors[1]!.bag).toBe(0);
    expect(w.taken).toBe(0);
    const e = w.def.exits[0]!;
    put(w, 1, e.x, e.y);
    run(w, 2, {});
    expect(w.taken).toBe(1);
    expect(w.actors[1]!.bag).toBe(-1);
  });

  it("ne se vide pas de dos, à travers le mur où elle s'adosse", () => {
    const w = world();
    const l = w.loots[0]!;
    put(w, 1, l.x - Math.cos(l.dir) * 1.1, l.y - Math.sin(l.dir) * 1.1);
    run(w, 60, { 1: { ...none, b: Key.Use } });
    expect(l.work).toBe(0);
  });

  it("le tir démasque un voleur, qui peut fuir ; la prise le renvoie jouer ailleurs et rend le butin", () => {
    const w = world();
    const [g, v] = [w.actors[0]!, w.actors[1]!];
    clear(w, 24, 6.4, 12);
    put(w, 0, 20, 6.4);
    put(w, 1, 25, 6.4, { k: propIndex("poubelle") });
    v.bag = 3;
    w.loots[3]!.full = false;
    run(w, 3, {});
    run(w, 1, { 0: { b: Key.Main, dir: 0, yaw: 0, pitch: toTurn(-0.2) } });
    expect(v.body.k).toBe(-1);
    expect(v.body.boost).toBeGreaterThan(100);
    expect(g.body.charge).toBe(SHOTS * SHOT_TICKS);
    // Immobile à portée : pris.
    put(w, 0, 23.4, 6.4);
    run(w, 30, {});
    const left = w.phaseEnd;
    run(w, 9, { 0: { ...none, b: Key.Use } });
    expect(v.body.st).toBe(St.Caught);
    expect(w.phaseEnd).toBeLessThan(left - 500);
    expect(w.loots[3]!.full).toBe(true);
    run(w, 200, {});
    expect(v.body.st).toBe(St.Free);
    expect(v.safe).toBeGreaterThan(0);
  });

  it("accuser un vrai objet coûte une charge, sonne le vigile et offre du temps ; un leurre aussi", () => {
    for (const fake of [0, 9e9]) {
      const w = world();
      const g = w.actors[0]!;
      clear(w, 24, 6.4, 12);
      put(w, 0, 20, 6.4);
      w.things[0] = { k: propIndex("poubelle"), x: 25, y: 6.4, z: 0, dir: 0, fake };
      w.phaseEnd = w.tick + 3000;
      // Un point perdu, jamais sous zéro.
      g.points = fake ? 0 : 2;
      const left = w.phaseEnd - w.tick;
      run(w, 1, { 0: { b: Key.Main, dir: 0, yaw: 0, pitch: toTurn(-0.2) } });
      expect(heard(w, "wrong")).toBe(true);
      expect(g.body.st).toBe(St.Stun);
      expect(g.body.charge).toBeLessThan((SHOTS - 1) * SHOT_TICKS + 5);
      expect(w.phaseEnd - w.tick).toBeGreaterThan(left + 250);
      expect(g.points).toBe(fake ? 0 : 1);
    }
  });

  it("le scanner donne un nombre et un huitième de tour, prévient les voleurs, et ne désigne personne", () => {
    const w = world();
    put(w, 0, 20, 8);
    put(w, 1, 25, 8, { k: propIndex("cone") });
    w.actors.slice(2).forEach((a) => a.team === Team.Thief && put(w, a.slot, 4, 31));
    run(w, 1, { 0: { ...none, b: Key.Alt } });
    const ping = w.events.find((e) => e.e === "ping")!;
    // Un voleur, plein est : le premier des huit secteurs. Ni place, ni distance.
    expect(ping).toMatchObject({ h: 0, n: 1 + 1 * 16, to: 2 });
    expect(Math.hypot(ping.x - 20, ping.y - 8)).toBeLessThan(0.1);
    expect(w.events.find((e) => e.e === "scanned")!.to).toBe(11);
  });

  it("personne n'attrape au travers d'un mur", () => {
    const w = world();
    // De part et d'autre du mur d'une boutique.
    put(w, 0, 13.2, 20);
    put(w, 1, 14.95 + 0.5, 20);
    run(w, 3, {});
    run(w, 12, { 0: { ...none, b: Key.Use } });
    expect(w.actors[1]!.body.st).toBe(St.Free);
    expect(heard(w, "missed")).toBe(true);
  });
});

describe("le Casse", () => {
  it("l'objet pris part vraiment avec le voleur, et vaut son prix au fourgon", () => {
    const w = world(2, { mode: "casse" });
    expect(w.actors.filter((a) => a.team === Team.Thief)).toHaveLength(2);
    expect(w.actors.filter((a) => a.team === Team.Guard && a.bot).length).toBeGreaterThanOrEqual(2);
    clear(w, 24, 6.4);
    put(w, 0, 24, 6.4);
    w.things[0] = { k: propIndex("frigo"), x: 26, y: 6.4, z: 0, dir: 2, fake: 0 };
    run(w, 2, { 0: { b: Key.Use, dir: 0, yaw: 0, pitch: toTurn(-0.3) } });
    expect(w.things[0]!.k).toBe(-1);
    const e = w.def.exits[0]!;
    put(w, 0, e.x, e.y, { k: propIndex("frigo") });
    run(w, 2, {});
    expect(w.taken).toBe(8);
    expect(w.actors[0]!.body.k).toBe(-1);
  });
});

describe("les événements", () => {
  it("la rame balaie la voie, s'arrête, se traverse, et personne n'y reste enfermé", () => {
    const w = world(2, { map: "metro" });
    put(w, 1, 20, 15.5);
    w.eventAt = w.tick + 1;
    while (w.eventOn !== Train.In) run(w, 1, {});
    run(w, 2, {});
    expect(w.actors[1]!.body.st).toBe(St.Stun);
    expect(w.actors[1]!.body.y < 14 || w.actors[1]!.body.y > 17).toBe(true);
    while ((w.eventOn as number) !== Train.Docked) run(w, 1, {});
    expect(w.space.extra.length).toBeGreaterThan(20);
    // Face à une porte : on traverse de quai à quai.
    put(w, 1, 4 + 2.6 + 0.85, 13, { z: 1.1 });
    run(w, 70, { 1: go(Math.PI / 2) });
    expect(w.actors[1]!.body.y).toBeGreaterThan(17);
    put(w, 1, 10, 15.5, { z: 1.1 });
    while ((w.eventOn as number) !== Train.Out) run(w, 1, {});
    run(w, 1, {});
    expect(w.actors[1]!.body.y < 14 || w.actors[1]!.body.y > 17).toBe(true);
  });
});

describe("une partie entière de robots", () => {
  it.each(["chasse", "casse"] as const)("%s : se termine toujours, sur les trois maps", (mode) => {
    const w = createWorld([{ id: "a", name: "A", color: 0 }], { ...SET, mode, map: "hasard", rounds: 3, roundSec: 60 }, 11);
    let n = 0;
    for (; w.phase !== Phase.Over && n < 60 * 60 * 6; n++) {
      if (n % 3 === 0) playInput(w, 0, go(n * 0.01), w.tick);
      stepWorld(w);
      w.events.length = 0;
      for (const a of w.actors) expect(Number.isFinite(a.body.x + a.body.y + a.body.z)).toBe(true);
    }
    expect(w.phase).toBe(Phase.Over);
    expect(new Set(w.results.map((r) => r.map)).size).toBe(3);
    expect(titlesOf(w.actors).every(Boolean)).toBe(true);
  }, 40_000);
});
