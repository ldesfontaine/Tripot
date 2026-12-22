import { describe, expect, it } from "vitest";
import { bareStreet, behind } from "./bench.js";
import { Key, St, Team, newBody, stepBody, toTurn, type Env, type Input } from "./body.js";
import { CLASSES, Cls, DISGUISE_TICKS } from "./classes.js";
import { Gate } from "./gates.js";
import { LIT } from "./light.js";
import { DECOR, MAP_IDS, ROOMS, before, dress, loadMap, roomKinds } from "./maps.js";
import { PROPS, propIndex } from "./props.js";
import { Rng } from "./rng.js";
import { FADE, SPARED, How, Phase, Prize, Train, late, canSee, createWorld, guardsOf, hurt, leave, playInput, record, startRound, stepWorld, titlesOf, type HeistSettings, type World } from "./sim.js";
import { Space, thingGap, type Thing } from "./space.js";

const SET: HeistSettings = { maxPlayers: 6, map: "casino", rounds: 4, roundSec: 180, robots: "aucun" };
const none: Input = { b: 0, dir: 0, yaw: 0, pitch: 0 };
const go = (a: number, b = 0): Input => ({ b: Key.Move | b, dir: Math.round((a / (2 * Math.PI)) * 256) & 255, yaw: toTurn(a), pitch: 0 });
/** Regarde, et appuie. */
const aim = (yaw: number, b = 0, pitch = 0): Input => ({ b, dir: 0, yaw: toTurn(yaw), pitch: toTurn(pitch) });

/** Une partie où seuls les joueurs du test agissent : 0 vigile, 1 voleur au premier tour. */
function world(humans = 2, o: Partial<HeistSettings> = {}, classes: [guard: number, thief: number] = [Cls.Tireur, Cls.Ombre]): World {
  const w = createWorld(Array.from({ length: humans }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: 0 })), { ...SET, ...o }, 5);
  for (const a of w.actors) a.body = Object.assign(newBody(a.team === Team.Guard ? classes[0] : classes[1]), { x: a.body.x, y: a.body.y, z: a.body.z });
  for (const a of w.actors) a.hp = CLASSES[a.body.cls]!.hp;
  w.phase = Phase.Play;
  w.phaseEnd = w.tick + 9000;
  w.eventAt = 1e9;
  return w;
}
/** Vide l'espace autour d'un point, pour que rien d'autre ne compte. */
function clear(w: World, x: number, y: number, r = 8): void {
  for (const t of w.things) if (Math.hypot(t.x - x, t.y - y) < r) t.k = -1;
}
function run(w: World, n: number, inputs: Record<number, Input>): void {
  for (let i = 0; i < n; i++) {
    for (const a of w.actors) if (!a.bot) playInput(w, a.slot, inputs[a.slot] ?? { ...none, yaw: a.aim.yaw }, w.tick);
    stepWorld(w);
  }
}
const heard = (w: World, e: string): boolean => w.events.some((x) => x.e === e);
const put = (w: World, slot: number, x: number, y: number, face = 0, o: object = {}): void => {
  Object.assign(w.actors[slot]!.body, { x, y, z: 0, vx: 0, vy: 0, vz: 0, k: -1, st: St.Free, t: 0, face, ...o });
  w.actors[slot]!.aim = aim(face);
  w.actors[slot]!.safe = 0;
  // Les armes jugent dans le passé : sa place vaut dès maintenant.
  record(w);
};
/** Toutes les lampes, allumées ou non. */
function lamps(w: World, on: boolean): void {
  w.zoneOn.fill(on ? 1 : 0);
  w.cut = !on;
  w.broken.fill(on ? 0 : 1);
  w.light.lamps.fill(on ? 1 : 0);
}

