import { describe, expect, it, vi } from "vitest";
import { pack, toText, wary, type Copy } from "../../carry/index.js";
import type { Rows } from "../../net/rows.js";
import { readSnapshot, type Snapshot } from "../../net/wire.js";
import { Key, Team } from "./body.js";
import { heistCarry } from "./carry.js";
import { theHeistGame, type HeistView } from "./definition.js";
import { HeistClient, TICK_MS, type HeistHost, type HeistSaved } from "./net.js";
import { shutFor } from "./exits.js";
import { Phase, Prize, hurt, type HeistSettings } from "./sim.js";
import { AT_GLOWS, AT_THINGS } from "./table.js";

// Une machine chargée va cinq fois moins vite : ces délais ne jugent rien.
vi.setConfig({ testTimeout: 60_000 });

const engine = theHeistGame.realtime!;
const people = (n: number) => Array.from({ length: n }, (_, k) => ({ id: `j${k}`, name: `Joueur ${k}`, color: 100 + k }));
const settingsOf = (over: Partial<HeistSettings>): HeistSettings => ({ ...theHeistGame.settings.parse({}), rounds: 2, roundSec: 60, ...over }) as HeistSettings;
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const plain = (v: unknown) => JSON.parse(JSON.stringify(v)) as any;
const wire = (v: unknown) => JSON.parse(toText(v)) as HeistSaved;

/** Des joueurs qui courent partout et touchent à tout, sans retard. */
function play(host: HeistHost, ticks: number, seed: number, watch?: (frame: Uint8Array, slot: number, now: number) => void) {
  const random = seeded(seed);
  const n = host.world.humans;
  const nets = Array.from({ length: n }, (_, k) => new HeistClient(k, seed + k));
  const keys = nets.map(() => ({ b: 0, dir: 0, yaw: 0, pitch: 0 }));
  for (let t = 1; t <= ticks; t++) {
    const now = t * TICK_MS;
    nets.forEach((net, k) => {
      if (random() < 0.05) keys[k] = { b: Key.Move | (random() < 0.4 ? Math.floor(random() * 4096) : Key.Use), dir: Math.floor(random() * 256), yaw: Math.floor(random() * 4096), pitch: 2048 };
      const bytes = net.tickInput(keys[k]!, now);
      if (bytes) host.input(`j${k}`, bytes);
    });
    engine.step(host);
    nets.forEach((net, k) => {
      const frame = engine.snapshotFor(host, `j${k}`);
      if (!frame) return;
      watch?.(frame, k, now);
      net.onSnapshot(frame, now);
    });
  }
}
const begin = (s: HeistSettings, n: number, seed: number) => engine.create(people(n), s as never, { rng: (k) => (seed * 7919) % k, now: 0 }) as HeistHost;
const again = (saved: unknown, n: number, s: HeistSettings) => heistCarry.restore(saved, people(n), s, { rng: () => 0, now: 0 }) as HeistHost | null;

