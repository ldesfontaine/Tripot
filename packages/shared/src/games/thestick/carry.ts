import { z } from "zod";
import type { Carriable } from "../../carry/types.js";
import type { Snapshot } from "../../net/wire.js";
import { arenaOf, sealOf } from "./arenas.js";
import { matchOf, theStickGame, type StickView, type TheStickSettings } from "./definition.js";
import { KINDS } from "./drawing.js";
import { HAZARDS } from "./hazards.js";
import { ITEMS, Proj, SHAPES } from "./items.js";
import { BrHost, EVENT_FIELDS, INTERVAL, type StickSaved } from "./net.js";
import { Act, HAZARD_SRC, TICK_RATE, type BrEvent } from "./sim.js";

/*
 * TheStick, porté par un ami : ce qui voyage quand la partie change de main, et la relecture de tout ce qu'il envoie.
 * Le terrain n'est jamais adopté : chacun le reconstruit d'après son nom, ou refuse.
 */

const int = (min: number, max: number) => z.number().int().min(min).max(max);
/** Une place ou une vitesse : loin hors du terrain, mais jamais démesurée. */
const FAR = 20_000;
const real = z.number().min(-FAR).max(FAR);
const angle = z.number().min(-1e5).max(1e5);
const oneOf = (list: readonly number[]) => z.number().refine((v) => list.includes(v));
const terrain = z.string().max(60).refine((id) => arenaOf({ arena: id }).id === id);

const HELD = [0, ...Object.keys(ITEMS).map(Number)];
const FREE = Object.keys(SHAPES).map(Number);
const THROWN: readonly number[] = Object.values(Proj);
const ACTS: readonly number[] = Object.values(Act);
/** Par quoi l'on tombe : rien, un objet, un événement. */
const SOURCES = [...HELD, ...FREE, ...Object.keys(HAZARDS).map((k) => HAZARD_SRC + Number(k))];
/** Au plus long, un match de quinze manches de dix minutes, et leurs entractes. */
const LONGEST = 601 * TICK_RATE + INTERVAL;
const CROWD = 120;
/** Qui a déjà été touché, qui a déjà frappé, et un objet arraché que personne ne peut plus toucher : deux octets de drapeaux. */
const FLAGS = int(0, 0xffff);
/** Arc bandé, ou, suspendu, à quel appui on tient : le rang du solide, ou celui de la chaîne en milliers. */
const CHARGE = 100_000;

/** Un schéma se construit une fois par nombre de joueurs. */
function once<T>(make: (seats: number) => T): (seats: number) => T {
  const kept = new Map<number, T>();
  return (n) => kept.get(n) ?? kept.set(n, make(n)).get(n)!;
}

