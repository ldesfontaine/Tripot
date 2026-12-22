import { describe, expect, it } from "vitest";
import { runBench } from "./bench.js";
import { Key, St, Team, toTurn, type Input } from "./body.js";
import { AT_THINGS, HeistClient, HeistHost, SLOTS, decodeInput, decodeSnapshot, encodeInput } from "./net.js";
import { propIndex } from "./props.js";
import { Phase, type HeistSettings, type World } from "./sim.js";

const SET: HeistSettings = { maxPlayers: 6, mode: "chasse", map: "rue", rounds: 4, roundSec: 150, guards: "normale" };
/** Deux joueurs : le premier est vigile, le second voleur. Les robots sont priés de ne pas bouger. */
function duel(seed = 9): { host: HeistHost; w: World } {
  const host = new HeistHost([{ id: "g", name: "G", color: 0 }, { id: "v", name: "V", color: 0 }], SET, seed);
  const w = host.world;
  w.actors.forEach((a) => a.bot && ((a.bot as unknown as { think: () => Input }).think = () => ({ b: 0, dir: 0, yaw: 0, pitch: 0 })));
  expect(w.actors[0]!.team).toBe(Team.Guard);
  expect(w.actors[1]!.team).toBe(Team.Thief);
  return { host, w };
}
const feed = (host: HeistHost, id: string, seq: number, input: Partial<Input>, ack = 0xffff): void => void host.input(id, encodeInput({ page: 1, ack, view: Math.max(0, host.world.tick - 3), seq, input: { b: 0, dir: 0, yaw: 0, pitch: 0, ...input } }));

describe("ce qu'apprend le client d'un vigile", () => {
  it("reçoit au bit près les mêmes messages, que l'objet devant lui soit vrai ou soit un voleur", () => {
    const run = (thief: boolean): string[] => {
      const { host, w } = duel();
      const k = propIndex("poubelle");
      for (const t of w.things) if (Math.hypot(t.x - 24, t.y - 6.5) < 7) t.k = -1;
      while (w.phase === Phase.Brief) host.step();
      // Le même objet au même endroit : une fois c'est le décor, une fois c'est quelqu'un.
      const spot = { x: 26.5, y: 6.6, z: 0 };
      const free = w.things.findIndex((t) => t.k < 0);
      if (!thief) w.things[free] = { k, ...spot, dir: 1, fake: 0 };
      const v = w.actors[1]!.body;
      if (thief) Object.assign(v, { ...spot, k, pdir: 1, vx: 0, vy: 0 });
      else Object.assign(v, { x: 16, y: 28.7, z: 0, k, pdir: 1, vx: 0, vy: 0 });
      Object.assign(w.actors[0]!.body, { x: 19.5, y: 9, z: 0, vx: 0, vy: 0 });
      const out: string[] = [];
      let seq = 0;
      let ack = 0xffff;
      const net = new HeistClient(0, 1);
      for (let t = 0; t < 420; t++) {
        // Il s'approche, tourne autour, regarde ailleurs, revient.
        const a = t * 0.02;
        feed(host, "g", ++seq, { b: t % 200 < 120 ? Key.Move : 0, dir: Math.round((a / 6.2832) * 256) & 255, yaw: toTurn(a) }, ack);
        feed(host, "v", seq, {});
        host.step();
        if (!host.fresh) continue;
        const data = host.snapshotFor("g")!;
        host.snapshotFor("v");
        out.push([...data].map((x) => x.toString(16).padStart(2, "0")).join(""));
        net.onSnapshot(data, t * 16.7);
        ack = (net as unknown as { lastId: number }).lastId;
      }
      const seen = net.things.filter((x) => x.k === k && Math.hypot(x.x - spot.x, x.y - spot.y) < 0.1).length;
      expect(seen).toBe(1);
      return out;
    };
    const real = run(false);
    expect(real.length).toBeGreaterThan(100);
    expect(run(true)).toEqual(real);
  });

  it("n'apprend rien d'un voleur déguisé qui se déplace hors de sa vue", () => {
    const { host, w } = duel(3);
    while (w.phase === Phase.Brief) host.step();
    Object.assign(w.actors[0]!.body, { x: 5, y: 8, z: 0 });
    const v = w.actors[1]!.body;
    Object.assign(v, { x: 40, y: 25.4, z: 0, k: propIndex("cone") });
    for (let t = 0; t < 30; t++) host.step();
    const before = host.snapshotFor("g")!.length;
    let most = 0;
    let seq = 0;
    for (let t = 0; t < 240; t++) {
      feed(host, "v", ++seq, { b: Key.Move, dir: t < 120 ? 128 : 0 });
      host.step();
      if (host.fresh) most = Math.max(most, decodeRows(host).filter((r) => r[0] === propIndex("cone") + 1 && Math.abs(r[2]! / 64 - 25.4) < 1.5 && Math.abs(r[1]! / 64 - v.x) < 1).length);
    }
    expect(before).toBeGreaterThan(0);
    expect(most).toBe(0);
  });

  it("ne désigne jamais un voleur caché : ni place, ni événement, pendant une partie entière de robots", () => {
    const host = new HeistHost([{ id: "g", name: "G", color: 0 }, { id: "v", name: "V", color: 0 }], { ...SET, roundSec: 60, rounds: 2 }, 21);
    const w = host.world;
    let seq = 0;
    let checked = 0;
    let hiding = 0;
    for (let t = 0; t < 60 * 70; t++) {
      const g = w.actors[0]!;
      feed(host, "g", ++seq, { b: Key.Move, dir: (Math.floor(t / 80) * 61) & 255, yaw: (t * 24) & 4095 });
      host.step();
      if (!host.fresh || g.team !== Team.Guard) continue;
      const s = decodeSnapshot(host.snapshotFor("g")!, () => undefined);
      if (s === null || s === "nobase") throw new Error("illisible");
      checked++;
      for (const o of w.actors) {
        if (o.team !== Team.Thief || o.body.k < 0 || o.body.st === St.Caught) continue;
        hiding++;
        const row = s.rows[2 + o.slot]!;
        // Déguisé : rien d'autre que l'équipe et l'absence. Ni position, ni objet, ni vitesse.
        if (w.tick - lastHuman(w, o.slot) > 40) expect(row.slice(1).every((x) => x === 0), `voleur ${o.slot}`).toBe(true);
      }
      for (const e of s.events) if (e.h >= 0 && w.actors[e.h]?.team === Team.Thief) expect(["caught", "unmask", "hit", "slip", "jump", "land", "slide", "scanned"]).toContain(e.e);
      // Une ligne d'objet n'a que : nature, position, direction. La dernière colonne, le leurre, reste à zéro.
      expect(s.rows.slice(AT_THINGS, AT_THINGS + SLOTS).some((r) => r[5] !== 0)).toBe(false);
    }
    expect(checked).toBeGreaterThan(300);
    expect(hiding).toBeGreaterThan(100);
  }, 30_000);
});
const humanAt = new WeakMap<World, number[]>();
/** Dernier tick où ce voleur était à visage découvert (il reste visible un instant). */
function lastHuman(w: World, slot: number): number {
  let list = humanAt.get(w);
  if (!list) humanAt.set(w, (list = []));
  const a = w.actors[slot]!;
  for (let t = w.tick; t > w.tick - 60 && t > 0; t--) if (w.hist[(t % 64) * 10 * 8 + slot * 8 + 3]! < 0) return (list[slot] = t);
  return a.body.k >= 0 ? -1e9 : w.tick;
}
function decodeRows(host: HeistHost): readonly (readonly number[])[] {
  const s = decodeSnapshot(host.snapshotFor("g")!, () => undefined);
  if (s === null || s === "nobase") throw new Error("illisible");
  return s.rows.slice(AT_THINGS, AT_THINGS + SLOTS);
}