describe("le corps", () => {
  const env = (space: Space, o: Partial<Env> = {}): Env => ({ space, things: [], team: Team.Thief, bag: false, jobs: [], gates: [], gateSt: [], frozen: false, peace: false, emit: () => {}, ...o });
  const flat = new Space(40, 40, [
    { x: 20, y: 20, hw: 1, hd: 1, z0: 0, z1: 0.9, look: "" },
    { x: 30, y: 20, hw: 0.1, hd: 4, z0: 1.02, z1: 3, look: "" },
    { x: 10, y: 20, hw: 3, hd: 1, z0: 0, z1: 3, ramp: 1, look: "" },
  ]);
  const body = (o: object, cls: number = Cls.Ombre) => Object.assign(newBody(cls), o);

  it("en marchant, une caisse l'arrête ; en courant, il l'enjambe sans ralentir", () => {
    const slow = body({ x: 17, y: 20 });
    for (let i = 0; i < 120; i++) stepBody(slow, go(0, Key.Walk), env(flat));
    expect(slow.x).toBeLessThan(18.8);
    const b = body({ x: 15, y: 20 });
    let n = 0;
    while (b.x < 22.5 && n < 200) stepBody(b, go(0), env(flat)), n++;
    // Sept mètres et demi, à 5,6 m/s : moins d'un quart de seconde perdu.
    expect(n).toBeLessThan((7.5 / 5.6) * 60 + 22);
  });

  it("un rebord de deux mètres se grimpe avec Espace, pas dans l'élan ; un mur de trois, jamais", () => {
    const wall = (h: number) => new Space(40, 40, [{ x: 20, y: 20, hw: 1.5, hd: 4, z0: 0, z1: h, look: "" }]);
    const climb = (h: number, keys: number): number => {
      const b = body({ x: 17, y: 20 });
      for (let i = 0; i < 90; i++) stepBody(b, go(0, i > 30 ? keys : 0), env(wall(h)));
      return b.z;
    };
    expect(climb(2, 0)).toBe(0);
    expect(climb(2, Key.Jump)).toBeCloseTo(2, 1);
    expect(climb(3, Key.Jump)).toBeLessThan(1.2);
  });

  it("glisse sous un rideau à demi baissé, où l'on ne passe pas debout", () => {
    const stand = body({ x: 27, y: 20 });
    for (let i = 0; i < 90; i++) stepBody(stand, go(0), env(flat));
    expect(stand.x).toBeLessThan(29.8);
    const slide = body({ x: 26, y: 20 });
    for (let i = 0; i < 70; i++) stepBody(slide, go(0, i > 25 ? Key.Duck : 0), env(flat));
    expect(slide.x).toBeGreaterThan(30.6);
  });

  it("monte une rampe sans sauter, et la redescend en gardant pied", () => {
    const b = body({ x: 6, y: 20 });
    for (let i = 0; i < 70; i++) stepBody(b, go(0), env(flat));
    expect(b.z).toBeGreaterThan(2.5);
    for (let i = 0; i < 90; i++) {
      stepBody(b, go(Math.PI), env(flat));
      expect(b.ground).toBe(1);
    }
    expect(b.z).toBeLessThan(0.3);
  });

  it("n'est jamais projeté par ce qui le repousse", () => {
    const b = body({ x: 20.4, y: 20.2 });
    for (let i = 0; i < 60; i++) {
      stepBody(b, none, env(flat));
      expect(Math.hypot(b.vx, b.vy)).toBeLessThan(0.01);
    }
  });
});

/** Ce qu'une main très rapide ne doit pas obtenir, et ce qui ne doit jamais la freiner. */
describe("les gestes en rafale", () => {
  const lane = new Space(400, 12, []);
  const env = (o: Partial<Env> = {}): Env => ({ space: lane, things: [], team: Team.Thief, bag: false, jobs: [], gates: [], gateSt: [], frozen: false, peace: false, emit: () => {}, ...o });
  /** Vitesse moyenne sur vingt secondes, en martelant ces touches à cette période. */
  const pace = (cls: number, keys: number[], every: number): number => {
    const b = Object.assign(newBody(cls), { x: 2, y: 6 });
    const e = env({ team: CLASSES[cls]!.team });
    for (let i = 0; i < 1200; i++) stepBody(b, go(0, keys.reduce((n, k, j) => n | ((i + j * 3) % every < every / 2 ? k : 0), 0)), e);
    return (b.x - 2) / 20;
  };
  const periods = [2, 3, 5, 8, 14, 22, 43, 70, 90, 133, 140];

  it("glisser et sauter sans arrêt ne fait presque rien gagner sur la course", () => {
    for (const cls of [Cls.Ombre, Cls.Technicien]) for (const keys of [[Key.Duck], [Key.Jump], [Key.Duck, Key.Jump], [Key.Jump, Key.Duck]]) for (const every of periods) expect(pace(cls, keys, every), `${keys} toutes les ${every}`).toBeLessThan(CLASSES[cls]!.run * 1.05);
  });

  it("garder le clic tire aussi vite que le marteler, et jamais plus vite que l'arme", () => {
    for (const cls of [Cls.Tireur, Cls.Costaud, Cls.Technicien]) {
      const count = (press: (i: number) => boolean): number => {
        let shots = 0;
        const b = Object.assign(newBody(cls), { x: 20, y: 6 });
        const e = env({ team: CLASSES[cls]!.team, emit: (k) => void (k === "fire" && shots++) });
        for (let i = 0; i < 1800; i++) stepBody(b, { ...none, b: press(i) ? Key.Main : 0 }, e);
        return shots;
      };
      const g = CLASSES[cls]!.weapon;
      const most = Math.ceil(1800 / (g.every * (g.mag - 1) + g.reload)) * g.mag;
      const held = count(() => true);
      expect(held).toBeLessThanOrEqual(most);
      expect(count((i) => i % 2 === 0)).toBeLessThanOrEqual(held + 1);
      expect(held).toBeGreaterThan(10);
    }
  });

  it("un pouvoir ne revient qu'une fois rechargé, même martelé", () => {
    for (const c of CLASSES) {
      let uses = 0;
      const b = Object.assign(newBody(c.id), { x: 20, y: 6 });
      const e = env({ team: c.team, things: [{ k: propIndex("vase"), x: 22, y: 6, z: 0, dir: 0 }], emit: (k) => void (["swap", "flare", "charge", "pulse"].includes(k) && uses++) });
      for (let i = 0; i < 3600; i++) stepBody(b, { ...none, b: i % 2 ? Key.Alt : 0 }, e);
      expect(uses, c.name).toBeLessThanOrEqual(Math.ceil(3600 / c.cd) + 1);
      expect(uses, c.name).toBeGreaterThan(1);
    }
  });

  it("une touche pressée un peu trop tôt n'est pas perdue", () => {
    let shots = 0;
    const g = Object.assign(newBody(Cls.Tireur), { x: 20, y: 6 });
    const e = env({ team: Team.Guard, emit: (k) => void (k === "fire" && shots++) });
    const every = CLASSES[Cls.Tireur]!.weapon.every;
    for (let i = 0; i < every + 12; i++) stepBody(g, { ...none, b: i === 1 || i === every - 4 ? Key.Main : 0 }, e);
    expect(shots).toBe(2);
  });

  it("la métamorphose prend en pleine glissade, dure dix secondes, et un doigt resté sur le clic ne la trahit pas", () => {
    const b = Object.assign(newBody(Cls.Ombre), { x: 14, y: 6 });
    const e = env({ things: [{ k: propIndex("vase"), x: 20, y: 6, z: 0, dir: 0 }] });
    for (let i = 0; i < 60; i++) stepBody(b, go(0, i > 40 ? Key.Duck : 0), e);
    expect(b.st).toBe(St.Slide);
    stepBody(b, go(0, Key.Alt), e);
    expect(b.k).toBe(propIndex("vase"));
    expect(b.st).toBe(St.Free);
    // Un vrai appui frappe et trahit ; le doigt resté dessus, non.
    stepBody(b, { ...none, b: Key.Main }, e);
    expect(b.k).toBe(-1);
    let ticks = 0;
    const c = Object.assign(newBody(Cls.Ombre), { x: 18, y: 6 });
    stepBody(c, { ...none, b: Key.Alt }, e);
    for (ticks = 0; c.k >= 0 && ticks < 2000; ticks++) stepBody(c, none, e);
    expect(ticks).toBe(DISGUISE_TICKS);
    expect(c.cdAlt).toBeGreaterThan(800);
  });
});

