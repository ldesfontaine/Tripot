import { describe, expect, it, vi } from "vitest";
import { Carrier, Frame, MAX_COPY, pack, toText, unpack, wary } from "../../carry/index.js";
import { Btn } from "../../binary.js";
import { readSnapshot, type Snapshot } from "../../net/wire.js";
import type { Rows } from "../../net/rows.js";
import { stickCarry } from "./carry.js";
import { theStickGame, type StickView, type TheStickSettings } from "./definition.js";
import { ARENA_IDS } from "./arenas.js";
import { BrClient, TICK_MS, encodeInputPacket, type BrHost, type StickSaved } from "./net.js";
import { stepWorld } from "./sim.js";

// Une machine chargée va cinq fois moins vite : ces délais ne jugent rien.
vi.setConfig({ testTimeout: 60_000 });

const seats = [0, 1, 2, 3].map((k) => ({ id: `j${k}`, name: `Joueur ${k}`, color: 100 + k }));
const settingsOf = (over: Partial<TheStickSettings> = {}): TheStickSettings => ({ ...theStickGame.settings.parse({}), lives: 9, roundSec: 600, events: "beaucoup", ...over });
const ctx = (seed: number) => ({ rng: (n: number) => (seed * 48271) % n, now: 0 });
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const engine = theStickGame.realtime!;

