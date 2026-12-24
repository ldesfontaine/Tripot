import { z } from "zod";
import { int, unique } from "../../carry/shapes.js";
import type { Carriable } from "../../carry/types.js";
import type { Snapshot } from "../../net/wire.js";
import type { GamePlayer } from "../types.js";
import { FINE, KEYS_MAX, St } from "./body.js";
import { CLASSES } from "./classes.js";
import { ROUND_MAX, theHeistGame, type HeistView } from "./definition.js";
import { EXITS, EXIT_MAX } from "./exits.js";
import { MAP_IDS, loadMap, warmMap } from "./maps.js";
import { HeistHost, type HeistSaved } from "./net.js";
import { PROPS } from "./props.js";
import { LEDS } from "./locks.js";
import { smallFor } from "./rythme.js";
import { MAX_ACTORS, MAX_PRIZES, MAX_THINGS, Phase, Prize, type HeistSettings } from "./sim.js";
import { AT_ACTORS, AT_GATES, AT_GLOWS, AT_LAMPS, AT_LOCKS, AT_MORE, AT_PRIZES, AT_SELF, AT_THINGS, AT_TORCHES, EVENT_NAMES, GATES_W, LOCKS, PRIZES_W, ROWS, SLOTS } from "./table.js";

/*
 * TheHeist, porté par un ami : la relecture de la partie qui voyage, de la vue et des instantanés qu'il envoie. Elle empêche de casser l'écran ou le serveur ; elle ne
 * peut rien au secret : celui qui porte, et celui qui prendrait la suite, ont la place de chacun dans leur mémoire. L'écran le dit avant de confier la partie.
 */

/** Six manches, les plus longues, préparations et scores compris ; un vol de dernière minute en rajoute deux. */
const LONGEST = 6 * (ROUND_MAX + 150) * 60;
const tick = int(0, 2 * LONGEST);
/** Une place dans le lieu, ou juste à côté. */
const spot = z.number().min(-30).max(120);
const speed = z.number().min(-60).max(60);
const turn = z.number().min(-1e4).max(1e4);
const count = int(-10, 100_000);
const part = z.number().min(0).max(1000);
const bit = int(0, 1);
const kind = int(0, PROPS.length - 1);
const cls = int(0, CLASSES.length - 1);
const STATES: readonly number[] = Object.values(St);
const seed = int(-(2 ** 31), 2 ** 32);
/** Le hasard d'une mémoire part de sept fois celui du monde, et n'est ramené à 32 bits qu'à son premier tirage. */
const mindSeed = int(-(2 ** 31), 2 ** 34);
const row = z.array(int(-(2 ** 20), 2 ** 20)).length(5);

