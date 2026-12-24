import { describe, expect, it } from "vitest";
import { Key, St, Team, newBody, toTurn, type Input } from "./body.js";
import { Brain } from "./bots.js";
import { Cls } from "./classes.js";
import { MAP_IDS, before } from "./maps.js";
import type { MapId } from "./props.js";
import { Rng } from "./rng.js";
import { Phase, Prize, createWorld, hurt, playInput, stepWorld, type Actor, type World } from "./sim.js";

/* Un sac, un objet. Ce qui est lâché se reprend ; rien ne reste porté par quelqu'un à terre. */

const none: Input = { b: 0, dir: 0, yaw: 0, pitch: 0 };
/** Quatre joueurs, trois vitrines pleines, personne ne joue tout seul. */
function game(map: MapId = "casino", humans = 4, seed = 5): { w: World; thief: Actor; run: (n: number, i?: Partial<Input>) => void } {
  const w = createWorld(Array.from({ length: humans }, (_, i) => ({ id: `p${i}`, name: "", color: 0 })), { maxPlayers: 6, map, rounds: 4, roundSec: 180, combien: 3 }, seed);
  Object.assign(w, { phase: Phase.Play, phaseEnd: 1e6, eventAt: 1e9 });
  for (const t of w.things) t.k = -1;
  const thief = w.actors.find((a) => a.team === Team.Thief)!;
  thief.body = Object.assign(newBody(Cls.Technicien), { x: thief.body.x, y: thief.body.y, z: thief.body.z });
  for (const a of w.actors) a.bot = null;
  // Les vigiles au loin : ni vus, ni gênants.
  for (const a of w.actors) if (a.team === Team.Guard) a.gone = true;
  return { w, thief, run: (n, i = {}) => { for (let k = 0; k < n; k++) { playInput(w, thief.slot, { ...none, ...i }, w.tick); stepWorld(w); w.events.length = 0; } } };
}
/** Devant cette vitrine, tourné vers elle. */
function face(w: World, a: Actor, n: number): Partial<Input> {
  const l = w.def.pool[w.prizes[n]!.at]!;
  const p = before(l);
  Object.assign(a.body, { x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, st: St.Free, loot: -1, k: -1 });
  return { b: Key.Use, yaw: toTurn(l.dir + Math.PI) };
}
const carried = (w: World, a: Actor): number => w.prizes.filter((p) => p.st === Prize.Carried && p.by === a.slot).length;
/** Ce qui doit tenir à chaque instant. */
function check(w: World): string {
  for (const a of w.actors) {
    const n = carried(w, a);
    if (n !== (a.bag ? 1 : 0)) return `${a.slot} porte ${n} objet(s), sac ${a.bag}`;
    if (n && (a.gone || a.body.st === St.Down || a.body.st === St.Stun)) return `${a.slot} porte encore, état ${a.body.st}`;
  }
  return "";
}

describe("un sac, un objet", () => {
  it("le sac plein, on ne vide pas une seconde vitrine", () => {
    const { w, thief, run } = game();
    run(900, face(w, thief, 0));
    expect([carried(w, thief), thief.bag]).toEqual([1, true]);
    run(2);
    run(1200, face(w, thief, 1));
    expect([w.prizes[1]!.st, w.prizes[1]!.work, thief.body.st]).toEqual([Prize.Home, 0, St.Free]);
    expect(check(w)).toBe("");
  });
  it("ramasser un objet en forçant une vitrine fait lâcher la vitrine ; le travail reste fait", () => {
    const { w, thief, run } = game();
    const keys = face(w, thief, 1);
    run(60, keys);
    expect(thief.body.st).toBe(St.Search);
    const done = w.prizes[1]!.work;
    // Un équipier lui lance l'autre à ses pieds.
    Object.assign(w.prizes[0]!, { st: Prize.Ground, x: thief.body.x + 0.3, y: thief.body.y, z: thief.body.z, by: -1, t: 0, work: w.tick });
    run(1200, keys);
    expect([thief.bag, thief.body.st, w.prizes[1]!.st]).toEqual([true, St.Free, Prize.Home]);
    expect(w.prizes[1]!.work).toBeGreaterThanOrEqual(done);
    expect(check(w)).toBe("");
  });
  it("assommé, sonné ou parti, il lâche tout, et un équipier peut le reprendre", () => {
    const { w, thief, run } = game();
    // Même si une partie enregistrée d'avant en a mis deux dans le même sac.
    for (const p of w.prizes.slice(0, 2)) Object.assign(p, { st: Prize.Carried, by: thief.slot });
    thief.bag = true;
    hurt(w, thief, null, 999);
    run(1);
    expect(w.prizes.slice(0, 2).map((p) => p.st)).toEqual([Prize.Ground, Prize.Ground]);
    expect(check(w)).toBe("");
    const mate = w.actors.find((a) => a.team === Team.Thief && a !== thief)!;
    for (const p of w.prizes.slice(0, 2)) {
      Object.assign(mate.body, { x: p.x, y: p.y, z: p.z, st: St.Free, k: -1 });
      run(60);
      expect([p.st, p.by]).toEqual([Prize.Carried, mate.slot]);
      Object.assign(p, { st: Prize.Home, by: -1 });
      mate.bag = false;
    }
  });
});

