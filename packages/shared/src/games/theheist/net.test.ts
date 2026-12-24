import { beforeAll, describe, expect, it } from "vitest";
import { bareStreet, behind, chaser, peeker, postedAt, runBench, runner, sniper, type Player } from "./bench.js";
import { Key, Team, newBody, toTurn, type Input } from "./body.js";
import { Brain } from "./bots.js";
import { Cls } from "./classes.js";
import { Gate } from "./gates.js";
import { AT_ACTORS, AT_PRIZES, AT_THINGS, AT_TORCHES, HeistClient, HeistHost, SLOTS, decodeInput, decodeSnapshot, encodeInput } from "./net.js";
import { LIT } from "./light.js";
import { propIndex } from "./props.js";
import { SHAPE } from "./reveal.js";
import { Rng } from "./rng.js";
import { Phase, To, canSee, hurt, leadOf, startRound, type GameEvent, type HeistSettings, type World } from "./sim.js";

const SET: HeistSettings = { maxPlayers: 6, map: "casino", rounds: 4, roundSec: 180 };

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
  it("touché par un tireur caché, on sait de quel côté vient le coup, jamais d'où au juste", () => {
    const from = (x: number, y: number): GameEvent => {
      const { host, w } = duel();
      lamps(w, false);
      place(w, 0, 20, 10);
      place(w, 1, x, y);
      for (let t = 0; t < 3; t++) host.step();
      host.snapshotFor("g");
      hurt(w, w.actors[0]!, w.actors[1]!, 10);
      for (let t = 0; t < 3; t++) host.step();
      return rowsOf(host, "g").events.find((e) => e.e === "hit")!;
    };
    const a = from(27, 10.4);
    expect(Math.abs(Math.atan2(a.y - 10, a.x - 20))).toBeLessThan(0.4);
    expect(from(27.8, 9.5)).toEqual(a);
  });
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
  }, 40_000);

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
      if (w.prizes[0]!.st === 1) expect(s.rows[AT_PRIZES]!.slice(2, 6), "place de la cible portée").toEqual([0, 0, 0, 0]);
    }
    expect(hidden).toBeGreaterThan(200);
  }, 60_000);
});

describe("la trappe, vue de chaque joueur", () => {
  it("son état vient du serveur : le vigile loin de là ne l'apprend pas, celui qui s'en approche, oui", () => {
    const { host, w } = duel();
    const i = w.def.gates.findIndex((g) => g.kind === "trappe");
    const g = w.def.gates[i]!;
    const l = w.def.ladders.find((q) => Math.hypot(q.x - g.x, q.y - g.y) < 1)!;
    w.things.forEach((t) => (t.k = -1));
    const net = new HeistClient(0, 1);
    let now = 0;
    const knows = (): number => {
      for (let t = 0; t < 12; t++) {
        now += 1000 / 60;
        host.step();
        if (host.fresh) net.onSnapshot(host.snapshotFor("g")!, now);
      }
      return net.scene(now, 1)!.gates[i]!;
    };
    place(w, 0, 23, 22);
    place(w, 1, l.x + Math.cos(l.dir) * 1.1, l.y, { z: g.z1, ground: 1 });
    expect(knows()).toBe(Gate.Shut);
    for (let t = 1; t <= 60; t++) feed(host, "v", t, { b: Key.Use }), host.step();
    expect(w.gates[i], "le voleur l'a ouverte").toBe(Gate.Open);
    expect(knows(), "de la grande salle, rien ne le dit").toBe(Gate.Shut);
    place(w, 0, l.x - Math.cos(l.dir) * 1.2, l.y, { z: 0 });
    expect(knows(), "dessous, on la voit ouverte").toBe(Gate.Open);
  });
});

