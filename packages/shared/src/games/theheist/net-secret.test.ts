import { describe, expect, it } from "vitest";
import { readSnapshot, writePacket } from "../../net/wire.js";
import type { Rows } from "../../net/rows.js";
import { Key, Team, newBody, toTurn, type Input } from "./body.js";
import { Brain } from "./bots.js";
import { Cls } from "./classes.js";
import { AT_ACTORS, AT_THINGS, HeistHost, SLOTS } from "./net.js";
import { Rng } from "./rng.js";
import { Phase, canSee, type HeistSettings, type World } from "./sim.js";

/** Le secret pendant un pic : ce qui part en retard, ralenti ou au rattrapage n'en dit pas plus qu'en temps normal. */

const SET: HeistSettings = { maxPlayers: 6, map: "casino", rounds: 4, roundSec: 180 };
const codec = { write: (w: import("../../binary.js").ByteWriter, i: Input) => void w.u16(i.b).u8(i.dir).u16(i.yaw).u16(i.pitch), read: (): Input => { throw new Error(); } };
const hex = (d: Uint8Array | null): string => (d ? Buffer.from(d).toString("hex") : "rien");
declare const Buffer: { from(d: Uint8Array): { toString(e: "hex"): string } };

function duel(seed: number, thief: number): { host: HeistHost; w: World } {
  const host = new HeistHost([{ id: "g", name: "G", color: 0 }, { id: "v", name: "V", color: 0 }], SET, seed);
  const w = host.world;
  expect(w.actors.map((a) => a.team)).toEqual([Team.Guard, Team.Thief]);
  w.actors[0]!.body = newBody(Cls.Tireur);
  w.actors[1]!.body = newBody(thief);
  w.phase = Phase.Play;
  w.phaseEnd = w.eventAt = 1e9;
  return { host, w };
}

/** Un joueur dont la montée ou la descente gèle : ce qu'il envoie attend, ce qu'on lui envoie aussi. */
class Peer {
  private seq = 0;
  private up: Uint8Array[] = [];
  private down: Uint8Array[] = [];
  private ack = 0;
  private readonly tables = new Map<number, Rows>();
  /** Ce qui lui arrive, dans l'ordre. */
  readonly got: { at: number; tick: number; rows: Rows; quiet: number; raw: string; events: { who: number; kind: number }[] }[] = [];

  constructor(
    private readonly host: HeistHost,
    private readonly id: string,
    private readonly frozen: (t: number) => { up: boolean; down: boolean },
  ) {}

  send(t: number, input: Partial<Input>): void {
    const commands = [{ seq: ++this.seq, view: Math.max(0, t - 9), input: { b: 0, dir: 0, yaw: 0, pitch: 0, ...input } }];
    this.up.push(writePacket(codec, { page: 1, ack: this.ack, commands }));
    if (!this.frozen(t).up) for (const p of this.up.splice(0)) expect(this.host.input(this.id, p)).toBe(true);
  }
  receive(t: number): void {
    const bytes = this.host.snapshotFor(this.id);
    if (bytes) this.down.push(bytes);
    if (this.frozen(t).down) return;
    for (const raw of this.down.splice(0)) {
      const s = readSnapshot(raw, (k) => this.tables.get(k));
      if (!s) throw new Error("illisible");
      this.tables.set(s.tick, s.rows);
      this.ack = s.tick;
      this.got.push({ at: t, tick: s.tick, rows: s.rows, quiet: s.quiet, raw: hex(raw), events: s.events.map((e) => e.event) });
    }
  }
}
const calm = () => ({ up: false, down: false });
const gel = (from: number, to: number, way: "up" | "down" | "both") => (t: number) => ({ up: way !== "down" && t >= from && t < to, down: way !== "up" && t >= from && t < to });