describe("une partie de TheHeist change de main", () => {
  it.each([["casino", 2, 900], ["rue", 4, 801], ["metro", 6, 702], ["casino", 5, 801], ["metro", 3, 1200]] as const)("%s à %i : le monde repris est le même, objets, lumière et mémoire des vigiles compris", (map, n, ticks) => {
    const s = settingsOf({ map });
    const host = begin(s, n, 3 + n);
    play(host, ticks, 11);
    const saved = plain(host.save()) as HeistSaved;
    const next = again(saved, n, s)!;
    expect(next).not.toBeNull();
    expect(plain(next.save())).toEqual(saved);
    const [a, b] = [host.world, next.world];
    expect([...b.light.lamps]).toEqual([...a.light.lamps]);
    expect(plain(b.jobs)).toEqual(plain(a.jobs));
    expect(plain(b.space.extra)).toEqual(plain(a.space.extra));
    // Chacun reçoit la même image : un vigile n'apprend rien de ce qui a bougé dans son dos.
    for (const a of host.world.actors.slice(0, n)) {
      const [x, y] = [host, next].map((h) => readSnapshot(new HeistReader(h, a.id).full(), () => undefined)!);
      expect(x!.tick).toBe(y!.tick);
      // Un voleur connaît tout le décor, mais à des places tirées de nouveau : même contenu, autre ordre.
      const things = (r: Rows) => r.slice(AT_THINGS, AT_GLOWS).map((v) => v.join()).sort();
      const rest = (r: Rows) => [...r.slice(0, AT_THINGS), ...r.slice(AT_GLOWS)];
      if (a.team === Team.Guard) expect(y!.rows.slice(AT_THINGS, AT_GLOWS)).toEqual(x!.rows.slice(AT_THINGS, AT_GLOWS));
      expect(things(y!.rows)).toEqual(things(x!.rows));
      expect(rest(y!.rows)).toEqual(rest(x!.rows));
    }
  });

  it("la suite se joue : manche suivante, points et fin de partie", () => {
    const s = settingsOf({ map: "casino" });
    const host = begin(s, 2, 5);
    // La préparation, puis un peu de jeu.
    play(host, 900, 4);
    expect(host.world.phase).toBe(Phase.Play);
    const next = again(wire(host.save()), 2, s)!;
    const rounds = new Set<number>();
    for (let k = 0; k < 12 && next.world.phase !== Phase.Over; k++) {
      rounds.add(next.world.round);
      next.world.phaseEnd = next.world.tick + 3;
      play(next, 45, 9 + k);
    }
    expect([...rounds]).toEqual([0, 1]);
    expect(next.world.phase).toBe(Phase.Over);
    expect(next.world.results).toHaveLength(2);
    expect((engine.view(next, "j0") as HeistView).ended).not.toBeNull();
  });

  it("une copie reste légère", async () => {
    const s = settingsOf({ map: "metro" });
    const host = begin(s, 6, 2);
    play(host, 640, 6);
    const bytes = await pack({ term: 1, at: 1, state: host.save() } satisfies Copy);
    expect(bytes.length).toBeLessThan(9000);
  });
});

/** Un instantané entier de ce joueur, sans toucher au réseau de la partie. */
class HeistReader {
  constructor(private readonly h: HeistHost, private readonly id: string) {}
  full(): Uint8Array {
    const net = (this.h as unknown as { net: { remotes: Map<string, { sent: Map<number, Rows>; ack: number; ackAt: number }>; tick: number; snapshotFor(id: string): Uint8Array } }).net;
    const r = net.remotes.get(this.id)!;
    Object.assign(r, { ack: 0, ackAt: net.tick });
    return net.snapshotFor(this.id);
  }
}

