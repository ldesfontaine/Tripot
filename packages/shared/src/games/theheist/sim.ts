import { Job, KEYS_MAX, Key, St, TICK_RATE, TOSS, Team, aimOf, aimedThing, eyeOf, heightOf, jobTicks, newBody, reveal, stepBody, type Body, type BodyEvent, type Env, type Input, type Task } from "./body.js";
import { Brain } from "./bots.js";
import { BACK, CHARGE, CLASSES, Cls, FLARE, PULSE, classesOf, damageAt } from "./classes.js";
import { LIT, type Flash, type LightState, type Torch } from "./light.js";
import { DECOR, MAP_IDS, PLATFORM, TRACK, dress, fieldOf, loadMap, train, type MapDef } from "./maps.js";
import { PROPS, type MapId } from "./props.js";
import { Gate, handle, leafOf, shutOf } from "./gates.js";
import { Rng } from "./rng.js";
import { rayThing, type Nav, type Space, type Thing } from "./space.js";

/*
 * Les règles de TheHeist. Des voleurs prennent une cible et la sortent par la seule issue ouverte ; des vigiles
 * les en empêchent. La lumière décide de qui se voit : un vigile ne voit un voleur que s'il est éclairé ou tout
 * près ; un voleur voit dans le noir, moins loin. Assommé, on revient vite, loin de l'adversaire ; les voleurs
 * n'ont qu'un nombre limité de retours.
 */

export const MAX_HUMANS = 6;
export const MAX_ACTORS = 10;
export const MAX_THINGS = 112;
export const Phase = { Brief: 0, Play: 1, Score: 2, Over: 3 } as const;
/** Fin de manche : cible sortie, temps écoulé, plus de voleur. */
export const How = { Out: 0, Time: 1, Wiped: 2 } as const;
/** Où est la cible. */
export const Prize = { Home: 0, Carried: 1, Ground: 2 } as const;

export interface HeistSettings {
  maxPlayers: number;
  map: "hasard" | MapId;
  rounds: number;
  roundSec: number;
  robots: "aucun" | "peu" | "plus";
}

export type GameEvent = {
  e: BodyEvent | "shot" | "swing" | "hit" | "down" | "back" | "stolen" | "taken" | "dropped" | "home" | "out" | "noise" | "switch" | "cut" | "smash" | "event" | "train" | "slip" | "pick" | "gate" | "alert" | "wide" | "fade";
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
  stolen: number;
  out: number;
  downs: number;
  fell: number;
  home: number;
  dark: number;
  metres: number;
}

export interface Actor {
  slot: number;
  id: string;
  name: string;
  color: number;
  team: number;
  bot: Brain | null;
  /** Garde robot en ronde : lent, prévisible. */
  patrol: boolean;
  body: Body;
  seq: number;
  /** Tick que ce joueur avait à l'écran. */
  view: number;
  /** Ticks de touches pas encore arrivées : sa connexion a un trou. Le serveur le tient à jour. */
  owed: number;
  /** Retard habituel de ses touches, en ticks, et coups déjà annulés cette manche à cause d'un trou. */
  usual: number;
  spared: number;
  silent: number;
  away: boolean;
  /** Hors jeu jusqu'à la fin de la manche : parti, sans robot à sa place. */
  gone: boolean;
  /** A quitté la partie pour de bon : ni équipe ni tour de garde aux manches suivantes. */
  left: boolean;
  /** Objets qu'un joueur vigile a sous les yeux : il bute sur ceux-là, et pas sur d'autres. */
  known: Thing[] | null;
  /** Ticks de protection au retour. */
  safe: number;
  hp: number;
  /** Dernier coup reçu, et tick avant lequel on n'est pas ralenti de nouveau. */
  hurt: number;
  numb: number;
  /** Ticks avant le retour. */
  back: number;
  /** Classe choisie, par camp. */
  pick: [thief: number, guard: number];
  aim: Input;
  points: number;
  tally: Tally;
  bag: boolean;
  /** Pas accumulés depuis le dernier bruit. */
  noise: number;
  /** Lumière reçue, au dernier calcul. */
  lit: number;
  /** Temps passé sur l'interrupteur ou le disjoncteur. */
  hold: number;
}

/** Éclair, fusée, avec sa fin. */
export interface Glow extends Flash {
  until: number;
  /** 0 : éclair de tir ; 1 : fusée éclairante. */
  kind: number;
}

export interface RoundResult {
  map: MapId;
  /** 0 : voleurs, 1 : vigiles. */
  won: number;
  how: number;
}

/** Un tir jugé quand les touches manquantes de la victime sont là. */
interface Held {
  by: Actor;
  on: Actor;
  damage: number;
  from: Eye;
  until: number;
  /** Touches encore attendues. */
  owed: number;
  /** Ses postures, de `COVER` ticks avant le tir jusqu'à l'instant du tir. */
  trail: { x: number; y: number; z: number; h: number }[];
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
  small: boolean;
  def: MapDef;
  space: Space;
  nav: Nav;
  things: Thing[];
  /** Surcoût des nœuds encombrés. */
  heavy: Float32Array;
  actors: Actor[];
  humans: number;
  prize: { st: number; x: number; y: number; z: number; by: number; t: number; work: number };
  /** Sortie ouverte, -1 tant que rien n'est volé. */
  exit: number;
  /** Tick où l'autre sortie s'ouvre aussi : camper devant la première ne suffit pas. */
  wideAt: number;
  wide: boolean;
  lives: number;
  livesMax: number;
  /** Courant coupé, et tick avant lequel on ne peut plus le recouper. */
  cut: boolean;
  cutAt: number;
  zoneOn: Uint8Array;
  broken: Uint8Array;
  /** État de chaque porte, grille et volet du lieu. */
  gates: Uint8Array;
  dead: Int32Array;
  light: { lamps: Uint8Array; torches: Torch[]; flashes: Flash[] };
  glows: Glow[];
  /** Change à chaque lampe allumée ou éteinte. */
  lampRev: number;
  jobs: [Env["jobs"], Env["jobs"]];
  /** Événement de la map : en cours jusqu'à `eventEnd`, prochain à `eventAt`. */
  eventOn: number;
  eventEnd: number;
  eventAt: number;
  /** Dernière fois que les deux camps se sont croisés, et début de la baisse de lumière (0 : aucune). */
  met: number;
  fade: number;
  /** Positions passées, pour juger avec ce que chacun voyait. */
  hist: Float32Array;
  /** Coups en suspens : la victime a peut-être déjà plongé à couvert, ses touches sont en route. */
  held: Held[];
  events: GameEvent[];
  results: RoundResult[];
  dirty: boolean;
}