describe("les lieux", () => {
  const sizes = MAP_IDS.flatMap((id) => [[id, true], [id, false]] as const);

  it.each(sizes)("%s, petite zone %s : tout ce qui compte s'atteint à pied, dans les deux sens", (id, small) => {
    const { def, nav } = loadMap(id, small);
    const from = nav.at(def.guards[0]!.x, def.guards[0]!.y, def.guards[0]!.z);
    const near = def.switches.filter((s) => nav.path(from, nav.at(before(s).x, before(s).y, s.z)));
    expect(near.length, "interrupteurs atteignables").toBeGreaterThan(1);
    for (const s of [...def.thieves, ...def.guards, ...def.exits, before(def.target), before(def.breaker), ...def.patrols.flat().map(([x, y]) => ({ x, y, z: def.target.z }))]) {
      const n = nav.at(s.x, s.y, s.z);
      expect(n, JSON.stringify(s)).toBeGreaterThanOrEqual(0);
      expect(Math.hypot(nav.nodes[n]!.x - s.x, nav.nodes[n]!.y - s.y), JSON.stringify(s)).toBeLessThan(0.8);
      expect(nav.path(from, n), `aller ${JSON.stringify(s)}`).not.toBeNull();
      expect(nav.path(n, from), `retour ${JSON.stringify(s)}`).not.toBeNull();
    }
  });

  it.each(sizes)("%s, petite zone %s : meublé sans objet dans un mur, dans un autre, ni sur une sortie, sur cinq tirages", (id, small) => {
    const { def } = loadMap(id, small);
    for (let seed = 1; seed <= 5; seed++) {
      const list = dress(id, small, new Rng(seed));
      expect(list.length).toBeGreaterThan(DECOR * 0.7);
      const wrong: string[] = [];
      const name = (o: Thing): string => PROPS[o.k]!.id;
      list.forEach((t, i) => {
        const inside = def.solids.find((s) => t.z + 0.2 > s.z0 && t.z + 0.2 < s.z1 && !s.ramp && Math.abs(t.x - s.x) < s.hw && Math.abs(t.y - s.y) < s.hd);
        if (inside) wrong.push(`${name(t)} dans ${inside.look}`);
        for (const o of list.slice(i + 1)) if (Math.abs(o.z - t.z) < 1 && thingGap(o, t.x, t.y) <= 0) wrong.push(`${name(t)} dans ${name(o)}`);
        for (const e of def.exits) if (Math.abs(e.z - t.z) < 1 && Math.hypot(e.x - t.x, e.y - t.y) <= e.r) wrong.push(`${name(t)} sur une sortie`);
      });
      expect(wrong).toEqual([]);
    }
  });
});

