import { describe, expect, it } from "vitest";
import { bareStreet } from "./bench.js";
import { Key, St, Team, newBody, stepBody, toTurn, type Env, type Input } from "./body.js";
import { CLASSES, Cls, DISGUISE_TICKS } from "./classes.js";
import { Gate } from "./gates.js";
import { LIT } from "./light.js";
import { DECOR, MAP_IDS, ROOMS, before, drawPlaces, dress, fieldOf, loadMap, roomKinds, train, walksOf, type Spot } from "./maps.js";
import { PROPS, propIndex } from "./props.js";
import { Rng } from "./rng.js";
import { exitsOf } from "./exits.js";
import { roomOf } from "./rooms.js";
import { RYTHME } from "./rythme.js";
import { FADE, WARM_UP, How, Phase, Prize, Train, canSee, createWorld, guardsOf, hurt, leave, playInput, record, relight, retask, startRound, stepWorld, titlesOf, type HeistSettings, type World } from "./sim.js";
import { Space, thingGap, type Thing } from "./space.js";

const SET: HeistSettings = { maxPlayers: 6, map: "casino", rounds: 4, roundSec: 180 };
const none: Input = { b: 0, dir: 0, yaw: 0, pitch: 0 };
const go = (a: number, b = 0): Input => ({ b: Key.Move | b, dir: Math.round((a / (2 * Math.PI)) * 256) & 255, yaw: toTurn(a), pitch: 0 });
/** Regarde, et appuie. */
const aim = (yaw: number, b = 0, pitch = 0): Input => ({ b, dir: 0, yaw: toTurn(yaw), pitch: toTurn(pitch) });