export const HIST = 64;
const HW = 10;
/** Un tir ne remonte pas plus loin : on ne tombe pas longtemps après s'être mis à l'abri. */
export const REWIND = 24;
export const BRIEF_TICKS = 9 * TICK_RATE;
export const SCORE_TICKS = 7 * TICK_RATE;
const SAFE_TICKS = 2.5 * TICK_RATE;
const HOME_TICKS = 2 * TICK_RATE;
const LOST_TICKS = 25 * TICK_RATE;
/** Après le vol, il reste toujours au moins ce temps. */
const GETAWAY = 50 * TICK_RATE;
/** La seconde sortie s'ouvre à son tour, à l'autre bout du lieu. */
const WIDE = 20 * TICK_RATE;
const CUT_AGAIN = 30 * TICK_RATE;
const HIT_SLOW = 26;
const HIT_REST = 100;
/** Sans coup reçu depuis ce temps, on reprend des forces. */
const HEAL_AFTER = 6 * TICK_RATE;
/** Un vigile distingue une silhouette d'aussi près même dans le noir. */
export const FEEL = 2.6;
/** La cible brille : son porteur se voit d'aussi loin, même dans le noir. */
export const GLINT = 8;
interface Odds {
  lives: number;
  thief: number;
  guard: number;
  /** Durée du vol, en proportion : à deux contre un, l'un occupe le vigile, la vitrine résiste plus longtemps. */
  work?: number;
}
/**
 * L'équilibre selon les effectifs, voleurs contre vigiles : retours des voleurs, et attente (s) de chaque camp
 * après un coup. À un contre un, un vigile assommé laisse le temps d'agir ; seul contre deux, il revient vite.
 */
const ODDS: Record<string, Odds> = {
  "1:1": { lives: 5, thief: 5, guard: 8 },
  "2:1": { lives: 4, thief: 9, guard: 3, work: 1.5 },
  "2:2": { lives: 10, thief: 4, guard: 10 },
  "3:2": { lives: 11, thief: 5, guard: 11 },
  "4:2": { lives: 11, thief: 6, guard: 8 },
  "3:3": { lives: 12, thief: 4, guard: 12 },
};
/** Ce que le lieu coûte aux voleurs, à deux, à trois ou quatre, à cinq, à six : distances, recoins, lampes. */
const HARD: Record<MapId, [deux: number, quatre: number, cinq: number, six: number]> = { rue: [-0.3, -0.3, -0.5, -0.5], casino: [-0.7, -0.2, 0.8, 0.8], metro: [1.8, 1, 0.1, -0.6] };
const odds = (w: World): Required<Odds> => {
  const n = [0, 0];
  for (const a of w.actors) if (!a.patrol && !a.gone) n[a.team]!++;
  const o = ODDS[`${n[0]}:${n[1]}`] ?? ODDS[n[0]! > n[1]! ? "4:2" : "2:2"]!;
  const hard = HARD[w.def.id][w.humans <= 2 ? 0 : w.humans <= 4 ? 1 : w.humans === 5 ? 2 : 3]!;
  return { work: o.work ?? 1, lives: Math.round(o.lives * (1 + 0.3 * hard)), thief: Math.max(3, o.thief - hard), guard: Math.max(3, Math.min(15, o.guard + 3 * hard)) };
};
const BOT_NAMES = ["Nox", "Ruz", "Kit", "Vic"];

const tally = (): Tally => ({ stolen: 0, out: 0, downs: 0, fell: 0, home: 0, dark: 0, metres: 0 });

function actor(slot: number, id: string, name: string, color: number): Actor {
  return { slot, id, name, color, team: Team.Thief, bot: null, patrol: false, body: newBody(2), seq: 0, view: 0, owed: 0, usual: 0, spared: 0, silent: 0, away: false, gone: false, left: false, known: null, safe: 0, hp: 100, hurt: -1e9, numb: 0, back: 0, pick: [2 + (slot % 2), slot % 2], aim: { b: 0, dir: 0, yaw: 0, pitch: 0 }, points: 0, tally: tally(), bag: false, noise: 0, lit: 0, hold: 0 };
}

/** Quels joueurs sont vigiles cette manche : chacun son tour, sans repasser avant les autres. */
export function guardsOf(humans: number, round: number): number[] {
  const n = humans <= 1 ? round % 2 : humans <= 3 ? 1 : 2;
  const from = humans <= 1 ? 0 : humans <= 3 ? round : round * 2;
  return Array.from({ length: n }, (_, i) => (from + i) % humans);
}

export function createWorld(players: { id: string; name: string; color: number }[], settings: HeistSettings, seed: number): World {
  const rng = new Rng(seed);
  const order = settings.map === "hasard" ? rng.shuffle([...MAP_IDS]) : [settings.map];
  const maps = Array.from({ length: settings.rounds }, (_, i) => order[i % order.length]!);
  const small = players.length <= 4;
  const first = loadMap(maps[0]!, small);
  const w: World = {
    seed, rng, settings, tick: 0, phase: Phase.Brief, phaseEnd: 0, round: 0, maps, small, def: first.def, space: first.space, nav: first.nav, things: [], heavy: new Float32Array(0),
    actors: players.map((p, i) => actor(i, p.id, p.name, p.color)), humans: players.length, prize: { st: 0, x: 0, y: 0, z: 0, by: -1, t: 0, work: 0 }, exit: -1, wideAt: 0, wide: false, lives: 0, livesMax: 0,
    cut: false, cutAt: 0, zoneOn: new Uint8Array(0), broken: new Uint8Array(0), gates: new Uint8Array(0), dead: new Int32Array(0), light: { lamps: new Uint8Array(0), torches: [], flashes: [] }, glows: [], lampRev: 0, jobs: [[], []],
    eventOn: 0, eventEnd: 0, eventAt: 0, met: 0, fade: 0, hist: new Float32Array(HIST * MAX_ACTORS * HW), held: [], events: [], results: [], dirty: true,
  };
  startRound(w, 0);
  return w;
}

export function startRound(w: World, round: number): void {
  w.round = round;
  const id = w.maps[round]!;
  const { def, space, nav } = loadMap(id, w.small);
  Object.assign(w, { def, space, nav, phase: Phase.Brief, phaseEnd: w.tick + BRIEF_TICKS, exit: -1, held: [], met: w.tick + BRIEF_TICKS, fade: 0, wide: false, wideAt: 0, eventOn: 0, eventAt: w.tick + BRIEF_TICKS + (22 + w.rng.int(10)) * TICK_RATE });
  w.things = dress(id, w.small, w.rng, DECOR);
  while (w.things.length < MAX_THINGS) w.things.push({ k: -1, x: 0, y: 0, z: 0, dir: 0 });
  Object.assign(w.prize, { st: Prize.Home, x: def.target.x, y: def.target.y, z: def.target.z, by: -1, t: 0, work: 0 });
  w.cut = false;
  w.cutAt = 0;
  w.glows.length = 0;
  w.zoneOn = Uint8Array.from(def.zones, (z) => (z.off ? 0 : 1));
  w.broken = new Uint8Array(def.lamps.length);
  w.gates = new Uint8Array(def.gates.length);
  regate(w);
  w.dead = new Int32Array(def.lamps.length);
  w.light.lamps = new Uint8Array(def.lamps.length);

  // Les équipes. Aucun robot ne prend la place d'un joueur dès que chaque camp a le sien.
  w.actors.length = w.humans;
  const here = w.actors.filter((a) => !a.left);
  const chosen = guardsOf(here.length, round).map((i) => here[i]?.slot);
  for (const a of w.actors) (a.team = chosen.includes(a.slot) ? Team.Guard : Team.Thief), (a.gone = a.left), (a.bot = null), (a.spared = 0);
  const plus = w.settings.robots === "plus";
  if (here.length === 1) for (let i = 0; i < (chosen.length ? (w.settings.robots === "aucun" ? 1 : 2) : 1); i++) join(w, chosen.length ? Team.Thief : Team.Guard, chosen.length ? BOT_NAMES[i]! : "Vigile", false, i);
  const rounds = w.settings.robots === "aucun" ? 0 : Math.min(def.patrols.length, (w.small ? 0 : 1) + (plus ? 1 : 0));
  for (let i = 0; i < rounds; i++) join(w, Team.Guard, `Ronde ${i + 1}`, true, i);
  w.lives = w.livesMax = odds(w).lives;

  const doors = [w.rng.shuffle([...def.thieves]), w.rng.shuffle([...def.guards])] as const;
  const used = [0, 0];
  for (const a of w.actors) {
    const s = a.patrol ? { x: def.patrols[a.slot % def.patrols.length]![0]![0], y: def.patrols[a.slot % def.patrols.length]![0]![1], z: def.target.z, dir: 0 } : doors[a.team as 0 | 1][used[a.team]!++ % doors[a.team as 0 | 1].length]!;
    spawn(a, s);
    a.safe = 0;
    a.points = round ? a.points : 0;
  }
  weigh(w);
  relight(w);
  retask(w);
  record(w);
  w.dirty = true;
}

