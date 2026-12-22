import { BOOST_TICKS, GRAB_RANGE, GRAB_TICKS, Key, REACH, SEARCH_TICKS, SHOTS, SHOT_TICKS, St, TALL, TICK_RATE, Team, UNMASK_CD, aimOf, aimedThing, eyeOf, heightOf, newBody, radiusOf, stepBody, type Body, type BodyEvent, type Env, type Input } from "./body.js";
import { Brain } from "./bots.js";
import { DECOR, MAP_IDS, PLATFORM, TRACK, dress, loadMap, train, worth, type MapDef } from "./maps.js";
import { PROPS, kindsOf, type MapId } from "./props.js";
import { Rng } from "./rng.js";
import { rayThing, type Nav, type Space, type Thing } from "./space.js";

/*
 * Les règles de TheHeist. Des voleurs prennent l'apparence d'objets, des vigiles les cherchent.
 *  - Chasse : les voleurs doivent vider des vitrines à visage découvert avant la fin du temps. Une prise
 *    fait perdre neuf secondes aux voleurs, une accusation à tort leur en rend six.
 *  - Casse : tous les joueurs volent, les vigiles sont des robots. L'objet pris part vraiment avec le voleur,
 *    qui le rapporte au fourgon : il est à la fois la cachette et le butin.
 * Personne n'est éliminé : pris, on revient trois secondes plus tard par une autre entrée.
 */

export const MAX_HUMANS = 6;
export const MAX_ACTORS = 10;
export const MAX_THINGS = 112;
export const Phase = { Brief: 0, Play: 1, Score: 2, Over: 3 } as const;
export type Mode = "chasse" | "casse";

export interface HeistSettings {
  maxPlayers: number;
  mode: Mode;
  map: "hasard" | MapId;
  rounds: number;
  roundSec: number;
  guards: "faible" | "normale" | "forte";
}

export type GameEvent = {
  e: BodyEvent | "beam" | "unmask" | "hit" | "wrong" | "caught" | "back" | "loot" | "refill" | "deliver" | "drop" | "scanned" | "ping" | "noise" | "event" | "goal" | "missed" | "train" | "slip";
  /** Joueur concerné, -1 si cela n'a pas à se savoir. */
  h: number;
  n: number;
  x: number;
  y: number;
  z: number;
  /** Destinataires : tous, une équipe, ou un seul joueur (10 + place). */
  to: number;
};
export const To = { All: 0, Thieves: 1, Guards: 2, One: 10 } as const;

export interface Tally {
  loots: number;
  value: number;
  caught: number;
  unmasked: number;
  wrong: number;
  taken: number;
  metres: number;
  escapes: number;
}

export interface Actor {
  slot: number;
  id: string;
  name: string;
  color: number;
  team: number;
  bot: Brain | null;
  body: Body;
  seq: number;
  /** Tick que ce joueur avait à l'écran. */
  view: number;
  silent: number;
  away: boolean;
  /** Parti pour de bon : un robot joue à sa place. */
  gone: boolean;
  /** Objets qu'un joueur vigile a sous les yeux : il bute sur ceux-là, et pas sur d'autres. */
  known: Thing[] | null;
  /** Ticks de protection au retour. */
  safe: number;
  /** Démasqué il y a peu : par qui, pour compter les fuites. */
  hunted: number;
  /** Ticks avant lesquels ni ralentissement ni sprint ne se répètent. */
  numb: number;
  spurt: number;
  aim: Input;
  points: number;
  tally: Tally;
  /** Sac plein : la vitrine d'où il vient, -1 sinon. */
  bag: number;
  /** Pas accumulés depuis le dernier bruit. */
  noise: number;
}

export interface Loot {
  x: number;
  y: number;
  z: number;
  dir: number;
  full: boolean;
  work: number;
}

export interface Item extends Thing {
  /** Leurre : tick de fin, 0 pour un vrai objet. */
  fake: number;
}

export interface Cloud {
  x: number;
  y: number;
  z: number;
  t: number;
}
export const SMOKE_R = 2.6;
export const SMOKE_TICKS = 330;
const DECOY_TICKS = 900;

export interface RoundResult {
  map: MapId;
  /** 0 : voleurs, 1 : vigiles. */
  won: number;
  taken: number;
  goal: number;
}

export interface World {
  seed: number;
  rng: Rng;
  settings: HeistSettings;
  tick: number;
  phase: number;
  phaseEnd: number;
  round: number;
  maps: MapId[];
  def: MapDef;
  space: Space;
  nav: Nav;
  /** Objets posés ; k < 0 : place libre. */
  things: Item[];
  /** Le décor montré au briefing, que les vigiles robots retiennent. */
  memo: Thing[];
  /** Surcoût des nœuds encombrés. */
  heavy: Float32Array;
  actors: Actor[];
  humans: number;
  loots: Loot[];
  clouds: Cloud[];
  taken: number;
  goal: number;
  /** Événement de la map : en cours jusqu'à `eventEnd`, prochain à `eventAt`. */
  eventOn: number;
  eventEnd: number;
  eventAt: number;
  grabs: { slot: number; tick: number }[];
  /** Positions passées, pour juger avec ce que chacun voyait. */
  hist: Float32Array;
  events: GameEvent[];
  results: RoundResult[];
  /** Où un vol vient d'être signalé, pour les robots. */
  alarms: { x: number; y: number; z: number; tick: number }[];
  dirty: boolean;
}