const copyShape = once((seats: number) => {
  const slot = int(0, seats - 1);
  const who = int(-1, seats - 1);
  const FighterShape = z.strictObject({
    id: z.string().max(64), slot: int(0, seats), name: z.string().max(64), color: int(0, 0xffffff), team: int(0, seats),
    x: real, y: real, vx: real, vy: real, face: z.union([z.literal(1), z.literal(-1)]), ground: z.boolean(), jumps: int(0, 9),
    act: oneOf(ACTS), actT: int(-10, 10_000), actDir: int(0, 3), dmg: z.number().min(0).max(1e5), lives: int(0, 99), item: oneOf(HELD), uses: int(0, 10_000), charge: z.number().min(0).max(CHARGE),
    cd: int(-10, 10_000), inv: int(0, 10_000), prevButtons: int(0, 255), coyote: int(0, 7), jumpBuf: int(0, 7), hitBuf: int(0, 7), drop: int(0, 15), rising: z.boolean(), stop: int(0, 1000),
    combo: int(0, 10_000), hitMask: FLAGS, lastHitter: who, lastSrc: oneOf(SOURCES), lastSeq: int(0, 0xffffffff), viewTick: int(-1, LONGEST), kos: int(0, 10_000),
  });
  return z.strictObject({
    world: z.strictObject({
      tick: int(0, LONGEST),
      arena: terrain,
      fighters: z.array(FighterShape).length(seats),
      items: z.array(z.strictObject({ id: int(0, 1e6), kind: oneOf(FREE), x: real, y: real, vx: real, vy: real, a: angle, va: angle, life: int(-10, 1e9), uses: int(0, 10_000), owner: who, rest: int(0, 1e6), hits: FLAGS })).max(CROWD),
      projectiles: z.array(z.strictObject({ id: int(0, 1e6), kind: oneOf(THROWN), item: oneOf([...HELD, ...FREE]), owner: slot, x: real, y: real, vx: real, vy: real, life: int(-10, 1e6), power: z.number().min(0).max(10), hits: FLAGS, on: who })).max(CROWD),
      nextId: int(1, 1e6),
      nextItemTick: int(0, 2 * LONGEST),
      hazard: z.strictObject({ kind: oneOf(Object.keys(HAZARDS).map(Number)), from: int(0, LONGEST), roll: int(0, 65_535) }).nullable(),
      nextHazardTick: int(0, 2 * LONGEST),
      lastHazard: oneOf([0, ...Object.keys(HAZARDS).map(Number)]),
      hazardHits: z.array(FLAGS.nullable().transform((v) => v ?? 0)).max(8),
      wheel: int(0, 1e6),
      cracks: z.array(int(0, LONGEST)).max(16),
      rng: int(0, 0xffffffff),
      ended: z.strictObject({ winner: slot, ranking: z.array(slot).length(seats).refine((r) => new Set(r).size === seats), team: int(0, seats) }).nullable(),
      endTick: int(0, LONGEST),
    }),
    round: int(0, 1000),
    wins: z.array(int(0, 15)).length(seats),
    over: z.boolean(),
    how: z.strictObject({ by: who, src: oneOf(SOURCES) }),
    since: int(0, LONGEST),
    dice: int(1, 2 ** 31),
    drawing: z.strictObject({ bag: z.array(z.enum(KINDS as [string, ...string[]])).max(KINDS.length + 1), last: z.string().max(20), place: z.string().max(20), worn: z.array(z.tuple([z.string().max(20), z.string().max(20)])).max(40), hand: int(-1, 1000), ready: z.union([z.literal(""), terrain]) }).nullable(),
  });
});

function restore(copy: unknown, seats: Parameters<Carriable["restore"]>[1], settings: unknown): BrHost | null {
  const read = copyShape(seats.length).safeParse(copy);
  if (!read.success) return null;
  const saved = read.data;
  const w = saved.world;
  const match = matchOf(settings as TheStickSettings);
  if (w.cracks.length !== (arenaOf(w).fragile?.length ?? 0) || (saved.drawing === null) !== (match.terrains === undefined)) return null;
  // Un tirage sans fin n'en est pas un : une manche finie a un gagnant, et l'inverse.
  if (saved.over && !w.ended) return null;
  w.endTick = match.roundSec * TICK_RATE;
  // Qui est qui, et avec qui : la salle le sait, l'ami non.
  w.fighters.forEach((f, k) => Object.assign(f, { id: seats[k]!.id, name: seats[k]!.name, color: seats[k]!.color, slot: k, team: match.mode === "teams" ? k % 2 : k }));
  return new BrHost(seats.map((p) => ({ ...p })), match, 1, saved as unknown as StickSaved);
}

const viewShape = once((seats: number) => {
  const slot = int(0, seats - 1);
  return z.object({
    arena: terrain,
    round: int(0, 1000),
    wins: z.array(int(0, 15)).length(seats),
    last: int(-1, seats - 1),
    how: z.object({ by: int(-1, seats - 1), src: oneOf(SOURCES) }),
    ended: z.object({ winner: slot, team: int(0, seats), ranking: z.array(slot).length(seats).refine((r) => new Set(r).size === seats), kos: z.array(int(0, 10_000)).length(seats), lives: z.array(int(0, 99)).length(seats) }).nullable(),
  });
});