function join(w: World, team: number, name: string, patrol: boolean, i: number): void {
  const slot = w.actors.length;
  if (slot >= MAX_ACTORS) return;
  const a = actor(slot, `bot${slot}`, name, team === Team.Guard ? 0xffbe4d : 0x9a8fa8);
  a.team = team;
  a.patrol = patrol;
  a.pick = [2 + (i % 2), patrol ? 1 : i % 2];
  a.bot = new Brain(new Rng(w.rng.int(2 ** 30)), patrol ? "ronde" : "normal", i);
  w.actors.push(a);
}

function spawn(a: Actor, s: { x: number; y: number; z: number; dir: number }): void {
  const cls = a.pick[a.team as 0 | 1];
  a.body = Object.assign(newBody(cls), { x: s.x, y: s.y, z: s.z, face: s.dir, prev: a.body.prev, lamp: 1 });
  a.hp = CLASSES[cls]!.hp;
  a.safe = SAFE_TICKS;
  a.back = 0;
  a.bag = false;
  a.noise = 0;
  a.hurt = -1e9;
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
    const k = at + i * HW;
    const h = w.hist;
    (h[k] = b.x), (h[k + 1] = b.y), (h[k + 2] = b.z), (h[k + 3] = b.k), (h[k + 4] = b.pdir), (h[k + 5] = b.st), (h[k + 6] = heightOf(b)), (h[k + 7] = a.safe), (h[k + 8] = b.face);
  });
}

/** Où était cet acteur, à ce tick. */
export function past(w: World, slot: number, tick: number): { x: number; y: number; z: number; k: number; dir: number; st: number; h: number; safe: number; face: number } {
  const t = Math.max(0, w.tick - REWIND, Math.min(w.tick, tick));
  const at = (t % HIST) * MAX_ACTORS * HW + slot * HW;
  const h = w.hist;
  return { x: h[at]!, y: h[at + 1]!, z: h[at + 2]!, k: h[at + 3]!, dir: h[at + 4]!, st: h[at + 5]!, h: h[at + 6]!, safe: h[at + 7]!, face: h[at + 8]! };
}

// --- Lumière et regards ----------------------------------------------------------------------------------

/** État des lampes : interrupteur de la zone, disjoncteur, casse, impulsion. */
export function relight(w: World): void {
  const { lamps } = w.light;
  w.lampRev++;
  w.def.lamps.forEach((l, i) => (lamps[i] = w.zoneOn[l.zone] && !(w.cut && l.mains) && !w.broken[i] && w.dead[i]! <= w.tick ? 1 : 0));
}

/** Torches et éclairs du moment. Aucun objet neuf : les places servent d'un tick à l'autre. */
function shine(w: World): void {
  const { torches, flashes } = w.light;
  let n = 0;
  for (const a of w.actors) {
    const b = a.body;
    const def = CLASSES[b.cls]!.torch;
    if (!def || !b.lamp || b.st === St.Down || a.gone || w.phase === Phase.Brief) continue;
    const t = (torches[n] ??= { slot: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, range: 0, cos: 0, power: 0 });
    const u = aimOf(a.aim);
    t.slot = a.slot;
    t.x = b.x;
    t.y = b.y;
    t.z = eyeOf(b) - 0.15;
    t.yaw = Math.atan2(u.y, u.x);
    t.pitch = Math.asin(Math.max(-1, Math.min(1, u.z)));
    t.range = def.range;
    t.cos = Math.cos(def.half);
    t.power = def.power;
    n++;
  }
  torches.length = n;
  for (let i = w.glows.length - 1; i >= 0; i--) if (w.glows[i]!.until <= w.tick) w.glows.splice(i, 1);
  flashes.length = 0;
  for (const g of w.glows) flashes.push(g);
  // La cible brille : son porteur se voit, où qu'il aille.
  if (w.prize.st !== Prize.Home) flashes.push(glint(w));
}
/** Une lueur, pas une lampe : c'est `GLINT` qui dit d'où l'on voit son porteur. */
export const SPARK = { r: 2.6, power: 0.2 } as const;
const spark: Flash = { x: 0, y: 0, z: 0, ...SPARK };
function glint(w: World): Flash {
  spark.x = w.prize.x;
  spark.y = w.prize.y;
  spark.z = w.prize.z + 0.9;
  return spark;
}

/** Lumière reçue par un corps : le mieux éclairé du buste et des jambes. */
export function litOf(w: World, x: number, y: number, z: number, h: number): number {
  const f = fieldOf(w.def);
  f.moving = w.space.extra;
  return Math.max(f.at(x, y, z + h * 0.8, w.light as LightState), f.at(x, y, z + h * 0.35, w.light as LightState));
}

interface Eye {
  x: number;
  y: number;
  z: number;
  /** Une caméra ne voit que devant elle : direction du regard. Sans direction : de tous côtés. */
  yaw?: number;
}
/** Retard d'affichage normal, sans réseau : il ne donne droit à aucune avance. */
const LOCAL_LAG = 5;
const LEAD = 0.16;
/**
 * Avance (s) due au retard de ce joueur : ce qui débouche lui est annoncé juste assez tôt pour s'afficher à l'heure. Sans
 * retard, aucune ; bornée, car c'est son client qui dit ce qu'il montre.
 */
export const leadOf = (w: World, a: Actor): number => (a.bot ? 0 : Math.max(0, Math.min(LEAD, (w.tick - a.view - LOCAL_LAG) / TICK_RATE)));

