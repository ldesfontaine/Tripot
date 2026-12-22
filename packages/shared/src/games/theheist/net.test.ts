import { describe, expect, it } from "vitest";
import { runBench } from "./bench.js";
import { Key, Team, newBody, toTurn, type Input } from "./body.js";
import { Brain } from "./bots.js";
import { Cls } from "./classes.js";
import { AT_THINGS, HeistClient, HeistHost, SLOTS, decodeInput, decodeSnapshot, encodeInput } from "./net.js";
import { propIndex } from "./props.js";
import { Rng } from "./rng.js";
import { Phase, canSee, type HeistSettings, type World } from "./sim.js";

const SET: HeistSettings = { maxPlayers: 6, map: "casino", rounds: 4, roundSec: 180, robots: "aucun" };
const AT_ACTORS = 4;
/** Deux joueurs : le premier est vigile, le second voleur. */
function duel(seed = 9, thief: number = Cls.Ombre): { host: HeistHost; w: World } {
  const host = new HeistHost([{ id: "g", name: "G", color: 0 }, { id: "v", name: "V", color: 0 }], SET, seed);
  const w = host.world;
  expect(w.actors.map((a) => a.team)).toEqual([Team.Guard, Team.Thief]);
  w.actors[0]!.body = newBody(Cls.Tireur);
  w.actors[1]!.body = newBody(thief);
  w.phase = Phase.Play;
  w.phaseEnd = 1e6;
  w.eventAt = 1e9;
  for (const t of w.things) if (Math.hypot(t.x - 23, t.y - 10) < 10) t.k = -1;
  return { host, w };
}
const lamps = (w: World, on: boolean): void => {
  w.zoneOn.fill(on ? 1 : 0);
  w.broken.fill(on ? 0 : 1);
  w.light.lamps.fill(on ? 1 : 0);
};
const place = (w: World, slot: number, x: number, y: number, o: object = {}): void => void Object.assign(w.actors[slot]!.body, { x, y, z: 0, vx: 0, vy: 0, ...o });
const feed = (host: HeistHost, id: string, seq: number, input: Partial<Input>, ack = 0xffff): void => void host.input(id, encodeInput({ page: 1, ack, view: Math.max(0, host.world.tick - 3), seq, input: { b: 0, dir: 0, yaw: 0, pitch: 0, ...input } }));
const hex = (d: Uint8Array): string => [...d].map((x) => x.toString(16).padStart(2, "0")).join("");
const rowsOf = (host: HeistHost, id: string) => {
  const s = decodeSnapshot(host.snapshotFor(id)!, () => undefined);
  if (s === null || s === "nobase") throw new Error("illisible");
  return s;
};