const Body = z.strictObject({
  x: spot, y: spot, z: spot, vx: speed, vy: speed, vz: speed, face: turn, st: z.number().refine((v) => STATES.includes(v)), t: count, k: int(-1, PROPS.length - 1), pdir: turn, duck: int(0, 2), ground: int(0, 2), late: count, early: count, slow: count, cdSlide: count,
  cdMain: count, cdAlt: count, ammo: int(0, 99), reload: count, rest: int(0, 1e7), dis: count, lamp: bit, cls, tapUse: count, tapMain: count, prev: int(0, KEYS_MAX), loot: int(-1, 60), lift: spot, from: spot, cdToss: count,
});
const Actor = z.strictObject({
  id: z.string().max(64), name: z.string().max(64), color: int(0, 0xffffff), team: bit, body: Body, view: tick, silent: int(0, 1e7), away: z.boolean(),
  gone: z.boolean(), left: z.boolean(), safe: count, hp: z.number().min(0).max(200), hurt: int(-1e9, 2 * LONGEST), numb: tick, back: count, pick: z.tuple([cls, cls]),
  aim: z.strictObject({ b: int(0, KEYS_MAX), dir: int(0, 255), yaw: int(0, 4095), pitch: int(0, 4095) }), points: int(0, 1e4),
  tally: z.strictObject({ stolen: count, out: count, downs: count, fell: count, home: count, dark: z.number().min(0).max(1e6), metres: z.number().min(0).max(1e6) }), bag: z.boolean(), noise: part, lit: part, hold: z.number().min(0).max(1e5),
});
/** Une serrure : ce qui en est forcé, et la présence des vigiles. */
const serrure = { work: z.number().min(0).max(1), near: count };
const list = (max: number) => z.array(int(0, 3)).max(max);
const Saved = z.strictObject({
  world: z.strictObject({
    tick, phase: int(0, 3), phaseEnd: tick, round: int(0, 5), fadeAt: int(-1, 60), fled: tick, exit: int(-1, EXITS - 1), openAt: tick, bolts: z.array(z.strictObject(serrure)).length(EXITS), lives: int(0, 60), livesMax: int(0, 60), cut: z.boolean(), cutAt: tick, ownAt: tick,
    eventOn: int(0, 5), eventEnd: tick, eventAt: tick, met: tick, fade: tick, seed, rng: seed, maps: z.array(z.enum(MAP_IDS as [string, ...string[]])).min(1).max(6),
    things: z.array(z.tuple([kind, spot, spot, spot, turn]).nullable()).length(MAX_THINGS),
    actors: z.array(Actor).min(1).max(MAX_ACTORS),
    prizes: z.array(z.strictObject({ at: int(0, 60), st: int(0, 3), x: spot, y: spot, z: spot, by: int(-1, MAX_ACTORS - 1),
      // Tantôt un compte, tantôt le numéro d'un pas : quand l'objet est au sol, ou qu'un vigile le ramène.
      t: tick, ...serrure, work: z.number().min(0).max(2 * LONGEST), bare: z.boolean(), seen: z.boolean(), open: z.boolean().optional(), rung: tick.optional() })).min(1).max(MAX_PRIZES),
    zoneOn: list(60), broken: list(200), gates: list(60), dead: z.array(tick).max(200),
    glows: z.array(z.strictObject({ x: spot, y: spot, z: spot, r: part, power: part, until: tick, kind: bit })).max(80),
    results: z.array(z.strictObject({ map: z.enum(MAP_IDS as [string, ...string[]]), won: bit, how: int(0, 3) })).max(6),
  }),
  minds: z.array(z.tuple([int(0, 5), z.strictObject({ rng: mindSeed, round: int(-1, 5), slots: z.array(int(-1, SLOTS - 1)).length(MAX_THINGS + MAX_ACTORS), ghosts: z.array(int(0, SLOTS - 1)).max(SLOTS).refine(unique), gates: list(60), leds: list(LOCKS), rows: z.array(row).length(SLOTS) })])).max(6),
});

function restore(copy: unknown, seats: readonly GamePlayer[], settings: unknown): HeistHost | null {
  const read = Saved.safeParse(copy);
  if (!read.success) return null;
  const saved = read.data as HeistSaved;
  const s = settings as HeistSettings;
  const w = saved.world;
  if (w.maps.length !== s.rounds || w.round >= s.rounds || (s.map !== "hasard" && w.maps.some((m) => m !== s.map)) || w.actors.length !== seats.length) return null;
  const { def } = loadMap(w.maps[w.round]!, smallFor(seats.length));
  const sizes: [number[], number][] = [[w.zoneOn, def.zones.length], [w.broken, def.lamps.length], [w.dead, def.lamps.length], [w.gates, def.gates.length]];
  if (sizes.some(([l, n]) => l.length !== n) || w.prizes.some((p) => p.at >= def.pool.length || p.by >= w.actors.length) || !unique(w.prizes.map((p) => p.at)) || w.results.length > w.round + 1) return null;
  // Un objet porté l'est par quelqu'un, et qui a un sac porte un objet : le moteur ne le vérifie plus. L'inverse arrive : deux objets pris, un seul lâché.
  const carriers = w.prizes.filter((p) => p.st === Prize.Carried).map((p) => p.by);
  if (carriers.some((by) => by < 0) || w.actors.some((a, i) => a.bag && !carriers.includes(i)) || w.prizes.some((p) => p.st === Prize.Ground && p.t > 0 && p.by < 0)) return null;
  // D'un lieu à l'autre, le moteur garde l'objet autour duquel la lumière baissait : il n'existe peut-être pas ici.
  if (w.fadeAt >= def.pool.length) w.fadeAt = 0;
  for (const [, m] of saved.minds) {
    const used = [...m.slots.filter((v) => v >= 0), ...m.ghosts];
    if (!unique(used) || (m.round === w.round && m.gates.length !== def.gates.length) || m.rows.some((r) => r[0]! < 0 || r[0]! > PROPS.length)) return null;
  }
  w.actors.forEach((a, i) => (a.name = seats[i]!.name));
  return new HeistHost(seats.map((p) => ({ ...p })), s, w.seed, saved);
}