/** D'où ce joueur peut voir : ses yeux, sa caméra, et là où il sera quand l'image lui arrivera. */
export function pointsOfView(w: World, a: Actor): Eye[] {
  const b = a.body;
  const z = eyeOf(b);
  const u = aimOf(a.aim);
  const out: Eye[] = [{ x: b.x, y: b.y, z }];
  if (a.bot) return out;
  const yaw = Math.atan2(u.y, u.x);
  const add = (x: number, y: number, pz: number, to?: number): void => {
    const d = Math.hypot(x - b.x, y - b.y, pz - z);
    if (d < 0.2) return;
    const k = Math.min(1, Math.max(0, w.space.ray(b.x, b.y, z, x, y, pz, false) - 0.2) / d);
    out.push({ x: b.x + (x - b.x) * k, y: b.y + (y - b.y) * k, z: z + (pz - z) * k, yaw: to });
  };
  // La caméra : derrière, un peu au-dessus, à l'épaule droite.
  add(b.x - u.x * 3.1 + Math.sin(yaw) * 0.52, b.y - u.y * 3.1 - Math.cos(yaw) * 0.52, z + 0.5, yaw);
  add(b.x + Math.sin(yaw) * 0.52, b.y - Math.cos(yaw) * 0.52, z, yaw);
  const late = leadOf(w, a);
  if (late > 0.02) {
    add(b.x + b.vx * late * 2.4, b.y + b.vy * late * 2.4, z);
    // Un pas de côté parti pendant le trajet.
    const side = late * 6.5;
    add(b.x - Math.sin(yaw) * side, b.y + Math.cos(yaw) * side, z);
    add(b.x + Math.sin(yaw) * side, b.y - Math.cos(yaw) * side, z);
  }
  return out;
}
/** Ce que l'image montre de part et d'autre du regard, écran large et marge de rotation compris (cosinus). */
const SCREEN = 0.25;
/** Voit-on ce point d'ici ? */
export function eyed(w: World, p: Eye, x: number, y: number, z: number): boolean {
  if (p.yaw !== undefined) {
    const d = Math.hypot(x - p.x, y - p.y);
    if (d > 0.5 && ((x - p.x) * Math.cos(p.yaw) + (y - p.y) * Math.sin(p.yaw)) / d < SCREEN) return false;
  }
  return w.space.sees(p.x, p.y, p.z, x, y, z);
}

/**
 * Cet acteur voit-il celui-là ? Vue directe, et : pour un vigile, de la lumière ou une très courte distance ;
 * pour un voleur, sa vision de nuit, ou de la lumière, ou une lampe allumée. Tout le monde y passe, robots compris.
 */
export function canSee(w: World, a: Actor, o: Actor, eyes: Eye[] = pointsOfView(w, a)): boolean {
  if (a === o || a.team === o.team) return true;
  if (o.gone) return false;
  const v = leadOf(w, a);
  for (let k = 0; k < (v ? 2 : 1); k++) {
    const x = o.body.x + o.body.vx * v * k;
    const y = o.body.y + o.body.vy * v * k;
    const h = heightOf(o.body);
    const d = Math.hypot(x - a.body.x, y - a.body.y, o.body.z - a.body.z);
    const clear = eyes.some((p) => eyed(w, p, x, y, o.body.z + h * 0.85) || eyed(w, p, x, y, o.body.z + h * 0.3));
    if (!clear) continue;
    if (d < (o.bag ? GLINT : FEEL)) return true;
    const night = CLASSES[a.body.cls]!.night;
    if (night && (d < night || (o.body.lamp && CLASSES[o.body.cls]!.torch && o.body.st !== St.Down))) return true;
    if ((k ? litOf(w, x, y, o.body.z, h) : o.lit) >= LIT) return true;
  }
  return false;
}

// --- Gestes ----------------------------------------------------------------------------------------------

/** Ce que chaque camp peut faire de ses mains, à la place où cela se fait. */
export function retask(w: World): void {
  const { def, prize, cut } = w;
  for (const team of [Team.Thief, Team.Guard] as const)
    w.jobs[team] = [
      { ...def.target, full: team === Team.Thief && prize.st === Prize.Home },
      { ...def.breaker, full: team === Team.Thief ? !cut && w.tick >= w.cutAt : cut },
      ...def.switches.map((s) => ({ ...s, full: !cut })),
      ...gateTasks(def, w.gates, team === Team.Thief),
    ];
}

export function envFor(w: World, a: Actor): Env {
  return {
    space: w.space,
    things: a.known ?? w.things,
    team: a.team,
    bag: a.bag,
    jobs: w.jobs[a.team as 0 | 1],
    gates: w.def.gates,
    gateSt: w.gates,
    frozen: w.phase >= Phase.Score || (w.phase === Phase.Brief && a.team === Team.Guard) || a.gone,
    peace: w.phase !== Phase.Play,
    pace: a.patrol ? 0.8 : 1,
    emit: (e, n) => onBody(w, a, e, n),
  };
}

export function playInput(w: World, slot: number, inp: Input, view: number): void {
  const a = w.actors[slot]!;
  a.view = view;
  a.aim = inp;
  a.silent = 0;
  if (a.away && !a.left) (a.away = false), (w.dirty = true);
  const pressed = inp.b & ~a.body.prev;
  if (pressed & (Key.One | Key.Two)) choose(w, a, pressed & Key.One ? 0 : 1);
  const { x, y } = a.body;
  stepBody(a.body, inp, envFor(w, a));
  a.tally.metres += Math.hypot(a.body.x - x, a.body.y - y);
  for (const h of w.held)
    if (h.on === a && h.owed > 0) {
      h.owed--;
      h.trail.push(postureOf(a.body));
    }
}

/** Change de classe : tout de suite pendant la préparation, sinon au prochain retour. */
function choose(w: World, a: Actor, n: number): void {
  const def = classesOf(a.team)[n]!;
  a.pick[a.team as 0 | 1] = def.id;
  if (w.phase === Phase.Brief && a.body.cls !== def.id) {
    const b = a.body;
    a.body = Object.assign(newBody(def.id), { x: b.x, y: b.y, z: b.z, face: b.face, vx: b.vx, vy: b.vy, prev: b.prev });
    a.hp = def.hp;
  }
  emit(w, "pick", a.slot, def.id, null, To.One + a.slot);
}

function onBody(w: World, a: Actor, e: BodyEvent, n: number): void {
  const b = a.body;
  switch (e) {
    case "fire":
      a.safe = 0;
      emit(w, "fire", a.slot, b.cls, b);
      return attack(w, a);
    case "flare": {
      const u = aimOf(a.aim);
      const ez = eyeOf(b);
      const d = Math.max(0.3, w.space.ray(b.x, b.y, ez, b.x + u.x * FLARE.reach, b.y + u.y * FLARE.reach, ez + u.z * FLARE.reach, false) - 0.3);
      const at = { x: b.x + u.x * d, y: b.y + u.y * d, z: 0 };
      at.z = w.space.groundAt(at.x, at.y, ez + u.z * d, 0.05) + 0.7;
      w.glows.push({ ...at, r: FLARE.r, power: FLARE.power, until: w.tick + FLARE.ticks, kind: 1 });
      return emit(w, "flare", a.slot, 0, at);
    }
    case "pulse":
      w.def.lamps.forEach((l, i) => {
        if (Math.hypot(l.x - b.x, l.y - b.y, (l.z - b.z - 1.5) * 0.8) < PULSE.r && !w.broken[i]) w.dead[i] = w.tick + PULSE.ticks;
      });
      a.tally.dark++;
      relight(w);
      return emit(w, "pulse", a.slot, 0, b);
    case "drop":
      return release(w, a, true);
    case "toss":
      return toss(w, a);
    case "push": {
      const g = w.def.gates[n >> 1]!;
      if (!shutOf(w.gates[n >> 1]!)) return;
      const loud = (n & 1) === 1 || g.kind === "volet" || g.kind === "fenetre";
      setGate(w, a, n >> 1, g.kind === "volet" || g.kind === "fenetre" ? Gate.Broken : Gate.Open, loud);
      return;
    }
  }
  emit(w, e, a.slot, n, b);
}