describe("ce qui ne se voit pas ne se devine pas dans les messages", () => {
  /** Vigile dans la grande salle, voleur dans le noir de la salle des machines, un mur entre eux. */
  const apart = (thief: number = Cls.Technicien) => {
    const { host, w } = duel(4, thief);
    lamps(w, false);
    w.things.forEach((t) => (t.k = -1));
    place(w, 0, 16, 17.5);
    place(w, 1, 8, 17.6);
    for (const a of w.actors) a.safe = 0;
    return { host, w };
  };
  const send = (host: HeistHost, e: Partial<GameEvent> & { e: GameEvent["e"] }, id = "g") => {
    host.world.events.push({ h: 1, n: 0, x: 0, y: 0, z: 0, to: To.All, ...e });
    host.snapshotFor(id);
    for (let t = 0; t < 3; t++) host.step();
    return rowsOf(host, id).events.filter((x) => x.e === e.e);
  };

  it("un bruit caché : direction et distance grossières, les mêmes d'une place à sa voisine", () => {
    for (const e of ["fire", "pulse", "hit", "down", "slip"] as const) {
      const heard = [[8, 17.6], [7.4, 18.2], [8.3, 16.9]].map(([x, y]) => {
        const { host, w } = apart();
        place(w, 1, x!, y!);
        const [got] = send(host, { e, x: x!, y: y!, n: e === "hit" || e === "down" ? -1 : 0 });
        expect(got!.h).toBe(-1);
        return [got!.x, got!.y, got!.z];
      });
      expect(heard[1], e).toEqual(heard[0]);
      expect(heard[2], e).toEqual(heard[0]);
    }
  });
  it("une charge et un coup dans le vide ne s'entendent pas ; une projection par la rame, pas de loin", () => {
    for (const e of ["charge", "swing"] as const) expect(send(apart().host, { e, x: 8, y: 17.6 })).toEqual([]);
    const { host, w } = apart();
    place(w, 0, 44, 26);
    expect(send(host, { e: "slip", x: 8, y: 17.6 })).toEqual([]);
  });
  it("l'impact d'un tir caché ne se voit que sous mes yeux", () => {
    expect(send(apart().host, { e: "shot", x: 7, y: 20 })).toEqual([]);
    expect(send(apart().host, { e: "shot", x: 18, y: 17.5, z: 1 })).toHaveLength(1);
  });
  it("les pas ne donnent pas la place exacte", () => {
    const { host } = apart();
    const [got] = send(host, { e: "noise", h: -1, x: 10.4, y: 18.4, to: To.One });
    expect(Math.hypot(got!.x - 10.4, got!.y - 18.4)).toBeGreaterThan(0.5);
  });

  it("sorti de la vue, plus rien, dès le message suivant", () => {
    const { host, w } = apart();
    lamps(w, true);
    const row = (): readonly number[] => (host.snapshotFor("g"), [0, 1, 2].forEach(() => host.step()), rowsOf(host, "g").rows[AT_ACTORS + 1]!);
    place(w, 1, 18, 8.8);
    place(w, 0, 14.5, 8.8);
    expect(row()[1]).not.toBe(0);
    place(w, 1, 8, 17.6);
    expect(row().slice(1).every((v) => v === 0)).toBe(true);
  });

  it("la caméra ne voit que devant elle, et tourner n'additionne pas les points de vue", () => {
    const host = new HeistHost([{ id: "g", name: "G", color: 0 }, { id: "v", name: "V", color: 0 }], { ...SET, map: "metro" }, 9);
    const w = host.world;
    w.phase = Phase.Play;
    w.things.forEach((t) => (t.k = -1));
    const [g, v] = [w.actors[0]!, w.actors[1]!];
    v.body = newBody(Cls.Ombre);
    place(w, 0, 32.8, 7.7, { z: 1.1 });
    place(w, 1, 28.3, 3.5, { z: 1.1 });
    v.view = w.tick;
    const facing = (deg: number): boolean => ((v.aim = { b: 0, dir: 0, yaw: toTurn((deg * Math.PI) / 180), pitch: 0 }), canSee(w, v, g));
    expect(facing(263)).toBe(false);
    // Un cap d'où la caméra le voit, puis un autre : le premier ne compte plus.
    const all = Array.from({ length: 24 }, (_, i) => facing(i * 15));
    expect(all.filter(Boolean).length).toBeLessThan(12);
    expect(facing(263)).toBe(false);
  });

  it("l'avance suit le retard du joueur : aucune sans réseau", () => {
    const { w } = apart();
    const g = w.actors[0]!;
    w.tick = 1000;
    for (const [lag, lead] of [[0, 0], [5, 0], [11, 0.1], [40, 0.16], [900, 0.16]] as const) {
      g.view = w.tick - lag;
      expect(leadOf(w, g)).toBeCloseTo(lead, 5);
    }
  });

  it("un faisceau dont le porteur est caché commence à son premier point visible, sans dire d'où il vient", () => {
    // Le vigile est dans la salle des machines, sa lampe sort par la porte ; le voleur est dans la grande salle, de côté.
    const beam = (x: number): readonly number[] => {
      const { host, w } = apart();
      place(w, 0, x, 12.6);
      place(w, 1, 15, 17);
      w.actors[0]!.aim = { b: 0, dir: 0, yaw: 0, pitch: 0 };
      for (let t = 0; t < 6; t++) host.step();
      host.snapshotFor("v");
      for (let t = 0; t < 3; t++) host.step();
      const s = rowsOf(host, "v");
      expect(s.rows[AT_ACTORS]!.slice(1).every((v) => v === 0), "porteur caché").toBe(true);
      return s.rows[AT_TORCHES]!;
    };
    const row = beam(7);
    expect(row[0]).toBe(1);
    expect(row[1]! / 64).toBeGreaterThan(8.4);
  });
});