describe("la manche", () => {
  it("aucun robot ne remplace un joueur dès que chaque camp a le sien, et les rôles tournent", () => {
    for (let n = 2; n <= 6; n++) {
      const times = new Array<number>(n).fill(0);
      const w = createWorld(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: "", color: 0 })), { ...SET, rounds: 6 }, 3);
      for (let r = 0; r < 6; r++) {
        if (r) startRound(w, r);
        expect(w.actors).toHaveLength(n);
        expect(new Set(w.actors.map((a) => a.team)).size).toBe(2);
        for (const g of guardsOf(n, r)) times[g]!++;
      }
      expect(Math.max(...times) - Math.min(...times), `${n} joueurs`).toBeLessThanOrEqual(1);
    }
    const alone = createWorld([{ id: "a", name: "", color: 0 }], SET, 3);
    expect(alone.actors.filter((a) => a.bot)).toHaveLength(1);
    const many = createWorld(Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, name: "", color: 0 })), { ...SET, robots: "plus" }, 3);
    expect(many.actors.filter((a) => a.patrol)).toHaveLength(2);
  });

  it("prendre la cible ouvre une seule sortie, et la passer par là gagne la manche", () => {
    const w = world();
    const t = before(w.def.target);
    put(w, 0, 3, 10);
    put(w, 1, t.x, t.y);
    expect(w.exit).toBe(-1);
    run(w, 90, { 1: aim(1.5, Key.Use) });
    expect(w.prize.st).toBe(Prize.Home);
    run(w, 120, { 1: aim(1.5, Key.Use) });
    expect(w.prize.st).toBe(Prize.Carried);
    expect(w.actors[1]!.bag).toBe(true);
    expect([0, 1]).toContain(w.exit);
    // La cible brille : dans le noir, son porteur se voit à moins de huit mètres, pas de l'autre bout de la salle.
    lamps(w, false);
    w.actors[0]!.body.lamp = 0;
    put(w, 1, 24, 8.8);
    const seenFrom = (d: number): boolean => (put(w, 0, 24 - d, 8.8), run(w, 4, {}), canSee(w, w.actors[0]!, w.actors[1]!));
    expect(seenFrom(7)).toBe(true);
    expect(seenFrom(10)).toBe(false);
    const shut = w.def.exits[1 - w.exit]!;
    put(w, 1, shut.x, shut.y);
    run(w, 5, {});
    expect(w.phase).toBe(Phase.Play);
    const open = w.def.exits[w.exit]!;
    put(w, 1, open.x, open.y);
    run(w, 2, {});
    expect(w.results.at(-1)).toMatchObject({ won: 0, how: How.Out });
  });

  it("la cible se passe, se ramasse, et un vigile qui la touche la renvoie", () => {
    const w = world(3);
    const [g, a, b] = [w.actors.find((x) => x.team === Team.Guard)!, ...w.actors.filter((x) => x.team === Team.Thief)] as [World["actors"][0], World["actors"][0], World["actors"][0]];
    clear(w, 23, 10, 9);
    put(w, g.slot, 14, 20);
    put(w, a.slot, 18, 8.8);
    put(w, b.slot, 23, 8.8);
    Object.assign(w.prize, { st: Prize.Carried, by: a.slot });
    a.bag = true;
    w.exit = 0;
    run(w, 1, { [a.slot]: aim(0, Key.Drop) });
    run(w, 3, { [a.slot]: aim(0) });
    expect(a.bag || b.bag).toBe(b.bag);
    expect(b.bag).toBe(true);
    put(w, a.slot, 14, 29);
    run(w, 1, { [b.slot]: aim(Math.PI, Key.Drop) });
    put(w, b.slot, 24, 29);
    put(w, g.slot, w.prize.x, w.prize.y);
    run(w, 60, {});
    expect(w.prize.st).toBe(Prize.Ground);
    run(w, 80, {});
    expect(w.prize.st).toBe(Prize.Home);
    expect(w.exit).toBe(0);
  });

  it("les vigiles gagnent au temps, ou quand il ne reste ni voleur ni retour", () => {
    const late = world();
    late.phaseEnd = late.tick + 5;
    run(late, 6, {});
    expect(late.results.at(-1)).toMatchObject({ won: 1, how: How.Time });
    const w = world();
    clear(w, 18, 10, 10);
    for (let n = 0; w.phase === Phase.Play && n < 12; n++) {
      put(w, 0, 16, 8.8);
      put(w, 1, 19, 8.8);
      w.actors[1]!.hp = 1;
      const lives = w.lives;
      run(w, 40, { 0: aim(0, Key.Main) });
      expect(w.lives).toBe(Math.max(0, lives - 1));
      run(w, 300, {});
    }
    expect(w.results.at(-1)).toMatchObject({ won: 1, how: How.Wiped });
  });
});

describe("armes et classes", () => {
  it("dans le dos, l'Ombre assomme d'un coup ; de face, elle blesse", () => {
    for (const [face, down] of [[0, true], [Math.PI, false]] as const) {
      const w = world();
      clear(w, 18, 10, 10);
      put(w, 0, 19.4, 8.8, face);
      put(w, 1, 18, 8.8);
      run(w, 3, { 0: aim(face), 1: aim(0, Key.Main) });
      expect(w.actors[0]!.body.st === St.Down, `regard ${face}`).toBe(down);
      expect(w.actors[0]!.hp).toBeLessThan(100);
    }
  });

  it("le Costaud assomme à bout portant, pas de loin ; le Tireur touche de loin", () => {
    const hit = (cls: number, d: number): number => {
      const w = world(2, {}, [cls, Cls.Technicien]);
      clear(w, 20, 10, 14);
      put(w, 0, 14, 8.8);
      put(w, 1, 14 + d, 8.8);
      run(w, 2, { 0: aim(0, Key.Main) });
      return 100 - w.actors[1]!.hp;
    };
    expect(hit(Cls.Costaud, 2.5)).toBeGreaterThanOrEqual(100);
    expect(hit(Cls.Costaud, 6.5)).toBeLessThan(60);
    expect(hit(Cls.Costaud, 12)).toBe(0);
    expect(hit(Cls.Tireur, 12)).toBeGreaterThan(25);
    expect(hit(Cls.Tireur, 12)).toBeLessThan(50);
  });

  it("assommé, on revient protégé, loin de l'adversaire", () => {
    const w = world();
    clear(w, 18, 10, 10);
    put(w, 0, 19.4, 8.8, 0);
    put(w, 1, 18, 8.8);
    run(w, 2, { 1: aim(0, Key.Main) });
    expect(w.actors[0]!.body.st).toBe(St.Down);
    let wait = 0;
    for (; w.actors[0]!.body.st === St.Down && wait < 1000; wait++) run(w, 1, {});
    expect(wait).toBeLessThanOrEqual(15 * 60);
    expect(w.actors[0]!.safe).toBeGreaterThan(120);
    const far = (s: { x: number; y: number }): number => Math.hypot(s.x - 18, s.y - 8.8);
    expect(far(w.actors[0]!.body)).toBeGreaterThan(Math.min(...w.def.guards.map(far)) - 0.1);
    // Une balle pendant la protection ne fait rien.
    const hp = w.actors[0]!.hp;
    put(w, 1, w.actors[0]!.body.x - 1.2, w.actors[0]!.body.y);
    w.actors[0]!.safe = 50;
    run(w, 3, { 1: aim(0, Key.Main) });
    expect(w.actors[0]!.hp).toBe(hp);
  });

  it("un coup reçu interrompt le vol et fait tomber la cible", () => {
    const w = world(2, {}, [Cls.Costaud, Cls.Ombre]);
    clear(w, 18, 10, 10);
    put(w, 0, 16, 8.8);
    put(w, 1, 18, 8.8);
    Object.assign(w.prize, { st: Prize.Carried, by: 1 });
    w.actors[1]!.bag = true;
    w.exit = 1;
    run(w, 2, { 0: aim(0, Key.Main) });
    expect(w.actors[1]!.body.st).toBe(St.Down);
    expect(w.prize.st).toBe(Prize.Ground);
  });
});