const viewShape = z.object({
  round: int(0, 5),
  players: z.array(z.object({ slot: int(0, MAX_ACTORS - 1), name: z.string().max(64), team: bit, away: z.boolean(), points: int(0, 1e4) })).min(1).max(MAX_ACTORS).refine((l) => l.every((p, i) => p.slot === i)),
  results: z.array(z.strictObject({ map: z.enum(MAP_IDS as [string, ...string[]]), won: bit, how: int(0, 3) })).max(6),
  ended: z.object({ titles: z.array(z.string().max(80).regex(/^[^\p{C}]*$/u)).max(12) }).nullable(),
});

function view(received: unknown, seats: readonly GamePlayer[], settings: unknown): HeistView | null {
  const read = viewShape.safeParse(received);
  const s = settings as HeistSettings;
  if (!read.success || read.data.players.length !== seats.length || read.data.round >= s.rounds) return null;
  const { players, ...rest } = read.data;
  return {
    ...rest,
    rounds: s.rounds,
    players: players.map((p, i) => ({ ...p, id: seats[i]!.id, name: seats[i]!.name, color: seats[i]!.color })),
  } as HeistView;
}

const within = (v: number | undefined, min: number, max: number): boolean => v !== undefined && v >= min && v <= max;
type Bounds = readonly (readonly [number, number])[];
const fits = (r: readonly number[] | undefined, bounds: Bounds): boolean => r?.length === bounds.length && r.every((v, k) => v >= bounds[k]![0] && v <= bounds[k]![1]);
const times = (n: number, b: readonly [number, number]): Bounds => Array.from({ length: n }, () => b);
/** Places : mon corps au grain où il voyage (FINE, body.ts), les autres au 64e de mètre. */
const [PLACE, ROUGH] = [[-30 * FINE, 120 * FINE], [-30 * 64, 120 * 64]] as const;
const RATE = [-60 * FINE, 60 * FINE] as const;
const ANY = [-(2 ** 20), 2 ** 20] as const;
const TICKS = [-10, 100_000] as const;
const PROP = [0, PROPS.length] as const;
const STATE = [0, Math.max(...STATES)] as const;
const CLS = [0, CLASSES.length - 1] as const;
const MASK = [0, 2 ** 24] as const;