describe("à l'écran, un adversaire ne surgit pas", () => {
  it("sa silhouette se forme dès qu'on l'apprend, jamais avant, là où il est ; ses couleurs attendent l'heure de l'écran", () => {
    const { host, w } = duel(4, Cls.Technicien);
    lamps(w, true);
    w.things.forEach((t) => (t.k = -1));
    place(w, 0, 14.5, 8.8);
    place(w, 1, 8, 17.6);
    const net = new HeistClient(0, 1);
    let now = 0;
    let told = -1;
    const turn = (): { tick: number; seen: boolean; vis: number; x: number } => {
      host.step();
      if (host.fresh) net.onSnapshot(host.snapshotFor("g")!, now);
      if (told < 0 && net.received(1)[1]) told = w.tick;
      const s = net.scene(now, 1)!;
      now += 1000 / 60;
      const { seen, vis, x } = s?.actors[1] ?? { seen: false, vis: 0, x: 0 };
      return { tick: s?.tick ?? 0, seen, vis, x };
    };
    for (let t = 0; t < 60; t++) expect(turn().seen).toBe(false);
    expect(told).toBe(-1);
    place(w, 1, 18, 8.8);
    const film = Array.from({ length: 40 }, () => ({ ...turn(), told }));
    expect(film.filter((f) => f.told < 0).every((f) => !f.seen), "rien avant de l'apprendre").toBe(true);
    // Un instantané se montre à mi-chemin du précédent : un tick et demi plus tôt que son heure.
    const early = film.filter((f) => f.seen && f.tick < f.told - 2);
    expect(early.length, "il se forme en avance").toBeGreaterThan(0);
    expect(Math.max(...early.map((f) => f.vis))).toBeLessThanOrEqual(SHAPE);
    expect(film.filter((f) => f.seen).every((f) => Math.abs(f.x - 18) < 0.05), "à la place reçue").toBe(true);
    expect(film.at(-1)!.vis).toBeGreaterThan(SHAPE);
  });
});

describe("suis-je caché ?", () => {
  it("la mesure envoyée au joueur tombe du même côté du seuil que celle du serveur", () => {
    const { host, w } = duel();
    const client = new HeistClient(1, 1);
    for (const lit of [0, 0.244, 0.2451, 0.2499, 0.25, 0.2501, 0.6, 1.7]) {
      do host.step();
      while (!host.fresh);
      w.actors[1]!.lit = lit;
      expect(client.onSnapshot(host.snapshotFor("v")!, w.tick * 16)).toBe(true);
      expect(client.self.lit >= LIT, `${lit}`).toBe(lit >= LIT);
    }
  });
});