export const HIST = 64;
const HW = 8;
export const BRIEF_TICKS = 10 * TICK_RATE;
export const SCORE_TICKS = 7 * TICK_RATE;
export const CAUGHT_TICKS = 3 * TICK_RATE;
export const CATCH_COST = 9 * TICK_RATE;
export const WRONG_GIFT = 6 * TICK_RATE;
const WRONG_STUN = 84;
const SAFE_TICKS = 150;
export const SHOT_RANGE = 10;
const LAST_TRIP = 20 * TICK_RATE;
const HIT_SLOW = 55;
const HIT_REST = 150;
const SPURT_REST = 10 * TICK_RATE;
/** Sacs à sortir pendant une manche de Chasse : la rue et la station ont plus d'issues à couvert que le casino. */
export const BAGS: Record<MapId, number> = { rue: 6, casino: 5, metro: 6 };
/** Valeur d'un sac au Casse. */
export const BAG = 10;
/** Effectif d'une Chasse, robots compris. */
/** Butin demandé au Casse selon le nombre de voleurs, pour 3 min 30 : un peu moins que ce que rapportent des robots. */
const HAUL = [38, 46, 68, 86, 104, 120] as const;
export const SQUAD = { thieves: 4, guards: 2 } as const;
const BOT_NAMES = ["Nox", "Ruz", "Kit", "Vic", "Zed", "Mara"];

const tally = (): Tally => ({ loots: 0, value: 0, caught: 0, unmasked: 0, wrong: 0, taken: 0, metres: 0, escapes: 0 });

function actor(slot: number, id: string, name: string, color: number): Actor {
  return { slot, id, name, color, team: Team.Thief, bot: null, body: newBody(), seq: 0, view: 0, silent: 0, away: false, gone: false, known: null, safe: 0, hunted: 0, numb: 0, spurt: 0, aim: { b: 0, dir: 0, yaw: 0, pitch: 0 }, points: 0, tally: tally(), bag: -1, noise: 0 };
}

/** Combien de vigiles humains cette manche, et lesquels. */
export function guardsOf(humans: number, round: number): number[] {
  const n = humans <= 1 ? round % 2 : humans <= 3 ? 1 : 2;
  // Chacun son tour, sans repasser avant les autres.
  const from = humans <= 1 ? 0 : humans <= 3 ? round : round * 2;
  return Array.from({ length: n }, (_, i) => (from + i) % humans);
}

export function createWorld(players: { id: string; name: string; color: number }[], settings: HeistSettings, seed: number): World {
  const rng = new Rng(seed);
  const order = settings.map === "hasard" ? rng.shuffle([...MAP_IDS]) : [settings.map];
  const maps = Array.from({ length: settings.rounds }, (_, i) => order[i % order.length]!);
  const first = loadMap(maps[0]!);
  const w: World = {
    seed, rng, settings, tick: 0, phase: Phase.Brief, phaseEnd: 0, round: 0, maps, def: first.def, space: first.space, nav: first.nav, things: [], memo: [], heavy: new Float32Array(0),
    actors: players.map((p, i) => actor(i, p.id, p.name, p.color)), humans: players.length, loots: [], clouds: [], taken: 0, goal: 1, eventOn: 0, eventEnd: 0, eventAt: 0, grabs: [],
    hist: new Float32Array(HIST * MAX_ACTORS * HW), events: [], results: [], alarms: [], dirty: true,
  };
  startRound(w, 0);
  return w;
}