/** La sortie ouverte, le vol, et les secondes avant qu'elles se forcent (exits.ts). */
const EXIT = [0, EXIT_MAX] as const;
const HEAD: Bounds = [[0, 3], [0, 2 * LONGEST], [0, 5], [0, MAP_IDS.length * 2 - 1], EXIT, [0, 60], [0, 5], [0, 2 * LONGEST], [1, MAX_ACTORS], [0, 1], [1, 6], [1, 6], [0, 60], [0, 1]];
const SELF: Bounds = [PLACE, PLACE, PLACE, RATE, RATE, RATE, ANY, STATE, TICKS, PROP, ANY, [0, 2], [0, 2], TICKS, TICKS, TICKS, TICKS, TICKS, TICKS, [0, 99], TICKS, [0, 255], TICKS, [0, 1], CLS, TICKS, TICKS, [0, KEYS_MAX], [0, 60], [0, 1], [0, 200]];
const MORE: Bounds = [TICKS, TICKS, [0, 100], CLS, CLS, [0, 100], PLACE, PLACE, TICKS];
const PRIZE: Bounds = [[0, 61], [0, 3], ROUGH, ROUGH, ROUGH, [0, MAX_ACTORS], [0, 5]];
const PRIZES: Bounds = Array.from({ length: MAX_PRIZES }, () => PRIZE).flat();
const ACTOR: Bounds = [[0, 511], ROUGH, ROUGH, ROUGH, ANY, STATE, PROP, ANY, [0, MAX_PRIZES], [0, 60 * 16], [0, 60], CLS, ANY, [-60 * 16, 60 * 16], [-60 * 16, 60 * 16]];
const THING: Bounds = [PROP, ROUGH, ROUGH, ROUGH, ANY];
const GLOW: Bounds = [ROUGH, ROUGH, ROUGH, [0, 2], [-10, 2 * LONGEST]];
const TORCH: Bounds = [[0, MAX_ACTORS], ROUGH, ROUGH, ROUGH, ANY, ANY, CLS];

/** Deux cents lignes, mais la plupart n'ont pas bougé depuis la dernière : on ne revoit que les neuves. */
const checked = new WeakSet<readonly number[]>();
const once = (r: readonly number[] | undefined, bounds: Bounds): boolean => {
  if (!r || checked.has(r)) return !!r;
  if (!fits(r, bounds)) return false;
  checked.add(r);
  return true;
};

function sane({ rows, events, tick: now }: Snapshot, seats: number): boolean {
  if (rows.length !== ROWS || now > 2 * LONGEST || !fits(rows[0], HEAD)) return false;
  const [phase, , , place, , , eventOn, , actors, , , humans] = rows[0]!;
  // Le train n'a que six temps, les autres événements deux.
  if (humans !== seats || actors !== seats || phase! > Phase.Over || eventOn! > 5 || !MAP_IDS[place! >> 1]) return false;
  const { def } = loadMap(MAP_IDS[place! >> 1]!, (place! & 1) === 1);
  if (!fits(rows[AT_SELF], SELF) || !fits(rows[AT_MORE], MORE) || !fits(rows[AT_LAMPS], times(4, MASK)) || !fits(rows[AT_GATES], times(GATES_W, MASK)) || rows[AT_PRIZES]!.length !== PRIZES_W || !fits(rows[AT_PRIZES], PRIZES) || !fits(rows[AT_LOCKS], times(LOCKS, [0, LEDS]))) return false;
  for (let i = 0; i < MAX_PRIZES; i++) if (rows[AT_PRIZES]![i * PRIZE.length]! > def.pool.length) return false;
  for (let i = AT_ACTORS; i < AT_THINGS; i++) if (!once(rows[i], ACTOR)) return false;
  for (let i = AT_THINGS; i < AT_GLOWS; i++) if (!once(rows[i], THING)) return false;
  for (let i = AT_GLOWS; i < AT_TORCHES; i++) if (!once(rows[i], GLOW)) return false;
  for (let i = AT_TORCHES; i < ROWS; i++) if (!once(rows[i], TORCH)) return false;
  return events.every(({ event: { kind: k, who, data } }) => k < EVENT_NAMES.length && within(who, -1, actors! - 1) && data.length === 4 && within(data[0], -1e5, 1e5) && data.slice(1).every((v) => within(v, -100 * 16, 200 * 16)));
}

export const heistCarry: Carriable<HeistHost> = {
  def: theHeistGame,
  save: (h) => h.save(),
  restore,
  view,
  sane,
  // Chemins des robots et lumière du lieu : une demi-seconde de calcul, à ne pas faire au moment d'une coupure.
  warm: (seats, settings) => {
    const { map } = settings as HeistSettings;
    for (const id of map === "hasard" ? MAP_IDS : [map]) warmMap(id, smallFor(seats));
  },
};