/** Une partie où seuls les joueurs du test agissent : 0 vigile, 1 voleur au premier tour. Ses trois vitrines sont pleines : ce qui se cache se juge ailleurs (rythme.test.ts). */
function world(humans = 2, o: Partial<HeistSettings> = {}, classes: [guard: number, thief: number] = [Cls.Tireur, Cls.Ombre]): World {
  const w = createWorld(Array.from({ length: humans }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: 0 })), { ...SET, combien: 3, ...o }, 5);
  for (const a of w.actors) a.body = Object.assign(newBody(a.team === Team.Guard ? classes[0] : classes[1]), { x: a.body.x, y: a.body.y, z: a.body.z });
  for (const a of w.actors) a.hp = CLASSES[a.body.cls]!.hp;
  w.phase = Phase.Play;
  w.phaseEnd = w.tick + 9000;
  w.eventAt = 1e9;
  settle(w, 0, 0);
  return w;
}
/** Met cet objet dans cette vitrine ; celui qui l'occupait prend sa place. */
function settle(w: World, i: number, at: number): void {
  const p = w.prizes[i]!;
  const other = w.prizes.find((q) => q !== p && q.at === at);
  const move = (q: typeof p, n: number): void => void Object.assign(q, { at: n, x: w.def.pool[n]!.x, y: w.def.pool[n]!.y, z: w.def.pool[n]!.z });
  if (other) move(other, p.at);
  move(p, at);
  relight(w);
  retask(w);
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
/** Joue avec d'autres chiffres de rythme.ts, puis les remet. */
function avant<T>(o: Partial<typeof RYTHME>, f: () => T): T {
  const now = { ...RYTHME };
  Object.assign(RYTHME, o);
  try {
    return f();
  } finally {
    Object.assign(RYTHME, now);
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

  it.each(sizes)("%s, petite zone %s : tout ce qui compte s'atteint à pied, dans les deux sens ; le dehors, dans un seul", (id, small) => {
    const { def, nav } = loadMap(id, small);
    const from = nav.at(def.guards[0]!.x, def.guards[0]!.y, def.guards[0]!.z);
    const near = def.switches.filter((s) => nav.path(from, nav.at(before(s).x, before(s).y, s.z)));
    expect(near.length, "interrupteurs atteignables").toBeGreaterThan(1);
    for (const s of [...def.thieves, ...def.backs, ...def.guards, ...def.exits, ...def.pool.map(before), before(def.breaker)]) {
      const out = def.thieves.includes(s) || def.backs.includes(s);
      const n = nav.at(s.x, s.y, s.z);
      expect(n, JSON.stringify(s)).toBeGreaterThanOrEqual(0);
      expect(Math.hypot(nav.nodes[n]!.x - s.x, nav.nodes[n]!.y - s.y), JSON.stringify(s)).toBeLessThan(0.8);
      // De dehors on entre, et l'on n'y ressort pas.
      expect(nav.path(from, n) === null, `aller ${JSON.stringify(s)}`).toBe(out);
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
        // Ni devant une vitrine, ni dessus.
        for (const l of def.pool) if (Math.abs(l.z - t.z) < 2 && Math.hypot(l.x - t.x, l.y - t.y) < 1.2) wrong.push(`${name(t)} contre ${l.sign}`);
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
  });

  it("prendre la cible, disparaître une minute, forcer une sortie et passer par là gagne la manche", () => {
    const w = world();
    const t = before(w.def.target);
    put(w, 0, 3, 10);
    put(w, 1, t.x, t.y);
    expect(w.exit).toBe(-1);
    run(w, 90, { 1: aim(1.5, Key.Use) });
    expect(w.prizes[0]!.st).toBe(Prize.Home);
    run(w, 165, { 1: aim(1.5, Key.Use) });
    expect(w.prizes[0]!.st).toBe(Prize.Carried);
    expect(w.actors[1]!.bag).toBe(true);
    expect([w.exit, exitsOf(w)]).toEqual([-1, []]);
    // La cible brille dans les mains de qui court : dans le noir, il se voit à moins de huit mètres, pas de l'autre bout de la salle. Au pas, non.
    lamps(w, false);
    w.actors[0]!.body.lamp = 0;
    clear(w, 24, 8.8, 12);
    const seenFrom = (d: number, keys: number): boolean => {
      put(w, 1, 24, 8.8);
      put(w, 0, 24 - d, 8.8);
      run(w, 20, { 1: { ...go(0, keys), dir: 0 } });
      put(w, 0, w.actors[1]!.body.x - d, 8.8);
      return canSee(w, w.actors[0]!, w.actors[1]!);
    };
    expect([seenFrom(7.5, 0), seenFrom(10, 0), seenFrom(7.5, Key.Walk)]).toEqual([true, false, false]);
    put(w, 0, 3, 10);
    put(w, 1, 24, 8.8);
    run(w, RYTHME.disparaitre * 60, {});
    // Elles se forcent, aucune n'est ouverte : s'y tenir ne suffit pas.
    const way = w.def.exits[1]!;
    put(w, 1, way.x, way.y);
    run(w, 60, {});
    expect([w.phase, w.exit]).toEqual([Phase.Play, -1]);
    run(w, RYTHME.forcer * 60 + 5, { 1: aim(Math.PI, Key.Use) });
    expect(w.exit).toBe(1);
    expect(w.results.at(-1)).toMatchObject({ won: 0, how: How.Out });
  });

  it("la cible se passe, se ramasse, et un vigile qui la touche la renvoie", () => {
    const w = world(3);
    const [g, a, b] = [w.actors.find((x) => x.team === Team.Guard)!, ...w.actors.filter((x) => x.team === Team.Thief)] as [World["actors"][0], World["actors"][0], World["actors"][0]];
    clear(w, 23, 10, 9);
    put(w, g.slot, 14, 20);
    put(w, a.slot, 18, 8.8);
    put(w, b.slot, 23, 8.8);
    Object.assign(w.prizes[0]!, { st: Prize.Carried, by: a.slot });
    a.bag = true;
    w.exit = 0;
    run(w, 1, { [a.slot]: aim(0, Key.Drop) });
    run(w, 3, { [a.slot]: aim(0) });
    expect(a.bag || b.bag).toBe(b.bag);
    expect(b.bag).toBe(true);
    put(w, a.slot, 14, 29);
    run(w, 1, { [b.slot]: aim(Math.PI, Key.Drop) });
    put(w, b.slot, 24, 29);
    put(w, g.slot, w.prizes[0]!.x, w.prizes[0]!.y);
    run(w, 60, {});
    expect(w.prizes[0]!.st).toBe(Prize.Ground);
    run(w, 80, {});
    expect(w.prizes[0]!.st).toBe(Prize.Home);
    expect(w.exit).toBe(0);
  });

  it("les vigiles gagnent au temps ; du temps des vies, aussi quand il ne reste ni voleur ni retour", () => {
    const late = world();
    late.phaseEnd = late.tick + 5;
    run(late, 6, {});
    expect(late.results.at(-1)).toMatchObject({ won: 1, how: How.Time });
    const w = avant({ chute: null, retourVoleur: null }, () => world());
    expect(w.livesMax).toBeGreaterThan(2);
    clear(w, 18, 10, 10);
    for (let n = 0; w.phase === Phase.Play && n < 12; n++) {
      put(w, 0, 16, 8.8);
      put(w, 1, 19, 8.8);
      w.actors[1]!.hp = 1;
      const lives = w.lives;
      avant({ chute: null, retourVoleur: null }, () => {
        run(w, 40, { 0: aim(0, Key.Main) });
        expect(w.lives).toBe(Math.max(0, lives - 1));
        run(w, 300, {});
      });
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
      put(w, 1, 14 + d, 8.8, Math.PI);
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
    Object.assign(w.prizes[0]!, { st: Prize.Carried, by: 1 });
    w.actors[1]!.bag = true;
    w.exit = 1;
    run(w, 2, { 0: aim(0, Key.Main) });
    expect(w.actors[1]!.body.st).toBe(St.Down);
    expect(w.prizes[0]!.st).toBe(Prize.Ground);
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
    // Lampe éteinte, à un mètre : une silhouette se devine. À deux, il faut qu'elle bouge.
    g.body.lamp = 0;
    const guessed = (d: number, i: Input): boolean => {
      put(w, 1, 14 + d, 8.8);
      run(w, 12, { 1: i });
      put(w, 0, v.body.x - d, 8.8);
      return canSee(w, g, v);
    };
    expect([guessed(1.1, none), guessed(2, none), guessed(2, go(0, Key.Walk)), guessed(3, go(0, Key.Walk)), guessed(6, go(0))]).toEqual([true, false, true, false, true]);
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
    expect(w.zoneOn[0]).toBe(1);
    run(w, WARM_UP, {});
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
    run(w, WARM_UP, {});
    expect(lit()).toBe(all);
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

  it("une lampe rallumée prévient un quart de seconde avant de compter ; éteindre reste immédiat", () => {
    const w = world(2, {}, [Cls.Tireur, Cls.Technicien]);
    clear(w, 14, 15, 9);
    const s = before(w.def.switches[0]!);
    const zone = w.def.switches[0]!.zone;
    const here = (): number => w.def.lamps.filter((l, i) => l.zone === zone && w.light.lamps[i]).length;
    const all = here();
    put(w, 1, s.x, s.y);
    put(w, 0, 32, 26);
    /** Appuie jusqu'à ce que l'interrupteur bascule. */
    const press = (to: number): void => {
      run(w, 1, {});
      for (let t = 0; t < 30 && w.zoneOn[zone] !== to; t++) run(w, 1, { 1: aim(Math.PI, Key.Use) });
      expect(w.zoneOn[zone]).toBe(to);
    };
    expect(all).toBeGreaterThan(0);
    press(0);
    expect(here()).toBe(0);
    press(1);
    expect(here()).toBe(0);
    run(w, WARM_UP - 1, {});
    expect(here()).toBe(0);
    run(w, 1, {});
    expect(here()).toBe(all);
    // Rééteinte pendant qu'elle grésille : elle ne s'allume pas.
    press(0);
    press(1);
    run(w, 5, {});
    w.zoneOn[zone] = 0;
    relight(w);
    run(w, WARM_UP + 5, {});
    expect(here()).toBe(0);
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
  it("là où elle est, il fait clair : ses phares la précèdent, l'éclairage entre et sort avec elle, et rien ne le coupe", () => {
    const w = world(2, { map: "metro" });
    const rail = w.def.own!.lamps;
    const on = (): number => rail.filter((i) => w.light.lamps[i]).length;
    expect(on(), "sans rame, la voie est noire").toBe(0);
    w.cut = true;
    w.eventAt = w.tick;
    const seen: Record<number, number[]> = {};
    for (let t = 0; t < 60 * 22; t++) {
      run(w, 1, {});
      (seen[w.eventOn] ??= []).push(on());
    }
    expect(new Set(seen[Train.Warn]), "les phares seuls, à la bouche du tunnel").toEqual(new Set([1]));
    expect(seen[Train.In]!.every((n, i, l) => !i || n >= l[i - 1]!) && seen[Train.In]!.at(-1)! >= rail.length - 1, "elle entre").toBe(true);
    expect(new Set([...seen[Train.Docked]!, ...seen[Train.Closing]!]), "à quai, tout est éclairé").toEqual(new Set([rail.length]));
    expect(seen[Train.Out]!.every((n, i, l) => !i || n <= l[i - 1]!), "elle sort").toBe(true);
    expect(on(), "partie, la voie est noire").toBe(0);
  });
  it("à quai, on entre par une porte et l'on sort en face ; les bouts sont pleins, pour un corps comme pour un tir", () => {
    const w = world(2, { map: "metro" });
    const { solids } = w.def;
    const space = new Space(w.def.w, w.def.d, [...solids, ...train()]);
    const [floor, eye] = [1.1, 2.6];
    const ray = (ax: number, ay: number, z: number, bx: number, by: number): number => space.ray(ax, ay, z, bx, by, z, false);
    for (const door of [23.8, 28, 32.2]) expect(ray(door, 13.2, eye, door, 17.8), "les portes se font face").toBeGreaterThan(4.5);
    for (const [from, to] of [[17, 23], [33, 39]] as const) for (const y of [14.6, 15.5, 16.4]) for (const z of [floor + 0.3, eye, floor + 2])
      expect(ray(from, y, z, to, y) + ray(to, y, z, from, y), `d'une voiture à l'autre, en ${y} ; ${z}`).toBeLessThan(to - from - 0.8);
    // Entre deux voitures, un jour : le regard passe, pas un corps.
    expect(ray(20, 13.2, eye, 20, 17.8)).toBeGreaterThan(4.5);
    w.eventOn = Train.In;
    w.eventEnd = w.tick + 1;
    run(w, 3, {});
    expect(w.eventOn).toBe(Train.Docked);
    put(w, 1, 18.2, 15.5, 0, { z: floor });
    run(w, 200, { 1: go(0) });
    expect(w.actors[1]!.body.x, "le fond de la voiture").toBeLessThan(19.4);
    put(w, 1, 23.8, 13.2, 0, { z: floor });
    run(w, 200, { 1: go(Math.PI / 2) });
    expect(w.actors[1]!.body.y, "sur l'autre quai").toBeGreaterThan(17);
  });
  it("elle éclaire le bord des deux quais, pas le fond ; et quand elle roule, elle couvre les pas", () => {
    const w = world(2, { map: "metro" });
    const lamps = Uint8Array.from(w.def.lamps, (_, i) => (w.def.own!.lamps.includes(i) ? 1 : 0));
    const at = (x: number, y: number): number => fieldOf(w.def).at(x, y, 2.3, { lamps, torches: [], flashes: [] });
    for (const x of [14, 28, 42]) expect([at(x, 13.2) >= LIT, at(x, 17.8) >= LIT, at(x, 7) < LIT, at(x, 24.4) < LIT], `x ${x}`).toEqual([true, true, true, true]);
    const steps = (stage: number): boolean => {
      const s = world(2, { map: "metro" });
      put(s, 0, 27, 12.6, 0, { z: 1.1 });
      put(s, 1, 29, 12.6, 0, { z: 1.1 });
      s.eventOn = stage;
      s.eventEnd = s.tick + 200;
      run(s, 80, { 1: go(0) });
      return heard(s, "noise");
    };
    expect([steps(Train.None), steps(Train.Out)]).toEqual([true, false]);
  });
});

describe("la fin", () => {
  it("les titres se méritent, et des parties entières se jouent sans jamais rien casser", () => {
    for (const [seed, n] of [[1, 3], [2, 2], [3, 6]] as const) {
      const w = createWorld(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: "", color: 0 })), { ...SET, map: "hasard", rounds: 2, roundSec: 60 }, seed);
      for (const a of w.actors.slice(0, n)) a.gone = false;
      for (let t = 0; t < 60 * 200 && w.phase !== Phase.Over; t++) {
        for (const a of w.actors) if (!a.bot) playInput(w, a.slot, go((t / 90 + a.slot) % 6.28, t % 40 === 0 ? Key.Main | Key.Alt : 0), w.tick);
        stepWorld(w);
        w.events.length = 0;
        for (const a of w.actors) {
          expect(Number.isFinite(a.body.x + a.body.y + a.body.z)).toBe(true);
          const [x0, y0, x1, y1] = w.def.out;
          expect(a.body.x > x0 && a.body.x < x1 && a.body.y > y0 && a.body.y < y1).toBe(true);
        }
        expect(w.actors.filter((a) => a.bag).length).toBeLessThanOrEqual(1);
      }
      expect(w.phase).toBe(Phase.Over);
      // Un titre se mérite, et ne va qu'à un joueur.
      const won = titlesOf(w.actors).filter(Boolean);
      expect(won.length).toBeGreaterThan(0);
      expect(new Set(won).size).toBe(won.length);
    }
  }, 120_000);
});

describe("un joueur s'en va", () => {
  it("à deux, celui qui reste ne joue pas seul : la partie s'arrête, sans robot", () => {
    for (const phase of [Phase.Brief, Phase.Play, Phase.Score]) {
      const w = world(2);
      w.phase = phase;
      leave(w, w.actors[1]!);
      expect(w.phase).toBe(Phase.Over);
      expect(w.actors).toHaveLength(2);
      expect(w.actors[1]).toMatchObject({ away: true, left: true, gone: true, bot: null });
    }
  });
  it("un camp vide perd la manche ; pendant la préparation, elle repart avec de nouvelles équipes", () => {
    for (const humans of [3, 4, 6])
      for (const team of [Team.Thief, Team.Guard]) {
        const w = world(humans);
        const side = w.actors.filter((a) => a.team === team);
        const enough = humans - side.length >= 2;
        for (const a of side) leave(w, a);
        if (!enough) {
          expect(w.phase, `${humans} joueurs`).toBe(Phase.Over);
          continue;
        }
        expect(w.results, `${humans} joueurs, camp ${team}`).toEqual([{ map: w.def.id, won: 1 - team, how: How.Left }]);
        expect(w.phase).toBe(Phase.Score);
      }
    const w = world(3);
    w.phase = Phase.Brief;
    leave(w, w.actors.find((a) => a.team === Team.Guard)!);
    expect([w.phase, w.round, w.results.length]).toEqual([Phase.Brief, 0, 0]);
    expect(new Set(w.actors.filter((a) => !a.gone).map((a) => a.team)).size).toBe(2);
  });
  it("quand il reste du monde dans chaque camp, la manche continue, et l'objet porté tombe", () => {
    const w = world(4);
    const t = w.actors.find((a) => a.team === Team.Thief)!;
    t.bag = true;
    Object.assign(w.prizes[0]!, { st: Prize.Carried, by: t.slot });
    leave(w, t);
    expect(w.phase).toBe(Phase.Play);
    expect(w.prizes[0]!.st).toBe(Prize.Ground);
  });
  it("aux manches suivantes, chaque camp a toujours quelqu'un, et il ne revient pas", () => {
    for (const humans of [3, 4, 6])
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
  it("rien n'est posé sur un meuble : un distributeur sur un banc, on l'a vu", () => {
    for (const id of MAP_IDS)
      for (const small of [true, false])
        for (const seed of [4, 5, 6]) for (const t of dress(id, small, new Rng(seed))) expect([0, 1.1, 3.4, 3.6, 5.1].some((z) => Math.abs(z - t.z) < 0.05), `${id}, ${PROPS[t.k]!.id} en ${t.x.toFixed(1)} ; ${t.y.toFixed(1)}, à ${t.z.toFixed(2)} m`).toBe(true);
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
    // Pas une grille qui donne dans une gaine : là, il faut tourner (passages.test.ts).
    const i = w.def.gates.findIndex((g) => g.kind === kind && g.along === "y" && !w.def.solids.some((s) => s.look === "gaine" && Math.abs(s.x - g.x) < s.hw + 1 && Math.abs(s.y - g.y) < s.hd + 0.6));
    const g = w.def.gates[i]!;
    clear(w, g.x, g.y, 5);
    put(w, slot, g.x - back, g.y, 0);
    return { i, g };
  };
  it("une grille arrête tout le monde ; dégagée, un voleur y rampe, un vigile non", () => {
    // Dans tout le lieu : en petite zone, celle-ci donne sur les coulisses, condamnées.
    const w = world(6);
    const [guard, thief] = [Team.Guard, Team.Thief].map((t) => w.actors.find((a) => a.team === t)!) as [World["actors"][0], World["actors"][0]];
    const { i, g } = at(w, "grille", thief.slot);
    run(w, 60, { [thief.slot]: go(0, Key.Duck) });
    expect(thief.body.x).toBeLessThan(g.x);
    run(w, 60, { [thief.slot]: aim(0, Key.Use) });
    expect(w.gates[i]).toBe(Gate.Open);
    run(w, 100, { [thief.slot]: go(0, Key.Duck) });
    expect(thief.body.x).toBeGreaterThan(g.x + 0.8);
    at(w, "grille", guard.slot);
    run(w, 100, { [guard.slot]: go(0, Key.Duck) });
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

describe("les objets de la manche", () => {
  it.each(MAP_IDS.flatMap((id) => [true, false].map((small) => [id, small] as const)))("%s, petite zone %s : trois pièces différentes à chaque manche, et toute la réserve sert", (id, small) => {
    const { def, nav } = loadMap(id, small);
    const { between, thief } = walksOf(def, nav);
    expect(Math.max(...thief, ...between.flat()), "toutes les vitrines s'atteignent").toBeLessThan(140);
    const rng = new Rng(4);
    const seen = new Set<number>();
    for (let k = 0; k < 200; k++) {
      const got = drawPlaces(def, 3, rng);
      expect(got, `tirage ${k}`).toHaveLength(3);
      expect(new Set(got.map((i) => roomOf(id, def.pool[i]!.x, def.pool[i]!.y))).size).toBe(3);
      expect(got, "rangées : leur ordre ne dit rien").toEqual([...got].sort((a, b) => a - b));
      got.forEach((x) => seen.add(x));
    }
    expect(seen.size, "toute la réserve sert").toBe(def.pool.length);
  });
  it.each(MAP_IDS.flatMap((id) => [true, false].map((small) => [id, small] as const)))("%s, petite zone %s : d'une vitrine, on va et on revient debout, vers les vigiles et vers les trois sorties", (id, small) => {
    const { def, nav } = loadMap(id, small);
    const upright = (a: Spot, b: Spot): boolean => {
      const p = nav.path(nav.at(a.x, a.y, a.z), nav.at(b.x, b.y, b.z), (n) => (nav.nodes[n]!.low ? 1e4 : 0));
      return !!p && !p.some((n) => nav.nodes[n]!.low);
    };
    for (const l of def.pool) {
      const f = before(l);
      expect([upright(def.guards[0]!, f), upright(f, def.guards[0]!), ...def.exits.map((e) => upright(f, e))], l.sign).toEqual([true, true, true, true, true]);
    }
  });
  it.each(MAP_IDS.flatMap((id) => [true, false].map((small) => [id, small] as const)))("%s, petite zone %s : aucun chemin de robot ne traverse un plancher", (id, small) => {
    const { def, nav, space } = loadMap(id, small);
    const wrong: string[] = [];
    for (const from of [...def.guards, ...def.thieves])
      for (const l of def.pool) {
        const p = nav.path(nav.at(from.x, from.y, from.z), nav.at(before(l).x, before(l).y, l.z)) ?? [];
        p.forEach((n, i) => {
          const [a, b] = [nav.nodes[p[i - 1] ?? n]!, nav.nodes[n]!];
          const [low, high] = a.z < b.z ? [a, b] : [b, a];
          // Par une échelle, le chemin va du pied au palier : c'est son affaire.
          if (def.ladders.some((q) => Math.hypot(q.x - low.x, q.y - low.y) < 1.4 && Math.abs(q.z1 - high.z) < 0.3)) return;
          if (high.z - low.z > 0.5 && space.ray(low.x, low.y, low.z + 0.4, low.x, low.y, high.z + 0.4, false) < high.z - low.z - 0.05) wrong.push(`${l.sign} : ${low.x.toFixed(1)} ; ${low.y.toFixed(1)}`);
        });
      }
    expect([...new Set(wrong)]).toEqual([]);
  });
  it("chaque vitrine se vide pour elle-même ; sortir le second objet gagne aussi la manche", () => {
    const w = world(3);
    const a = w.actors.find((x) => x.team === Team.Thief)!;
    settle(w, 1, 3);
    const p = w.prizes[1]!;
    const t = before(w.def.pool[3]!);
    w.things.forEach((x) => (x.k = -1));
    put(w, w.actors.find((x) => x.team === Team.Guard)!.slot, 3, 10);
    put(w, a.slot, t.x, t.y);
    run(w, 90, { [a.slot]: aim(1.5, Key.Use) });
    expect([w.prizes[0]!.work > 0, p.work > 0]).toEqual([false, true]);
    run(w, 430, { [a.slot]: aim(1.5, Key.Use) });
    expect([w.prizes[0]!.st, p.st, p.by]).toEqual([Prize.Home, Prize.Carried, a.slot]);
    w.exit = 0;
    const out = w.def.exits[0]!;
    put(w, a.slot, out.x, out.y);
    run(w, 2, {});
    expect(w.results.at(-1)).toMatchObject({ won: 0, how: How.Out });
  });
  it("le vigile à portée d'oreille apprend quelle vitrine on force, celui qui est trop loin, non", () => {
    const told = (x: number, y: number, out = false): boolean => {
      const w = world(3);
      const a = w.actors.find((q) => q.team === Team.Thief)!;
      const g = w.actors.find((q) => q.team === Team.Guard)!;
      const t = before(w.def.pool[0]!);
      w.things.forEach((q) => (q.k = -1));
      put(w, a.slot, t.x, t.y);
      put(w, g.slot, x, y);
      if (out) hurt(w, g, null, 999);
      w.events.length = 0;
      run(w, 90, { [a.slot]: aim(1.5, Key.Use) });
      return w.events.some((e) => e.e === "alert" && e.n === 3 && e.to === 10 + g.slot && Math.hypot(e.x - w.def.pool[0]!.x, e.y - w.def.pool[0]!.y) < 0.1);
    };
    expect([told(14, 24), told(23, 38)]).toEqual([true, false]);
    expect(told(14, 24, true), "assommé, il l'apprend aussi").toBe(true);
  });
});

describe("la lumière qu'on éteint", () => {
  /** Vigile et voleur dans la grande salle, l'interrupteur du mur ouest entre les deux. */
  const room = (): { w: World; at: { x: number; y: number; z: number; dir: number }; k: number } => {
    const w = world(2);
    const k = w.def.switches.findIndex((s) => w.def.zones[s.zone]!.name === "salle");
    clear(w, 17, 14, 12);
    return { w, at: w.def.switches[k]!, k };
  };
  it("un jeton lancé sur l'interrupteur l'actionne ; à côté, il tinte seulement", () => {
    const { w, at } = room();
    const zone = (at as unknown as { zone: number }).zone;
    put(w, 0, 3, 24);
    put(w, 1, at.x + 6, at.y, Math.PI);
    const pitch = (up: number): number => Math.atan2(at.z + 1.35 + up - (w.actors[1]!.body.z + 1.55), 6);
    run(w, 1, { 1: aim(Math.PI, Key.Drop, pitch(1.2)) });
    expect(w.zoneOn[zone]).toBe(1);
    w.actors[1]!.body.cdToss = 0;
    run(w, 1, { 1: aim(Math.PI, 0) });
    run(w, 1, { 1: aim(Math.PI, Key.Drop, pitch(0)) });
    expect(w.zoneOn[zone]).toBe(0);
  });
  it("le vigile qui a la salle sous les yeux sait quel interrupteur ; celui d'une autre pièce, non", () => {
    const told = (x: number, y: number): boolean => {
      const { w, at, k } = room();
      put(w, 0, x, y);
      put(w, 1, at.x + 0.7, at.y, Math.PI);
      w.events.length = 0;
      run(w, 30, { 1: aim(Math.PI, Key.Use) });
      expect(w.zoneOn[w.def.switches[k]!.zone], "éteinte").toBe(0);
      return w.events.some((e) => e.e === "alert" && e.n === 2 && e.to === 10 && e.x === at.x);
    };
    expect(told(26, 20)).toBe(true);
    expect(told(30, 5)).toBe(false);
  });
  it("à deux, une vitrine cède deux fois plus vite ; à trois, pas davantage", () => {
    const after = (n: number): number => {
      const w = world(6);
      const t = before(w.def.pool[w.prizes[0]!.at]!);
      const thieves = w.actors.filter((a) => a.team === Team.Thief).slice(0, n);
      w.actors.filter((a) => a.team === Team.Guard).forEach((g, i) => put(w, g.slot, 3 + i, 14));
      thieves.forEach((a, i) => put(w, a.slot, t.x + (i - 1) * 0.1, t.y));
      run(w, 60, Object.fromEntries(thieves.map((a) => [a.slot, aim(1.5, Key.Use)])));
      return w.prizes[0]!.work;
    };
    const [one, two, three] = [after(1), after(2), after(3)] as [number, number, number];
    expect(one).toBeGreaterThan(0);
    expect(two / one).toBeCloseTo(2, 1);
    expect(three / one).toBeCloseTo(2, 1);
  });
  it("un objet renvoyé se reprend deux fois plus vite", () => {
    const w = world(2);
    const t = before(w.def.pool[0]!);
    put(w, 0, 3, 24);
    const time = (): number => {
      put(w, 1, t.x, t.y);
      Object.assign(w.prizes[0]!, { st: Prize.Home, work: 0, by: -1 });
      w.actors[1]!.bag = false;
      retask(w);
      // Lâcher la touche, puis la reprendre.
      run(w, 2, { 1: aim(1.5) });
      for (let n = 1; n < 900; n++) if ((run(w, 1, { 1: aim(1.5, Key.Use) }), w.prizes[0]!.st === Prize.Carried)) return n;
      return Infinity;
    };
    const [first, again] = [time(), time()];
    expect(again).toBeLessThan(first * 0.6);
  });
});

describe("les sorties", () => {
  /** Un voleur qui a le butin, la minute passée ; il se tient devant cette sortie. */
  const ready = (humans = 3): { w: World; thieves: World["actors"]; at: (slot: number, i: number) => void } => {
    const w = world(humans);
    w.things.forEach((t) => (t.k = -1));
    const thieves = w.actors.filter((a) => a.team === Team.Thief);
    // Le vigile à l'étage, loin des trois : son badge ne compte pas ici.
    put(w, w.actors.find((a) => a.team === Team.Guard)!.slot, 40, 27, 0, { z: 3.6 });
    Object.assign(w, { fled: 1, openAt: w.tick });
    retask(w);
    return { w, thieves, at: (slot, i) => put(w, slot, w.def.exits[i]!.x, w.def.exits[i]!.y, 0, { z: w.def.exits[i]!.z }) };
  };
  const press = (slot: number): Record<number, Input> => ({ [slot]: aim(0, Key.Use) });

  it("les voleurs ouvrent celle qu'ils veulent, une seule à la fois : en ouvrir une autre referme la première", () => {
    for (const i of [0, 1, 2]) {
      const { w, thieves, at } = ready();
      const [a] = thieves;
      at(a!.slot, i);
      run(w, RYTHME.forcer * 60 - 20, press(a!.slot));
      expect(w.exit, "pas encore").toBe(-1);
      run(w, 25, press(a!.slot));
      expect(exitsOf(w)).toEqual([i]);
      expect(w.events.filter((e) => e.e === "opened").map((e) => [e.n, e.to]), "tout le monde l'apprend").toEqual([[i, 0]]);
      const j = (i + 1) % 3;
      run(w, 2, {});
      at(a!.slot, j);
      run(w, RYTHME.forcer * 60 + 5, press(a!.slot));
      expect(exitsOf(w)).toEqual([j]);
      expect(w.bolts[i], "refermée, serrure neuve").toEqual({ work: 0, near: 0 });
      // Le butin ne passe que par celle qui est ouverte.
      Object.assign(w.prizes[0]!, { st: Prize.Carried, by: a!.slot });
      a!.bag = true;
      at(a!.slot, i);
      run(w, 30, {});
      expect(w.results).toHaveLength(0);
      at(a!.slot, j);
      run(w, 2, {});
      expect(w.results[0]).toMatchObject({ won: 0, how: How.Out });
    }
  });
  it("à deux, elle cède deux fois plus vite ; le travail fait reste fait ; un vigile n'y peut rien", () => {
    const { w, thieves, at } = ready();
    const [a, b] = thieves as [World["actors"][0], World["actors"][0]];
    at(a.slot, 0);
    run(w, 60, press(a.slot));
    const one = w.bolts[0]!.work;
    run(w, 30, {});
    expect(w.bolts[0]!.work).toBe(one);
    at(b.slot, 0);
    run(w, 60, { ...press(a.slot), ...press(b.slot) });
    expect((w.bolts[0]!.work - one) / one).toBeCloseTo(2, 1);
    const g = w.actors.find((x) => x.team === Team.Guard)!;
    const { w: q, at: put2 } = ready();
    put2(g.slot, 1);
    run(q, 300, press(g.slot));
    expect(q.bolts[1]!.work).toBe(0);
  });
  it("avant la minute, elles ne se forcent pas, et le geste n'est même pas proposé", () => {
    const { w, thieves, at } = ready();
    w.openAt = w.tick + 600;
    retask(w);
    at(thieves[0]!.slot, 0);
    run(w, 300, press(thieves[0]!.slot));
    expect([w.bolts[0]!.work, w.exit, thieves[0]!.body.st]).toEqual([0, -1, St.Free]);
    run(w, 302, {});
    expect(w.events.filter((e) => e.e === "ready")).toHaveLength(1);
    run(w, 60, press(thieves[0]!.slot));
    expect(w.bolts[0]!.work).toBeGreaterThan(0);
  });
});

describe("le retour", () => {
  it("personne n'attend plus de quinze secondes, quels que soient le lieu, la zone et le nombre de joueurs", () => {
    for (const map of MAP_IDS)
      for (const humans of [2, 3, 4, 5, 6]) {
        const w = world(humans, { map });
        for (const a of w.actors) a.bot = null;
        const all = [...w.actors];
        for (const a of all) (a.safe = 0), hurt(w, a, null, 999);
        expect(all.every((a) => a.body.st === St.Down)).toBe(true);
        run(w, 15 * 60 + 1, {});
        expect(all.map((a) => a.body.st === St.Down), `${map}, ${humans} joueurs`).toEqual(all.map(() => false));
      }
    // Quinze manches de quinze secondes : trois secondes et demie de calcul, plus sur une machine chargée.
  }, 20_000);
});

describe("une manche trop calme", () => {
  it("au bout de 35 secondes sans se croiser, les lampes autour de la cible clignotent, lâchent douze secondes, puis reviennent", () => {
    const w = world(2);
    w.met = w.tick;
    run(w, FADE.after - 30, {});
    expect(heard(w, "fade")).toBe(false);
    run(w, 60 + FADE.warn, {});
    expect(w.events.filter((e) => e.e === "fade").map((e) => e.n)).toEqual([0, 1]);
    // Autour de l'un des objets de la manche.
    const at = w.def.pool[w.fadeAt]!;
    expect(w.prizes.map((p) => p.at)).toContain(w.fadeAt);
    const near = w.def.lamps.findIndex((l) => Math.hypot(l.x - at.x, l.y - at.y) < FADE.r);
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

describe("un corps allongé", () => {
  /** Un tir à hauteur de cuisse, en travers du voleur, décalé de `off` mètres le long de son corps. */
  const shot = (st: number, off: number): boolean => {
    bareStreet();
    const w = world(2, { map: "rue" });
    clear(w, 18, 11, 9);
    lamps(w, true);
    put(w, 1, 18, 11, Math.PI / 2, { st, t: 1 });
    put(w, 0, 14, 11 + off, 0);
    for (let i = 0; i < 3; i++) record(w);
    const hp = w.actors[1]!.hp;
    playInput(w, 0, aim(0, Key.Main, -Math.atan2(1.05, 4)), w.tick);
    return w.actors[1]!.hp < hp;
  };
  it("en glissade, les jambes se touchent autant que le buste ; debout, à côté, c'est raté", () => {
    expect([shot(St.Free, 0), shot(St.Free, -0.55)]).toEqual([true, false]);
    expect([shot(St.Slide, 0), shot(St.Slide, -0.55), shot(St.Slide, 0.55), shot(St.Slide, 1)]).toEqual([true, true, true, false]);
  });
});

describe("la préparation", () => {
  it("personne ne bouge : la manche part de l'arrivée de chacun", () => {
    const w = createWorld(["a", "b"].map((id) => ({ id, name: id, color: 0 })), { ...SET, map: "rue" }, 3);
    const from = w.actors.map((a) => [a.body.x, a.body.y]);
    while (w.phase === Phase.Brief) {
      for (const a of w.actors) if (!a.bot) playInput(w, a.slot, go(0), w.tick);
      stepWorld(w);
    }
    expect(w.actors.map((a) => [a.body.x, a.body.y])).toEqual(from);
  });
});