// --- Armes ----------------------------------------------------------------------------------------------------

function attack(w: World, a: Actor): void {
  const b = a.body;
  const g = CLASSES[b.cls]!.weapon;
  const u = aimOf(a.aim);
  const ez = eyeOf(b);
  if (g.melee) return strike(w, a);
  // L'éclair éclaire le tireur et ses environs, un instant.
  w.glows.push({ x: b.x, y: b.y, z: ez, r: 5.5, power: 0.9, until: w.tick + 7, kind: 0 });
  let near = w.space.ray(b.x, b.y, ez, b.x + u.x * g.range, b.y + u.y * g.range, ez + u.z * g.range, false);
  let prey = -1;
  let lamp = -1;
  for (const t of w.things) {
    if (t.k < 0) continue;
    const d = rayThing(t, b.x, b.y, ez, u.x, u.y, u.z, 0);
    if (d < near) near = d;
  }
  w.def.lamps.forEach((l, i) => {
    if (l.solid || w.broken[i]) return;
    const d = raySphere(l, 0.32, b.x, b.y, ez, u);
    if (d < near) (near = d), (lamp = i);
  });
  for (const o of w.actors) {
    if (o.team === a.team || o.gone) continue;
    const p = past(w, o.slot, a.view);
    if (p.st === St.Down || o.body.st === St.Down || o.safe > 0) continue;
    const d = p.k >= 0 ? rayThing({ k: p.k, x: p.x, y: p.y, z: p.z, dir: p.dir }, b.x, b.y, ez, u.x, u.y, u.z, 0.04) : rayMan(p, b.x, b.y, ez, u, 0.34 + g.fat);
    if (d < near && !sheltered(w, a, o)) (near = d), (prey = o.slot), (lamp = -1);
  }
  const at = { x: b.x + u.x * near, y: b.y + u.y * near, z: ez + u.z * near };
  const hit = w.actors[prey];
  const wait = hit ? hold(w, a, hit, damageAt(g, near)) : false;
  emit(w, "shot", a.slot, hit && !wait ? 1 : 0, at);
  if (wait) return;
  if (hit) hurt(w, hit, a, damageAt(g, near));
  else if (lamp >= 0) {
    w.broken[lamp] = 1;
    a.tally.dark++;
    relight(w);
    emit(w, "smash", a.slot, lamp, w.def.lamps[lamp]!);
  }
}

/** À l'abri depuis plus d'un quart de seconde : quoi qu'ait vu le tireur, le coup ne porte plus. */
const COVER = 14;
function sheltered(w: World, a: Actor, o: Actor): boolean {
  const b = a.body;
  const ez = eyeOf(b);
  for (const t of [0, COVER / 2, COVER]) {
    const p = past(w, o.slot, w.tick - t);
    if (w.space.sees(b.x, b.y, ez, p.x, p.y, p.z + p.h * 0.85) || w.space.sees(b.x, b.y, ez, p.x, p.y, p.z + p.h * 0.3)) return false;
  }
  return true;
}

/**
 * Un trou plus court est de la gigue ; un plus long que `PATIENCE` ne retient plus le coup. Qui retiendrait ses touches exprès
 * n'y gagne rien : un retard habituel ne compte pas comme un trou, et `SPARED` coups au plus s'annulent par manche.
 */
const HOLE = 4;
const PATIENCE = 30;
export const SPARED = 3;
/** À chaque tick, `queued` touches étaient arrivées. Le retard habituel est une médiane : elle ignore les trous rares. */
export function late(a: Actor, queued: number): void {
  a.owed = queued ? queued - 1 : a.owed + 1;
  a.usual = Math.max(0, a.usual + Math.sign(a.owed - a.usual) * 0.03);
}
const postureOf = (b: Body): Held["trail"][0] => ({ x: b.x, y: b.y, z: b.z, h: heightOf(b) });
/** Les touches de la victime manquent : le coup attend de savoir où elle était vraiment. */
function hold(w: World, a: Actor, o: Actor, damage: number): boolean {
  if (o.bot || o.owed < Math.max(HOLE, 2 * o.usual + 2) || o.owed > PATIENCE || o.spared + w.held.filter((h) => h.on === o).length >= SPARED) return false;
  const trail: Held["trail"] = [];
  for (let t = COVER; t > 0; t--) trail.push(past(w, o.slot, w.tick - t));
  trail.push(postureOf(o.body));
  w.held.push({ by: a, on: o, damage, from: { x: a.body.x, y: a.body.y, z: eyeOf(a.body) }, until: w.tick + PATIENCE, owed: o.owed, trail });
  return true;
}
function settle(w: World): void {
  for (let i = w.held.length - 1; i >= 0; i--) {
    const h = w.held[i]!;
    if (h.owed > 0 && w.tick < h.until) continue;
    w.held.splice(i, 1);
    const n = h.trail.length - 1;
    const e = h.from;
    const safe = h.owed === 0 && [n, n - COVER / 2, n - COVER].every((k) => {
      const p = h.trail[k]!;
      return !w.space.sees(e.x, e.y, e.z, p.x, p.y, p.z + p.h * 0.85) && !w.space.sees(e.x, e.y, e.z, p.x, p.y, p.z + p.h * 0.3);
    });
    if (safe) h.on.spared++;
    else hurt(w, h.on, h.by, h.damage);
  }
}

function strike(w: World, a: Actor): void {
  const b = a.body;
  const g = CLASSES[b.cls]!.weapon;
  const u = aimOf(a.aim);
  const yaw = Math.atan2(u.y, u.x);
  let best: Actor | null = null;
  let near = g.range + (w.tick - Math.max(a.view, w.tick - REWIND)) * 0.012;
  let behind = false;
  for (const o of w.actors) {
    if (o.team === a.team || o.gone || o.safe > 0 || o.body.st === St.Down) continue;
    const p = past(w, o.slot, a.view);
    const dx = p.x - b.x;
    const dy = p.y - b.y;
    const d = Math.hypot(dx, dy);
    if (d > near || Math.abs(p.z - b.z) > 1.2 || (d > 0.7 && Math.cos(Math.atan2(dy, dx) - yaw) < 0.35)) continue;
    if (!w.space.sees(b.x, b.y, b.z + 1.1, o.body.x, o.body.y, o.body.z + 1)) continue;
    near = d;
    best = o;
    // Dans le dos : le regard de la victime ne porte pas vers l'agresseur. Sonnée, elle n'a plus de face.
    behind = p.st === St.Stun || Math.cos(p.face - Math.atan2(-dy, -dx)) < BACK;
  }
  emit(w, "swing", a.slot, best ? (behind ? 2 : 1) : 0, b);
  if (best) hurt(w, best, a, behind ? 999 : g.damage);
}