function view(received: unknown, seats: Parameters<Carriable["view"]>[1], settings: unknown): StickView | null {
  const read = viewShape(seats.length).safeParse(received);
  if (!read.success) return null;
  const s = settings as TheStickSettings;
  const ground = arenaOf(read.data);
  return { ...read.data, ground, seal: sealOf(ground), mode: s.mode, roundSec: s.roundSec, goal: s.rounds, players: seats.map((p, slot) => ({ id: p.id, slot, name: p.name, color: p.color, team: s.mode === "teams" ? slot % 2 : slot })) };
}

const within = (v: number | undefined, min: number, max: number): boolean => v !== undefined && v >= min && v <= max;
/** Bornes d'une ligne de joueur, dans l'ordre de `quantize`. */
const PLACE = 8 * FAR;
const ROW: readonly (readonly [number, number])[] = [
  [-PLACE, PLACE], [-PLACE, PLACE], [-FAR, FAR], [-FAR, FAR], [0, 3], [0, 6], [0, 255], [0, 9], [0, 255], [0, 1e6], [0, 99], [0, 14], [0, 10_000], [0, 10_000], [0, 10_000], [0, 3], [0, CHARGE], [-10, 10_000], [0, 2 ** 24],
];
const THING: readonly (readonly [number, number])[] = [[0, 1e6], [0, 100 + Proj.Boomerang], [0, 100], [0, 8], [-4 * FAR, 4 * FAR], [-4 * FAR, 4 * FAR], [-FAR, FAR], [-FAR, FAR], [-1e7, 1e7], [-1e7, 1e7]];
const fits = (row: readonly number[], bounds: typeof ROW): boolean => row.length === bounds.length && row.every((v, k) => within(v, ...bounds[k]!));

const NAMES = Object.keys(EVENT_FIELDS) as BrEvent["e"][];
/** Bornes d'un champ d'événement : une place à table, un objet, un point, une force. */
const field = (name: string, v: number, seats: number): boolean =>
  name === "kind" ? FREE.includes(v) || HELD.includes(v)
  : name === "src" ? SOURCES.includes(v)
  : ["a", "v", "p", "by", "winner"].includes(name) ? within(v, name === "by" || name === "a" ? -1 : 0, seats - 1)
  : within(v, -1e5, 1e5);

/** Au plus une douzaine de nombres par joueur et par objet : ce contrôle ne coûte rien à côté du dessin. */
function sane({ rows, events, tick }: Snapshot, seats: number): boolean {
  const [game, cracks] = rows;
  if (tick > LONGEST || !game || !cracks || game.length !== 8 || game[0] !== seats || rows.length < 2 + seats || rows.length > 2 + seats + 2 * CROWD) return false;
  const [, left, winner, kind, from, roll, wheel, late] = game;
  if (!within(left, 0, LONGEST) || !within(winner, 0, seats) || (kind !== 0 && !HAZARDS[kind!]) || !within(from, 0, tick) || !within(roll, 0, 65_535) || !within(wheel, 0, 1e6) || !within(late, 0, 1000) || !cracks.every((c) => within(c, 0, tick))) return false;
  if (!rows.slice(2, 2 + seats).every((r) => fits(r, ROW) && ACTS.includes(r[5]!))) return false;
  if (!rows.slice(2 + seats).every((r) => fits(r, THING) && (r[1]! < 100 ? FREE.includes(r[1]!) : THROWN.includes(r[1]! - 100)))) return false;
  return events.every(({ event: { kind: k, data } }) => {
    // Mon coup accordé : qui, et avec quelle force.
    if (k === NAMES.length) return data.length === 2 && within(data[0], 0, seats - 1) && within(data[1], 0, 1e5);
    const names = EVENT_FIELDS[NAMES[k]!];
    return !!names && data.length === names.length && names.every((n, i) => field(n, data[i]!, seats));
  });
}

export const stickCarry: Carriable<BrHost> = { def: theStickGame, save: (h) => h.save(), restore, view, sane, slim: (v) => ({ ...(v as StickView), ground: undefined }) };

