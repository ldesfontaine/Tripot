import { afterEach, describe, expect, it } from "vitest";
import { readSnapshot, writePacket } from "../../net/wire.js";
import { Key, St, Team, newBody, toTurn, type Input } from "./body.js";
import { CLASSES, Cls } from "./classes.js";
import { HeistSettingsSchema } from "./definition.js";
import { exitsOf, readExits, yields } from "./exits.js";
import { facesOf, guards, ledsOf } from "./locks.js";
import { before, type MapDef } from "./maps.js";
import { AT_ACTORS, HeistHost } from "./net.js";
import { Rng } from "./rng.js";
import { RYTHME, fallCost, smallFor } from "./rythme.js";
import { How, Phase, Prize, canSee, createWorld, hurt, playInput, record, startRound, stepWorld, type Actor, type World } from "./sim.js";
import { AT_LOCKS, AT_PRIZES, EVENT_NAMES, Look, PRIZE_W, Viewer, lookOf, rowsFor } from "./table.js";

/*
 * Le rythme, règle par règle : ce qu'elle change, et ce qu'on retrouve en la coupant dans rythme.ts. Une règle se coupe en changeant un chiffre,
 * sans toucher aux autres.
 */

const NOW = { ...RYTHME };
/** Coupe une règle, ou change un chiffre, le temps d'un essai. */
const set = (o: Partial<typeof RYTHME>): void => void Object.assign(RYTHME, o);
afterEach(() => set(NOW));

const none: Input = { b: 0, dir: 0, yaw: 0, pitch: 0 };
const go = (a: number, b = 0): Input => ({ b: Key.Move | b, dir: Math.round((a / (2 * Math.PI)) * 256) & 255, yaw: toTurn(a), pitch: 0 });
const aim = (a: number, b = 0): Input => ({ b, dir: 0, yaw: toTurn(a), pitch: 0 });

/** Un couloir du casino, vidé de ses meubles : on y marche tout droit vers l'est. */
const LANE = 8.8;
interface Table {
  w: World;
  guard: Actor;
  thief: Actor;
}
function table(humans = 2, map: MapDef["id"] = "casino"): Table {
  const w = createWorld(Array.from({ length: humans }, (_, i) => ({ id: `p${i}`, name: "", color: 0 })), { maxPlayers: 6, map, rounds: 2, roundSec: 600 }, 5);
  Object.assign(w, { phase: Phase.Play, phaseEnd: w.tick + 600 * 60, eventAt: 1e9, met: 1e9 });
  for (const t of w.things) t.k = -1;
  for (const a of w.actors) {
    a.body = Object.assign(newBody(a.team === Team.Guard ? Cls.Tireur : Cls.Technicien), { x: a.body.x, y: a.body.y, z: a.body.z });
    a.hp = CLASSES[a.body.cls]!.hp;
  }
  return { w, guard: w.actors.find((a) => a.team === Team.Guard)!, thief: w.actors.find((a) => a.team === Team.Thief)! };
}
function put(w: World, a: Actor, x: number, y: number, face = 0): void {
  Object.assign(a.body, { x, y, z: 0, vx: 0, vy: 0, vz: 0, k: -1, st: St.Free, t: 0, face, lamp: 0 });
  a.aim = aim(face);
  a.safe = 0;
  record(w);
}
function run(w: World, n: number, inputs: Record<number, Input> = {}): void {
  for (let i = 0; i < n; i++) {
    for (const a of w.actors) playInput(w, a.slot, inputs[a.slot] ?? { ...none, yaw: a.aim.yaw }, w.tick);
    stepWorld(w);
  }
}
function dark(w: World): void {
  w.zoneOn.fill(0);
  w.cut = true;
  w.broken.fill(1);
  w.light.lamps.fill(0);
}
const give = (w: World, a: Actor): void => void (Object.assign(w.prizes[0]!, { st: Prize.Carried, by: a.slot }), (a.bag = true));
/** Le vol d'un objet, à la main, jusqu'au bout. */
function steal({ w, guard, thief }: Table): void {
  const good = w.prizes.find((q) => !q.bare)!;
  const p = w.def.pool[good.at]!;
  const t = before(p);
  put(w, guard, 3, 24);
  put(w, thief, t.x, t.y);
  thief.body.z = p.z;
  for (let n = 0; n < 1500 && good.st !== Prize.Carried; n++) run(w, 1, { [thief.slot]: aim(p.dir + Math.PI, Key.Use) });
  expect(good.st).toBe(Prize.Carried);
}