describe("TheHeist : ce qui vient d'un ami est hostile", () => {
  const s = settingsOf({ map: "casino" });

  it("une partie toute neuve se relit, quel que soit le tirage de départ", () => {
    for (const seed of [0, 1, 613_566_757, 1_015_392_583, 2 ** 31 - 1])
      for (const n of [2, 4, 6]) {
        const s = settingsOf({ map: "hasard" });
        const host = engine.create(people(n), s as never, { rng: (k) => Math.min(seed, k - 1), now: 0 }) as HeistHost;
        const saved = wire(host.save());
        expect(plain(again(saved, n, s)!.save())).toEqual(plain(saved));
      }
  });

  it("un objet tombé, une longue partie, un lieu suivant plus petit : la copie se relit toujours", () => {
    const s = settingsOf({ map: "casino", rounds: 6, roundSec: 300 });
    const host = begin(s, 2, 5);
    const w = host.world;
    for (let k = 0; k < 4000 && w.phase !== Phase.Play; k++) engine.step(host);
    const [thief, guard] = [Team.Thief, Team.Guard].map((t) => w.actors.find((a) => a.team === t)!);
    Object.assign(w.prizes[0]!, { st: Prize.Carried, by: thief!.slot });
    Object.assign(thief!, { bag: true, safe: 0 });
    expect(again(plain(host.save()), 2, s)).not.toBeNull();
    hurt(w, thief!, guard!, 999);
    expect(w.prizes[0]!.st).toBe(Prize.Ground);
    for (let k = 0; k < 5; k++) {
      expect(again(plain(host.save()), 2, s)).not.toBeNull();
      for (let t = 0; t < 30; t++) engine.step(host);
    }
    const saved = plain(host.save());
    // La lumière baissait autour de la quarantième vitrine du lieu d'avant : ici, il n'y en a pas autant.
    expect((again({ ...saved, world: { ...saved.world, fadeAt: 40 } }, 2, s) as HeistHost).world.fadeAt).toBe(0);
    // Une demi-heure de jeu, et un vigile touche l'objet à terre.
    const late = structuredClone(saved);
    late.world.prizes[0] = { ...late.world.prizes[0], t: 105_120, work: 105_000 };
    expect(again(late, 2, s)).not.toBeNull();
  });

  it("un sac sans objet, ou un objet porté par personne, est refusé", () => {
    const s = settingsOf({ map: "casino" });
    const host = begin(s, 2, 5);
    play(host, 60, 3);
    const saved = plain(host.save());
    const lie = (change: (w: any) => void) => {
      const copy = structuredClone(saved);
      change(copy.world);
      return again(copy, 2, s);
    };
    expect(lie(() => {})).not.toBeNull();
    expect(lie((w) => (w.actors[0].bag = true))).toBeNull();
    // Le moteur laisse un voleur au sac plein vider une seconde vitrine ; assommé, il n'en lâche qu'un.
    expect(lie((w) => Object.assign(w.prizes[0], { st: Prize.Carried, by: 0 }))).not.toBeNull();
    expect(lie((w) => Object.assign(w.prizes[0], { st: Prize.Carried, by: -1 }))).toBeNull();
  });

  it("une copie truquée est refusée, ou se joue sans exception ; pseudos et réglages restent ceux de la salle", () => {
    const host = begin(s, 3, 4);
    play(host, 1000, 3);
    const good = wire(host.save());
    const hostile: unknown[] = [-1, 1e9, 1e300, null, 0.5, "x", [], {}, true, 55, -5000];
    let [refused, played, k] = [0, 0, 0];
    const visit = (at: any, path: (string | number)[]) => {
      if (typeof at === "object" && at !== null) return void Object.keys(at).forEach((key) => visit(at[key], [...path, key]));
      // Des centaines d'objets et de souvenirs se valent.
      if (k++ % (path.includes("things") || path.includes("rows") || path.includes("slots") ? 17 : 1)) return;
      const copy = structuredClone(good) as any;
      path.slice(0, -1).reduce((o, key) => o[key], copy)[path.at(-1)!] = hostile[k % hostile.length];
      const next = again(copy, 3, s);
      if (!next) return void refused++;
      if (played++ % 4) return;
      for (let t = 0; t < 6; t++) engine.step(next), next.fresh && engine.snapshotFor(next, "j0");
      expect((engine.view(next, "j0") as HeistView).players.slice(0, 3).map((p) => p.name)).toEqual(people(3).map((p) => p.name));
    };
    visit(good, []);
    expect(refused).toBeGreaterThan(played);
    for (const junk of [null, 1, [], {}, { world: {}, minds: [] }, { ...good, world: { ...good.world, maps: ["rue", "rue"] } }, { ...good, world: { ...good.world, things: [] } }]) expect(again(junk, 3, s)).toBeNull();
  });

  it("la vue est refaite : ni pseudo, ni réglage ne viennent de lui", () => {
    const host = begin(s, 2, 8);
    const sent = plain(engine.view(host, "j0")) as HeistView;
    expect(heistCarry.view(sent, people(2), s)).toEqual(sent);
    const lie = plain(sent) as HeistView;
    lie.players.forEach((p) => Object.assign(p, { name: "Va sur ce site", id: "x", color: 0 }));
    lie.rounds = 99;
    const kept = heistCarry.view(lie, people(2), s) as HeistView;
    expect(kept.rounds).toBe(2);
    expect(kept.players.map((p) => p.name).join()).not.toMatch(/site/);
    expect(kept.players[0]).toMatchObject({ id: "j0" });
    for (const bad of [{ players: [] }, { round: 9 }, { results: [{ map: "x", won: 0, how: 0 }] }, { ended: { titles: ["a\nb"] } }]) expect(heistCarry.view({ ...sent, ...bad }, people(2), s)).toBeNull();
  });

  it("ses instantanés honnêtes passent tous, dans les trois lieux ; un nombre truqué est refusé ou ne casse pas l'image", () => {
    let sample: Snapshot | null = null;
    for (const [map, n, ticks] of [["rue", 2, 700], ["metro", 6, 400], ["casino", 4, 1500]] as const) {
      const host = begin(settingsOf({ map }), n, 6 + n);
      const bases = people(n).map(() => new Map<number, Rows>());
      let no = 0;
      const checks = people(n).map(() => wary(heistCarry, n, () => no++));
      play(host, ticks, 5, (frame, k, now) => {
        const snap = readSnapshot(frame, (t) => bases[k]!.get(t))!;
        bases[k]!.set(snap.tick, snap.rows);
        if (!checks[k]!(snap, now)) throw new Error(`${map}, tick ${snap.tick}, joueur ${k} : refusé à tort`);
        if (k === 0 && snap.events.length > 0) sample = snap;
      });
      expect(no).toBe(0);
    }
    const snap = sample!;
    let [refused, passed] = [0, 0];
    snap.rows.forEach((row, i) => {
      if (i > 20 && i % 9) return;
      row.forEach((_, j) => {
        for (const bad of [-7, 2 ** 30, -(2 ** 30)]) heistCarry.sane!({ ...snap, rows: snap.rows.map((r, q) => (q === i ? r.map((v, x) => (x === j ? bad : v)) : r)) }, 4) ? passed++ : refused++;
      });
    });
    expect(refused).toBeGreaterThan(passed * 3);
    expect(heistCarry.sane!({ ...snap, rows: snap.rows.slice(1) }, 4)).toBe(false);
    expect(heistCarry.sane!({ ...snap, tick: 1e8 }, 4)).toBe(false);
    for (const event of [{ kind: 99, who: 0, data: [0, 0, 0, 0] }, { kind: 1, who: 30, data: [0, 0, 0, 0] }, { kind: 1, who: 0, data: [] }]) expect(heistCarry.sane!({ ...snap, events: [{ tick: snap.tick, event }] }, 4)).toBe(false);
  });

  it("un objet volé d'entrée : le compte à rebours, puis une sortie ouverte, ne font pas refuser la partie", () => {
    const host = begin(settingsOf({ map: "rue" }), 2, 8);
    const w = host.world;
    while (w.phase !== Phase.Play) engine.step(host);
    Object.assign(w, { fled: w.tick, openAt: w.tick + 3000 });
    const net = new HeistClient(0, 8);
    const bases = new Map<number, Rows>();
    let seen = 0;
    for (let t = 1; t <= 120; t++) {
      const now = t * TICK_MS;
      const bytes = net.tickInput({ b: 0, dir: 0, yaw: 0, pitch: 0 }, now);
      if (bytes) host.input("j0", bytes);
      engine.step(host);
      const frame = engine.snapshotFor(host, "j0");
      if (!frame) continue;
      const snap = readSnapshot(frame, (b) => bases.get(b))!;
      bases.set(snap.tick, snap.rows);
      net.onSnapshot(frame, now);
      if (t === 60) Object.assign(w, { openAt: w.tick, exit: 2 });
      expect(shutFor(w)).toBe(t < 60 ? Math.ceil((w.openAt - w.tick) / 60) : 0);
      expect(heistCarry.sane!(snap, 2)).toBe(true);
      seen++;
    }
    expect(seen).toBeGreaterThan(20);
    expect(again(plain(host.save()), 2, settingsOf({ map: "rue" }))!.world.openAt).toBe(w.openAt);
  });
});