/** Une vraie partie, chacun derrière son client, sans retard. Ils courent vers le milieu, tapent et ramassent au hasard. */
function play(host: BrHost, ticks: number, seed: number, watch?: (frame: Uint8Array, slot: number, now: number) => void, start = 0) {
  const random = seeded(seed);
  const n = host.world.fighters.length;
  let nets: BrClient[] = [];
  let round = -1;
  const keys = Array<number>(n).fill(0);
  for (let k = 0; k < ticks; k++) {
    const now = start + k * TICK_MS;
    if (round !== host.round) (round = host.round), (nets = host.world.fighters.map((f) => new BrClient(f.slot, host.world.arena, round)));
    nets.forEach((net, slot) => {
      if (random() < 0.12) keys[slot] = (host.world.fighters[slot]!.x < 800 ? Btn.Right : Btn.Left) | (Math.floor(random() * 128) & ~(Btn.Left | Btn.Right | Btn.Down));
      const bytes = net.tickInput(keys[slot]!, now);
      if (bytes.length) host.input(seats[slot]!.id, bytes);
    });
    engine.step(host);
    nets.forEach((net, slot) => {
      const bytes = engine.snapshotFor(host, seats[slot]!.id);
      if (!bytes) return;
      watch?.(bytes, slot, now);
      net.onSnapshot(bytes, now);
    });
  }
}
const begin = (settings: TheStickSettings, seed = 5, n = 4) => engine.create(seats.slice(0, n), settings as never, ctx(seed)) as BrHost;
/** Tel que JSON le transporte : un zéro négatif y perd son signe. */
const plain = (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown;
const wire = (v: unknown) => JSON.parse(toText(v)) as StickSaved;

describe("une partie de TheStick change de main", () => {
  it.each([["hasard", 4, 700], ["volcan", 2, 900], ["cave", 3, 500], ["roue", 4, 800], ["tour", 2, 333]] as const)("%s à %i : le monde repris est le même, et la suite aussi", (arena, n, ticks) => {
    const settings = settingsOf({ arena });
    const host = begin(settings, 5, n);
    play(host, ticks, 3);
    const saved = JSON.parse(JSON.stringify(host.save())) as StickSaved;
    const next = stickCarry.restore(saved, seats.slice(0, n), settings, ctx(1)) as BrHost;
    expect(next).not.toBeNull();
    expect(plain(next.save())).toEqual(saved);
    // Sans les instants passés, qui ne voyagent pas : mêmes touches, même monde.
    const [a, b] = [host.world, next.world];
    a.history = [];
    for (const f of [...a.fighters, ...b.fighters]) f.viewTick = -1;
    const random = seeded(9);
    for (let k = 0; k < 400; k++) {
      const keys = a.fighters.map(() => Math.floor(random() * 128));
      expect(plain(stepWorld(a, keys))).toEqual(plain(stepWorld(b, keys)));
    }
    expect(plain({ ...b, history: [], settings: 0 })).toEqual(plain({ ...a, history: [], settings: 0 }));
  });

  it("chacun continue avec un client neuf, à l'heure du monde, et la manche suivante arrive", () => {
    const settings = settingsOf({ lives: 1, rounds: 3, roundSec: 30 });
    const host = begin(settings);
    play(host, 300, 4);
    const next = stickCarry.restore(wire(host.save()), seats, settings, ctx(1)) as BrHost;
    const { tick } = next.world;
    const before = next.world.fighters.map((f) => f.x);
    let first = 0;
    play(next, 120, 8, (_, slot) => slot === 0 && first++);
    expect(next.world.tick).toBe(tick + 120);
    expect(first).toBeGreaterThan(40);
    // Les touches portent : quelqu'un a bougé.
    expect(next.world.fighters.some((f, k) => Math.abs(f.x - before[k]!) > 20 || f.lives === 0)).toBe(true);
    // La manche se termine au temps : le tirage des terrains, venu avec la copie, donne la suivante.
    next.world.endTick = next.world.tick + 30;
    play(next, 300, 8);
    expect(next.round).toBe(1);
    expect(next.world.arena).not.toBe(host.world.arena);
  });

  it("une copie pèse moins de 4 Ko comprimée, et se déplie à l'identique", async () => {
    const host = begin(settingsOf());
    let most = 0;
    for (let k = 0; k < 5; k++) {
      play(host, 300, 20 + k);
      const bytes = await pack(host.save());
      most = Math.max(most, bytes.length);
      expect((await unpack(bytes, MAX_COPY))!.value).toEqual(wire(host.save()));
    }
    expect(most).toBeLessThan(4096);
  });

  it("une copie trop grosse une fois dépliée, ou illisible, ne passe pas", async () => {
    const bomb = await pack("a".repeat(3_000_000));
    expect(bomb.length).toBeLessThan(10_000);
    expect(await unpack(bomb, MAX_COPY)).toBeNull();
    expect(await unpack(new Uint8Array([1, 2, 3]), MAX_COPY)).toBeNull();
    expect(await unpack(new Uint8Array(0), MAX_COPY)).toBeNull();
    expect(await unpack((await pack({ a: 1 })).slice(0, -3), MAX_COPY)).toBeNull();
  });
});

/** Toutes les feuilles d'un arbre JSON, chacune à remplacer. */
function* leaves(v: unknown, path: (string | number)[] = []): Generator<(string | number)[]> {
  if (path.length) yield path;
  if (typeof v !== "object" || v === null) return;
  for (const k of Object.keys(v)) yield* leaves((v as Record<string, unknown>)[k], [...path, Array.isArray(v) ? Number(k) : k]);
}
const swapped = (v: unknown, path: (string | number)[], to: unknown): unknown => {
  const out = structuredClone(v) as Record<string | number, unknown>;
  let at = out;
  for (const k of path.slice(0, -1)) at = at[k] as typeof at;
  at[path.at(-1)!] = to;
  return out;
};
const HOSTILE: unknown[] = [-1, 1e9, 1e308, -1e308, 0.5, null, "x".repeat(5000), "__proto__", [], {}, true, 255];

describe("ce qui vient d'un ami est hostile", () => {
  const settings = settingsOf({ rounds: 2 });

  it("une copie truquée est refusée, ou se joue sans dégât : pseudos, équipes et réglages restent ceux de la salle", () => {
    const host = begin(settings);
    play(host, 800, 6);
    const good = wire(host.save());
    let [refused, played] = [0, 0];
    const paths = [...leaves(good)];
    for (const [k, path] of paths.entries())
      for (const bad of [HOSTILE[k % HOSTILE.length], HOSTILE[(k * 5 + 3) % HOSTILE.length]]) {
        const next = stickCarry.restore(swapped(good, path, bad), seats, settings, ctx(1)) as BrHost | null;
        if (!next) {
          refused++;
          continue;
        }
        played++;
        for (let t = 0; t < 12; t++) engine.step(next);
        const v = engine.view(next, "j0") as StickView;
        expect(v.players.map((p) => p.name)).toEqual(seats.map((p) => p.name));
        expect([v.mode, v.roundSec, v.goal]).toEqual([settings.mode, settings.roundSec, settings.rounds]);
      }
    expect(refused).toBeGreaterThan(paths.length);
    expect(played).toBeGreaterThan(0);
  });

  it.each(["hasard", ...ARENA_IDS])("%s : aucune copie ni aucune image honnête n'est refusée, au plus fort de la mêlée", (arena) => {
    const at = settingsOf({ arena, lives: 5, roundSec: 40, rounds: 9 });
    const host = begin(at, 12 + arena.length);
    const random = seeded(7 + arena.length);
    const keys = [0, 0, 0, 0];
    for (let k = 1; k <= 1500; k++) {
      host.world.fighters.forEach((f, slot) => {
        if (random() < 0.12) keys[slot] = (f.x < 800 ? Btn.Right : Btn.Left) | (Math.floor(random() * 128) & ~(Btn.Left | Btn.Right | Btn.Down));
        // Il ne confirme rien : chaque image lui arrive entière.
        host.input(seats[slot]!.id, encodeInputPacket({ round: host.round, ackSnap: 0xffff, viewTick: host.world.tick, inputs: [{ seq: k, buttons: keys[slot]! }] }));
      });
      engine.step(host);
      const frame = engine.snapshotFor(host, "j0");
      const s = frame && readSnapshot(frame.subarray(1), () => undefined);
      if (s && !stickCarry.sane!(s, 4)) throw new Error(`image refusée au tick ${s.tick} : ${JSON.stringify(s.rows)}`);
      if (k % 4 === 0 && !stickCarry.restore(wire(host.save()), seats, at, ctx(1))) throw new Error(`copie refusée au tick ${host.world.tick} : ${JSON.stringify(host.save().world)}`);
    }
  });

  it("n'importe quoi à la place d'une copie", () => {
    for (const junk of [null, undefined, 1, "x", [], {}, { world: null }, { world: { fighters: [] } }]) expect(stickCarry.restore(junk, seats, settings, ctx(1))).toBeNull();
  });

  it("la vue est refaite : ni terrain, ni pseudo, ni texte ne viennent de lui", () => {
    const host = begin(settings);
    const sent = JSON.parse(JSON.stringify(engine.view(host, "j0"))) as StickView;
    const honest = stickCarry.view(sent, seats, settings) as StickView;
    expect(honest).toEqual(sent);
    const lie = { ...sent, ground: { ...sent.ground, solids: [], name: "<b>piège</b>" }, seal: "faux", goal: 99, players: [{ id: "j1", slot: 0, name: "Admin", color: 0, team: 3 }], extra: "x" };
    expect(stickCarry.view(lie, seats, settings)).toEqual(sent);
    for (const bad of [{ arena: "nulle-part" }, { arena: "__proto__" }, { arena: 3 }, { round: -1 }, { wins: [1] }, { wins: [1, 1, 1, 1e9] }, { last: 9 }, { how: { by: 0, src: 999 } }, { ended: { winner: 0 } }]) expect(stickCarry.view({ ...sent, ...bad }, seats, settings), JSON.stringify(bad)).toBeNull();
  });

  it("ses instantanés honnêtes passent tous ; un nombre truqué est refusé ou ne casse pas l'image", () => {
    const host = begin({ ...settings, lives: 1, rounds: 9, roundSec: 30 }, 11);
    const bases = new Map<string, Map<number, Rows>>();
    const seen: { s: Snapshot; now: number }[] = [];
    let no = 0;
    const checks = new Map<string, ReturnType<typeof wary>>();
    play(host, 2000, 12, (frame, slot, now) => {
      const key = `${frame[0]}:${slot}`;
      const base = bases.get(key) ?? new Map<number, Rows>();
      bases.set(key, base);
      const check = checks.get(key) ?? wary(stickCarry, 4, () => no++);
      checks.set(key, check);
      const s = readSnapshot(frame.subarray(1), (t) => base.get(t))!;
      base.set(s.tick, s.rows);
      expect(check(s, now)).toBe(true);
      if (slot === 0) seen.push({ s, now });
    });
    expect(no).toBe(0);
    expect(host.round).toBeGreaterThan(0);
    const { s } = seen.find((x) => x.s.events.length > 0 && x.s.rows.length > 7)!;
    let [refused, drawn] = [0, 0];
    s.rows.forEach((row, i) =>
      row.forEach((_, j) => {
        for (const bad of [-1, 9, 70_000, 2 ** 30, -(2 ** 30)]) {
          const rows = s.rows.map((r, k) => (k === i ? r.map((v, q) => (q === j ? bad : v)) : r));
          if (!stickCarry.sane!({ ...s, rows }, 4)) refused++;
          else drawn++;
        }
      }),
    );
    expect(refused).toBeGreaterThan(drawn);
    for (const rows of [[], [[]], s.rows.slice(1), [...s.rows, ...Array.from({ length: 4000 }, () => s.rows.at(-1)!)], s.rows.map((r) => [...r, 0])]) expect(stickCarry.sane!({ ...s, rows }, 4)).toBe(false);
    for (const event of [{ kind: 200, who: 0, data: [] }, { kind: 0, who: 0, data: [1] }, { kind: 0, who: 0, data: [0, 77, 1, 1, 1, 1] }]) expect(stickCarry.sane!({ ...s, events: [{ tick: s.tick, event }] }, 4)).toBe(false);
  });

  it("l'heure du jeu ne bondit pas : un numéro démesuré ferait refaire des millions de pas", () => {
    const host = begin(settings);
    for (let k = 0; k < 10; k++) engine.step(host);
    const s = readSnapshot(engine.snapshotFor(host, "j0")!.subarray(1), () => undefined)!;
    let no = 0;
    const check = wary(stickCarry, 4, () => no++);
    expect(check(s, 0)).toBe(true);
    expect(check({ ...s, tick: s.tick + 300 }, 5000)).toBe(true);
    expect(check({ ...s, tick: s.tick + 5000 }, 5100)).toBe(false);
    expect(check({ ...s, tick: 4e9 }, 5100)).toBe(false);
    expect(no).toBe(2);
    expect(wary(stickCarry, 4, () => {})({ ...s, tick: 4e9 }, 0)).toBe(false);
    // Une image plus vieille ne remet pas le compteur à zéro.
    check({ ...s, tick: 0 }, 5200);
    expect(check({ ...s, tick: s.tick + 9000 }, 5300)).toBe(false);
  });
});

describe("le porteur", () => {
  function carried(n = 3) {
    let now = 0;
    const settings = settingsOf();
    const sent = new Map<string, { kind: number; bytes: Uint8Array }[]>();
    const copies: { to: string; state: unknown }[] = [];
    const host = begin(settings, 5, n);
    const c = new Carrier(stickCarry, seats.slice(0, n), host, { send: (to, f) => void (sent.get(to) ?? sent.set(to, []).get(to)!).push({ kind: f[0]!, bytes: f.subarray(1) }), copy: (to, make) => void copies.push({ to, state: make() }) }, 7, () => now);
    const run = (ms: number) => {
      for (const end = now + ms; now < end; ) now += Math.min(end - now, Math.max(1, c.run()));
    };
    return { c, host, sent, copies, run, kinds: (id: string) => (sent.get(id) ?? []).map((f) => f.kind) };
  }

  it("avance à soixante pas par seconde, montre la partie à qui est relié, et copie", () => {
    const { c, host, copies, run, kinds, sent } = carried();
    c.join("j0");
    c.join("inconnu");
    run(500);
    c.join("j1");
    run(500);
    expect(Math.abs(host.world.tick - 60)).toBeLessThan(3);
    expect(kinds("j0")[0]).toBe(Frame.View);
    expect(kinds("j1")[0]).toBe(Frame.View);
    // Elle tient dans un paquet, et chacun la refait entière.
    const first = sent.get("j1")![0]!.bytes;
    expect(first.length).toBeLessThan(1100);
    expect(stickCarry.view((JSON.parse(String.fromCharCode(...first)) as { state: unknown }).state, seats.slice(0, 3), settingsOf())).toEqual(plain(engine.view(host, "j1")));
    // Tant qu'il ne confirme rien, on ne l'inonde pas.
    expect(kinds("j0").filter((k) => k === Frame.Image).length).toBeGreaterThan(12);
    expect(kinds("j1")).toContain(Frame.Image);
    expect(kinds("inconnu")).toEqual([]);
    expect(copies.filter((x) => x.to === "next").length).toBeGreaterThanOrEqual(4);
    expect(copies.filter((x) => x.to === "server").length).toBeLessThanOrEqual(2);
  });

  it("en pause, rien n'avance mais il donne signe de vie ; le temps de la pause ne se rattrape pas", () => {
    const { c, host, run, kinds } = carried();
    c.join("j0");
    run(300);
    c.pause(true);
    const { tick } = host.world;
    const heard = kinds("j0").length;
    run(3000);
    expect(host.world.tick).toBe(tick);
    expect(kinds("j0").slice(heard).every((k) => k === Frame.Beat)).toBe(true);
    expect(kinds("j0").length - heard).toBeGreaterThan(10);
    c.pause(false);
    run(100);
    expect(host.world.tick - tick).toBeLessThan(9);
  });

  it("un joueur qui inonde ou envoie n'importe quoi ne ralentit personne", () => {
    const { c, host, run } = carried();
    c.join("j0");
    c.join("j1");
    const random = seeded(3);
    for (let k = 0; k < 60; k++) {
      for (let q = 0; q < 200; q++) c.receive("j1", Uint8Array.from({ length: Math.floor(random() * 60) }, () => random() * 256));
      c.receive("j1", new Uint8Array(100_000));
      c.receive("personne", new Uint8Array(3));
      run(TICK_MS);
    }
    expect(Math.abs(host.world.tick - 60)).toBeLessThan(3);
  });

  it("arrêté, il rend l'état et n'avance plus ; un joueur parti perd ses vies", () => {
    const { c, host, run } = carried();
    c.join("j0");
    run(200);
    c.forfeit("j1");
    expect(host.world.fighters[1]!.lives).toBe(0);
    const last = c.stop();
    run(500);
    expect(host.world.tick).toBe((last.state as StickSaved).world.tick);
    expect(last).toMatchObject({ term: 7, at: host.world.tick });
  });
});