describe("la lumière", () => {
  it("un vigile ne voit un voleur qu'éclairé, ou tout près ; un voleur voit dans le noir, mais moins loin", () => {
    const w = world(2, {}, [Cls.Tireur, Cls.Technicien]);
    clear(w, 23, 10, 14);
    const [g, v] = [w.actors[0]!, w.actors[1]!];
    put(w, 0, 14, 8.8, Math.PI);
    put(w, 1, 24, 8.8, Math.PI);
    lamps(w, false);
    // Lampe éteinte, dos tourné.
    g.body.lamp = 0;
    run(w, 6, { 0: aim(Math.PI), 1: aim(Math.PI) });
    expect(v.lit).toBeLessThan(LIT);
    expect(canSee(w, g, v)).toBe(false);
    expect(canSee(w, v, g)).toBe(true);
    // La torche le trouve.
    g.body.lamp = 1;
    run(w, 6, { 0: aim(0), 1: aim(Math.PI) });
    expect(canSee(w, g, v)).toBe(true);
    // Lampe éteinte, à deux mètres : une silhouette se devine.
    g.body.lamp = 0;
    put(w, 1, 16, 8.8);
    run(w, 6, {});
    expect(canSee(w, g, v)).toBe(true);
    // Trop loin pour la vision de nuit, et rien n'éclaire le vigile.
    put(w, 0, 13, 8.8);
    put(w, 1, 32, 8.8);
    run(w, 6, {});
    expect(canSee(w, v, g)).toBe(false);
  });

  it("interrupteur, disjoncteur, balle et impulsion éteignent ; les vigiles rallument", () => {
    const w = world(2, {}, [Cls.Tireur, Cls.Technicien]);
    clear(w, 14, 15, 9);
    const lit = (): number => w.light.lamps.reduce((n, x) => n + x, 0);
    const all = lit();
    const s = before(w.def.switches[0]!);
    put(w, 1, s.x, s.y);
    put(w, 0, 32, 26);
    run(w, 14, { 1: aim(Math.PI, Key.Use) });
    expect(w.zoneOn[0]).toBe(0);
    expect(lit()).toBeLessThan(all);
    run(w, 1, {});
    run(w, 14, { 1: aim(Math.PI, Key.Use) });
    expect(lit()).toBe(all);
    // Disjoncteur : coupé par le voleur, rétabli par le vigile, puis plus coupable avant un moment.
    const k = before(w.def.breaker);
    run(w, 1, {});
    put(w, 1, k.x, k.y);
    run(w, 90, { 1: aim(Math.PI, Key.Use) });
    expect(w.cut).toBe(true);
    expect(lit()).toBeLessThan(all / 2);
    put(w, 1, 3, 10);
    put(w, 0, k.x, k.y);
    run(w, 90, { 0: aim(Math.PI, Key.Use) });
    expect(w.cut).toBe(false);
    expect(w.jobs[Team.Thief][1]!.full).toBe(false);
    // Une balle casse une lampe ; une impulsion en éteint plusieurs, un moment.
    const n = w.def.lamps.findIndex((l) => !l.solid && l.zone === 0);
    const l = w.def.lamps[n]!;
    put(w, 1, l.x - 2.5, l.y);
    const b = w.actors[1]!.body;
    run(w, 2, { 1: aim(0, Key.Main, Math.atan2(l.z - 1.55, l.x - b.x)) });
    expect(w.broken[n]).toBe(1);
    expect(w.light.lamps[n]).toBe(0);
    const left = lit();
    run(w, 2, { 1: aim(0, Key.Alt) });
    expect(lit()).toBeLessThan(left);
    put(w, 1, 3, 10);
    run(w, 910, {});
    expect(lit()).toBe(left);
  });

  it("un tir trahit le tireur : l'éclair l'éclaire un instant", () => {
    const w = world(2, {}, [Cls.Tireur, Cls.Technicien]);
    lamps(w, false);
    clear(w, 23, 10, 14);
    put(w, 0, 14, 8.8);
    w.actors[0]!.body.lamp = 0;
    put(w, 1, 26, 8.8);
    run(w, 6, {});
    expect(canSee(w, w.actors[0]!, w.actors[1]!)).toBe(false);
    run(w, 5, { 1: aim(1.2, Key.Main) });
    expect(canSee(w, w.actors[0]!, w.actors[1]!)).toBe(true);
    run(w, 20, {});
    expect(canSee(w, w.actors[0]!, w.actors[1]!)).toBe(false);
  });
});