describe("codec", () => {
  it("rend les gestes tels quels et refuse le reste", () => {
    const p = { page: 7, ack: 12, view: 4000, seq: 65535, input: { b: 1023, dir: 200, yaw: 4095, pitch: 17 } };
    expect(decodeInput(encodeInput(p))).toEqual(p);
    expect(decodeInput(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(decodeInput(encodeInput({ ...p, input: { ...p.input, yaw: 5000 } }))).toBeNull();
  });
});

describe("à 0, 150, 300 et 400 ms, gigue 20 ms et 2 % de perte", () => {
  for (const rtt of [0, 150, 300, 400])
    it(`${rtt} ms : réaction immédiate, prédiction fidèle, tirs et prises justes`, () => {
      const link = { rtt, jitter: rtt ? 20 : 0, loss: rtt ? 0.02 : 0 };
      const { reports } = runBench([link, link], { seconds: 30, seed: rtt + 1, setup: calm });
      const [g, v] = reports as [(typeof reports)[0], (typeof reports)[0]];
      for (const r of [g, v]) {
        expect(r.reaction).toBeLessThanOrEqual(1);
        expect(r.median).toBeLessThan(0.02);
        expect(r.jolts).toBeLessThan(0.06);
        expect(r.down).toBeLessThan(12_000);
      }
      expect(v.unfair).toBe(0);
      // Un tir « droit » à l'écran peut encore frôler un angle : un seul raté est admis.
      expect(g.aimed - g.hits).toBeLessThanOrEqual(1);
    }, 30_000);

  it("un vigile proche et un voleur loin, puis l'inverse, jouent la même manche sans injustice", () => {
    let caught = 0;
    for (const [a, b] of [[20, 300], [300, 20]] as const) {
      const { reports } = runBench([{ rtt: a, jitter: 20, loss: 0.02 }, { rtt: b, jitter: 20, loss: 0.02 }], { seconds: 40, seed: 2, setup: calm });
      expect(reports[1]!.unfair).toBe(0);
      caught += reports[1]!.caught;
    }
    expect(caught).toBeGreaterThan(0);
  }, 30_000);
});
/** Le vigile et le voleur se cherchent dans la grande rue, sans robots dans les jambes. */
function calm(host: HeistHost): void {
  const w = host.world;
  w.actors.forEach((a) => a.bot && ((a.bot as unknown as { think: () => Input }).think = () => ({ b: 0, dir: 0, yaw: 0, pitch: 0 })));
  Object.assign(w.actors[0]!.body, { x: 20, y: 8.6 });
  Object.assign(w.actors[1]!.body, { x: 27, y: 9.8 });
}