export function startRound(w: World, round: number): void {
  w.round = round;
  const id = w.maps[round]!;
  const { def, space, nav } = loadMap(id);
  w.def = def;
  w.space = space;
  w.nav = nav;
  w.phase = Phase.Brief;
  w.phaseEnd = w.tick + BRIEF_TICKS;
  w.taken = 0;
  w.clouds = [];
  w.grabs = [];
  w.alarms = [];
  w.eventOn = 0;
  w.eventAt = w.tick + BRIEF_TICKS + (22 + w.rng.int(10)) * TICK_RATE;
  const casse = w.settings.mode === "casse";
  const decor = dress(id, w.rng, DECOR);
  w.memo = decor.map((t) => ({ ...t }));
  w.things = decor.map((t) => ({ ...t, fake: 0 }));
  while (w.things.length < MAX_THINGS) w.things.push({ k: -1, x: 0, y: 0, z: 0, dir: 0, fake: 0 });
  w.loots = def.loots.map((l) => ({ ...l, full: true, work: 0 }));
  w.goal = casse ? Math.round((HAUL[w.humans - 1]! * w.settings.roundSec) / 210) : BAGS[id];

  // Les équipes. Les robots complètent ; ils repartent de zéro à chaque manche.
  w.actors.length = w.humans;
  const chosen = casse ? [] : guardsOf(w.humans, round);
  for (const a of w.actors) a.team = chosen.includes(a.slot) ? Team.Guard : Team.Thief;
  const add = (team: number, n: number): void => {
    for (let i = 0; i < n && w.actors.length < MAX_ACTORS; i++) {
      const slot = w.actors.length;
      const a = actor(slot, `bot${slot}`, team === Team.Guard ? `Vigile ${i + 1}` : BOT_NAMES[i]!, team === Team.Guard ? 0xffbe4d : 0x9a8fa8);
      a.team = team;
      a.bot = new Brain(new Rng(w.rng.int(2 ** 30)), { faible: 0, normale: 1, forte: 2 }[w.settings.guards]);
      w.actors.push(a);
    }
  };
  const thieves = w.actors.filter((a) => a.team === Team.Thief).length;
  if (casse) add(Team.Guard, w.humans <= 1 ? 2 : w.humans <= 3 ? 3 : 4);
  else {
    add(Team.Thief, SQUAD.thieves - thieves);
    add(Team.Guard, SQUAD.guards - chosen.length);
  }
  const doors = [w.rng.shuffle([...def.thieves]), w.rng.shuffle([...def.guards])] as const;
  const used = [0, 0];
  for (const a of w.actors) {
    const s = doors[a.team as 0 | 1][used[a.team]!++ % doors[a.team as 0 | 1].length]!;
    a.body = Object.assign(newBody(), { x: s.x, y: s.y, z: s.z, face: s.dir });
    a.safe = 0;
    a.hunted = 0;
    a.noise = 0;
    a.bag = -1;
  }
  // Pendant le briefing, quelqu'un déplace quelques objets : ce qui a bougé n'est pas forcément un voleur.
  if (!casse) shuffleSome(w);
  weigh(w);
  record(w);
  w.dirty = true;
}

function shuffleSome(w: World): void {
  const extra = dress(w.def.id, w.rng, DECOR + 40);
  let done = 0;
  for (const t of w.rng.shuffle(extra)) {
    if (done >= 12) break;
    if (w.things.some((o) => o.k >= 0 && Math.hypot(o.x - t.x, o.y - t.y) < 1.9 && Math.abs(o.z - t.z) < 2)) continue;
    const from = w.rng.int(DECOR);
    if (w.things[from]!.k < 0) continue;
    Object.assign(w.things[from]!, { ...t, k: w.things[from]!.k });
    done++;
  }
}

/** Recalcule les nœuds encombrés par des objets. */
export function weigh(w: World): void {
  w.heavy = new Float32Array(w.nav.nodes.length);
  for (const t of w.things) {
    if (t.k < 0) continue;
    const r = Math.max(PROPS[t.k]!.hw, PROPS[t.k]!.hd) + 0.36;
    for (let x = t.x - r; x <= t.x + r; x += 0.45)
      for (let y = t.y - r; y <= t.y + r; y += 0.45) {
        const n = w.nav.at(x, y, t.z);
        if (n >= 0 && Math.hypot(w.nav.nodes[n]!.x - t.x, w.nav.nodes[n]!.y - t.y) < r) w.heavy[n] = 12;
      }
  }
}

export function emit(w: World, e: GameEvent["e"], h: number, n = 0, at: { x: number; y: number; z: number } | null = null, to: number = To.All): void {
  w.events.push({ e, h, n, x: at?.x ?? 0, y: at?.y ?? 0, z: at?.z ?? 0, to });
}

export function record(w: World): void {
  const at = (w.tick % HIST) * MAX_ACTORS * HW;
  w.actors.forEach((a, i) => {
    const b = a.body;
    w.hist.set([b.x, b.y, b.z, b.k, b.pdir, b.st, heightOf(b), a.safe], at + i * HW);
  });
}

/** Où était cet acteur, à ce tick. */
export function past(w: World, slot: number, tick: number): { x: number; y: number; z: number; k: number; dir: number; st: number; h: number; safe: number } {
  const t = Math.max(0, w.tick - HIST + 1, Math.min(w.tick, tick));
  const at = (t % HIST) * MAX_ACTORS * HW + slot * HW;
  const [x, y, z, k, dir, st, h, safe] = w.hist.subarray(at, at + HW) as unknown as number[];
  return { x: x!, y: y!, z: z!, k: k!, dir: dir!, st: st!, h: h!, safe: safe! };
}

// --- Regards -------------------------------------------------------------------------------------------

/** La fumée arrête-t-elle ce regard ? */
export function smoked(w: Pick<World, "clouds">, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  for (const c of w.clouds) {
    if (c.t < 20) continue;
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = dx * dx + dy * dy + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((c.x - ax) * dx + (c.y - ay) * dy + (c.z + 1 - az) * dz) / len));
    if (Math.hypot(ax + dx * t - c.x, ay + dy * t - c.y, (az + dz * t - c.z - 1) * 1.3) < SMOKE_R * 0.9) return true;
  }
  return false;
}

