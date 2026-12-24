import type { Body, Input } from "./body.js";
import { loadMap } from "./maps.js";
import type { MapId } from "./props.js";
import { Rng } from "./rng.js";
import type { Lock } from "./locks.js";
import { smallFor } from "./rythme.js";
import type { Thing } from "./space.js";
import { HIST, HW, MAX_ACTORS, movingOf, record, relight, retask, shine, weigh, type Actor, type Glow, type HeistSettings, type Loot, type RoundResult, type Tally, type World } from "./sim.js";

/*
 * Une partie de TheHeist, prête à voyager. Le lieu, ses chemins, sa lumière et ses tâches se recalculent : seuls partent les nombres. Ce qui se
 * vérifie avant de la reprendre est dans carry.ts.
 */

export interface ActorSaved {
  id: string;
  name: string;
  color: number;
  team: number;
  body: Body;
  view: number;
  silent: number;
  away: boolean;
  gone: boolean;
  left: boolean;
  safe: number;
  hp: number;
  hurt: number;
  numb: number;
  back: number;
  pick: [number, number];
  aim: Input;
  points: number;
  tally: Tally;
  bag: boolean;
  noise: number;
  lit: number;
  hold: number;
}

const PLAIN = ["tick", "phase", "phaseEnd", "round", "fadeAt", "fled", "exit", "openAt", "lives", "livesMax", "cut", "cutAt", "ownAt", "eventOn", "eventEnd", "eventAt", "met", "fade"] as const;

export type WorldSaved = Pick<World, (typeof PLAIN)[number]> & {
  seed: number;
  rng: number;
  maps: MapId[];
  /** À leur rang : un vigile se souvient d'eux par lui. null : place vide. */
  things: ([k: number, x: number, y: number, z: number, dir: number] | null)[];
  actors: ActorSaved[];
  prizes: Loot[];
  bolts: Lock[];
  zoneOn: number[];
  broken: number[];
  gates: number[];
  dead: number[];
  glows: Glow[];
  results: RoundResult[];
};

export function saveWorld(w: World): WorldSaved {
  return {
    ...(Object.fromEntries(PLAIN.map((k) => [k, w[k]])) as Pick<World, (typeof PLAIN)[number]>),
    seed: w.seed, rng: w.rng.s, maps: w.maps,
    things: w.things.map((t) => (t.k < 0 ? null : [t.k, t.x, t.y, t.z, t.dir])),
    actors: w.actors.map(({ slot: _s, seq: _q, known: _k, bot: _b, body, ...a }) => ({ ...a, body: { ...body } })),
    prizes: w.prizes.map((p) => ({ ...p })), bolts: w.bolts.map((l) => ({ ...l })), zoneOn: [...w.zoneOn], broken: [...w.broken], gates: [...w.gates], dead: [...w.dead], glows: w.glows.map((g) => ({ ...g })), results: w.results,
  };
}

/** Refait le monde. `s` est déjà vérifié ; pseudos, couleurs et réglages viennent de la salle. */
export function loadWorld(s: WorldSaved, players: readonly { id: string; name: string; color: number }[], settings: HeistSettings): World {
  const small = smallFor(players.length);
  const { def, space, nav } = loadMap(s.maps[s.round]!, small);
  const w: World = {
    ...(Object.fromEntries(PLAIN.map((k) => [k, s[k]])) as Pick<World, (typeof PLAIN)[number]>),
    seed: s.seed, rng: new Rng(s.rng), settings, maps: [...s.maps], small, def, space, nav, heavy: new Float32Array(0), humans: players.length,
    things: s.things.map((t): Thing => (t ? { k: t[0], x: t[1], y: t[2], z: t[3], dir: t[4] } : { k: -1, x: 0, y: 0, z: 0, dir: 0 })),
    actors: s.actors.map((a, slot): Actor => ({ ...a, ...players[slot], slot, seq: 0, known: null, body: { ...a.body }, bot: null })),
    prizes: s.prizes.map((p) => ({ ...p })), bolts: s.bolts.map((l) => ({ ...l })),
    zoneOn: Uint8Array.from(s.zoneOn), broken: Uint8Array.from(s.broken), gates: Uint8Array.from(s.gates), dead: Int32Array.from(s.dead),
    light: { lamps: new Uint8Array(def.lamps.length), torches: [], flashes: [] }, glows: s.glows.map((g) => ({ ...g })), lampRev: 0, jobs: [[], []],
    hist: new Float32Array(HIST * MAX_ACTORS * HW), events: [], results: s.results.map((r) => ({ ...r })), dirty: true,
  };
  space.extra = movingOf(def, w.eventOn, w.gates);
  weigh(w);
  relight(w);
  retask(w);
  shine(w);
  // Les instants passés n'ont pas voyagé : personne ne se juge avant son arrivée ici.
  const { tick } = w;
  for (w.tick = Math.max(0, tick - HIST + 1); w.tick <= tick; w.tick++) record(w);
  w.tick = tick;
  return w;
}