describe("codec", () => {
  it("rend les gestes tels quels et refuse le reste", () => {
    const p = { page: 7, ack: 12, view: 4000, seq: 65535, input: { b: 4095, dir: 200, yaw: 4095, pitch: 17 } };
    expect(decodeInput(encodeInput(p))).toEqual(p);
    expect(decodeInput(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(decodeInput(encodeInput({ ...p, input: { ...p.input, yaw: 5000 } }))).toBeNull();
    expect(decodeInput(encodeInput({ ...p, input: { ...p.input, b: 8192 } }))).toBeNull();
  });
});

const mean = (list: number[]): number => list.reduce((n, x) => n + x, 0) / list.length;
/** Une perte infime : les mêmes tirages au sort qu'avec 2 %, donc les mêmes parties, sans une seule perte. */
const NO_LOSS = 1e-12;

describe("les mêmes parties sans perte : la prédiction calcule comme le serveur", () => {
  beforeAll(bareStreet);
  const play = (rtt: number, seeds: number[], players?: Player[]) => {
    const link = { rtt, jitter: 20, loss: NO_LOSS };
    return seeds.flatMap((seed) => runBench([link, link], { seconds: 30, seed: rtt + seed, setup: (h) => open(h.world), ...(players ? { players } : {}) }).reports);
  };
  for (const rtt of [150, 300, 400])
    it(`${rtt} ms : presque aucun bond, et aucun petit écart qui s'accumule`, () => {
      const all = play(rtt, [1, 2, 3, 4]);
      for (const r of all) {
        expect(r.jolts).toBeLessThan(0.02);
        expect(r.astray).toBeLessThan(0.05);
      }
      expect(mean(all.map((r) => r.jolts))).toBeLessThanOrEqual(0.004);
    }, 60_000);

  it("une règle oubliée chez le joueur se voit, même si chaque correction est trop petite pour être un bond", () => {
    /** Il joue comme d'habitude, mais son écran ignore qu'un coup reçu le ralentit. */
    const forgetful = (play: Player): Player => {
      let done = false;
      return (s, net, t) => {
        const { rules } = (net as unknown as { net: { rules: { predict(me: { slow: number }, ...o: unknown[]): void } } }).net;
        const predict = rules.predict;
        if (!done) (done = true), (rules.predict = (me, ...o) => ((me.slow = 0), predict(me, ...o)));
        return play(s, net, t);
      };
    };
    const [, thief] = play(400, [1], [chaser(), forgetful(runner(41))]);
    expect(thief!.taken).toBeGreaterThan(0);
    expect(thief!.jolts).toBeLessThan(0.02);
    expect(thief!.astray).toBeGreaterThan(0.1);
  }, 30_000);
});

describe("à 0, 150, 300 et 400 ms, gigue 20 ms et 2 % de perte", () => {
  beforeAll(bareStreet);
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
      expect(mean(all.flat().map((r) => r.jolts))).toBeLessThanOrEqual(0.045);
      // Jusqu'à 300 ms, un tir droit à l'écran touche presque toujours. Et à toute distance, on ne tombe jamais
      // une fois à l'abri depuis plus d'un quart de seconde, trajet mis à part.
      const sum = (f: (r: (typeof all)[0][0]) => number): number => all.flat().reduce((n, r) => n + f(r), 0);
      expect(sum((r) => r.aimed)).toBeGreaterThan(4);
      if (rtt <= 300) expect(sum((r) => r.hits) / sum((r) => r.aimed)).toBeGreaterThan(0.6);
      expect(sum((r) => r.taken)).toBeGreaterThan(5);
      expect(sum((r) => r.unfair)).toBeLessThanOrEqual(rtt > 300 ? 3 : 1);
    }, 30_000);
});
describe("se recacher au dernier moment", () => {
  beforeAll(bareStreet);
  it("une épaule qui dépasse d'un pilier se voit ; le corps rentré, non ; un robot attend le milieu du corps", () => {
    const seen = (out: number, robot = false): boolean =>
      behind("pilier", () => {
        const host = new HeistHost([{ id: "g", name: "G", color: 0 }, { id: "v", name: "V", color: 0 }], { ...SET, map: "rue" }, 9);
        const w = host.world;
        w.phase = Phase.Play;
        const [g, v] = [w.actors[0]!, w.actors[1]!];
        place(w, 0, 14, 11.5);
        place(w, 1, 23.5, 11.5 + out);
        g.aim = { b: 0, dir: 0, yaw: 0, pitch: 0 };
        g.view = w.tick;
        v.lit = 1;
        if (robot) g.bot = new Brain(new Rng(1), "vif", 0);
        return canSee(w, g, v);
      });
    expect(seen(0.1)).toBe(false);
    expect(seen(0.3)).toBe(true);
    expect(seen(0.3, true)).toBe(false);
    expect(seen(0.9, true)).toBe(true);
  });
  for (const cover of ["muret", "pilier"] as const)
    for (const [rtt, loss] of [[0, 0], [150, 0], [300, 0], [300, 0.02]] as const)
      it(`${cover}, ${rtt} ms${loss ? ", 2 % de perte" : ""} : on est touché quand on se montre, jamais une fois recaché`, () => {
        const link = { rtt, jitter: rtt ? 20 : 0, loss };
        const all = [1, 2, 3].map((seed) =>
          behind(cover, () => runBench([link, link], {
            seconds: 30, seed: rtt + seed, players: [sniper(), peeker(cover)],
            setup: ({ world: w }) => {
              open(w);
              const [g, v] = [w.actors[0]!, w.actors[1]!];
              Object.assign(g.body, postedAt.guard);
              Object.assign(v.body, postedAt.thief);
              // Il encaisse sans tomber : on compte les coups, pas les chutes.
              v.hp = 1e9;
            },
          }).reports[1]!),
        );
        const sum = (f: (r: (typeof all)[0]) => number): number => all.reduce((n, r) => n + f(r), 0);
        expect(sum((r) => r.taken), "coups reçus").toBeGreaterThan(8);
        // Avec des pertes, « je me baisse » peut arriver en retard au serveur : rare, et aucune règle n'y peut rien.
        expect(sum((r) => r.unfair), "coups reçus une fois recaché").toBeLessThanOrEqual(loss ? sum((r) => r.taken) * 0.1 : 0);
      }, 30_000);
});
/** La grande rue, sans objets dans les jambes. */
function open(w: World): void {
  for (const t of w.things) if (t.y > 4 && t.y < 13) t.k = -1;
  Object.assign(w.actors[0]!.body, { x: 14, y: 11 });
  Object.assign(w.actors[1]!.body, { x: 20, y: 8.6 });
}