function raySphere(c: { x: number; y: number; z: number }, r: number, ax: number, ay: number, az: number, u: { x: number; y: number; z: number }): number {
  const dx = c.x - ax;
  const dy = c.y - ay;
  const dz = c.z - az;
  const along = dx * u.x + dy * u.y + dz * u.z;
  return along > 0 && dx * dx + dy * dy + dz * dz - along * along < r * r ? along : Infinity;
}
export function rayMan(p: { x: number; y: number; z: number; h: number }, ax: number, ay: number, az: number, u: { x: number; y: number; z: number }, r: number): number {
  const dx = p.x - ax;
  const dy = p.y - ay;
  const f = Math.hypot(u.x, u.y) || 1e-6;
  const along = (dx * u.x + dy * u.y) / f;
  const off = Math.abs(dx * u.y - dy * u.x) / f;
  if (along < 0 || off > r) return Infinity;
  const d = Math.max(0, along - Math.sqrt(r * r - off * off)) / f;
  const z = az + u.z * d;
  return z > p.z - 0.05 && z < p.z + p.h + 0.08 ? d : Infinity;
}

export function hurt(w: World, o: Actor, by: Actor | null, amount: number): void {
  if (o.body.st === St.Down || o.safe > 0 || w.phase !== Phase.Play) return;
  o.hp -= amount;
  o.hurt = w.tick;
  if (o.body.k >= 0) reveal(o.body, (e, n) => onBody(w, o, e, n));
  if (o.body.st === St.Search) (o.body.st = St.Free), (o.body.loot = -1);
  if (w.tick >= o.numb) (o.body.slow = HIT_SLOW), (o.numb = w.tick + HIT_SLOW + HIT_REST);
  emit(w, "hit", o.slot, by?.slot ?? -1, o.body);
  if (o.hp <= 0) down(w, o, by);
}

function down(w: World, o: Actor, by: Actor | null): void {
  const b = o.body;
  o.hp = 0;
  b.st = St.Down;
  b.t = 0;
  b.vx = b.vy = 0;
  b.loot = -1;
  release(w, o, false);
  // Un nombre entier de ticks : le compte à rebours doit tomber sur zéro.
  o.back = Math.round((o.team === Team.Thief ? odds(w).thief : odds(w).guard) * TICK_RATE);
  o.tally.fell++;
  if (by && by !== o) (by.tally.downs++, (by.points += o.patrol ? 0 : 1));
  emit(w, "down", o.slot, by?.slot ?? -1, b);
  if (o.team === Team.Thief) w.lives = Math.max(0, w.lives - 1);
  w.dirty = true;
}

/** Retour, à l'entrée la plus loin de l'adversaire. */
function comeBack(w: World, o: Actor): void {
  if (o.team === Team.Thief && w.lives <= 0) return;
  const foes = w.actors.filter((a) => a.team !== o.team && a.body.st !== St.Down && !a.gone);
  const far = (s: { x: number; y: number }): number => Math.min(...foes.map((g) => Math.hypot(g.body.x - s.x, g.body.y - s.y)), 40) + w.rng.range(0, 5);
  const list = o.team === Team.Thief ? w.def.thieves : w.def.guards;
  const s = list.map((p) => [far(p), p] as const).sort((a, b) => b[0] - a[0])[0]![1];
  spawn(o, s);
  emit(w, "back", o.slot, 0, o.body, To.One + o.slot);
}

// --- La cible ------------------------------------------------------------------------------------------------

function release(w: World, a: Actor, thrown: boolean): void {
  if (!a.bag) return;
  a.bag = false;
  const b = a.body;
  const p = w.prize;
  const u = aimOf(a.aim);
  const yaw = Math.atan2(u.y, u.x);
  // Lancée devant soi pour la passer, ou tombée sur place.
  const want = thrown ? 5 : 0.4;
  const d = Math.max(0, Math.min(want, w.space.ray(b.x, b.y, b.z + 0.8, b.x + Math.cos(yaw) * want, b.y + Math.sin(yaw) * want, b.z + 0.8, false) - 0.35));
  p.st = Prize.Ground;
  p.x = b.x + Math.cos(yaw) * d;
  p.y = b.y + Math.sin(yaw) * d;
  p.z = w.space.groundAt(p.x, p.y, b.z + 0.3, 0.15);
  p.by = a.slot;
  p.t = 0;
  p.work = w.tick + (thrown ? 45 : 20);
  emit(w, "dropped", a.slot, thrown ? 1 : 0, p);
  w.dirty = true;
}

function take(w: World, a: Actor): void {
  const p = w.prize;
  p.st = Prize.Carried;
  p.by = a.slot;
  p.t = 0;
  a.bag = true;
  if (a.body.k >= 0) reveal(a.body, (e, n) => onBody(w, a, e, n));
  retask(w);
  w.dirty = true;
}
function sendHome(w: World, by: Actor | null): void {
  const { target } = w.def;
  Object.assign(w.prize, { st: Prize.Home, x: target.x, y: target.y, z: target.z, by: -1, t: 0, work: 0 });
  if (by) (by.points += 1), by.tally.home++;
  emit(w, "home", by?.slot ?? -1, 0, target);
  retask(w);
  w.dirty = true;
}

/** Mains occupées : la vitrine cède, le courant tombe, une zone s'allume ou s'éteint. */
function handwork(w: World): void {
  const p = w.prize;
  for (const a of w.actors) {
    const b = a.body;
    if (b.st !== St.Search || b.loot < 0) {
      a.hold = 0;
      continue;
    }
    if (b.loot === Job.Target) {
      if (p.st !== Prize.Home) continue;
      // Le travail reste acquis si l'on est dérangé ; à deux, on va deux fois plus vite.
      if ((w.tick + a.slot) % 60 === 0) sound(w, w.def.target, 13, 2);
      p.work += 1 / (jobTicks(Job.Target, b.cls) * odds(w).work);
      if (p.work < 1) continue;
      for (const o of w.actors) if (o.body.st === St.Search && o.body.loot === Job.Target) (o.body.st = St.Free), (o.body.loot = -1);
      a.tally.stolen++;
      a.points += 2;
      take(w, a);
      if (w.exit < 0) (w.exit = w.rng.int(2)), (w.wideAt = w.tick + WIDE);
      w.phaseEnd = Math.max(w.phaseEnd, w.tick + GETAWAY);
      emit(w, "stolen", a.slot, w.exit, w.def.target);
      continue;
    }
    const own = w.jobs[a.team as 0 | 1][b.loot]?.ticks;
    if (own && own > 20 && a.hold % 40 === 10) sound(w, b, b.loot >= Job.Switch + w.def.switches.length && w.gates[b.loot - Job.Switch - w.def.switches.length] === Gate.Locked ? 10 : 5, 4, a.team);
    if (++a.hold < jobTicks(b.loot, b.cls, techie(own, b.cls))) continue;
    const job = b.loot;
    a.hold = 0;
    b.st = St.Free;
    b.loot = -1;
    const gate = job - Job.Switch - w.def.switches.length;
    if (gate >= 0) {
      const act = handle(w.def.gates[gate]!, w.gates[gate]!, a.team === Team.Thief);
      if (act) setGate(w, a, gate, act.to, false);
      continue;
    }
    if (job === Job.Breaker) {
      w.cut = !w.cut;
      if (w.cut) a.tally.dark++;
      else w.cutAt = w.tick + CUT_AGAIN;
      emit(w, "cut", a.slot, w.cut ? 1 : 0, w.def.breaker);
    } else {
      const s = w.def.switches[job - Job.Switch]!;
      w.zoneOn[s.zone] = w.zoneOn[s.zone] ? 0 : 1;
      if (!w.zoneOn[s.zone]) a.tally.dark++;
      emit(w, "switch", a.slot, s.zone * 2 + w.zoneOn[s.zone]!, s);
    }
    relight(w);
    retask(w);
  }
}