describe("1. une montre à la place des vies", () => {
  const fall = (w: World, thief: Actor): number => {
    const left = w.phaseEnd - w.tick;
    thief.safe = 0;
    hurt(w, thief, null, 999);
    return (left - (w.phaseEnd - w.tick)) / 60;
  };
  it("une chute retire du temps à l'équipe, d'autant moins qu'elle est nombreuse", () => {
    const got = [2, 3, 4, 5, 6].map((n) => {
      const { w, thief } = table(n);
      return [w.actors.filter((a) => a.team === Team.Thief).length, fall(w, thief)];
    });
    expect(got).toEqual(got.map(([n]) => [n, RYTHME.chute![n! - 1]]));
    expect(new Set(got.map(([n]) => n)).size, "plusieurs tailles d'équipe").toBeGreaterThan(2);
    expect([1, 2, 3, 4, 5].map(fallCost)).toEqual([40, 28, 22, 18, 18]);
  });
  it("tout le monde revient, autant de fois qu'il tombe, après la même attente ; seule la montre finit la manche", () => {
    const { w, thief, guard } = table();
    put(w, guard, 3, 24);
    for (let n = 0; n < 9; n++) {
      fall(w, thief);
      expect(w.phase).toBe(Phase.Play);
      let wait = 0;
      while (thief.body.st === St.Down && wait < 3000) run(w, 1), wait++;
      expect(Math.abs(wait / 60 - RYTHME.retourVoleur!)).toBeLessThan(0.2);
      // Dehors, au pied du mur : pas au bout de la rue.
      expect(Math.min(...w.def.backs.map((b) => Math.hypot(b.x - thief.body.x, b.y - thief.body.y)))).toBeLessThan(0.1);
    }
    // Neuf fois quarante secondes, et neuf attentes.
    expect((w.phaseEnd - w.tick) / 60).toBeCloseTo(600 - 9 * 40 - 9 * RYTHME.retourVoleur!, -0.5);
    run(w, w.phaseEnd - w.tick + 1);
    expect(w.results[0]).toMatchObject({ won: 1, how: How.Time });
  });
  it("une chute ne vide jamais la montre d'un coup : il reste dix secondes, si on les avait", () => {
    const left = (sec: number): number => {
      const { w, thief } = table();
      w.phaseEnd = w.tick + sec * 60;
      fall(w, thief);
      return (w.phaseEnd - w.tick) / 60;
    };
    expect([left(30), left(10), left(6), left(100)]).toEqual([10, 10, 6, 60]);
  });
  it("coupée, on retrouve les vies : la montre ne bouge pas, et la dernière chute finit la manche", () => {
    set({ chute: null });
    const { w, thief } = table();
    expect(w.livesMax).toBeGreaterThan(2);
    expect(fall(w, thief)).toBe(0);
    expect(w.lives).toBe(w.livesMax - 1);
    w.lives = 0;
    run(w, 1);
    expect(w.results[0]).toMatchObject({ won: 1, how: How.Wiped });
  });
  it("la durée proposée est celle de rythme.ts ; une salle d'avant, réglée sur trois minutes, la prend aussi", () => {
    expect([{}, { roundSec: 180 }, { roundSec: 300 }].map((v) => HeistSettingsSchema.parse(v).roundSec)).toEqual([RYTHME.duree, RYTHME.duree, 300]);
  });
});

const codec = { write: (w: import("../../binary.js").ByteWriter, i: Input) => void w.u16(i.b).u8(i.dir).u16(i.yaw).u16(i.pitch), read: (): Input => { throw new Error(); } };