describe("la rame", () => {
  it("balaie la voie, et se traverse à quai", () => {
    const w = world(2, { map: "metro" });
    put(w, 1, 20, 15.5);
    w.eventOn = Train.Warn;
    w.eventEnd = w.tick + 2;
    run(w, 40, {});
    expect(heard(w, "slip")).toBe(true);
    expect(w.actors[1]!.body.z).toBeCloseTo(1.1, 1);
  });
});

describe("la fin", () => {
  it("chaque joueur a son titre, et des robots mènent des parties entières sans jamais rien casser", () => {
    for (const [seed, n] of [[1, 1], [2, 2], [3, 6]] as const) {
      const w = createWorld(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: "", color: 0 })), { ...SET, map: "hasard", rounds: 2, roundSec: 60, robots: "plus" }, seed);
      for (const a of w.actors.slice(0, n)) a.gone = false;
      for (let t = 0; t < 60 * 200 && w.phase !== Phase.Over; t++) {
        for (const a of w.actors) if (!a.bot) playInput(w, a.slot, go((t / 90 + a.slot) % 6.28, t % 40 === 0 ? Key.Main | Key.Alt : 0), w.tick);
        stepWorld(w);
        w.events.length = 0;
        for (const a of w.actors) {
          expect(Number.isFinite(a.body.x + a.body.y + a.body.z)).toBe(true);
          expect(a.body.x > 0 && a.body.x < w.def.w && a.body.y > 0 && a.body.y < w.def.d).toBe(true);
        }
        expect(w.actors.filter((a) => a.bag).length).toBeLessThanOrEqual(1);
      }
      expect(w.phase).toBe(Phase.Over);
      expect(titlesOf(w.actors).every(Boolean)).toBe(true);
    }
  }, 120_000);
});

describe("un joueur s'en va", () => {
  it("à deux, un robot tient son camp et lui reste absent", () => {
    const w = world(2);
    leave(w, w.actors[1]!);
    for (let i = 0; i < 120; i++) stepWorld(w);
    expect(w.actors[1]).toMatchObject({ away: true, left: true, gone: false });
    expect(w.actors[1]!.bot).not.toBeNull();
  });
  it("aux manches suivantes, chaque camp a toujours quelqu'un, et il ne revient pas", () => {
    for (const humans of [2, 3, 4, 6])
      for (let out = 0; out < humans; out++) {
        const w = world(humans);
        leave(w, w.actors[out]!);
        for (let round = 1; round < 6; round++) {
          w.maps = Array(6).fill("casino");
          startRound(w, round);
          const on = (team: number) => w.actors.filter((a) => a.team === team && !a.gone).length;
          expect([on(Team.Thief) > 0, on(Team.Guard) > 0], `${humans} joueurs, ${out} parti, manche ${round}`).toEqual([true, true]);
          expect(w.actors[out]).toMatchObject({ away: true, gone: true });
        }
      }
  });
});

describe("les objets ont leur place", () => {
  it("chaque pièce n'a que les siens, et assez pour s'y fondre", () => {
    for (const id of MAP_IDS)
      for (const small of [true, false])
        for (const seed of [1, 2, 3]) {
          const things = dress(id, small, new Rng(seed));
          expect(things.length, id).toBeGreaterThan(DECOR * 0.8);
          for (const t of things) expect(roomKinds(id, t.x, t.y, t.z), `${PROPS[t.k]!.id} en ${t.x.toFixed(1)}, ${t.y.toFixed(1)}`).toContain(t.k);
        }
  });
  it("les listes ne citent que des objets de leur lieu, et n'en oublient aucun", () => {
    for (const id of MAP_IDS) {
      const listed = new Set(ROOMS[id].flatMap(([, ...names]) => names));
      for (const n of listed) expect(PROPS.some((p) => p.id === n && (!p.maps.length || p.maps.includes(id))), `${n}, ${id}`).toBe(true);
      for (const p of PROPS) if (p.maps.includes(id)) expect(listed, `${p.id}, ${id}`).toContain(p.id);
    }
  });
});