describe("le secret pendant un pic", () => {
  const cases = (["up", "down", "both"] as const).flatMap((way) => (["vigile", "voleur"] as const).map((who) => ({ way, who })));
  it.each(cases)("$who gelé ($way) : un voleur dans le noir donne au vigile les mêmes octets qu'une pièce vide", ({ way, who }) => {
    const run = (there: boolean): string[] => {
      const { host, w } = duel(4, Cls.Technicien);
      w.zoneOn.fill(0);
      w.broken.fill(1);
      w.light.lamps.fill(0);
      w.things.forEach((t) => (t.k = -1));
      Object.assign(w.actors[0]!.body, { x: 14, y: 9.4, z: 0 });
      Object.assign(w.actors[1]!.body, { x: there ? 24 : 40, y: there ? 9.4 : 26, z: 0 });
      const freeze = gel(120, 210, way);
      const g = new Peer(host, "g", who === "vigile" ? freeze : calm);
      const v = new Peer(host, "v", who === "voleur" ? freeze : calm);
      for (let t = 0; t < 420; t++) {
        // Lampe éteinte, le vigile regarde droit vers lui ; le voleur va et vient à pas de loup.
        g.send(t, { b: t === 0 ? Key.Drop : 0 });
        v.send(t, { b: Key.Move | Key.Walk, dir: t % 120 < 60 ? 64 : 192, yaw: toTurn(Math.PI) });
        host.step();
        g.receive(t);
        v.receive(t);
      }
      expect(w.actors[1]!.lit).toBeLessThan(0.05);
      // Le gel et le rattrapage ont bien eu lieu.
      if (way !== "up" && who === "vigile") expect(g.got.some((m, i) => i > 0 && m.at === g.got[i - 1]!.at)).toBe(true);
      expect(g.got.length).toBeGreaterThan(90);
      return g.got.map((m) => `${m.at} ${m.raw}`);
    };
    // Les premiers messages contiennent encore la lampe allumée du départ.
    expect(run(true).slice(5)).toEqual(run(false).slice(5));
  });

  it("des manches entières, gels à répétition des deux côtés : jamais la place, l'objet, l'événement ni le silence d'un voleur caché", () => {
    let [hidden, bursts, mute] = [0, 0, 0];
    for (const seed of [21, 22]) {
      const { host, w } = duel(seed, Cls.Ombre);
      // Trois gels par dizaine de secondes : du vigile, du voleur, puis des deux.
      const on = (t: number, a: number, b: number) => t % 600 >= a && t % 600 < b;
      const g = new Peer(host, "g", (t) => ({ up: on(t, 60, 150) || on(t, 420, 470), down: on(t, 80, 170) || on(t, 420, 470) }));
      const v = new Peer(host, "v", (t) => ({ up: on(t, 240, 330) || on(t, 420, 480), down: on(t, 420, 480) }));
      const brain = new Brain(new Rng(3), "vif", 1);
      /** Ce qui était vrai à chaque tick. */
      const past: { seen: boolean; k: number; x: number; y: number; real: boolean }[] = [];
      let checked = 0;
      for (let t = 0; t < 60 * 100 && w.phase === Phase.Play; t++) {
        if (t % 1500 === 1499) w.lives = 6;
        g.send(t, { b: Key.Move | (t % 200 < 3 ? Key.Drop : 0), dir: (Math.floor(t / 80) * 61) & 255, yaw: (t * 24) & 4095 });
        v.send(t, brain.think(w, w.actors[1]!));
        host.step();
        const b = w.actors[1]!.body;
        past[w.tick] = { seen: canSee(w, w.actors[0]!, w.actors[1]!), k: b.k, x: b.x, y: b.y, real: b.k >= 0 && w.things.some((o) => o.k === b.k && Math.hypot(o.x - b.x, o.y - b.y) < 0.05) };
        g.receive(t);
        v.receive(t);
        for (; checked < g.got.length; checked++) {
          const m = g.got[checked]!;
          if (checked && m.at === g.got[checked - 1]!.at) bursts++;
          // Vu dans la demi-seconde d'avant : une ligne ou un souvenir est encore légitime.
          const recent = past.slice(Math.max(1, m.tick - 36), m.tick + 1);
          if (recent.some((p) => p?.seen)) continue;
          hidden++;
          const now = past[m.tick]!;
          expect(m.rows[AT_ACTORS + 1]!.slice(1).every((x) => x === 0), "ligne du voleur").toBe(true);
          expect(m.quiet & 2, "son silence").toBe(0);
          if (w.tick === m.tick && v.got.length && m.tick - v.got.at(-1)!.tick > 30) mute++;
          if (now.k >= 0 && !now.real) {
            const fake = m.rows.slice(AT_THINGS, AT_THINGS + SLOTS).some((r) => r[0] === now.k + 1 && Math.hypot(r[1]! / 64 - now.x, r[2]! / 64 - now.y) < 0.05);
            expect(fake, "objet du voleur").toBe(false);
          }
          for (const e of m.events) expect(e.who, "auteur d'un événement").not.toBe(1);
        }
      }
    }
    expect(hidden).toBeGreaterThan(300);
    expect(bursts).toBeGreaterThan(50);
    expect(mute).toBeGreaterThan(0);
  }, 60_000);
});