describe("2. trois pièces, une seule bonne", () => {
  /** Ce qu'un voleur reçoit, octet pour octet, pendant `sec` secondes d'une vraie partie en réseau, si la bonne est la `good`-ième. */
  const wire = (good: number, sec: number, set?: (w: World) => void): { bytes: string[]; looks: number[][]; found: number } => {
    const host = new HeistHost([{ id: "g", name: "G", color: 0 }, { id: "v", name: "V", color: 0 }], { maxPlayers: 6, map: "casino", rounds: 4, roundSec: 600 }, 4);
    const w = host.world;
    w.prizes.forEach((p, i) => (p.bare = i !== good));
    // Ce que fait le vigile n'est pas la question : le même départ dans les trois cas, loin du voleur.
    put(w, w.actors[0]!, 40, 14);
    Object.assign(w, { phase: Phase.Play, phaseEnd: 1e9, eventAt: 1e9 });
    set?.(w);
    const kept = new Map<number, import("../../net/rows.js").Rows>();
    const bytes: string[] = [];
    const looks: number[][] = [];
    let [ack, found] = [0, 0];
    for (let t = 0; t < sec * 60; t++) {
      for (const id of ["g", "v"]) host.input(id, writePacket(codec, { page: 1, ack: id === "v" ? ack : 0, commands: [{ seq: t + 1, view: Math.max(0, t - 9), input: none }] }));
      host.step();
      const raw = host.snapshotFor("v");
      if (!raw) continue;
      const s = readSnapshot(raw, (k) => kept.get(k))!;
      kept.set(s.tick, s.rows);
      ack = s.tick;
      bytes.push([...raw].join(" "));
      looks.push([0, 1, 2].map((i) => lookOf(s.rows[AT_PRIZES]![i * PRIZE_W + 6]!)));
      found += s.events.filter((e) => EVENT_NAMES[e.event.kind] === "found").length;
    }
    return { bytes, looks, found };
  };
  it("tant qu'aucun voleur n'a vu une vitrine, le serveur leur envoie les mêmes octets, quelle que soit la bonne", () => {
    // Assez longtemps pour que les lampes faiblissent autour de l'une des trois : elles non plus ne doivent rien dire.
    const all = [0, 1, 2].map((good) => wire(good, 45, (w) => (w.met = w.tick)));
    expect(all[0]!.bytes.length).toBeGreaterThan(500);
    expect(all[1]!.bytes).toEqual(all[0]!.bytes);
    expect(all[2]!.bytes).toEqual(all[0]!.bytes);
    expect(all[0]!.looks.flat().every((l) => l === Look.Unknown)).toBe(true);
  }, 30_000);
  it("un voleur qui en a une sous les yeux l'apprend, et tout son camp avec lui ; à travers un mur, non", () => {
    const see = (dx: number, good: boolean): [number[], number, number] => {
      const { w, thief, guard } = table(3);
      const mate = w.actors.find((a) => a.team === Team.Thief && a !== thief)!;
      put(w, guard, 3, 24);
      const p = w.prizes[0]!;
      const l = w.def.pool[p.at]!;
      w.prizes.forEach((q, i) => (q.bare = (i === 0) !== good));
      const f = before(l);
      const far = 0.85 + dx;
      put(w, thief, l.x + Math.cos(l.dir) * far, l.y + Math.sin(l.dir) * far, l.dir + Math.PI);
      put(w, mate, 40, 14);
      expect(f.z).toBe(0);
      w.events.length = 0;
      run(w, 12);
      const row = rowsFor(w, mate.slot, new Viewer(new Rng(1)))[AT_PRIZES]!;
      return [[0, 1, 2].map((i) => lookOf(row[i * PRIZE_W + 6]!)), w.events.filter((e) => e.e === "found").length, w.events.find((e) => e.e === "found")?.n ?? -1];
    };
    expect(see(0.5, true)).toEqual([[Look.Full, 0, 0], 1, 1]);
    expect(see(0.5, false)).toEqual([[Look.Bare, 0, 0], 1, 0]);
    // Derrière elle, il y a un mur ou une cloison : à vingt mètres, il ne sait rien.
    expect(see(20, true)[0]).toEqual([0, 0, 0]);
  });
  it("les vigiles savent dès le départ laquelle est la bonne ; une vitrine vide ne se force pas", () => {
    const { w, guard, thief } = table();
    const row = rowsFor(w, guard.slot, new Viewer(new Rng(1)))[AT_PRIZES]!;
    expect(w.prizes.map((p) => (p.bare ? Look.Bare : Look.Full))).toEqual([0, 1, 2].map((i) => lookOf(row[i * PRIZE_W + 6]!)));
    expect(w.prizes.filter((p) => !p.bare)).toHaveLength(1);
    const bare = w.prizes.find((p) => p.bare)!;
    const l = w.def.pool[bare.at]!;
    put(w, guard, 40, 14);
    put(w, thief, before(l).x, before(l).y);
    run(w, 400, { [thief.slot]: aim(l.dir + Math.PI, Key.Use) });
    expect([bare.work, bare.st, thief.bag]).toEqual([0, Prize.Home, false]);
  });
  it("la bonne est au hasard parmi les trois, sans lien avec la manche d'avant ; au vol, les trois sont connues", () => {
    const rank = [0, 0, 0];
    let same = 0;
    for (let seed = 1; seed <= 90; seed++) {
      const w = createWorld(["a", "b"].map((id) => ({ id, name: id, color: 0 })), { maxPlayers: 6, map: "casino", rounds: 2, roundSec: 600 }, seed * 7919);
      const at = w.prizes.find((p) => !p.bare)!.at;
      rank[w.prizes.findIndex((p) => !p.bare)]!++;
      startRound(w, 1);
      if (w.prizes.find((p) => !p.bare)!.at === at) same++;
    }
    for (const n of rank) expect(n).toBeGreaterThan(17);
    // Casino, petite zone : quatre vitrines dans trois pièces, la même revient plus d'une fois sur cinq. Ne jamais la revoir en éliminerait une.
    expect(same).toBeGreaterThan(9);
    const t = table();
    steal(t);
    expect(t.w.prizes.every((p) => p.seen)).toBe(true);
  });
  it("le nombre de pièces et d'objets se change dans rythme.ts", () => {
    set({ pieces: 4, objets: { petite: 2, grande: 1 } });
    const count = (n: number): [number, number] => [table(n, "rue").w.prizes.length, table(n, "rue").w.prizes.filter((p) => !p.bare).length];
    expect([count(2), count(4)]).toEqual([[4, 2], [4, 1]]);
  });
});