/** Voit-on un corps ou un objet depuis ce point ? Tête, milieu : un seul suffit. */
export function seesBody(w: Pick<World, "clouds" | "space">, ax: number, ay: number, az: number, x: number, y: number, z: number, h: number): boolean {
  for (const f of [0.85, 0.35]) if (w.space.sees(ax, ay, az, x, y, z + h * f) && !smoked(w, ax, ay, az, x, y, z + h * f)) return true;
  return false;
}

/** Un sac à la fois. */
const NO_LOOTS: Loot[] = [];

// --- Gestes ----------------------------------------------------------------------------------------------

export function envFor(w: World, a: Actor): Env {
  return {
    space: w.space,
    things: a.known ?? w.things,
    team: a.team,
    carry: w.settings.mode === "casse",
    bag: a.bag >= 0,
    loots: a.bag >= 0 ? NO_LOOTS : w.loots,
    frozen: w.phase >= Phase.Score || (w.phase === Phase.Brief && a.team === Team.Guard),
    prey: () => preyOf(w, a) >= 0,
    emit: (e, n) => onBody(w, a, e, n),
  };
}

/** Voleur démasqué à portée de bras, tel que ce vigile le voyait. */
function preyOf(w: World, a: Actor, reach = GRAB_RANGE): number {
  let best = -1;
  let near = reach;
  const yaw = aimOf(a.aim);
  for (const o of w.actors) {
    if (o.team !== Team.Thief) continue;
    const p = past(w, o.slot, a.view);
    if (p.k >= 0 || p.st === St.Caught || p.safe > 0 || Math.abs(p.z - a.body.z) > 1.3) continue;
    const dx = p.x - a.body.x;
    const dy = p.y - a.body.y;
    const d = Math.hypot(dx, dy);
    if (d < near && (d < 0.7 || (dx * yaw.x + dy * yaw.y) / (d * (Math.hypot(yaw.x, yaw.y) || 1)) > 0.45)) (near = d), (best = o.slot);
  }
  return best;
}

export function playInput(w: World, slot: number, inp: Input, view: number): void {
  const a = w.actors[slot]!;
  a.view = view;
  a.aim = inp;
  a.silent = 0;
  if (a.away && !a.gone) (a.away = false), (w.dirty = true);
  const { x, y } = a.body;
  stepBody(a.body, inp, envFor(w, a));
  a.tally.metres += Math.hypot(a.body.x - x, a.body.y - y);
}

function onBody(w: World, a: Actor, e: BodyEvent, n: number): void {
  const b = a.body;
  const live = w.phase === Phase.Play;
  const casse = w.settings.mode === "casse";
  switch (e) {
    case "swap":
      if (casse) {
        w.things[n]!.k = -1;
        weigh(w);
      }
      break;
    case "reveal":
      if (casse) dropThing(w, a, n);
      break;
    case "smoke":
      w.clouds.push({ x: b.x, y: b.y, z: b.z, t: SMOKE_TICKS });
      if (w.clouds.length > 8) w.clouds.shift();
      break;
    case "decoy": {
      const free = w.things.findIndex((t) => t.k < 0);
      if (free < 0) break;
      const back = Math.atan2(-b.vy, -b.vx);
      const moving = Math.hypot(b.vx, b.vy) > 1;
      const own = w.things.filter((t) => t.k >= 0 && Math.hypot(t.x - b.x, t.y - b.y) < 8 && Math.abs(t.z - b.z) < 1.5);
      const k = b.k >= 0 ? b.k : own.length ? w.rng.pick(own).k : w.rng.pick(kindsOf(w.def.id));
      const d = radiusOf(b) + Math.max(PROPS[k]!.hw, PROPS[k]!.hd) + 0.12;
      const x = b.x + (moving ? Math.cos(back) : -Math.cos(b.face)) * d;
      const y = b.y + (moving ? Math.sin(back) : -Math.sin(b.face)) * d;
      const at = w.space.ray(b.x, b.y, b.z + 0.3, x, y, b.z + 0.3, false) >= d - 0.05 ? { x, y } : { x: b.x, y: b.y };
      w.things[free] = { k, x: at.x, y: at.y, z: b.z, dir: b.k >= 0 ? b.pdir : b.face, fake: w.tick + DECOY_TICKS };
      break;
    }
    case "shot":
      if (live) shoot(w, a);
      return;
    case "grab":
      w.grabs.push({ slot: a.slot, tick: w.tick + 6 });
      break;
    case "scan": {
      let near = 0;
      let best = 9;
      let way = 0;
      for (const o of w.actors) {
        const d = Math.hypot(o.body.x - b.x, o.body.y - b.y);
        if (o.team === Team.Thief && o.body.st !== St.Caught && d < 9 && Math.abs(o.body.z - b.z) < 2.6) {
          near++;
          if (d < best) (best = d), (way = 1 + (Math.round(Math.atan2(o.body.y - b.y, o.body.x - b.x) / (Math.PI / 4)) & 7));
          emit(w, "scanned", a.slot, 0, null, To.One + o.slot);
        }
      }
      // Un nombre, et vers où chercher à un huitième de tour près : jamais un nom ni une distance.
      emit(w, "ping", a.slot, near + way * 16, b, To.Guards);
      if (a.bot) a.bot.heard(near);
      return;
    }
  }
  emit(w, e, a.slot, n, b);
}