describe("choisir son personnage : un appui unique, jamais perdu", () => {
  const TICK = 1000 / 60;
  /** `press` : tick de l'appui ; `road` : le lien laisse-t-il passer à ce tick, dans ce sens ? */
  const chosen = (press: number, road: (t: number, up: boolean) => boolean): boolean => {
    const host = new HeistHost([{ id: "a", name: "A", color: 0 }, { id: "b", name: "B", color: 1 }], { maxPlayers: 6, map: "rue", rounds: 2, roundSec: 180 }, 5);
    const net = new HeistClient(0, 1);
    const me = host.world.actors[0]!;
    const was = me.body.cls;
    const other = me.team === Team.Thief ? (was === 2 ? Key.Two : Key.One) : was === 0 ? Key.Two : Key.One;
    let [up, down]: [Uint8Array[], Uint8Array[]] = [[], []];
    for (let t = 1; t < 300; t++) {
      const bytes = net.tickInput({ b: t === press ? other : 0, dir: 0, yaw: 0, pitch: 0 }, t * TICK);
      if (bytes) up.push(bytes);
      if (road(t, true)) up.forEach((b) => host.input("a", b)), (up = []);
      host.step();
      const snap = host.snapshotFor("a");
      if (snap) down.push(snap);
      if (road(t, false)) down.forEach((b) => net.onSnapshot(b, t * TICK)), (down = []);
    }
    return me.body.cls !== was;
  };
  it("premiers gestes arrivés d'un bloc, pendant le chargement", () => {
    for (let press = 8; press < 28; press++) expect(chosen(press, (t, up) => !up || t > 28), `tick ${press}`).toBe(true);
  });
  it("appui fait pendant l'arrêt affiché", () => {
    for (let press = 60; press < 130; press += 3) expect(chosen(press, (t) => t < 60 || t > 130), `tick ${press}`).toBe(true);
  });
});

describe("nouvelle manche", () => {
  it("l'écran ne montre personne là où il était dans l'ancienne", () => {
    const ids = ["a", "b", "c", "d"];
    const host = new HeistHost(ids.map((id) => ({ id, name: id, color: 0 })), { maxPlayers: 6, map: "rue", rounds: 4, roundSec: 180 }, 5);
    const w = host.world;
    const net = new HeistClient(0, 1);
    const road: { at: number; go: () => void }[] = [];
    let checked = 0;
    let started = 0;
    for (let t = 1; t < 400; t++) {
      if (t === 200) startRound(w, w.round + 1);
      const now = t * (1000 / 60);
      host.step();
      const bytes = host.snapshotFor("a");
      if (bytes) road.push({ at: t + 6, go: () => net.onSnapshot(bytes, now + 100) });
      while (road[0] && road[0].at <= t) road.shift()!.go();
      const up = net.tickInput({ b: 0, dir: 0, yaw: 0, pitch: 0 }, now);
      if (up) host.input("a", up);
      const s = net.scene(now, 1);
      if (!s || s.round !== 1) continue;
      started ||= t;
      if (t > started + 20) break;
      for (const p of s.actors) if (p.seen) checked++, expect(Math.hypot(p.x - w.actors[p.slot]!.body.x, p.y - w.actors[p.slot]!.body.y), `place ${p.slot}, tick ${t}`).toBeLessThan(1.5);
    }
    expect(checked).toBeGreaterThan(20);
  });
});