describe("portes, grilles, volets", () => {
  /** Au casino, chacun devant un passage : `along` "y", on le traverse vers l'est. */
  const at = (w: World, kind: string, slot: number, back = 1.6) => {
    const i = w.def.gates.findIndex((g) => g.kind === kind && g.along === "y");
    const g = w.def.gates[i]!;
    clear(w, g.x, g.y, 5);
    put(w, slot, g.x - back, g.y, 0);
    return { i, g };
  };
  it("une grille arrête tout le monde ; dégagée, un voleur y rampe, un vigile non", () => {
    const w = world(2);
    const [guard, thief] = [w.actors[0]!, w.actors[1]!];
    const { i, g } = at(w, "grille", 1);
    run(w, 60, { 1: go(0, Key.Duck) });
    expect(thief.body.x).toBeLessThan(g.x);
    run(w, 60, { 1: aim(0, Key.Use) });
    expect(w.gates[i]).toBe(Gate.Open);
    run(w, 100, { 1: go(0, Key.Duck) });
    expect(thief.body.x).toBeGreaterThan(g.x + 0.8);
    at(w, "grille", 0);
    run(w, 100, { 0: go(0, Key.Duck) });
    expect(guard.body.x).toBeLessThan(g.x);
  });
  it("une porte s'ouvre en la poussant, sans perdre un pas : en silence en marchant, avec fracas en courant", () => {
    const push = (keys: number) => {
      const w = world(2);
      const { i, g } = at(w, "porte", 1, 2);
      const from = w.actors[1]!.body.x;
      put(w, 0, g.x + 5, g.y - 3.5);
      w.events.length = 0;
      run(w, 70, { 1: go(0, keys) });
      return { st: w.gates[i], far: w.actors[1]!.body.x - from, loud: heard(w, "noise") };
    };
    expect(push(Key.Walk)).toMatchObject({ st: Gate.Open, loud: false });
    const run1 = push(0);
    expect(run1).toMatchObject({ st: Gate.Open, loud: true });
    expect(run1.far).toBeGreaterThan(5.4);
  });
  it("un vigile verrouille une porte, une seule ; elle arrête, et un voleur peut la forcer", () => {
    const w = world(2);
    const { i, g } = at(w, "porte", 0);
    run(w, 80, { 0: aim(0, Key.Use) });
    expect(w.gates[i]).toBe(Gate.Locked);
    put(w, 1, g.x - 1.4, g.y, 0);
    put(w, 0, 23, 30);
    run(w, 60, { 1: go(0) });
    expect(w.actors[1]!.body.x).toBeLessThan(g.x);
    run(w, 170, { 1: aim(0, Key.Use) });
    expect(w.gates[i]).toBe(Gate.Open);
  });
  it("fermée, elle cache ; ouverte, elle laisse voir", () => {
    const w = world(2);
    lamps(w, true);
    const { i, g } = at(w, "porte", 0, 3);
    put(w, 1, g.x + 3, g.y);
    w.actors[1]!.lit = 1;
    expect(canSee(w, w.actors[0]!, w.actors[1]!)).toBe(false);
    run(w, 1, {});
    w.gates[i] = Gate.Open;
    w.space.extra = [];
    w.actors[1]!.lit = 1;
    expect(canSee(w, w.actors[0]!, w.actors[1]!)).toBe(true);
  });
  it("un volet fermé arrête ; sauté dans l'élan, il casse et s'entend", () => {
    const w = world(2);
    const { i, g } = at(w, "volet", 1, 3.2);
    run(w, 40, { 1: go(0, Key.Walk) });
    expect(w.gates[i]).toBe(Gate.Shut);
    put(w, 1, g.x - 3.2, g.y, 0);
    put(w, 0, g.x - 4, g.y + 6);
    w.events.length = 0;
    run(w, 90, { 1: go(0, Key.Jump) });
    expect(w.gates[i]).toBe(Gate.Broken);
    expect(w.actors[1]!.body.x).toBeGreaterThan(g.x + 0.6);
    expect(heard(w, "noise")).toBe(true);
  });
  it("un jeton lancé tinte où il tombe, pas où l'on est", () => {
    const w = world(2);
    clear(w, 20, 8.8, 9);
    put(w, 1, 13, 8.8);
    put(w, 0, 23, 8.8);
    w.events.length = 0;
    run(w, 1, { 1: aim(0, Key.Drop, -0.1) });
    const e = w.events.find((x) => x.e === "noise");
    expect(e && e.x - 13).toBeGreaterThan(6);
    w.events.length = 0;
    run(w, 3, {});
    run(w, 1, { 1: aim(0, Key.Drop, -0.1) });
    expect(heard(w, "noise")).toBe(false);
  });
});

describe("les sorties", () => {
  it("une seule s'ouvre au vol ; vingt secondes après, l'autre aussi : camper devant la première ne suffit pas", () => {
    const w = world(2);
    const v = w.actors[1]!;
    const go2 = before(w.def.target);
    w.things.forEach((t) => (t.k = -1));
    put(w, 1, go2.x, go2.y, Math.PI / 2);
    put(w, 0, 23, 30);
    run(w, 190, { 1: aim(Math.PI / 2, Key.Use) });
    expect(v.bag).toBe(true);
    const other = w.def.exits[1 - w.exit]!;
    put(w, 1, other.x, other.y);
    run(w, 5, {});
    expect(w.results).toHaveLength(0);
    put(w, 1, 23, 20.8);
    run(w, 20 * 60, {});
    expect(w.wide).toBe(true);
    put(w, 1, other.x, other.y);
    run(w, 2, {});
    expect(w.results[0]).toMatchObject({ won: 0, how: How.Out });
  });
});