/** Casse : l'objet retombe là où est le voleur. */
function dropThing(w: World, a: Actor, k: number): void {
  const free = w.things.findIndex((t) => t.k < 0);
  if (free < 0) return;
  const b = a.body;
  w.things[free] = { k, x: b.x, y: b.y, z: w.space.groundAt(b.x, b.y, b.z, 0.2), dir: b.pdir, fake: 0 };
  // On sort de l'objet par devant, sans rester coincé dedans.
  const r = Math.max(PROPS[k]!.hw, PROPS[k]!.hd) + 0.42;
  for (let i = 0; i < 8; i++) {
    const at = b.face + ((i % 2 ? -1 : 1) * Math.ceil(i / 2) * Math.PI) / 4;
    if (w.space.ray(b.x, b.y, b.z + 0.6, b.x + Math.cos(at) * (r + 0.3), b.y + Math.sin(at) * (r + 0.3), b.z + 0.6, false) < r + 0.28) continue;
    b.x += Math.cos(at) * r;
    b.y += Math.sin(at) * r;
    break;
  }
  weigh(w);
}

/** Tir du scanner : jugé avec les positions que le vigile avait à l'écran. */
function shoot(w: World, a: Actor): void {
  const b = a.body;
  const u = aimOf(a.aim);
  const ez = eyeOf(b);
  const wall = w.space.ray(b.x, b.y, ez, b.x + u.x * SHOT_RANGE, b.y + u.y * SHOT_RANGE, ez + u.z * SHOT_RANGE, false);
  let near = wall;
  let thing = -1;
  let prey = -1;
  w.things.forEach((t, i) => {
    if (t.k < 0) return;
    const d = rayThing(t, b.x, b.y, ez, u.x, u.y, u.z, 0.06);
    if (d < near) (near = d), (thing = i);
  });
  for (const o of w.actors) {
    if (o.team !== Team.Thief) continue;
    const p = past(w, o.slot, a.view);
    if (p.st === St.Caught || p.safe > 0) continue;
    const d = p.k >= 0 ? rayThing({ k: p.k, x: p.x, y: p.y, z: p.z, dir: p.dir }, b.x, b.y, ez, u.x, u.y, u.z, 0.06) : rayMan(p, b.x, b.y, ez, u);
    if (d < near) (near = d), (prey = o.slot), (thing = -1);
  }
  const at = { x: b.x + u.x * near, y: b.y + u.y * near, z: ez + u.z * near };
  const result = prey >= 0 ? 1 : thing >= 0 ? 2 : 0;
  emit(w, "beam", a.slot, result, at);
  if (prey >= 0) {
    // Vu juste : le tir est rendu.
    const o = w.actors[prey]!;
    if (o.body.k >= 0) unmask(w, o, a);
    else {
      // Une balle ralentit, la rafale n'ajoute rien : il reste le temps de repartir.
      if (w.tick >= o.numb) (o.body.slow = Math.max(o.body.slow, HIT_SLOW)), (o.numb = w.tick + HIT_SLOW + HIT_REST);
      emit(w, "hit", o.slot, a.slot, o.body);
    }
    return;
  }
  b.charge -= SHOT_TICKS;
  if (thing >= 0) wrong(w, a, thing);
}

function rayMan(p: { x: number; y: number; z: number; h: number }, ax: number, ay: number, az: number, u: { x: number; y: number; z: number }): number {
  const r = 0.42;
  const dx = p.x - ax;
  const dy = p.y - ay;
  const f = Math.hypot(u.x, u.y) || 1e-6;
  const along = (dx * u.x + dy * u.y) / f;
  const off = Math.abs(dx * u.y - dy * u.x) / f;
  if (along < 0 || off > r) return Infinity;
  const d = Math.max(0, along - Math.sqrt(r * r - off * off)) / f;
  const z = az + u.z * d;
  return z > p.z - 0.1 && z < p.z + p.h + 0.12 ? d : Infinity;
}

export function unmask(w: World, o: Actor, by: Actor): void {
  const k = o.body.k;
  if (w.settings.mode === "casse") dropThing(w, o, k);
  o.body.k = -1;
  o.body.cd = UNMASK_CD;
  // Redevenir un objet sous les yeux du vigile ne redonne pas un sprint à chaque fois.
  if (w.tick >= o.spurt) (o.body.boost = BOOST_TICKS), (o.spurt = w.tick + SPURT_REST);
  o.hunted = 6 * TICK_RATE;
  by.tally.unmasked++;
  by.points += 1;
  w.dirty = true;
  emit(w, "unmask", o.slot, by.slot, o.body);
}