describe("3. une minute pour disparaître", () => {
  it("le vol la lance ; au bout, les sorties se forcent, et personne ne sait encore laquelle s'ouvrira", () => {
    const t = table();
    const { w, thief, guard } = t;
    steal(t);
    put(w, thief, 23, 20.8);
    const told = (a: Actor) => readExits(rowsFor(w, a.slot, new Viewer(new Rng(1)))[0]![4]!);
    for (const a of [thief, guard]) expect(told(a)).toEqual({ exit: -1, fled: true, shut: 60 });
    w.events.length = 0;
    run(w, RYTHME.disparaitre * 60 - 5);
    expect([yields(w), w.events.some((e) => e.e === "ready")]).toEqual([false, false]);
    run(w, 6);
    expect([yields(w), w.events.filter((e) => e.e === "ready").length, exitsOf(w)]).toEqual([true, 1, []]);
    for (const a of [thief, guard]) expect(told(a)).toEqual({ exit: -1, fled: true, shut: 0 });
  });
  it("il reste toujours de quoi sortir : un vol de dernière seconde rallonge la montre", () => {
    const t = table();
    t.w.phaseEnd = t.w.tick + 900;
    steal(t);
    expect((t.w.phaseEnd - t.w.tick) / 60).toBeGreaterThan(100);
  });
  it("coupée, les sorties se forcent dès le vol", () => {
    set({ disparaitre: 0 });
    const t = table();
    steal(t);
    run(t.w, 1);
    expect(yields(t.w)).toBe(true);
  });
});

