import { describe, expect, it } from "vitest";
import { ByteWriter } from "../../binary.js";
import { runBench } from "./bench.js";
import { Key } from "./crab.js";
import { BernardsClient, BernardsHost, EVENT_NAMES, TICK_MS, decodeInput, decodeSnapshot, encodeInput } from "./net.js";
import type { BernardsSettings } from "./sim.js";

const SET: BernardsSettings = { maxPlayers: 6, nights: 3, nightSec: 300, crowd: "normaux" };
const host = (n = 1, seed = 8) => new BernardsHost(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: i })), SET, seed);
const packet = (seq: number, b: number = Key.Move, page = 1, ack = 0xffff) => encodeInput({ page, ack, view: 0, seq, input: { b, dir: 64, aim: 0, choice: 0 } });

describe("paquets de gestes", () => {
  it("font l'aller-retour, et refusent le reste", () => {
    const p = { page: 3, ack: 77, view: 1234, seq: 65535, input: { b: 21, dir: 255, aim: 3, choice: 2 } };
    expect(decodeInput(encodeInput(p))).toEqual(p);
    expect(decodeInput(new Uint8Array([]))).toBeNull();
    expect(decodeInput(new Uint8Array([9, 1, 2, 3]))).toBeNull();
    expect(decodeInput(new Uint8Array([...encodeInput(p), 0]))).toBeNull();
    expect(decodeInput(encodeInput({ ...p, input: { ...p.input, b: 200 } }))).toBeNull();
    expect(decodeInput(encodeInput({ ...p, input: { ...p.input, choice: 9 } }))).toBeNull();
  });

  it("ne plantent jamais le serveur, quoi qu'on envoie", () => {
    const h = host();
    for (let i = 0; i < 3000; i++) {
      const junk = Uint8Array.from({ length: i % 24 }, (_, k) => (i * 31 + k * 97) & 255);
      h.input("p0", junk);
      if (i % 5 === 0) h.step();
    }
    expect(h.input("inconnu", packet(1))).toBe(false);
  });
});

describe("instantanés", () => {
  it("redonnent la même table en complet et en delta, et le delta est petit", () => {
    const h = host(2);
    const net = new BernardsClient(0, h.world.seed, 1);
    let full = 0;
    let delta = 0;
    let count = 0;
    for (let t = 0; t < 600; t++) {
      h.input("p0", net.tickInput({ b: Key.Move, dir: 64, aim: 0, choice: 0 }, t * TICK_MS));
      h.step();
      if (!h.fresh) continue;
      const data = h.snapshotFor("p0")!;
      if (!full) full = data.length;
      else (delta += data.length), count++;
      expect(net.onSnapshot(data, t * TICK_MS)).toBe(true);
      const s = net.scene(t * TICK_MS, 1)!;
      expect(s.crabs[0]!.x).toBeCloseTo(net.local!.x, 1);
    }
    expect(delta / count).toBeLessThan(full / 6);
  });

  it("demandent un complet quand la base manque, et refusent un paquet tronqué", () => {
    const h = host();
    for (let t = 0; t < 6; t++) h.step();
    const data = h.snapshotFor("p0")!;
    expect(decodeSnapshot(data, () => undefined)).not.toBe("nobase");
    expect(decodeSnapshot(data.slice(0, 40), () => undefined)).toBeNull();
    expect(decodeSnapshot(new ByteWriter().u8(2).u16(9).u16(8).varuint(1).u16(0).finish(), () => undefined)).toBe("nobase");
    expect(EVENT_NAMES.length).toBeLessThan(256);
  });
});

describe("temps de jeu", () => {
  it("rejoue une rafale en retard en entier, sans jamais accorder plus que le temps écoulé", () => {
    const h = host();
    // Une seconde de silence, puis soixante gestes d'un coup : tous joués, vite.
    for (let t = 0; t < 60; t++) h.step();
    const y0 = h.world.crabs[0]!.y;
    for (let k = 1; k <= 60; k++) h.input("p0", packet(k));
    for (let t = 0; t < 20; t++) h.step();
    expect(h.world.crabs[0]!.seq).toBe(60);
    expect(h.world.crabs[0]!.y - y0).toBeGreaterThan(4);
    // Un tricheur qui envoie dix fois trop : il n'avance pas plus vite que les autres.
    let seq = 60;
    const y1 = h.world.crabs[0]!.y;
    for (let t = 0; t < 180; t++) {
      for (let k = 0; k < 10; k++) h.input("p0", packet(++seq));
      h.step();
    }
    expect(h.world.crabs[0]!.y - y1).toBeLessThan(5.6 * 4.4);
  });

  it("reprend après un rechargement de page, numérotation remise à zéro", () => {
    const h = host();
    for (let k = 1; k < 500; k++) {
      h.input("p0", packet(k, 0 as number));
      h.step();
    }
    const y = h.world.crabs[0]!.y;
    for (let k = 1; k < 60; k++) {
      h.input("p0", packet(k, Key.Move, 2));
      h.step();
    }
    expect(h.world.crabs[0]!.y).toBeGreaterThan(y + 2);
  });

  it("après une pause, l'horloge du client se recale en une seconde", () => {
    const h = host();
    const net = new BernardsClient(0, h.world.seed, 1);
    let now = 0;
    const play = (ticks: number) => {
      for (let t = 0; t < ticks; t++) {
        now += TICK_MS;
        h.step();
        if (h.fresh) net.onSnapshot(h.snapshotFor("p0")!, now);
        net.scene(now, 1);
      }
    };
    play(300);
    now += 900; // l'hôte met en pause moins d'une seconde
    play(90);
    const behind = h.world.tick - net.viewTick(now);
    expect(behind).toBeGreaterThan(2);
    expect(behind).toBeLessThan(16);
  });

  it("un départ définitif rend sa coquille à la rue", () => {
    const h = host(2);
    h.forfeit("p1");
    for (let t = 0; t < 30; t++) h.step();
    expect(h.world.crabs[1]!.away).toBe(true);
    expect(h.input("p1", packet(1))).toBe(false);
  });
});

describe("à 0, 150, 300 et 400 ms, gigue et 2 % de perte", () => {
  const link = (rtt: number) => ({ rtt, jitter: rtt ? 20 : 0, loss: rtt ? 0.02 : 0 });
  it.each([0, 150, 300, 400])("%i ms : réaction immédiate, prédiction fidèle, prises justes", (rtt) => {
    for (const night of [0, 2]) {
      const [r] = runBench([link(rtt)], { seconds: 40, night, seed: rtt + night, bold: 2, settings: { crowd: "mefiants" } }).reports;
      expect(r!.reaction).toBe(0);
      expect(r!.median).toBeLessThan(0.02);
      expect(r!.jolts).toBeLessThan(0.03);
      expect(r!.unfair).toBe(0);
      expect(r!.down).toBeLessThan(6000);
    }
  }, 30_000);

  it("un joueur proche et un joueur loin jouent la même nuit sans se gêner", () => {
    const { reports } = runBench([link(20), link(300)], { seconds: 60, night: 1, seed: 3 });
    for (const r of reports) {
      expect(r.reaction).toBe(0);
      // Deux sous le même canapé : chacun découvre avec retard les changements d'avis de l'autre.
      expect(r.jolts).toBeLessThan(0.1);
    }
    expect(reports[0]!.delay).toBeLessThan(reports[1]!.delay);
  }, 30_000);
});