/** Accusation à tort : le scanner se retourne contre qui tire au hasard. */
function wrong(w: World, a: Actor, thing: number): void {
  const t = w.things[thing]!;
  a.body.st = St.Stun;
  a.body.t = WRONG_STUN;
  a.body.vx = a.body.vy = 0;
  a.tally.wrong++;
  a.points = Math.max(0, a.points - 1);
  if (t.fake) t.k = -1;
  if (w.settings.mode === "chasse") w.phaseEnd = Math.min(w.phaseEnd + WRONG_GIFT, w.tick + w.settings.roundSec * TICK_RATE);
  w.dirty = true;
  emit(w, "wrong", a.slot, t.fake ? 1 : 0, t);
}

function judgeGrabs(w: World): void {
  for (let i = w.grabs.length - 1; i >= 0; i--) {
    const g = w.grabs[i]!;
    if (w.tick < g.tick) continue;
    w.grabs.splice(i, 1);
    const a = w.actors[g.slot]!;
    if (a.body.st !== St.Grab || w.phase !== Phase.Play) continue;
    const n = preyOf(w, a, GRAB_RANGE + 0.35);
    const o = n >= 0 ? w.actors[n]! : null;
    // Juste des deux côtés : le bras portait sur l'écran du vigile (preyOf), et sur celui du voleur le vigile
    // était assez près. Jamais au travers d'un mur.
    const seen = o ? past(w, a.slot, o.view) : null;
    const ok = o && seen && o.body.k < 0 && o.body.st !== St.Caught && o.safe === 0 && Math.hypot(o.body.x - seen.x, o.body.y - seen.y) < GRAB_RANGE + 1.5 && Math.abs(o.body.z - a.body.z) < 1.6 && w.space.sees(a.body.x, a.body.y, a.body.z + 1.2, o.body.x, o.body.y, o.body.z + 0.6);
    if (ok) capture(w, o, a);
    else {
      emit(w, "missed", a.slot, 0, a.body);
      a.body.slow = 24;
    }
  }
}

export function capture(w: World, o: Actor, by: Actor): void {
  const b = o.body;
  b.st = St.Caught;
  b.t = 0;
  b.vx = b.vy = 0;
  b.loot = -1;
  // Le butin retourne à sa vitrine.
  if (o.bag >= 0) {
    Object.assign(w.loots[o.bag]!, { full: true, work: 0 });
    emit(w, "refill", o.slot, o.bag, w.loots[o.bag]!);
    o.bag = -1;
  }
  o.hunted = CAUGHT_TICKS;
  by.tally.caught++;
  by.points += 3;
  o.tally.taken++;
  by.body.st = St.Free;
  by.body.t = 0;
  w.phaseEnd = Math.max(w.tick + 1, w.phaseEnd - CATCH_COST);
  emit(w, "caught", o.slot, by.slot, b);
}

/** Retour en jeu, par l'entrée la plus loin des vigiles. */
function comeBack(w: World, o: Actor): void {
  const far = (s: { x: number; y: number }): number => Math.min(...w.actors.filter((a) => a.team === Team.Guard).map((g) => Math.hypot(g.body.x - s.x, g.body.y - s.y)), 60) + w.rng.range(0, 6);
  const s = w.def.thieves.map((p) => [far(p), p] as const).sort((a, b) => b[0] - a[0])[0]![1];
  o.body = Object.assign(newBody(), { x: s.x, y: s.y, z: s.z, face: s.dir, prev: o.body.prev });
  o.safe = SAFE_TICKS;
  o.hunted = 0;
  emit(w, "back", o.slot, 0, o.body, To.Thieves);
}

// --- Le monde avance -----------------------------------------------------------------------------------------

/** Un tick du monde, une fois les gestes des joueurs joués. */
export function stepWorld(w: World): void {
  w.tick++;
  if (w.phase === Phase.Over) return;
  for (const a of w.actors) {
    if (a.gone && !a.bot) a.bot = new Brain(new Rng(w.rng.int(2 ** 30)), 1);
    if (a.bot) {
      if (w.phase === Phase.Play || (w.phase === Phase.Brief && a.team === Team.Thief)) playInput(w, a.slot, a.bot.think(w, a), w.tick - 1);
      continue;
    }
    a.silent++;
    // Plus de nouvelles : il s'arrête, et ne freine personne.
    if (a.silent > 30) stepBody(a.body, { b: 0, dir: 0, yaw: a.aim.yaw, pitch: a.aim.pitch }, envFor(w, a));
    if (a.silent > 600 && !a.away) (a.away = true), (w.dirty = true);
  }
  for (const a of w.actors) {
    if (a.safe > 0) a.safe--;
    if (a.hunted > 0 && --a.hunted === 0) {
      if (a.body.st === St.Caught) comeBack(w, a);
      else if (a.team === Team.Thief) a.tally.escapes++;
    }
  }
  for (let i = w.clouds.length - 1; i >= 0; i--) if (--w.clouds[i]!.t <= 0) w.clouds.splice(i, 1);
  for (const t of w.things) if (t.fake && w.tick > t.fake) (t.k = -1), (t.fake = 0);
  if (w.phase === Phase.Play) {
    judgeGrabs(w);
    robbery(w);
    noises(w);
  }
  mapEvent(w);
  record(w);

  if (w.phase === Phase.Brief && w.tick >= w.phaseEnd) {
    w.phase = Phase.Play;
    w.phaseEnd = w.tick + w.settings.roundSec * TICK_RATE;
    w.dirty = true;
  } else if (w.phase === Phase.Play && (w.tick >= w.phaseEnd || (w.settings.mode === "chasse" && w.taken >= w.goal))) endRound(w);
  else if (w.phase === Phase.Score && w.tick >= w.phaseEnd) {
    if (w.round + 1 < w.settings.rounds) startRound(w, w.round + 1);
    else {
      w.phase = Phase.Over;
      w.dirty = true;
    }
  }
}