describe("4. le badge du vigile", () => {
  /** Un vigile planté là ; les voyants de la première vitrine au fil des secondes. */
  const watch = (x: number, y: number, sec: number, o: { w?: World; move?: (w: World, g: Actor, t: number) => void } = {}): number[] => {
    const t = table();
    const { guard, thief } = t;
    const w = o.w ?? t.w;
    put(w, thief, 40, 14);
    put(w, guard, x, y);
    const out: number[] = [];
    for (let s = 0; s < sec; s++) {
      o.move?.(w, guard, s);
      run(w, 60);
      out.push(ledsOf(w.prizes[0]!));
    }
    return out;
  };
  /** Un pas devant la première vitrine de la manche. */
  const spot = (): { x: number; y: number; dir: number } => {
    const { w } = table();
    const l = w.def.pool[w.prizes[0]!.at]!;
    return { x: l.x + Math.cos(l.dir) * 2, y: l.y + Math.sin(l.dir) * 2, dir: l.dir };
  };
  it("rester à côté allume un voyant à dix secondes, un deuxième à vingt, jamais le troisième ; s'éloigner les éteint", () => {
    const { x, y } = spot();
    const on = watch(x, y, 60);
    expect([on[8], on[10], on[18], on[20], on[59]]).toEqual([0, 1, 1, 2, 2]);
    const off = watch(x, y, 40, { move: (w, g, s) => s === 25 && put(w, g, 40, 24) });
    expect([off[24], off[27], off[31], off[38]]).toEqual([2, 1, 0, 0]);
  });
  it("deux voyants : la serrure cède en un tiers du temps, et le vol fait reste fait", () => {
    const time = (near: number): number => {
      const { w, guard, thief } = table();
      put(w, guard, 40, 14);
      const p = w.prizes.find((q) => !q.bare)!;
      const l = w.def.pool[p.at]!;
      thief.body = newBody(Cls.Ombre);
      put(w, thief, before(l).x, before(l).y);
      for (let n = 1; n < 900; n++) {
        p.near = near;
        run(w, 1, { [thief.slot]: aim(l.dir + Math.PI, Key.Use) });
        if (p.st === Prize.Carried) return n / 60;
      }
      return Infinity;
    };
    expect([0, 600, 1200].map((n) => Math.round(time(n) * 10) / 10)).toEqual([4, 2.7, 1.3]);
  });
  it("se tenir juste assez loin, la vitrine sous les yeux, ne contourne rien ; derrière un mur, on ne la garde pas", () => {
    const { w } = table();
    const l = w.def.pool[w.prizes[0]!.at]!;
    // Voir la serrure, ou les mains de qui la forcerait.
    const hands = [1, -1].map((k) => ({ x: l.x + Math.cos(l.dir) * 0.85 * k, y: l.y + Math.sin(l.dir) * 0.85 * k, z: l.z + 1.2 }));
    const sees = (x: number, y: number): boolean => [...facesOf(l), ...hands].some((p) => w.space.sees(x, y, 1.55, p.x, p.y, p.z));
    let [near, hid] = [0, 0];
    for (let a = 0; a < 32; a++)
      for (const d of [5, 8, 11, 15, 20]) {
        const [x, y] = [l.x + Math.cos((a / 16) * Math.PI) * d, l.y + Math.sin((a / 16) * Math.PI) * d];
        if (x < 1 || y < 1 || x > 45 || y > 27) continue;
        const g = { body: Object.assign(newBody(Cls.Tireur), { x, y }), team: Team.Guard, gone: false } as Actor;
        expect(guards(w, g, l), `${x.toFixed(1)} ; ${y.toFixed(1)}`).toBe(sees(x, y));
        sees(x, y) ? near++ : hid++;
      }
    expect([near > 5, hid > 5]).toEqual([true, true]);
    // Plus loin que le temps de la forcer, il n'arriverait pas à temps : il ne la garde plus.
    const far = { body: Object.assign(newBody(Cls.Tireur), { x: l.x + 23, y: l.y }), team: Team.Guard, gone: false } as Actor;
    expect(guards(w, far, l)).toBe(false);
  });
  it("deux vigiles qui se relaient ne remettent rien à zéro", () => {
    const { w, thief } = table(4);
    const [a, b] = w.actors.filter((g) => g.team === Team.Guard) as [Actor, Actor];
    const l = w.def.pool[w.prizes[0]!.at]!;
    put(w, thief, 40, 34);
    // Huit secondes chacun, l'autre au loin.
    for (let k = 0; k < 4; k++) {
      put(w, k % 2 ? a : b, 40, 34);
      put(w, k % 2 ? b : a, l.x + Math.cos(l.dir) * 2, l.y + Math.sin(l.dir) * 2);
      run(w, 480);
    }
    expect(ledsOf(w.prizes[0]!)).toBe(2);
  });
  it("seul, un vigile peut passer la moitié de son temps devant sans qu'un voyant tienne", () => {
    const { x, y } = spot();
    // Neuf secondes devant, neuf ailleurs.
    const on = watch(x, y, 120, { move: (w, g, s) => s % 9 === 0 && ((s / 9) % 2 ? put(w, g, 40, 24) : put(w, g, x, y)) });
    expect(Math.max(...on)).toBe(0);
  });
  it("une vitrine vide s'allume comme la bonne ; les sorties aussi, mais seulement après le vol", () => {
    const { w, guard, thief } = table();
    put(w, thief, 40, 14);
    w.prizes.forEach((p, i) => (p.bare = i === 0));
    const l = w.def.pool[w.prizes[0]!.at]!;
    put(w, guard, l.x + Math.cos(l.dir) * 2, l.y + Math.sin(l.dir) * 2);
    run(w, 700);
    expect(ledsOf(w.prizes[0]!)).toBe(1);
    const e = w.def.exits[0]!;
    put(w, guard, e.x, e.y);
    run(w, 700);
    expect(ledsOf(w.bolts[0]!)).toBe(0);
    Object.assign(w, { fled: w.tick, openAt: w.tick + 3000 });
    run(w, 1300);
    expect(w.bolts.map(ledsOf)).toEqual([2, 0, 0]);
  });
  it("un voyant ne s'apprend qu'en le voyant", () => {
    const { w, guard, thief } = table();
    const l = w.def.pool[w.prizes[0]!.at]!;
    put(w, guard, l.x + Math.cos(l.dir) * 2, l.y + Math.sin(l.dir) * 2);
    put(w, thief, 40, 14);
    const mind = new Viewer(new Rng(1));
    const lit = (): number => rowsFor(w, thief.slot, mind)[AT_LOCKS]![0]!;
    lit();
    run(w, 1300);
    expect([ledsOf(w.prizes[0]!), lit()]).toEqual([2, 0]);
    put(w, thief, l.x + Math.cos(l.dir) * 3, l.y + Math.sin(l.dir) * 3, l.dir + Math.PI);
    expect(lit()).toBe(2);
  });
  it("coupé, rester ne change rien", () => {
    set({ badge: null });
    const { x, y } = spot();
    expect(Math.max(...watch(x, y, 30))).toBe(0);
  });
});