/** Les sorties ouvertes en ce moment. */
export const exitsOf = (w: World): number[] => (w.exit < 0 ? [] : w.wide ? [w.exit, 1 - w.exit] : [w.exit]);

/** La cible au sol : un voleur la ramasse en passant, un vigile qui la touche la fait revenir. */
function carry(w: World): void {
  const p = w.prize;
  if (p.st === Prize.Carried) {
    const a = w.actors[p.by]!;
    (p.x = a.body.x), (p.y = a.body.y), (p.z = a.body.z);
    const at = exitsOf(w).find((i) => Math.hypot(a.body.x - w.def.exits[i]!.x, a.body.y - w.def.exits[i]!.y) < w.def.exits[i]!.r && Math.abs(a.body.z - w.def.exits[i]!.z) < 1);
    if (at !== undefined) {
      a.points += 3;
      a.tally.out++;
      a.bag = false;
      emit(w, "out", a.slot, at, w.def.exits[at]!);
      endRound(w, 0, How.Out);
    }
    return;
  }
  if (p.st !== Prize.Ground) return;
  for (const a of w.actors) {
    const b = a.body;
    if (b.st === St.Down || b.st === St.Stun || a.gone || Math.hypot(b.x - p.x, b.y - p.y) > 1 || Math.abs(b.z - p.z) > 1) continue;
    if (a.team === Team.Thief) {
      if (b.k >= 0 || (a.slot === p.by && w.tick < p.work)) continue;
      take(w, a);
      emit(w, "taken", a.slot, 0, p);
      return;
    }
    if (!p.t && !a.patrol) (p.t = w.tick + HOME_TICKS), (p.by = a.slot), emit(w, "home", a.slot, 1, p);
  }
  if (p.t && w.tick >= p.t) sendHome(w, w.actors[p.by]!.team === Team.Guard ? w.actors[p.by]! : null);
  else if (!p.t && w.tick > p.work + LOST_TICKS) sendHome(w, null);
}

/** Les pas s'entendent : un lieu, jamais un nom. La pluie et le jackpot les couvrent. */
function noises(w: World): void {
  for (const a of w.actors) {
    const b = a.body;
    const v = Math.hypot(b.vx, b.vy);
    if (!b.ground || v < 3 || b.st === St.Slide || b.st === St.Down) continue;
    a.noise += v;
    // Un bruit toutes les deux foulées de course (1,62 m chacune) : l'autre les fait entendre toutes les deux.
    if (a.noise < 2 * 1.62 * TICK_RATE) continue;
    a.noise = 0;
    sound(w, b, b.k >= 0 ? 6 : 9, 0, a.team);
  }
}
/** `kind` : 0 des pas, 2 la vitrine qu'on force. */
function sound(w: World, at: { x: number; y: number; z: number }, reach: number, kind: number, from: number = Team.Thief): void {
  if (w.def.event !== "rame" && w.eventOn) return;
  for (const g of w.actors) {
    if (g.team === from || g.body.st === St.Down || Math.hypot(g.body.x - at.x, g.body.y - at.y) > reach || Math.abs(g.body.z - at.z) > 2.5) continue;
    if (g.bot) g.bot.listen(at.x, at.y, at.z, w.tick);
    else emit(w, "noise", -1, kind, at, To.One + g.slot);
  }
}

// --- Portes, grilles, volets, jetons ---------------------------------------------------------------------------

/** Ce qui se fait à la main sur chaque passage, pour un camp. Même règle chez les joueurs. */
export const gateTasks = (def: MapDef, st: ArrayLike<number>, thief: boolean): Task[] =>
  def.gates.map((g, i) => {
    const act = handle(g, st[i]!, thief);
    return { x: g.x, y: g.y, z: Math.max(0, g.z0 - (g.kind === "volet" || g.kind === "fenetre" ? 1 : 0)), dir: g.along === "x" ? Math.PI / 2 : 0, two: true, full: !!act, ...(act ? { ticks: act.ticks } : {}) };
  });
/** Un Technicien force deux fois plus vite. */
export const techie = (ticks: number | undefined, cls: number): number | undefined => (ticks && ticks >= 100 && cls === Cls.Technicien ? Math.round(ticks / 2) : ticks);

/** Ce que les corps mobiles du lieu opposent au regard : la rame, les passages fermés. */
export const movingOf = (def: MapDef, eventOn: number, gates: ArrayLike<number>) => [...solidsOfEvent(def, eventOn), ...def.gates.filter((_, i) => shutOf(gates[i]!)).map(leafOf)];
function regate(w: World): void {
  w.space.extra = movingOf(w.def, w.eventOn, w.gates);
}
function setGate(w: World, a: Actor, i: number, to: number, loud: boolean): void {
  const g = w.def.gates[i]!;
  // Un seul passage verrouillé à la fois : en fermer un autre libère le premier.
  if (to === Gate.Locked) w.gates.forEach((s, k) => s === Gate.Locked && (w.gates[k] = Gate.Shut));
  w.gates[i] = to;
  regate(w);
  retask(w);
  const at = { x: g.x, y: g.y, z: g.z0 };
  emit(w, "gate", a.slot, i * 8 + to * 2 + (loud ? 1 : 0), at);
  if (loud) sound(w, at, to === Gate.Broken ? 18 : 14, 4, a.team);
}

/** Un jeton lancé : il tinte où il tombe, et les vigiles tendent l'oreille. */
function toss(w: World, a: Actor): void {
  const b = a.body;
  const u = aimOf(a.aim);
  const ez = eyeOf(b);
  const d = Math.max(0.5, w.space.ray(b.x, b.y, ez, b.x + u.x * TOSS.reach, b.y + u.y * TOSS.reach, ez + u.z * TOSS.reach, false) - 0.3);
  const at = { x: b.x + u.x * d, y: b.y + u.y * d, z: 0 };
  at.z = w.space.groundAt(at.x, at.y, ez + u.z * d, 0.05);
  emit(w, "toss", a.slot, 0, at);
  sound(w, at, TOSS.noise, 5, a.team);
}