function endRound(w: World): void {
  const won = w.taken >= w.goal ? 0 : 1;
  w.results.push({ map: w.def.id, won, taken: w.taken, goal: w.goal });
  if (w.settings.mode === "chasse") for (const a of w.actors) if ((a.team === Team.Thief) === (won === 0)) a.points += 2;
  w.phase = Phase.Score;
  w.phaseEnd = w.tick + SCORE_TICKS;
  for (const a of w.actors) {
    a.body.vx = a.body.vy = 0;
    if (a.body.st !== St.Caught) a.body.st = St.Free;
  }
  w.dirty = true;
}

/** Fouille des vitrines, et butin sorti par une issue. */
function robbery(w: World): void {
  for (const a of w.actors) {
    const b = a.body;
    if (a.team !== Team.Thief) continue;
    if (b.st === St.Search && b.loot >= 0) {
      const l = w.loots[b.loot]!;
      if (l.work % 70 === 20) sound(w, l, 15, 2);
      if (++l.work >= SEARCH_TICKS && l.full) {
        l.full = false;
        const n = b.loot;
        for (const o of w.actors) if (o.body.st === St.Search && o.body.loot === n) (o.body.st = St.Free), (o.body.loot = -1);
        a.bag = n;
        // Au Casse, le score est le butin livré, rien d'autre.
        if (w.settings.mode === "chasse") a.points += 1;
        w.alarms.push({ x: l.x, y: l.y, z: l.z, tick: w.tick });
        if (w.alarms.length > 6) w.alarms.shift();
        emit(w, "loot", a.slot, n, l);
      }
    }
    const casse = w.settings.mode === "casse";
    const v = w.def.exits.find((e, i) => (!casse || i === 0) && Math.hypot(b.x - e.x, b.y - e.y) < e.r && Math.abs(b.z - e.z) < 1);
    if (!v || b.st === St.Caught) continue;
    if (a.bag >= 0) {
      a.bag = -1;
      a.tally.loots++;
      a.points += casse ? 0 : 3;
      emit(w, "deliver", a.slot, -1, v);
      gain(w, a, casse ? BAG : 1);
    }
    if (casse && b.k >= 0) {
      const n = worth(b.k);
      emit(w, "deliver", a.slot, b.k, v);
      a.tally.value += n;
      b.k = -1;
      b.cd = 30;
      gain(w, a, n);
    }
  }
}

function gain(w: World, a: Actor, n: number): void {
  const before = w.taken;
  w.taken += n;
  if (w.settings.mode === "casse") a.points += n;
  if (before < w.goal && w.taken >= w.goal) {
    emit(w, "goal", a.slot);
    // Au Casse, un dernier voyage pour ceux qui portent encore quelque chose, puis on conclut.
    if (w.settings.mode === "casse") w.phaseEnd = Math.min(w.phaseEnd, w.tick + LAST_TRIP);
  }
  w.dirty = true;
}

/** Les pas s'entendent : un lieu, jamais un nom. */
function noises(w: World): void {
  // Le vacarme du jackpot et la pluie couvrent les pas.
  if (w.def.event !== "rame" && w.eventOn) return;
  for (const a of w.actors) {
    if (a.team !== Team.Thief) continue;
    const b = a.body;
    const v = Math.hypot(b.vx, b.vy);
    if (!b.ground || v < 3 || b.st === St.Slide) continue;
    a.noise += v;
    if (a.noise < 150) continue;
    a.noise = 0;
    sound(w, b, b.k >= 0 ? 6 : 9, b.k >= 0 ? 1 : 0);
  }
}
/** Un bruit parvient aux vigiles assez proches. `kind` : 0 des pas, 1 un objet qui marche, 2 une vitrine qu'on force. */
function sound(w: World, at: { x: number; y: number; z: number }, reach: number, kind: number): void {
  if (w.def.event !== "rame" && w.eventOn) return;
  for (const g of w.actors) {
    if (g.team !== Team.Guard || Math.hypot(g.body.x - at.x, g.body.y - at.y) > reach || Math.abs(g.body.z - at.z) > 2.5) continue;
    if (g.bot) g.bot.listen(at.x, at.y, at.z, w.tick);
    else emit(w, "noise", -1, kind, at, To.One + g.slot);
  }
}