describe("5. doucement, on n'existe pas", () => {
  /** Le voleur passe à cette allure, dans le noir ; d'où le vigile le devine-t-il ? */
  const reach = (keys: number | null, bag = false): number => {
    const { w, guard, thief } = table();
    dark(w);
    let far = 0;
    for (let d = 0.8; d < 12; d += 0.2) {
      put(w, guard, 14, LANE);
      put(w, thief, 24, LANE);
      if (bag) give(w, thief);
      run(w, 14, keys === null ? {} : { [thief.slot]: go(0, keys) });
      put(w, guard, thief.body.x - d, LANE);
      thief.lit = 0;
      if (canSee(w, guard, thief)) far = d;
    }
    return far;
  };
  it("dans le noir, un vigile devine de près qui s'arrête, d'un peu plus loin qui marche, de loin qui court", () => {
    expect([reach(null), reach(Key.Walk), reach(0)].map((d) => Math.round(d * 5) / 5)).toEqual([1.2, 2.4, 6.8]);
  });
  it("l'objet volé ne trahit que celui qui court", () => {
    expect([reach(null, true), reach(Key.Walk, true)].map((d) => Math.round(d * 5) / 5)).toEqual([1.2, 2.4]);
    expect(reach(0, true)).toBeGreaterThan(7.5);
  });
  it("il ne tinte et ne luit que si l'on court ; s'arrêter ne remet pas le compte à zéro", () => {
    const rings = (keys: number | null): { n: number; glow: boolean } => {
      const { w, guard, thief } = table();
      put(w, guard, 3, 24);
      give(w, thief);
      let [n, glow] = [0, false];
      for (let k = 0; k < 12; k++) {
        put(w, thief, 14, LANE);
        w.events.length = 0;
        run(w, 60, keys === null ? {} : { [thief.slot]: go(0, keys) });
        n += w.events.filter((e) => e.e === "noise" && e.n === 5).length;
        glow ||= w.light.flashes.length > 0;
      }
      return { n, glow };
    };
    expect([rings(null), rings(Key.Walk)]).toEqual([{ n: 0, glow: false }, { n: 0, glow: false }]);
    const loud = rings(0);
    expect(loud.glow).toBe(true);
    expect(loud.n).toBeGreaterThanOrEqual(2);
    set({ silence: false });
    expect(rings(null)).toMatchObject({ n: loud.n, glow: true });
  });
  it("une course s'entend à dix-huit mètres, la marche discrète de nulle part", () => {
    const heard = (keys: number, d: number): boolean => {
      const { w, guard, thief } = table(2, "metro");
      put(w, thief, 20, 20);
      put(w, guard, 20 + d, 20);
      w.events.length = 0;
      for (let k = 0; k < 4; k++) put(w, thief, 20, 20), run(w, 40, { [thief.slot]: go(Math.PI / 2 - Math.PI, keys) });
      return w.events.some((e) => e.e === "noise" && e.n === 0 && e.to === 10 + guard.slot);
    };
    expect([heard(0, 16), heard(0, 22), heard(Key.Walk, 5)]).toEqual([true, false, false]);
    set({ course: 13 });
    expect(heard(0, 16)).toBe(false);
  });

  /** Une vraie partie en réseau : ce que le vigile reçoit pendant cinq secondes, octet pour octet. */
  const wire = (o: { there: boolean; keys?: number; bag?: boolean; d?: number }): { bytes: string[]; line: number[]; events: number } => {
    const host = new HeistHost([{ id: "g", name: "G", color: 0 }, { id: "v", name: "V", color: 0 }], { maxPlayers: 6, map: "casino", rounds: 4, roundSec: 600 }, 4);
    const w = host.world;
    const [g, v] = [w.actors[0]!, w.actors[1]!];
    expect([g.team, v.team]).toEqual([Team.Guard, Team.Thief]);
    g.body = newBody(Cls.Tireur);
    v.body = newBody(Cls.Technicien);
    Object.assign(w, { phase: Phase.Play, phaseEnd: 1e9, eventAt: 1e9, met: 1e9 });
    dark(w);
    w.things.forEach((t) => (t.k = -1));
    put(w, g, 14, LANE);
    // À deux mètres droit devant lui, ou à l'autre bout du lieu : le vigile doit recevoir la même chose.
    put(w, v, o.there ? 14 + (o.d ?? 2) : 40, o.there ? LANE : 26);
    if (o.bag) give(w, v);
    const bytes: string[] = [];
    const line = new Array<number>(30).fill(0);
    let events = 0;
    let ack = 0;
    const kept = new Map<number, import("../../net/rows.js").Rows>();
    for (let t = 0; t < 300; t++) {
      const send = (id: string, input: Partial<Input>): void => void expect(host.input(id, writePacket(codec, { page: 1, ack: id === "g" ? ack : 0, commands: [{ seq: t + 1, view: Math.max(0, t - 9), input: { ...none, ...input } }] }))).toBe(true);
      send("g", {});
      send("v", o.keys === undefined ? {} : { b: Key.Move | o.keys, dir: t % 40 < 20 ? 64 : 192 });
      host.step();
      const raw = host.snapshotFor("g");
      if (!raw) continue;
      const s = readSnapshot(raw, (k) => kept.get(k))!;
      kept.set(s.tick, s.rows);
      ack = s.tick;
      bytes.push([...raw].join(" "));
      s.rows[AT_ACTORS + 1]!.slice(1).forEach((x, i) => (line[i] = Math.max(line[i]!, Math.abs(x))));
      events += s.events.filter((e) => e.event.who === 1).length;
    }
    return { bytes, line, events };
  };
  it("un voleur immobile à deux mètres dans le noir : rien ne part vers le vigile, pas un octet de différence avec une pièce vide", () => {
    const [near, away] = [wire({ there: true }), wire({ there: false })];
    expect(near.bytes.length).toBeGreaterThan(90);
    expect(near.bytes).toEqual(away.bytes);
    expect(near.line.every((x) => x === 0)).toBe(true);
    expect(near.events).toBe(0);
  });
  it("avec l'objet volé sur lui non plus ; s'il court, ou d'assez près, il se montre", () => {
    const seen = (o: Parameters<typeof wire>[0]): boolean => wire(o).line.some((x) => x !== 0);
    expect(seen({ there: true, bag: true })).toBe(false);
    expect(seen({ there: true, d: 1.1 })).toBe(true);
    expect(seen({ there: true, keys: Key.Walk })).toBe(true);
    expect([seen({ there: true, d: 5, keys: Key.Walk }), seen({ there: true, d: 5, keys: 0 })]).toEqual([false, true]);
    set({ frole: { immobile: 2.6, pas: 2.6, course: 2.6 } });
    expect(seen({ there: true }), "coupée : deviné à deux mètres comme avant").toBe(true);
  });
});