describe("ce qu'apprend le client d'un vigile", () => {
  it("reçoit au bit près les mêmes messages, que l'objet éclairé devant lui soit vrai ou soit un voleur", () => {
    const run = (thief: boolean): string[] => {
      const { host, w } = duel();
      lamps(w, true);
      const k = propIndex("vase");
      const spot = { x: 20.6, y: 9.6 };
      // Le décor est déjà connu des deux côtés quand l'objet apparaît.
      place(w, 1, 43, 26);
      for (let t = 0; t < 6; t++) host.step();
      host.snapshotFor("g");
      if (!thief) w.things[w.things.findIndex((t) => t.k < 0)] = { k, ...spot, z: 0, dir: 1 };
      if (thief) place(w, 1, spot.x, spot.y, { k, pdir: 1 });
      else place(w, 1, 43, 26);
      place(w, 0, 14, 9.4);
      const out: string[] = [];
      let seq = 0;
      let ack = 0xffff;
      const net = new HeistClient(0, 1);
      for (let t = 0; t < 420; t++) {
        w.actors[1]!.body.dis = 0;
        // Il s'approche, tourne autour, regarde ailleurs, revient.
        const a = t * 0.02;
        feed(host, "g", ++seq, { b: t % 200 < 120 ? Key.Move | Key.Walk : 0, dir: Math.round((a / 6.2832) * 256) & 255, yaw: toTurn(a) }, ack);
        feed(host, "v", seq, {});
        host.step();
        if (!host.fresh) continue;
        const data = host.snapshotFor("g")!;
        host.snapshotFor("v");
        out.push(hex(data));
        net.onSnapshot(data, t * 16.7);
        ack = (net as unknown as { lastId: number }).lastId;
      }
      expect(net.things.filter((x) => x.k === k && Math.hypot(x.x - spot.x, x.y - spot.y) < 0.1)).toHaveLength(1);
      return out;
    };
    const real = run(false);
    expect(real.length).toBeGreaterThan(100);
    expect(run(true)).toEqual(real);
  });

  it("ne reçoit rien d'un voleur qui passe dans le noir, même en face de lui : les messages sont ceux d'une pièce vide", () => {
    const run = (there: boolean): string[] => {
      const { host, w } = duel(4, Cls.Technicien);
      lamps(w, false);
      place(w, 0, 14, 9.4);
      place(w, 1, there ? 24 : 40, there ? 9.4 : 26);
      const out: string[] = [];
      let seq = 0;
      for (let t = 0; t < 300; t++) {
        // Lampe éteinte, le vigile regarde droit vers lui ; le voleur va et vient à pas de loup.
        feed(host, "g", ++seq, { b: t === 0 ? Key.Drop : 0, yaw: 0 });
        feed(host, "v", seq, { b: Key.Move | Key.Walk, dir: t % 120 < 60 ? 64 : 192, yaw: toTurn(Math.PI) });
        host.step();
        if (host.fresh) out.push(hex(host.snapshotFor("g")!)), host.snapshotFor("v");
      }
      expect(w.actors[1]!.lit).toBeLessThan(0.05);
      return out;
    };
    const empty = run(false);
    expect(empty.length).toBeGreaterThan(80);
    // Les premiers messages contiennent encore la lampe allumée du départ.
    expect(run(true).slice(5)).toEqual(empty.slice(5));
  });

  it("le voit dès que sa lampe le trouve, et plus une fois sorti du faisceau", () => {
    const { host, w } = duel(4, Cls.Technicien);
    lamps(w, false);
    place(w, 0, 14, 9.4);
    place(w, 1, 21, 9.4);
    let seq = 0;
    const seen = (yaw: number): boolean => {
      for (let t = 0; t < 30; t++) feed(host, "g", ++seq, { yaw: toTurn(yaw) }), feed(host, "v", seq, {}), host.step();
      return rowsOf(host, "g").rows[AT_ACTORS + 1]!.slice(1).some((x) => x !== 0);
    };
    expect(seen(0)).toBe(true);
    expect(seen(Math.PI)).toBe(false);
    expect(seen(0)).toBe(true);
  });

  it("n'apprend jamais où est un voleur qu'il ne voit pas : ni place, ni objet, ni événement, sur des manches entières", () => {
    const { host, w } = duel(21);
    let seq = 0;
    let hidden = 0;
    const last = new Array<number>(4).fill(-99);
    const brain = new Brain(new Rng(3), "vif", 1);
    const from = w.round;
    for (let t = 0; t < 60 * 150 && w.round === from; t++) {
      if (t % 1500 === 1499) w.lives = 6;
      feed(host, "g", ++seq, { b: Key.Move | (t % 200 < 3 ? Key.Drop : 0), dir: (Math.floor(t / 80) * 61) & 255, yaw: (t * 24) & 4095 });
      if (w.phase === Phase.Play) feed(host, "v", seq, brain.think(w, w.actors[1]!));
      host.step();
      const [g, v] = [w.actors[0]!, w.actors[1]!];
      if (canSee(w, g, v)) last[1] = w.tick;
      if (!host.fresh || w.phase !== Phase.Play) continue;
      const s = rowsOf(host, "g");
      host.snapshotFor("v");
      if (w.tick - last[1]! < 30) continue;
      hidden++;
      expect(s.rows[AT_ACTORS + 1]!.slice(1).every((x) => x === 0), "ligne du voleur").toBe(true);
      // Aucun objet posé pile où il est, sinon un vrai.
      if (v.body.k >= 0) {
        const fake = s.rows.slice(AT_THINGS, AT_THINGS + SLOTS).some((r) => r[0] === v.body.k + 1 && Math.hypot(r[1]! / 64 - v.body.x, r[2]! / 64 - v.body.y) < 0.05);
        const real = w.things.some((o) => o.k === v.body.k && Math.hypot(o.x - v.body.x, o.y - v.body.y) < 0.05);
        expect(fake && !real, "objet du voleur").toBe(false);
      }
      for (const e of s.events) expect(e.h === 1 && !((e.e === "hit" || e.e === "down") && e.n === 0), `événement ${e.e}`).toBe(false);
      if (w.prize.st === 1) expect([s.rows[0]![13], s.rows[0]![14], s.rows[0]![16]], "place de la cible portée").toEqual([0, 0, 0]);
    }
    expect(hidden).toBeGreaterThan(200);
  }, 60_000);
});

describe("codec", () => {
  it("rend les gestes tels quels et refuse le reste", () => {
    const p = { page: 7, ack: 12, view: 4000, seq: 65535, input: { b: 4095, dir: 200, yaw: 4095, pitch: 17 } };
    expect(decodeInput(encodeInput(p))).toEqual(p);
    expect(decodeInput(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(decodeInput(encodeInput({ ...p, input: { ...p.input, yaw: 5000 } }))).toBeNull();
    expect(decodeInput(encodeInput({ ...p, input: { ...p.input, b: 4096 } }))).toBeNull();
  });
});

describe("à 0, 150, 300 et 400 ms, gigue 20 ms et 2 % de perte", () => {
  for (const rtt of [0, 150, 300, 400])
    it(`${rtt} ms : réaction immédiate, prédiction fidèle, tirs justes des deux côtés`, () => {
      const link = { rtt, jitter: rtt ? 20 : 0, loss: rtt ? 0.02 : 0 };
      const all = [1, 2, 3, 4].map((seed) => runBench([link, link], { seconds: 30, seed: rtt + seed, setup: (h) => open(h.world) }).reports);
      for (const r of all.flat()) {
        expect(r.reaction).toBeLessThanOrEqual(1);
        expect(r.median).toBeLessThan(0.02);
        expect(r.jolts).toBeLessThan(0.06);
        expect(r.down).toBeLessThan(12_000);
      }
      // Jusqu'à 300 ms, un tir droit à l'écran touche presque toujours. Et à toute distance, on ne tombe jamais
      // une fois à l'abri depuis plus d'un quart de seconde, trajet mis à part.
      const sum = (f: (r: (typeof all)[0][0]) => number): number => all.flat().reduce((n, r) => n + f(r), 0);
      expect(sum((r) => r.aimed)).toBeGreaterThan(4);
      if (rtt <= 300) expect(sum((r) => r.hits) / sum((r) => r.aimed)).toBeGreaterThan(0.6);
      expect(sum((r) => r.taken)).toBeGreaterThan(5);
      expect(sum((r) => r.unfair)).toBeLessThanOrEqual(rtt > 300 ? 3 : 1);
    }, 30_000);
});
/** La grande rue, sans objets dans les jambes. */
function open(w: World): void {
  for (const t of w.things) if (t.y > 4 && t.y < 13) t.k = -1;
  Object.assign(w.actors[0]!.body, { x: 14, y: 11 });
  Object.assign(w.actors[1]!.body, { x: 20, y: 8.6 });
}