/** L'épaule du Costaud. */
function charges(w: World): void {
  for (const a of w.actors) {
    const b = a.body;
    if (b.st !== St.Charge) continue;
    for (const o of w.actors) {
      if (o.team === a.team || o.gone || o.safe > 0 || o.body.st === St.Down || o.body.st === St.Stun) continue;
      const dx = o.body.x - b.x;
      const dy = o.body.y - b.y;
      if (Math.hypot(dx, dy) > 1.2 || Math.abs(o.body.z - b.z) > 1 || dx * b.vx + dy * b.vy < 0) continue;
      const v = Math.hypot(b.vx, b.vy) || 1;
      hurt(w, o, a, CHARGE.damage);
      if (o.body.st !== St.Down) Object.assign(o.body, { st: St.Stun, t: CHARGE.stun, vx: (b.vx / v) * 6, vy: (b.vy / v) * 6 });
      release(w, o, false);
      b.st = St.Free;
      b.t = 0;
    }
  }
}

// --- Le monde avance -----------------------------------------------------------------------------------------

/** Un tick du monde, une fois les gestes des joueurs joués. */
export function stepWorld(w: World): void {
  w.tick++;
  if (w.phase === Phase.Over) return;
  if (w.dead.some((t) => t === w.tick)) relight(w);
  if (!w.cut && w.tick === w.cutAt) retask(w);
  for (const a of w.actors) {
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
    if (a.back > 0 && (a.back = Math.max(0, a.back - 1)) === 0) comeBack(w, a);
    const max = CLASSES[a.body.cls]!.hp;
    if (a.hp > 0 && a.hp < max && w.tick - a.hurt > HEAL_AFTER) a.hp = Math.min(max, a.hp + 0.25);
  }
  if (w.phase === Phase.Play) {
    handwork(w);
    carry(w);
    if (w.exit >= 0 && !w.wide && w.tick >= w.wideAt) (w.wide = true), emit(w, "wide", -1, 1 - w.exit, w.def.exits[1 - w.exit]!);
    charges(w);
    noises(w);
    settle(w);
    calm(w);
  }
  mapEvent(w);
  shine(w);
  if (w.tick % 3 === 0) for (const a of w.actors) a.lit = a.body.st === St.Down || a.gone ? 0 : litOf(w, a.body.x, a.body.y, a.body.z, heightOf(a.body));
  record(w);

  if (w.phase === Phase.Brief && w.tick >= w.phaseEnd) {
    w.phase = Phase.Play;
    w.phaseEnd = w.tick + w.settings.roundSec * TICK_RATE;
    for (const a of w.actors) a.safe = 60;
    w.dirty = true;
  } else if (w.phase === Phase.Play) {
    if (w.tick >= w.phaseEnd) endRound(w, 1, How.Time);
    else if (w.lives <= 0 && w.actors.every((a) => a.team === Team.Guard || a.body.st === St.Down || a.gone)) endRound(w, 1, How.Wiped);
  } else if (w.phase === Phase.Score && w.tick >= w.phaseEnd) {
    if (w.round + 1 < w.settings.rounds) startRound(w, w.round + 1);
    else {
      w.phase = Phase.Over;
      w.dirty = true;
    }
  }
}

function endRound(w: World, won: number, how: number): void {
  if (w.phase !== Phase.Play) return;
  w.results.push({ map: w.def.id, won, how });
  for (const a of w.actors) if ((a.team === Team.Thief) === (won === 0)) a.points += 2;
  w.phase = Phase.Score;
  w.phaseEnd = w.tick + SCORE_TICKS;
  for (const a of w.actors) {
    a.body.vx = a.body.vy = 0;
    a.back = 0;
    if (a.body.st !== St.Down) a.body.st = St.Free;
  }
  w.dirty = true;
}

/** Il quitte pour de bon. Si son camp n'a plus personne, un robot prend la place : la partie reste jouable. */
export function leave(w: World, a: Actor): void {
  a.away = a.left = true;
  if (w.actors.some((o) => o !== a && o.team === a.team && !o.gone && !o.patrol)) {
    if (a.bag) release(w, a, false);
    a.gone = true;
    a.body.st = St.Down;
    a.back = 0;
  } else a.bot = new Brain(new Rng(w.rng.int(2 ** 30)), "normal", 0);
  w.dirty = true;
}

// --- Trop calme ---------------------------------------------------------------------------------------------------

/** Personne ne s'est croisé pendant `after` : les lampes autour de la cible clignotent, puis lâchent. */
export const FADE = { after: 45 * TICK_RATE, warn: 150, dark: 12 * TICK_RATE, r: 9 } as const;
function calm(w: World): void {
  if (w.tick % 15 === 0 && w.actors.some((g) => g.team === Team.Guard && g.body.st !== St.Down && !g.gone && w.actors.some((o) => o.team === Team.Thief && o.body.k < 0 && canSee(w, g, o)))) w.met = w.tick;
  if (w.prize.st !== Prize.Home) w.met = w.tick;
  const since = w.tick - w.fade;
  if (!w.fade) {
    if (w.tick - w.met < FADE.after || w.cut) return;
    w.fade = w.tick;
    emit(w, "fade", -1, 0, w.def.target);
  } else if (since === 40 || since === 85 || since === FADE.warn) {
    if (since === FADE.warn) emit(w, "fade", -1, 1, w.def.target);
  } else {
    if (since > FADE.warn + FADE.dark) (w.fade = 0), (w.met = w.tick);
    return;
  }
  const until = w.tick + (since === FADE.warn ? FADE.dark : 7);
  w.def.lamps.forEach((l, i) => {
    if (Math.hypot(l.x - w.def.target.x, l.y - w.def.target.y) < FADE.r) w.dead[i] = Math.max(w.dead[i]!, until);
  });
  relight(w);
}

// --- Événements de la map ----------------------------------------------------------------------------------------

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
  if (next === Train.Docked) regate(w);
  if (next === Train.Out) {
    regate(w);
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
    if (!onTrack(a.body) || a.body.z > PLATFORM + 2.8 || a.body.st === St.Down) continue;
    if (a.body.k >= 0) reveal(a.body, (e, n) => onBody(w, a, e, n));
    release(w, a, false);
    putOnPlatform(a);
    a.body.st = St.Stun;
    a.body.t = 90;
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
  const s = (n: number): string => (n > 1 ? "s" : "");
  award((t) => t.out, (n) => `${n} cible${s(n)} sortie${s(n)}`);
  award((t) => t.downs, (n) => `${n} adversaire${s(n)} assommé${s(n)}`, 2);
  award((t) => t.home, (n) => `${n} cible${s(n)} reprise${s(n)}`);
  award((t) => t.dark, (n) => `${n} coupure${s(n)} de lumière`, 2);
  award((t) => t.stolen, (n) => `${n} vol${s(n)}`);
  award((t) => t.fell, (n) => `Assommé ${n} fois`, 4);
  actors.forEach((a) => (out[a.slot] ||= `${Math.round(a.tally.metres)} m parcourus`));
  return out;
}

export { KEYS_MAX, Key, aimedThing };
