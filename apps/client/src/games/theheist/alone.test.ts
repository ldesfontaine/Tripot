import { HeistClient, Key, MAP_IDS, Phase, Prize, RYTHME, St, Team, toTurn, type Spot } from "@tripot/shared/theheist";
import { expect, it } from "vitest";
import { Alone } from "./alone.js";

const me = { name: "Ana", color: 0 };

it("les deux rôles dans les trois lieux, entiers, sans personne d'autre", () => {
  const a = new Alone(me, "rue", Team.Thief, 3);
  for (const map of MAP_IDS)
    for (const team of [Team.Thief, Team.Guard]) {
      a.begin(map, team);
      const w = a.host.world;
      expect([w.def.id, w.small, w.phase, w.actors.length, w.actors[0]!.team, w.actors[0]!.bot]).toEqual([map, false, Phase.Play, 1, team, null]);
    }
}, 30_000);
it("un objet sorti recommence une manche, sans gagnant ni points, et sans limite de temps", () => {
  const a = new Alone(me, "casino", Team.Thief, 3);
  const w = a.host.world;
  const { round } = w;
  const t = w.actors[0]!;
  Object.assign(w.prizes[0]!, { st: Prize.Carried, by: t.slot });
  t.bag = true;
  Object.assign(w, { exit: 0, fled: 1, openAt: 0 });
  const e = w.def.exits[0]!;
  for (let k = 0; k < 30 && w.round === round; k++) Object.assign(t.body, { x: e.x, y: e.y, z: e.z }), a.step();
  expect(w.round).toBe(round + 2);
  expect([w.phase, w.results.length, t.team, t.bag]).toEqual([Phase.Play, 0, Team.Thief, false]);
  expect(a.view()).toMatchObject({ results: [], ended: null, players: [{ points: 0 }] });
  const at = w.round;
  for (let k = 0; k < 700; k++) a.step();
  expect([w.round, w.phase, w.phaseEnd - w.tick > 3000 * 60]).toEqual([at, Phase.Play, true]);
}, 30_000);
it("après la dernière manche, on recommence au début, dans le bon rôle", () => {
  const a = new Alone(me, "rue", Team.Guard, 3);
  a.host.world.round = 399;
  a.begin();
  expect([a.host.world.round, a.host.world.actors[0]!.team]).toEqual([1, Team.Guard]);
}, 30_000);

it.each(MAP_IDS)("%s : seul, on part de la rue, on vole l'objet et on essaie la sortie de son choix sans attendre une minute", (map) => {
  const a = new Alone(me, map, Team.Thief, 5);
  const w = a.host.world;
  const t = w.actors[0]!;
  const { body } = t;
  expect(body.x < 0 || body.y < 0 || body.x > w.def.w || body.y > w.def.d, "dehors").toBe(true);
  const net = new HeistClient(0, 1);
  let now = 0;
  // Les mains sur une serrure, sans lâcher la touche, par le même chemin que la page.
  const work = (at: Spot, seconds: number, done: () => boolean): void => {
    Object.assign(w.actors[0]!.body, { x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, prev: 0 });
    for (let k = 0; k < seconds * 60 && !done(); k++) {
      now += 1000 / 60;
      net.scene(now, 1);
      const bytes = net.tickInput({ b: k < 30 ? 0 : Key.Use, dir: 0, yaw: toTurn(at.dir + Math.PI), pitch: 0 }, now);
      if (bytes) a.host.input("moi", bytes);
      a.step();
      if (a.host.fresh) net.onSnapshot(a.host.snapshotFor("moi")!, now);
    }
  };
  const good = w.prizes.find((p) => !p.bare)!;
  const l = w.def.pool[good.at]!;
  work({ ...l, x: l.x + Math.cos(l.dir) * 0.85, y: l.y + Math.sin(l.dir) * 0.85 }, RYTHME.forcer + 2, () => t.bag);
  expect(t.bag, "volé").toBe(true);
  for (let k = 0; k < 10 * 60 && w.tick < w.openAt; k++) a.step();
  expect(w.tick, "dix secondes, pas soixante").toBeGreaterThanOrEqual(w.openAt);
  const { round } = w;
  work(w.def.exits[2]!, RYTHME.forcer + 2, () => w.round !== round);
  expect([w.round, w.phase, w.actors[0]!.bag, w.actors[0]!.body.st === St.Down]).toEqual([round + 2, Phase.Play, false, false]);
}, 30_000);