describe("ce qu'un vigile entend", () => {
  /** Un vigile à cette distance de la vitrine, dos tourné ; combien de fois il l'entend en trois secondes, et ce qui est fait. */
  const force = (d: number, keys: number): [heard: number, work: number] => {
    const { w, thief } = game();
    const i = face(w, thief, 0);
    const g = w.actors.find((a) => a.team === Team.Guard)!;
    g.gone = false;
    let heard = 0;
    for (let k = 0; k < 180; k++) {
      Object.assign(g.body, { x: w.prizes[0]!.x + d, y: w.prizes[0]!.y, z: 0, st: St.Free });
      playInput(w, thief.slot, { ...none, ...i, b: Key.Use | keys }, w.tick);
      stepWorld(w);
      heard += w.events.filter((e) => e.e === "noise" && e.n === 2 && e.to === 10 + g.slot).length;
      w.events.length = 0;
    }
    return [heard, w.prizes[0]!.work];
  };
  it("une vitrine forcée en marchant sans bruit ne s'entend que de tout près, et prend plus de temps", () => {
    const [loud, fast] = force(12, 0);
    const [quiet, slow] = force(12, Key.Walk);
    expect(loud).toBeGreaterThan(1);
    expect(quiet).toBe(0);
    expect(force(5, Key.Walk)[0]).toBeGreaterThan(1);
    expect(slow / fast).toBeCloseTo(0.85, 1);
  });
});

describe("lâché n'importe où", () => {
  it.each(MAP_IDS)("%s : l'objet tombe toujours à portée d'une place où l'on tient, lancé ou perdu", (map: MapId) => {
    const lost: string[] = [];
    for (const humans of [4, 6]) {
      const { w, thief } = game(map, humans);
      const rng = new Rng(3);
      const reach = w.nav.reach(w.nav.open[0]!);
      for (let n = 0; n < 500; n++) {
        const q = w.nav.nodes[rng.pick(w.nav.open)]!;
        const yaw = rng.range(0, 6.28);
        const thrown = rng.chance(0.6);
        Object.assign(thief.body, { x: q.x, y: q.y, z: q.z, vx: 0, vy: 0, vz: 0, st: St.Free, k: -1, prev: 0 });
        const p = w.prizes[0]!;
        Object.assign(p, { st: Prize.Carried, by: thief.slot });
        thief.bag = true;
        thief.aim = { ...none, yaw: toTurn(yaw) };
        thief.hp = 100;
        if (thrown) playInput(w, thief.slot, { ...none, yaw: toTurn(yaw), b: Key.Drop }, w.tick);
        else hurt(w, thief, null, 999);
        w.events.length = 0;
        const near = w.nav.nodes.some((k, i) => reach[i] && Math.hypot(k.x - p.x, k.y - p.y) < 0.95 && Math.abs(k.z - p.z) < 0.95);
        if (p.st !== Prize.Ground || !near) lost.push(`${humans} j., de ${q.x} ; ${q.y} ; ${q.z.toFixed(1)}, cap ${yaw.toFixed(2)}, ${thrown ? "lancé" : "perdu"} → ${p.x.toFixed(1)} ; ${p.y.toFixed(1)} ; ${p.z.toFixed(1)} (${p.st})`);
        w.lives = 9;
      }
    }
    expect(lost).toEqual([]);
  });
});

describe("des manches entières", () => {
  it.each(MAP_IDS)("%s : jamais deux objets dans un sac, jamais rien sur quelqu'un à terre", (map: MapId) => {
    const rng = new Rng(8);
    const w = createWorld(Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, name: "", color: 0 })), { maxPlayers: 6, map, rounds: 3, roundSec: 180 }, 21);
    let wrong = "";
    while (w.phase !== Phase.Over && !wrong) {
      for (const a of w.actors) if (a.slot < 5 && !a.bot) a.bot = new Brain(new Rng(rng.int(1e9)), "vif", a.slot);
      stepWorld(w);
      w.events.length = 0;
      wrong = check(w);
    }
    expect(wrong).toBe("");
  }, 30_000);
});