export const Train = { None: 0, Warn: 1, In: 2, Docked: 3, Closing: 4, Out: 5 } as const;
const EVENT_SEC = { averse: 15, jackpot: 9 } as const;

function mapEvent(w: World): void {
  if (w.phase !== Phase.Play && !w.eventOn) return;
  const wait = (s: number): void => void (w.eventAt = w.tick + s * TICK_RATE);
  if (w.def.event !== "rame") {
    if (!w.eventOn && w.tick >= w.eventAt) {
      w.eventOn = 1;
      w.eventEnd = w.tick + EVENT_SEC[w.def.event] * TICK_RATE;
      emit(w, "event", -1, 1);
    } else if (w.eventOn && w.tick >= w.eventEnd) {
      w.eventOn = 0;
      wait(30 + w.rng.int(14));
      emit(w, "event", -1, 0);
    }
    return;
  }
  if (!w.eventOn && w.tick < w.eventAt) return;
  if (w.eventOn && w.tick < w.eventEnd) {
    if (w.eventOn === Train.In || w.eventOn === Train.Out) sweep(w);
    return;
  }
  const next = (w.eventOn + 1) % 6;
  w.eventOn = next;
  w.eventEnd = w.tick + [0, 3, 1.4, 11, 1.6, 1.6][next]! * TICK_RATE;
  if (next === Train.Docked) w.space.extra = train();
  if (next === Train.Out) {
    w.space.extra = [];
    // Portes fermées : qui est resté dedans redescend sur le quai le plus proche.
    for (const a of w.actors) if (onTrack(a.body) && a.body.z > 0.8) putOnPlatform(a);
  }
  if (next === Train.None) wait(24 + w.rng.int(10));
  emit(w, "train", -1, next);
}

const onTrack = (b: Body): boolean => b.y > TRACK.y0 && b.y < TRACK.y1 && b.x > TRACK.x0 && b.x < TRACK.x1;
function putOnPlatform(a: Actor): void {
  const b = a.body;
  b.y = b.y < (TRACK.y0 + TRACK.y1) / 2 ? TRACK.y0 - 0.5 : TRACK.y1 + 0.5;
  b.z = PLATFORM;
  b.vx = b.vy = b.vz = 0;
}
/** La rame passe : qui est sur la voie est projeté sur le quai, sonné. */
function sweep(w: World): void {
  for (const a of w.actors) {
    if (!onTrack(a.body) || a.body.z > PLATFORM + 2.8 || a.body.st === St.Caught) continue;
    if (a.body.k >= 0 && w.settings.mode === "casse") dropThing(w, a, a.body.k);
    a.body.k = -1;
    putOnPlatform(a);
    a.body.st = St.Stun;
    a.body.t = 110;
    a.body.loot = -1;
    emit(w, "slip", a.slot, 0, a.body);
  }
}

/** Ce que la rame montre : solides à quai, sinon rien. Même règle chez les joueurs. */
export const solidsOfEvent = (map: MapDef, on: number) => (map.event === "rame" && (on === Train.Docked || on === Train.Closing) ? train() : []);

/** Une phrase par joueur, pour l'écran de fin. */
export function titlesOf(actors: readonly Actor[]): string[] {
  const out = actors.map(() => "");
  const award = (score: (t: Tally) => number, text: (n: number) => string, min = 1): void => {
    const best = actors.filter((a) => !out[a.slot] && score(a.tally) >= min).sort((a, b) => score(b.tally) - score(a.tally))[0];
    if (best && actors.every((a) => score(a.tally) <= score(best.tally))) out[best.slot] = text(score(best.tally));
  };
  award((t) => t.caught, (n) => `${n} prise${n > 1 ? "s" : ""}`, 2);
  award((t) => t.loots, (n) => `${n} vitrine${n > 1 ? "s" : ""} vidée${n > 1 ? "s" : ""}`, 2);
  award((t) => t.value, (n) => `${n} de butin livré`, 4);
  award((t) => t.escapes, (n) => `${n} fuite${n > 1 ? "s" : ""} réussie${n > 1 ? "s" : ""}`, 2);
  award((t) => t.unmasked, (n) => `${n} voleur${n > 1 ? "s" : ""} démasqué${n > 1 ? "s" : ""}`, 2);
  award((t) => t.wrong, (n) => `${n} accusations à tort`, 3);
  award((t) => t.taken, (n) => `Pris ${n} fois`, 3);
  actors.forEach((a) => (out[a.slot] ||= `${Math.round(a.tally.metres)} m parcourus`));
  return out;
}

export { Key, REACH, SHOTS, SHOT_TICKS, TALL, GRAB_TICKS, aimedThing };