describe("le retour", () => {
  it("personne n'attend plus de quinze secondes, quels que soient le lieu, la zone et le nombre de joueurs", () => {
    for (const map of MAP_IDS)
      for (const humans of [2, 3, 4, 5, 6]) {
        const w = world(humans, { map });
        for (const a of w.actors) a.bot = null;
        const all = w.actors.filter((a) => !a.patrol);
        for (const a of all) (a.safe = 0), hurt(w, a, null, 999);
        expect(all.every((a) => a.body.st === St.Down)).toBe(true);
        run(w, 15 * 60 + 1, {});
        expect(all.map((a) => a.body.st === St.Down), `${map}, ${humans} joueurs`).toEqual(all.map(() => false));
      }
  });
});

describe("une connexion qui a un trou", () => {
  /** Un voleur debout derrière un muret, visé ; ses `owed` dernières touches ne sont pas arrivées. */
  const shoot = (owed: number, then: (w: World) => void): World => {
    bareStreet();
    return behind("muret", () => {
      const w = world(2, { map: "rue" });
      clear(w, 18, 11.5, 10);
      lamps(w, true);
      put(w, 0, 14, 11.5);
      put(w, 1, 22.85, 11.5, Math.PI);
      run(w, 20, { 0: aim(0) });
      w.actors[1]!.owed = owed;
      playInput(w, 0, aim(0, Key.Main, -0.02), w.tick);
      then(w);
      return w;
    });
  };
  const hp = CLASSES[Cls.Ombre]!.hp;

  it("le coup attend ses touches : s'il était déjà baissé, il ne porte pas ; sinon, il porte", () => {
    for (const [keys, safe] of [[Key.Duck, true], [0, false]] as const) {
      const w = shoot(20, (w) => {
        expect(w.held).toHaveLength(1);
        expect(w.actors[1]!.hp).toBe(hp);
        for (let i = 0; i < 20; i++) playInput(w, 1, { ...aim(Math.PI), b: keys }, w.tick);
        stepWorld(w);
      });
      expect(w.held).toHaveLength(0);
      expect(w.actors[1]!.hp < hp, safe ? "à l'abri" : "debout").toBe(!safe);
    }
  });
  it("sans trou, le coup porte tout de suite ; un silence d'une demi-seconde ne protège de rien", () => {
    expect(shoot(1, () => {}).actors[1]!.hp).toBeLessThan(hp);
    const w = shoot(20, (w) => {
      for (let i = 0; i < 31; i++) stepWorld(w);
    });
    expect(w.actors[1]!.hp).toBeLessThan(hp);
  });
});

describe("retenir ses touches exprès", () => {
  /** Dix balles ; à chacune, le voleur retient ses touches, puis prétend qu'il était baissé. */
  const cheat = (between: (w: World) => void): World => {
    bareStreet();
    return behind("muret", () => {
      const w = world(2, { map: "rue" });
      clear(w, 18, 11.5, 10);
      lamps(w, true);
      put(w, 0, 14, 11.5);
      put(w, 1, 22.85, 11.5, Math.PI);
      const v = w.actors[1]!;
      v.hp = 1e6;
      for (let k = 0; k < 10; k++) {
        run(w, 60, { 0: aim(0), 1: aim(Math.PI) });
        between(w);
        w.actors[0]!.body.ammo = 5;
        for (let i = 0; i < 20; i++) late(v, 0);
        playInput(w, 0, aim(0, Key.Main, -0.02), w.tick);
        for (let i = 0; i < 20; i++) playInput(w, 1, { ...aim(Math.PI), b: Key.Duck }, w.tick);
        stepWorld(w);
        late(v, 1);
      }
      return w;
    });
  };
  const hits = (w: World): number => w.events.filter((e) => e.e === "hit").length;

  it("au troisième coup annulé, c'est fini pour la manche : tous les autres portent", () => {
    const w = cheat(() => {});
    expect(w.actors[1]!.spared).toBe(SPARED);
    expect(hits(w)).toBe(10 - SPARED);
  });
  it("s'il les retient tout le temps, ce n'est plus un trou : aucun coup ne s'annule", () => {
    const w = cheat((w) => {
      for (let i = 0; i < 1500; i++) late(w.actors[1]!, i % 20 ? 0 : 20);
      late(w.actors[1]!, 1);
    });
    expect(w.actors[1]!.spared).toBe(0);
    expect(hits(w)).toBe(10);
  });
});

describe("une manche trop calme", () => {
  it("au bout de 45 secondes sans se croiser, les lampes autour de la cible clignotent, lâchent douze secondes, puis reviennent", () => {
    const w = world(2);
    const near = w.def.lamps.findIndex((l) => Math.hypot(l.x - w.def.target.x, l.y - w.def.target.y) < FADE.r);
    w.met = w.tick;
    run(w, FADE.after - 30, {});
    expect(heard(w, "fade")).toBe(false);
    run(w, 60 + FADE.warn, {});
    expect(w.events.filter((e) => e.e === "fade").map((e) => e.n)).toEqual([0, 1]);
    expect(w.light.lamps[near]).toBe(0);
    run(w, FADE.dark, {});
    expect(w.light.lamps[near]).toBe(1);
  });
  it("tant qu'un vigile voit un voleur, rien ne lâche", () => {
    const w = world(2, { map: "rue" });
    clear(w, 17, 11, 9);
    lamps(w, true);
    w.cut = false;
    w.met = w.tick;
    put(w, 0, 14, 11);
    put(w, 1, 16, 11);
    run(w, FADE.after + 60, { 0: aim(0) });
    expect(heard(w, "fade")).toBe(false);
  });
});