describe("6. dans le dos", () => {
  /** Ce qu'il reste au vigile après un coup de cent, donné d'où l'on dit ; `face` : où il regarde. */
  const blow = (face: number, st: number = St.Free): number => {
    const { w, guard, thief } = table();
    put(w, guard, 19.4, LANE, face);
    put(w, thief, 18, LANE);
    guard.body.st = st;
    const hp = guard.hp;
    hurt(w, guard, thief, 60);
    return Math.round(hp - guard.hp);
  };
  it("de face ou de côté, le coup porte plein ; dans le dos, ou sonné, une fois et demie", () => {
    expect([blow(Math.PI), blow(Math.PI / 2), blow(0), blow(0.6), blow(Math.PI, St.Stun)]).toEqual([60, 60, 90, 90, 90]);
  });
  it("la même règle pour un voleur touché par un vigile", () => {
    const hit = (face: number): number => {
      const { w, guard, thief } = table();
      put(w, thief, 19.4, LANE, face);
      put(w, guard, 18, LANE);
      const hp = thief.hp;
      hurt(w, thief, guard, 40);
      return hp - thief.hp;
    };
    expect([hit(Math.PI), hit(0)]).toEqual([40, 60]);
  });
  it("coupée, le dos ne vaut pas plus que la face", () => {
    set({ dos: 1 });
    expect([blow(Math.PI), blow(0)]).toEqual([60, 60]);
  });
  it("assommé, le vigile revient en quatre secondes, à tout effectif ; coupé, l'attente d'avant", () => {
    const wait = (humans: number): number => {
      const { w, guard } = table(humans);
      hurt(w, guard, null, 999);
      let n = 0;
      while (guard.body.st === St.Down && n < 3000) run(w, 1), n++;
      return n / 60;
    };
    for (const n of [2, 4, 6]) expect(Math.abs(wait(n) - RYTHME.retourVigile!), `${n} joueurs`).toBeLessThan(0.2);
    set({ retourVigile: null });
    expect(new Set([2, 4, 6].map((n) => Math.round(wait(n)))).size).toBeGreaterThan(1);
  });
});

describe("7. la taille suit le nombre", () => {
  it("petite zone jusqu'à trois, tout le lieu dès quatre ; le seuil se change", () => {
    const small = (): boolean[] => [2, 3, 4, 5, 6].map((n) => table(n).w.small);
    expect(small()).toEqual([true, true, false, false, false]);
    expect([2, 3, 4, 5, 6].map(smallFor)).toEqual(small());
    set({ petite: 5 });
    expect(small()).toEqual([true, true, true, true, false]);
  });
});
