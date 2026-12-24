import { Job, KEYS_MAX, Key, RADIUS, St, TALL, TICK_RATE, TOSS, Team, aimOf, aimedThing, eyeOf, fromTurn, heightOf, jobTicks, newBody, reveal, snap, stepBody, type Body, type BodyEvent, type Env, type Input, type Task } from "./body.js";
import type { Brain } from "./bots.js";
import { cameraOf, lookFrom, throughEyes } from "./camera.js";
import { BACK, CHARGE, CLASSES, CLOSE, Cls, FLARE, PULSE, classesOf, damageAt, firedBy } from "./classes.js";
import { LIT, type Flash, type LightState, type Torch } from "./light.js";
import { exitTasks, exitsOf, getaway, noExit, openExit, theft, yields, type Exits } from "./exits.js";
import { FORCED, HUSH, facesOf, force, newLock, watchLocks, type Lock } from "./locks.js";
import { RYTHME, fallCost, felt, gleams, prizesFor, smallFor } from "./rythme.js";
import { DECOR, MAP_IDS, PLATFORM, TRACK, drawPlaces, dress, postsFor, fieldOf, loadMap, train, type MapDef, type Switch } from "./maps.js";
import { PROPS, type MapId } from "./props.js";
import { Gate, astride, handle, leafOf, shutOf } from "./gates.js";
import { Rng } from "./rng.js";
import { ladderAt, onGrid, rayThing, type Nav, type Space, type Thing } from "./space.js";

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
export const How = { Out: 0, Time: 1, Wiped: 2, Left: 3 } as const;
/** Où est la cible. */
export const Prize = { Home: 0, Carried: 1, Ground: 2, Gone: 3 } as const;
/** Combien de vitrines peuvent être en jeu, vides comprises ; leur nombre est dans rythme.ts. */
export const MAX_PRIZES = 4;
/** Un objet à voler, et sa vitrine : `at` est sa place dans la réserve du lieu. `work` et `near` : sa serrure (locks.ts). */
export interface Loot extends Lock {
  at: number;
  st: number;
  x: number;
  y: number;
  z: number;
  by: number;
  t: number;
  /** Vitrine vide : elle ressemble aux autres, et seuls les vigiles le savent. */
  bare: boolean;
  /** Un voleur l'a vue de ses yeux : son camp sait ce qu'il y a dedans. */
  seen: boolean;
  /** Vitrine déjà forcée : la reprendre va deux fois plus vite. */
  open?: boolean;
  /** Tick de son dernier tintement. */
  rung?: number;
}

export interface HeistSettings {
  maxPlayers: number;
  map: "hasard" | MapId;
  rounds: number;
  roundSec: number;
  /** Mesures : impose le nombre d'objets. */
  combien?: number;
}

export type GameEvent = {
  e: BodyEvent | "shot" | "swing" | "hit" | "down" | "back" | "stolen" | "taken" | "dropped" | "home" | "out" | "noise" | "ready" | "opened" | "found" | "switch" | "cut" | "smash" | "event" | "train" | "slip" | "pick" | "gate" | "alert" | "fade" | "own";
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
  /** Mesures et essais : un robot tient cette place. Jamais dans une vraie partie. */
  bot: Brain | null;
  body: Body;
  seq: number;
  /** Tick que ce joueur avait à l'écran. */
  view: number;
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

export interface World extends Exits {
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
  prizes: Loot[];
  /** La vitrine autour de laquelle les lampes lâchent. */
  fadeAt: number;
  /** Retours restants des voleurs, quand ce sont les vies qui comptent (rythme.ts) ; `livesMax` à 0 : c'est la montre. */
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
  /** Tick où la lampe à soi du lieu, touchée, se rallume ; 0 : personne n'y a touché. */
  ownAt: number;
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
  events: GameEvent[];
  results: RoundResult[];
  dirty: boolean;
}

export const HIST = 64;
/** Nombres gardés par acteur et par tick, voir `record`. */
export const HW = 10;
/** Un tir ne remonte pas plus loin : on ne tombe pas longtemps après s'être mis à l'abri. */
export const REWIND = 40;
export const BRIEF_TICKS = RYTHME.preparation * TICK_RATE;
export const SCORE_TICKS = 7 * TICK_RATE;
const SAFE_TICKS = 2.5 * TICK_RATE;
const HOME_TICKS = 2 * TICK_RATE;
const LOST_TICKS = 25 * TICK_RATE;
/** Une chute ne vide jamais la montre d'un coup : il reste toujours ce temps, si on l'avait. */
const LAST = 10 * TICK_RATE;
const CUT_AGAIN = 30 * TICK_RATE;
const HIT_SLOW = 26;
const HIT_REST = 100;
/** Sans coup reçu depuis ce temps, on reprend des forces. */
const HEAL_AFTER = 6 * TICK_RATE;
/** On distingue une silhouette d'aussi près même dans le noir. Un vigile devine un voleur de plus ou moins loin, selon son allure : `felt`, dans rythme.ts. */
export const FEEL = 2.6;
/** La cible brille quand on se presse : son porteur se voit d'aussi loin, même dans le noir. */
export const GLINT = 8;
const paceOf = (b: { vx: number; vy: number }): number => Math.hypot(b.vx, b.vy);
/** D'où l'on voit quelqu'un sans lumière, selon son camp, ce qu'il porte et son allure. La même règle à l'écran et au serveur. */
export const reachOf = (team: number, bag: boolean, speed: number): number => (bag && gleams(speed) ? GLINT : team === Team.Thief ? felt(speed) : FEEL);
interface Odds {
  lives: number;
  thief: number;
  guard: number;
}
/**
 * L'équilibre selon les effectifs, voleurs contre vigiles : retours des voleurs, et attente (s) de chaque camp
 * après un coup. À un contre un, un vigile assommé laisse le temps d'agir ; seul contre deux, il revient vite.
 */
const ODDS: Record<string, Odds> = {
  "1:1": { lives: 5, thief: 5, guard: 8 },
  "2:1": { lives: 4, thief: 9, guard: 3 },
  "2:2": { lives: 10, thief: 4, guard: 10 },
  "3:2": { lives: 11, thief: 5, guard: 11 },
  "4:2": { lives: 11, thief: 6, guard: 8 },
  "3:3": { lives: 12, thief: 4, guard: 12 },
};
/** Ce que le lieu coûte aux voleurs, de deux à six joueurs : distances, recoins, lampes. Réglé sur des robots (`equilibre.ts`), à reprendre après des parties entre humains. */
const HARD: Record<MapId, readonly number[]> = { rue: [-0.6, -2.9, -0.7, -2, -3.1], casino: [0.8, -5.4, -1.1, -2.1, -3.8], metro: [0.9, 0.4, -0.1, -1.6, -1.6] };
const odds = (w: World): Odds => {
  const n = [0, 0];
  for (const a of w.actors) if (!a.gone) n[a.team]!++;
  const o = ODDS[`${n[0]}:${n[1]}`] ?? ODDS[n[0]! > n[1]! ? "4:2" : "2:2"]!;
  const hard = HARD[w.def.id][Math.max(2, Math.min(6, w.humans)) - 2]!;
  // Sans vies, la manche finit avant d'avoir commencé : à plusieurs, il en reste au moins quatre.
  // Les attentes du rythme passent avant celles de l'effectif.
  const wait = { thief: RYTHME.retourVoleur ?? Math.max(3, o.thief - hard), guard: RYTHME.retourVigile ?? Math.max(3, Math.min(15, o.guard + 3 * hard)) };
  return { ...wait, lives: Math.max(n[0]! > 1 ? 4 : 3, Math.round(o.lives * (1 + (hard > 0 ? 0.3 : 0.15) * hard))) };
};

const tally = (): Tally => ({ stolen: 0, out: 0, downs: 0, fell: 0, home: 0, dark: 0, metres: 0 });

/** Vigile, on commence en Costaud : il pardonne une visée hésitante. Chacun change à la préparation. */
function actor(slot: number, id: string, name: string, color: number): Actor {
  return { slot, id, name, color, team: Team.Thief, bot: null, body: newBody(2), seq: 0, view: 0, silent: 0, away: false, gone: false, left: false, known: null, safe: 0, hp: 100, hurt: -1e9, numb: 0, back: 0, pick: [2 + (slot % 2), Cls.Costaud], aim: { b: 0, dir: 0, yaw: 0, pitch: 0 }, points: 0, tally: tally(), bag: false, noise: 0, lit: 0, hold: 0 };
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
  const small = smallFor(players.length);
  const first = loadMap(maps[0]!, small);
  const w: World = {
    seed, rng, settings, tick: 0, phase: Phase.Brief, phaseEnd: 0, round: 0, maps, small, def: first.def, space: first.space, nav: first.nav, things: [], heavy: new Float32Array(0),
    actors: players.map((p, i) => actor(i, p.id, p.name, p.color)), humans: players.length, prizes: [], fadeAt: 0, ...noExit(), lives: 0, livesMax: 0,
    cut: false, cutAt: 0, zoneOn: new Uint8Array(0), broken: new Uint8Array(0), gates: new Uint8Array(0), dead: new Int32Array(0), light: { lamps: new Uint8Array(0), torches: [], flashes: [] }, glows: [], ownAt: 0, lampRev: 0, jobs: [[], []],
    eventOn: 0, eventEnd: 0, eventAt: 0, met: 0, fade: 0, hist: new Float32Array(HIST * MAX_ACTORS * HW), events: [], results: [], dirty: true,
  };
  startRound(w, 0);
  return w;
}

export function startRound(w: World, round: number): void {
  w.round = round;
  const id = w.maps[round]!;
  const { def, space, nav } = loadMap(id, w.small);
  Object.assign(w, { def, space, nav, phase: Phase.Brief, phaseEnd: w.tick + BRIEF_TICKS, ...noExit(), met: w.tick + BRIEF_TICKS, fade: 0, eventOn: 0, eventAt: w.tick + BRIEF_TICKS + (22 + w.rng.int(10)) * TICK_RATE });
  w.things = dress(id, w.small, w.rng, DECOR).map(onGrid);
  while (w.things.length < MAX_THINGS) w.things.push({ k: -1, x: 0, y: 0, z: 0, dir: 0 });
  // Trois pièces, une seule bonne : toutes se ressemblent, et rien d'autre dans la manche ne dépend de laquelle, sauf d'où partent les vigiles.
  const spots = drawPlaces(def, Math.max(RYTHME.pieces, w.settings.combien ?? 0), w.rng);
  const full = w.rng.shuffle([...spots]).slice(0, w.settings.combien ?? prizesFor(w.small));
  w.prizes = spots.map((at) => ({ at, st: Prize.Home, ...spotOf(def, at), by: -1, t: 0, ...newLock(), bare: !full.includes(at), seen: false }));
  w.cut = false;
  w.cutAt = w.ownAt = 0;
  w.glows.length = 0;
  w.zoneOn = Uint8Array.from(def.zones, (z) => (z.off ? 0 : 1));
  w.broken = new Uint8Array(def.lamps.length);
  w.gates = new Uint8Array(def.gates.length);
  regate(w);
  w.dead = new Int32Array(def.lamps.length);
  w.light.lamps = new Uint8Array(def.lamps.length);

  // Les équipes, entre ceux qui sont encore là.
  w.actors.length = w.humans;
  const here = w.actors.filter((a) => !a.left);
  const chosen = guardsOf(here.length, round).map((i) => here[i]?.slot);
  for (const a of w.actors) (a.team = chosen.includes(a.slot) ? Team.Guard : Team.Thief), (a.gone = a.left), (a.bot = null);
  w.lives = w.livesMax = RYTHME.chute ? 0 : odds(w).lives;

  const doors = [w.rng.shuffle([...def.thieves]), postsFor(def, nav, full, w.rng)] as const;
  const used = [0, 0];
  for (const a of w.actors) {
    const s = doors[a.team as 0 | 1][used[a.team]!++ % doors[a.team as 0 | 1].length]!;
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

function spawn(a: Actor, s: { x: number; y: number; z: number; dir: number }): void {
  const cls = a.pick[a.team as 0 | 1];
  a.body = Object.assign(newBody(cls), { x: snap(s.x), y: snap(s.y), z: snap(s.z), face: s.dir, prev: a.body.prev, lamp: 1 });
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

/** À plat ventre ou en glissade, le corps s'allonge dans le sens du regard : la zone touchée aussi, en trois cylindres. */
export const LYING = [-0.4, 0, 0.4] as const;
const lying = (w: World, b: Body): boolean => b.k < 0 && (b.st === St.Slide || (!!b.duck && w.space.ceilingAt(b.x, b.y, b.z, 0.3) < b.z + 1.35));

export function record(w: World): void {
  const at = (w.tick % HIST) * MAX_ACTORS * HW;
  w.actors.forEach((a, i) => {
    const b = a.body;
    const k = at + i * HW;
    const h = w.hist;
    (h[k] = b.x), (h[k + 1] = b.y), (h[k + 2] = b.z), (h[k + 3] = b.k), (h[k + 4] = b.pdir), (h[k + 5] = b.st), (h[k + 6] = heightOf(b)), (h[k + 7] = a.safe), (h[k + 8] = b.face), (h[k + 9] = lying(w, b) ? 1 : 0);
  });
}

/** Où était cet acteur, à ce tick. */
export function past(w: World, slot: number, tick: number): { x: number; y: number; z: number; k: number; dir: number; st: number; h: number; safe: number; face: number; flat: boolean } {
  const t = Math.max(0, w.tick - REWIND, Math.min(w.tick, tick));
  const at = (t % HIST) * MAX_ACTORS * HW + slot * HW;
  const h = w.hist;
  return { x: h[at]!, y: h[at + 1]!, z: h[at + 2]!, k: h[at + 3]!, dir: h[at + 4]!, st: h[at + 5]!, h: h[at + 6]!, safe: h[at + 7]!, face: h[at + 8]!, flat: h[at + 9]! > 0 };
}

// --- Lumière et regards ----------------------------------------------------------------------------------

/** État des lampes : interrupteur de la zone, disjoncteur, casse, impulsion. */
export function relight(w: World): void {
  const { lamps } = w.light;
  w.lampRev++;
  const rail = w.def.own?.kind === "phares" ? w.def.own.lamps : [];
  w.def.lamps.forEach((l, i) => (lamps[i] = (l.place === undefined || w.prizes.some((p) => p.at === l.place)) && (!rail.includes(i) || trainLit(w.eventOn, w.eventEnd - w.tick, l.x)) && w.zoneOn[l.zone] && !(w.cut && l.mains) && !w.broken[i] && w.dead[i]! <= w.tick ? 1 : 0));
}

/** Une lampe rallumée grésille d'abord : elle ne compte pour les règles qu'après ce temps (ticks). Éteindre, lui, est immédiat. */
export const WARM_UP = 15;
function warm(w: World, which: (l: MapDef["lamps"][number]) => boolean): void {
  w.def.lamps.forEach((l, i) => which(l) && (w.dead[i] = Math.max(w.dead[i]!, w.tick + WARM_UP)));
}

/** Torches et éclairs du moment. Aucun objet neuf : les places servent d'un tick à l'autre. */
export function shine(w: World): void {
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
  w.prizes.forEach((p, i) => ((p.st === Prize.Carried && gleams(paceOf(w.actors[p.by]!.body))) || p.st === Prize.Ground) && flashes.push(glint(p, sparks[i]!)));
}
/** Une lueur, pas une lampe : c'est `GLINT` qui dit d'où l'on voit son porteur. */
export const SPARK = { r: 2.6, power: 0.2 } as const;
const sparks = Array.from({ length: MAX_PRIZES }, (): Flash => ({ x: 0, y: 0, z: 0, ...SPARK }));
function glint(p: Loot, spark: Flash): Flash {
  spark.x = p.x;
  spark.y = p.y;
  spark.z = p.z + 0.9;
  return spark;
}
const spotOf = (def: MapDef, at: number): { x: number; y: number; z: number } => ({ x: def.pool[at]!.x, y: def.pool[at]!.y, z: def.pool[at]!.z });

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
  // La caméra, là où l'écran la pose : ce qu'elle montre par-dessus un couvert, le joueur le voit. En première personne, il n'a que ses yeux.
  if (!throughEyes(a.aim.b, b)) {
    const look = lookFrom(w.space, b, a.team, z, u);
    out.push({ ...cameraOf(w.space, w.def.ceiling, b, a.team, look.yaw, look.pitch), yaw: look.yaw });
    add(b.x + Math.sin(yaw) * 0.52, b.y - Math.cos(yaw) * 0.52, z, yaw);
  }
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
/** Du milieu du corps à l'épaule : ce qui dépasse le premier d'un coin (m). */
const EDGE = 0.26;
/** Une épaule dépasse-t-elle, vue d'ici ? */
function edged(w: World, p: Eye, x: number, y: number, z: number): boolean {
  const d = Math.hypot(x - p.x, y - p.y) || 1;
  const [ex, ey] = [(-(y - p.y) / d) * EDGE, ((x - p.x) / d) * EDGE];
  return eyed(w, p, x + ex, y + ey, z) || eyed(w, p, x - ex, y - ey, z);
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
    let clear = eyes.some((p) => eyed(w, p, x, y, o.body.z + h * 0.85) || eyed(w, p, x, y, o.body.z + h * 0.3));
    // Un joueur voit une épaule dépasser à son écran ; un robot garde sa vue plus simple.
    if (!clear && !a.bot && o.body.k < 0) clear = eyes.some((p) => edged(w, p, x, y, o.body.z + h * 0.72));
    if (!clear) continue;
    if (d < reachOf(o.team, o.bag, paceOf(o.body))) return true;
    const night = CLASSES[a.body.cls]!.night;
    if (night && (d < night || (o.body.lamp && CLASSES[o.body.cls]!.torch && o.body.st !== St.Down))) return true;
    if ((k ? litOf(w, x, y, o.body.z, h) : o.lit) >= LIT) return true;
  }
  return false;
}

/** L'objet que ce joueur porte, -1 s'il a les mains libres. */
export const heldBy = (w: World, a: Actor): number => (a.bag ? w.prizes.findIndex((p) => p.st === Prize.Carried && p.by === a.slot) : -1);

// --- Gestes ----------------------------------------------------------------------------------------------

/** Ce qu'on sait d'une manche pour y mettre les mains : le serveur le sait, et chaque joueur ce qui le regarde. */
export interface Known {
  prizes: readonly { at: number; st: number; bare: boolean }[];
  gates: ArrayLike<number>;
  cut: boolean;
  /** Peut-on couper le courant ? */
  cuttable: boolean;
  exit: number;
  /** Les sorties se forcent-elles ? */
  yields: boolean;
}
/** Ce que chaque camp peut faire de ses mains, à la place où cela se fait. Les places du début ne bougent pas : disjoncteur, interrupteurs, passages. */
export function tasksOf(def: MapDef, k: Known, thief: boolean): Task[] {
  const loot = k.prizes.map((p, i): Task => ({ ...def.pool[p.at]!, loot: i, full: thief && p.st === Prize.Home && !p.bare }));
  return [
    loot[0]!,
    { ...def.breaker, full: thief ? !k.cut && k.cuttable : k.cut },
    ...def.switches.map((s) => ({ ...s, full: !k.cut })),
    ...gateTasks(def, k.gates, thief),
    ...exitTasks(def, k.exit, k.yields, thief),
    ...loot.slice(1),
  ];
}
export function retask(w: World): void {
  const known: Known = { prizes: w.prizes, gates: w.gates, cut: w.cut, cuttable: w.tick >= w.cutAt, exit: w.exit, yields: yields(w) };
  for (const team of [Team.Thief, Team.Guard] as const) w.jobs[team] = tasksOf(w.def, known, team === Team.Thief);
}

export function envFor(w: World, a: Actor): Env {
  return {
    space: w.space,
    things: a.known ?? w.things,
    team: a.team,
    bag: a.bag,
    jobs: w.jobs[a.team as 0 | 1],
    gates: w.def.gates,
    ladders: w.def.ladders,
    gateSt: w.gates,
    // Personne ne bouge pendant la préparation : un voleur posté devant la vitrine volait en deux secondes.
    frozen: w.phase !== Phase.Play || a.gone,
    peace: w.phase !== Phase.Play,
    close: (b, aim) => w.actors.some((o) => o.team !== a.team && !o.gone && o.body.st !== St.Down && facedClose(w.space, b, aim, o.body)),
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
      emit(w, "fire", a.slot, firedBy(b.cls, n === 1), b);
      return n === 1 ? strike(w, a) : attack(w, a);
    case "flare": {
      const u = aimOf(a.aim);
      const ez = eyeOf(b);
      const d = Math.max(0.3, w.space.ray(b.x, b.y, ez, b.x + u.x * FLARE.reach, b.y + u.y * FLARE.reach, ez + u.z * FLARE.reach, "jet") - 0.3);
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
  // L'éclair éclaire le tireur et ses environs, un instant.
  w.glows.push({ x: b.x, y: b.y, z: ez, r: 5.5, power: 0.9, until: w.tick + 7, kind: 0 });
  // Ce qu'on voit au travers ne protège pas : barreaux, vitres et garde-corps laissent passer le tir.
  let near = w.space.ray(b.x, b.y, ez, b.x + u.x * g.range, b.y + u.y * g.range, ez + u.z * g.range, true);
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
    const d = p.k >= 0 ? rayThing({ k: p.k, x: p.x, y: p.y, z: p.z, dir: p.dir }, b.x, b.y, ez, u.x, u.y, u.z, 0.04) : !p.flat ? rayMan(p, b.x, b.y, ez, u, 0.34 + g.fat)
      : Math.min(...LYING.map((k) => rayMan({ ...p, x: p.x + Math.cos(p.face) * k, y: p.y + Math.sin(p.face) * k }, b.x, b.y, ez, u, 0.34 + g.fat)));
    if (d < near && !sheltered(w, a, o)) (near = d), (prey = o.slot), (lamp = -1);
  }
  const at = { x: b.x + u.x * near, y: b.y + u.y * near, z: ez + u.z * near };
  const hit = w.actors[prey];
  emit(w, "shot", a.slot, hit ? 1 : 0, at);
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

/** Celui-ci est-il assez près devant moi pour lever la matraque ? La même règle chez les joueurs. */
export function facedClose(space: Space, b: Body, aim: Input, o: { x: number; y: number; z: number }): boolean {
  const [dx, dy] = [o.x - b.x, o.y - b.y];
  const d = Math.hypot(dx, dy);
  if (d > CLOSE || Math.abs(o.z - b.z) > 1.2 || (d > 0.7 && Math.cos(Math.atan2(dy, dx) - fromTurn(aim.yaw)) < 0.35)) return false;
  return space.sees(b.x, b.y, b.z + 1.1, o.x, o.y, o.z + 1);
}

function strike(w: World, a: Actor): void {
  const b = a.body;
  const g = CLASSES[b.cls]!.club!;
  const u = aimOf(a.aim);
  const yaw = Math.atan2(u.y, u.x);
  let best: Actor | null = null;
  let near = g.range + Math.min(24, w.tick - a.view) * 0.012;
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

/** Voit-il venir le coup ? Sonné, il n'a plus de face. */
const facing = (o: Actor, by: Actor): boolean => o.body.st !== St.Stun && Math.cos(o.body.face - Math.atan2(by.body.y - o.body.y, by.body.x - o.body.x)) >= BACK;
export function hurt(w: World, o: Actor, by: Actor | null, amount: number): void {
  if (o.body.st === St.Down || o.safe > 0 || w.phase !== Phase.Play) return;
  if (by && by !== o && !facing(o, by)) amount *= RYTHME.dos;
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
  if (by && by !== o) (by.tally.downs++, by.points++);
  emit(w, "down", o.slot, by?.slot ?? -1, b);
  if (o.team === Team.Thief) {
    // Une vie, ou du temps pour toute l'équipe : plus elle est nombreuse, moins chaque chute pèse.
    const cost = fallCost(w.actors.filter((a) => a.team === Team.Thief && !a.gone).length) * TICK_RATE;
    if (cost) w.phaseEnd = Math.max(Math.min(w.phaseEnd, w.tick + LAST), w.phaseEnd - cost);
    else w.lives = Math.max(0, w.lives - 1);
  }
  w.dirty = true;
}

/** Retour, à la place la plus loin de l'adversaire : un voleur, dehors, au pied du mur. */
function comeBack(w: World, o: Actor): void {
  if (o.team === Team.Thief && w.livesMax && w.lives <= 0) return;
  const foes = w.actors.filter((a) => a.team !== o.team && a.body.st !== St.Down && !a.gone);
  const far = (s: { x: number; y: number }): number => Math.min(...foes.map((g) => Math.hypot(g.body.x - s.x, g.body.y - s.y)), 40) + w.rng.range(0, 5);
  const list = o.team === Team.Thief ? w.def.backs : w.def.guards;
  const s = list.map((p) => [far(p), p] as const).sort((a, b) => b[0] - a[0])[0]![1];
  spawn(o, s);
  emit(w, "back", o.slot, 0, o.body, To.One + o.slot);
}

// --- La cible ------------------------------------------------------------------------------------------------

function release(w: World, a: Actor, thrown: boolean): void {
  a.bag = false;
  // Tout ce qu'il porte, sans se fier au sac : rien ne doit rester à quelqu'un qui est à terre.
  for (const p of w.prizes) if (p.st === Prize.Carried && p.by === a.slot) land(w, a, p, thrown);
}
/** Les cases où l'on arrive à pied, par lieu. */
const walkable = new WeakMap<World["nav"], Uint8Array>();
/** Quelqu'un debout, ou à plat ventre, pourrait-il ramasser ce qui est posé là ? */
function atHand(w: World, x: number, y: number, z: number): boolean {
  let open = walkable.get(w.nav);
  if (!open) walkable.set(w.nav, (open = w.nav.reach(w.nav.open[0]!)));
  const n = w.nav.at(x, y, z);
  const q = w.nav.nodes[n];
  return !!q && open[n] === 1 && Math.hypot(q.x - x, q.y - y) < 0.7 && Math.abs(q.z - z) < 0.7;
}
function land(w: World, a: Actor, p: Loot, thrown: boolean): void {
  const b = a.body;
  const u = aimOf(a.aim);
  const yaw = Math.atan2(u.y, u.x);
  // Lancée devant soi pour la passer, ou tombée sur place.
  const want = thrown ? 5 : 0.4;
  const far = Math.max(0, Math.min(want, w.space.ray(b.x, b.y, b.z + 0.8, b.x + Math.cos(yaw) * want, b.y + Math.sin(yaw) * want, b.z + 0.8, false) - 0.35));
  p.st = Prize.Ground;
  // Jamais en haut d'une palissade ou d'un auvent : elle retombe en deçà, là où quelqu'un peut la reprendre ; au pire, à ses pieds.
  for (let d = far; ; d = Math.max(0, d - 0.4)) {
    p.x = b.x + Math.cos(yaw) * d;
    p.y = b.y + Math.sin(yaw) * d;
    p.z = w.space.groundAt(p.x, p.y, b.z + 0.3, 0.15);
    if (d === 0 || atHand(w, p.x, p.y, p.z)) break;
  }
  p.by = a.slot;
  p.t = 0;
  p.work = w.tick + (thrown ? 45 : 20);
  emit(w, "dropped", a.slot, thrown ? 1 : 0, p);
  w.dirty = true;
}

function take(w: World, a: Actor, p: Loot): void {
  p.st = Prize.Carried;
  p.by = a.slot;
  p.t = 0;
  a.bag = true;
  if (a.body.k >= 0) reveal(a.body, (e, n) => onBody(w, a, e, n));
  retask(w);
  w.dirty = true;
}
function sendHome(w: World, p: Loot, by: Actor | null): void {
  Object.assign(p, { st: Prize.Home, ...spotOf(w.def, p.at), by: -1, t: 0, ...newLock() });
  if (by) (by.points += 1), by.tally.home++;
  emit(w, "home", by?.slot ?? -1, 0, p);
  retask(w);
  w.dirty = true;
}

/** Une serrure qu'on force : tout près si l'on tient « marcher sans bruit », sinon de loin, et même d'un autre étage. Vrai quand elle s'ouvre : les mains se libèrent. */
function pick(w: World, a: Actor, lock: Lock, at: { x: number; y: number; z: number }, eased = 1): boolean {
  const b = a.body;
  const hush = (a.aim.b & Key.Walk) !== 0;
  if ((w.tick + a.slot) % 60 === 0) sound(w, at, hush ? HUSH.heard : FORCED, 2);
  const mates = w.actors.filter((o) => o.team === a.team && o.body.st === St.Search && o.body.loot === b.loot);
  if (!force(lock, b.cls, mates.length, hush, eased)) return false;
  for (const o of mates) (o.body.st = St.Free), (o.body.loot = -1);
  return true;
}
/** Mains occupées : la vitrine ou la sortie cède, le courant tombe, une zone s'allume ou s'éteint. */
function handwork(w: World): void {
  for (const a of w.actors) {
    const b = a.body;
    if (b.st !== St.Search || b.loot < 0) {
      a.hold = 0;
      continue;
    }
    const p = w.prizes[w.jobs[a.team as 0 | 1][b.loot]?.loot ?? -1];
    if (p) {
      if (p.st !== Prize.Home || a.bag) continue;
      // Vitrine déjà forcée une fois : elle va deux fois plus vite.
      if (!pick(w, a, p, p, p.open ? 2 : 1)) continue;
      p.open = true;
      a.tally.stolen++;
      a.points += 2;
      theft(w);
      // Le vol se sait partout : ce qu'il y avait dans les autres vitrines n'est plus un secret.
      for (const q of w.prizes) q.seen = true;
      take(w, a, p);
      w.phaseEnd = Math.max(w.phaseEnd, w.tick + getaway(w));
      emit(w, "stolen", a.slot, 0, p);
      continue;
    }
    const way = w.jobs[a.team as 0 | 1][b.loot]?.exit;
    if (way !== undefined) {
      if (!pick(w, a, w.bolts[way]!, w.def.exits[way]!)) continue;
      openExit(w, way);
      retask(w);
      emit(w, "opened", a.slot, way, w.def.exits[way]!);
      continue;
    }
    const own = w.jobs[a.team as 0 | 1][b.loot]?.ticks;
    const door = b.loot - Job.Switch - w.def.switches.length;
    if (own && own > 20 && a.hold % 40 === 10) sound(w, b, door >= 0 && w.gates[door] === Gate.Locked ? 10 : 5, 4, a.team);
    if (++a.hold < jobTicks(b.loot, b.cls, techie(own, b.cls))) continue;
    // Quelqu'un en travers de la trappe : elle attend qu'il soit passé, elle ne se referme sur personne.
    const lid = w.def.gates[door];
    if (lid?.kind === "trappe" && w.gates[door] === Gate.Open && w.actors.some((o) => !o.gone && astride(lid, o.body, heightOf(o.body), RADIUS))) {
      a.hold--;
      continue;
    }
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
      else (w.cutAt = w.tick + CUT_AGAIN), warm(w, (l) => l.mains);
      emit(w, "cut", a.slot, w.cut ? 1 : 0, w.def.breaker);
    } else {
      const s = w.def.switches[job - Job.Switch]!;
      flip(w, a, s);
    }
    relight(w);
    retask(w);
  }
}

/** L'interrupteur bascule. Un vigile qui a une de ces lampes sous les yeux, ou qui entend le clic, sait lequel. */
const CLICK = 8;
const NOTICE = 24;
function flip(w: World, a: Actor, s: Switch): void {
  const on = (w.zoneOn[s.zone] = w.zoneOn[s.zone] ? 0 : 1);
  if (on) warm(w, (l) => l.zone === s.zone);
  else a.tally.dark++;
  emit(w, "switch", a.slot, s.zone * 2 + on, s);
  if (on || a.team === Team.Guard) return;
  for (const g of w.actors) {
    const b = g.body;
    if (g.team !== Team.Guard || g.gone || b.st === St.Down) continue;
    const eyes = pointsOfView(w, g);
    const near = Math.hypot(s.x - b.x, s.y - b.y) < CLICK && Math.abs(s.z - b.z) < 2.5;
    if (!near && !w.def.lamps.some((l, i) => l.zone === s.zone && w.light.lamps[i] && Math.hypot(l.x - b.x, l.y - b.y) < NOTICE && eyes.some((p) => eyed(w, p, l.x, l.y, l.z)))) continue;
    if (g.bot) g.bot.listen(s.x, s.y, s.z, w.tick);
    else emit(w, "alert", -1, 2, s, To.One + g.slot);
  }
}
/** L'interrupteur que viserait un jeton lancé d'ici, sans rien entre les deux. */
export function switchAhead(def: MapDef, space: Space, b: Body, u: { x: number; y: number; z: number }): Switch | undefined {
  const ez = eyeOf(b);
  return def.switches.find((s) => {
    const at = { x: s.x + Math.cos(s.dir) * 0.05, y: s.y + Math.sin(s.dir) * 0.05, z: s.z + 1.35 };
    return Math.hypot(at.x - b.x, at.y - b.y) < TOSS.reach && raySphere(at, 0.34, b.x, b.y, ez, u) < Infinity && space.sees(b.x, b.y, ez, at.x + Math.cos(s.dir) * 0.15, at.y + Math.sin(s.dir) * 0.15, at.z);
  });
}

/** Ce qui arrive à la lampe à soi : elle s'éteint, elle va revenir, elle lâche, elle s'écrase. */
export const OwnAct = { Out: 0, Warn: 1, Loose: 2, Crash: 3 } as const;
/** L'enseigne touchée reste noire ce temps-là, puis grésille et revient seule. */
export const OUTAGE = 25 * TICK_RATE;
/** Un jeton lancé d'ici toucherait-il l'enseigne du lieu ? D'un côté comme de l'autre, un peu à côté compte encore. */
export function ownAhead(def: MapDef, space: Space, b: Body, u: { x: number; y: number; z: number }): boolean {
  const o = def.own;
  if (o?.kind !== "enseigne") return false;
  const ez = eyeOf(b);
  const d = (o.y - b.y) / u.y;
  if (!(d > 0 && d < TOSS.reach) || Math.abs(b.x + u.x * d - o.x) > o.hw + 0.35 || Math.abs(ez + u.z * d - o.z) > o.hh + 0.35) return false;
  return space.ray(b.x, b.y, ez, b.x + u.x * d, o.y, ez + u.z * d, "jet") > d - 0.4;
}
const ownLit = (w: World): boolean => !!w.def.own?.lamps.some((i) => w.light.lamps[i]);
/** Tout le monde la voit s'éteindre ; le vigile y gagne de savoir qu'un voleur est à portée de jeton. */
function douse(w: World, a: Actor): void {
  const o = w.def.own!;
  w.ownAt = w.tick + OUTAGE;
  for (const i of o.lamps) w.dead[i] = Math.max(w.dead[i]!, w.ownAt);
  a.tally.dark++;
  emit(w, "own", a.slot, OwnAct.Out, o);
  for (const g of w.actors) if (g.bot && g.team === Team.Guard && Math.hypot(g.body.x - o.x, g.body.y - o.y) < NOTICE) g.bot.listen(o.x, o.y - 2, 0, w.tick);
  relight(w);
}

/** Du treuil au sol : le temps de la chute, et jusqu'où il sonne quelqu'un. */
export const FALL = 28;
const UNDER = 1.7;
/** Le câble file : dans une demi-seconde, le lustre est par terre. */
function loosen(w: World, a: Actor): void {
  w.ownAt = w.tick + FALL;
  a.tally.dark++;
  emit(w, "own", a.slot, OwnAct.Loose, w.def.own!);
}
/** Fracas, noir jusqu'à la fin de la manche, et qui était dessous est sonné, quel que soit son camp. */
function crash(w: World): void {
  const o = w.def.own!;
  for (const i of o.lamps) w.broken[i] = 1;
  relight(w);
  const at = { x: o.x, y: o.y, z: 0 };
  emit(w, "own", -1, OwnAct.Crash, at);
  for (const a of w.actors) {
    const b = a.body;
    if (a.bot && a.team === Team.Guard && Math.hypot(b.x - o.x, b.y - o.y) < 30) a.bot.listen(at.x, at.y, at.z, w.tick);
    if (a.gone || b.st === St.Down || b.z > 1.5 || Math.hypot(b.x - o.x, b.y - o.y) > UNDER) continue;
    if (b.k >= 0) reveal(b, (e, n) => onBody(w, a, e, n));
    release(w, a, false);
    Object.assign(b, { st: St.Stun, t: 110, loot: -1, vx: 0, vy: 0 });
    emit(w, "slip", a.slot, 1, b);
  }
}

/** La cible au sol : un voleur la ramasse en passant, un vigile qui la touche la fait revenir. */
/** Le tintement de la cible portée. */
const RING = { every: 5 * TICK_RATE, reach: 28 } as const;
function carry(w: World): void {
  for (const p of w.prizes) if (w.phase === Phase.Play) carryOne(w, p);
}
function carryOne(w: World, p: Loot): void {
  if (p.st === Prize.Carried) {
    const a = w.actors[p.by]!;
    (p.x = a.body.x), (p.y = a.body.y), (p.z = a.body.z);
    // Elle tinte en route : de quoi suivre un porteur qu'on ne voit pas. Un jeton lancé fait le même bruit, ailleurs.
    // Au pas, elle se tait. Le compte continue : courir un seul instant de temps en temps ne trompe personne.
    if (w.tick - (p.rung ?? 0) >= RING.every && gleams(paceOf(a.body))) (p.rung = w.tick), sound(w, p, RING.reach, 5);
    const at = exitsOf(w).find((i) => Math.hypot(a.body.x - w.def.exits[i]!.x, a.body.y - w.def.exits[i]!.y) < w.def.exits[i]!.r && Math.abs(a.body.z - w.def.exits[i]!.z) < 1);
    if (at !== undefined) {
      a.points += 3;
      a.tally.out++;
      a.bag = false;
      p.st = Prize.Gone;
      emit(w, "out", a.slot, at, w.def.exits[at]!);
      endRound(w, 0, How.Out);
    }
    return;
  }
  if (p.st !== Prize.Ground) return;
  for (const a of w.actors) {
    const b = a.body;
    if (b.st === St.Down || b.st === St.Stun || a.gone || a.bag || Math.hypot(b.x - p.x, b.y - p.y) > 1 || Math.abs(b.z - p.z) > 1) continue;
    if (a.team === Team.Thief) {
      if (b.k >= 0 || (a.slot === p.by && w.tick < p.work)) continue;
      take(w, a, p);
      emit(w, "taken", a.slot, 0, p);
      return;
    }
    if (!p.t) (p.t = w.tick + HOME_TICKS), (p.by = a.slot), emit(w, "home", a.slot, 1, p);
  }
  if (p.t && w.tick >= p.t) sendHome(w, p, w.actors[p.by]!.team === Team.Guard ? w.actors[p.by]! : null);
  else if (!p.t && w.tick > p.work + LOST_TICKS) sendHome(w, p, null);
}

/** Les pas s'entendent : un lieu, jamais un nom. La pluie et le jackpot les couvrent. */
/** D'où s'entend une course (m) : assez loin pour qu'un vigile ait le temps de se retourner. En marchant, on ne s'entend pas. */
const RUN_HEARD = 13;
/** Ce qu'un voleur voit des vitrines : la première fois qu'il en a une sous les yeux, tout son camp sait ce qu'elle contient. */
function scout(w: World): void {
  if (w.tick % 6) return;
  for (const a of w.actors) {
    const b = a.body;
    if (a.team !== Team.Thief || a.gone || b.st === St.Down) continue;
    let eyes: Eye[] | null = null;
    for (const p of w.prizes) {
      if (p.seen || p.st !== Prize.Home) continue;
      const l = w.def.pool[p.at]!;
      if (Math.hypot(l.x - b.x, l.y - b.y, l.z - b.z) > RYTHME.voir) continue;
      eyes ??= pointsOfView(w, a);
      if (!facesOf(l).some((q) => eyes!.some((e) => eyed(w, e, q.x, q.y, q.z)))) continue;
      p.seen = true;
      w.dirty = true;
      emit(w, "found", a.slot, p.bare ? 0 : 1, l, To.Thieves);
    }
  }
}
function noises(w: World): void {
  for (const a of w.actors) {
    const b = a.body;
    // Des barreaux de métal : on les entend, lentement.
    const climbs = !b.ground && Math.abs(b.vz) > 0.5 && !!ladderAt(w.def.ladders, b);
    const v = climbs ? 3.2 : Math.hypot(b.vx, b.vy);
    if ((!b.ground && !climbs) || v < 3 || b.st === St.Slide || b.st === St.Down) continue;
    a.noise += v;
    // Un bruit toutes les deux foulées de course (1,62 m chacune) : l'autre les fait entendre toutes les deux.
    if (a.noise < 2 * 1.62 * TICK_RATE) continue;
    a.noise = 0;
    sound(w, b, b.k >= 0 ? 6 : a.team === Team.Thief ? RYTHME.course : RUN_HEARD, 0, a.team);
  }
}
/** `kind` : 0 des pas, 2 la vitrine qu'on force. */
function sound(w: World, at: { x: number; y: number; z: number }, reach: number, kind: number, from: number = Team.Thief): void {
  // La pluie, le jackpot, une rame qui roule : on n'entend plus rien d'autre.
  if (w.def.event === "rame" ? w.eventOn === Train.In || w.eventOn === Train.Out : w.eventOn) return;
  for (const g of w.actors) {
    // Assommé, on n'entend plus les pas ; une vitrine qu'on force, si : c'est ce qui dit où courir au retour.
    if (g.team === from || g.gone || (g.body.st === St.Down && (kind !== 2 || g.bot)) || Math.hypot(g.body.x - at.x, g.body.y - at.y) > reach || Math.abs(g.body.z - at.z) > 2.5) continue;
    if (g.bot) g.bot.listen(at.x, at.y, at.z, w.tick);
    else {
      emit(w, "noise", -1, kind, at, To.One + g.slot);
      // Une vitrine, tout le monde sait où elle est : le joueur apprend laquelle, comme le robot.
      if (kind === 2) emit(w, "alert", -1, 3, at, To.One + g.slot);
    }
  }
}

// --- Portes, grilles, volets, jetons ---------------------------------------------------------------------------

/** Ce qui se fait à la main sur chaque passage, pour un camp. Même règle chez les joueurs. */
export const gateTasks = (def: MapDef, st: ArrayLike<number>, thief: boolean): Task[] =>
  def.gates.map((g, i) => {
    const act = handle(g, st[i]!, thief);
    if (g.kind === "trappe") return { x: g.x, y: g.y, z: g.z1, low: g.z0 - TALL, dir: 0, two: true, full: !!act, ...(act ? { ticks: act.ticks } : {}) };
    return { x: g.x, y: g.y, z: Math.max(0, g.z0 - (g.kind === "volet" || g.kind === "fenetre" ? 1 : 0)), dir: g.along === "x" ? Math.PI / 2 : 0, two: true, full: !!act, ...(act ? { ticks: act.ticks } : {}) };
  });
/** Un Technicien force deux fois plus vite. */
export const techie = (ticks: number | undefined, cls: number): number | undefined => (ticks && ticks >= 100 && cls === Cls.Technicien ? Math.round(ticks / 2) : ticks);

/** Ce que les corps mobiles du lieu opposent au regard : la rame, les passages fermés. */
export const movingOf = (def: MapDef, eventOn: number, gates: ArrayLike<number>) => [...solidsOfEvent(def, eventOn), ...def.gates.filter((g, i) => g.kind !== "treuil" && shutOf(gates[i]!)).map(leafOf)];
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
  if (g.kind === "treuil") loosen(w, a);
}

/** Une entrée se referme toute seule derrière celui qui l'a poussée. Regardé tous les quarante ticks, ça suffit : elle claque quand plus personne n'y est. */
const SWING = 40;
function closeEntries(w: World): void {
  let shut = false;
  w.def.gates.forEach((g, i) => {
    if (g.kind !== "entree" || w.gates[i] !== Gate.Open || (w.tick + i * 7) % SWING || w.actors.some((o) => !o.gone && astride(g, o.body, heightOf(o.body), RADIUS + 0.25))) return;
    w.gates[i] = Gate.Shut;
    shut = true;
  });
  if (shut) regate(w), retask(w);
}

/** Un jeton lancé : il tinte où il tombe, et les vigiles tendent l'oreille. */
function toss(w: World, a: Actor): void {
  const b = a.body;
  const u = aimOf(a.aim);
  const ez = eyeOf(b);
  // Droit sur un interrupteur : il l'actionne. C'est lui qu'on remarque, pas le lanceur.
  const s = w.cut ? undefined : switchAhead(w.def, w.space, b, u);
  if (s) {
    emit(w, "toss", a.slot, 0, { x: s.x, y: s.y, z: s.z + 1.35 });
    sound(w, s, TOSS.noise, 5, a.team);
    flip(w, a, s);
    relight(w);
    retask(w);
    return;
  }
  if (ownLit(w) && ownAhead(w.def, w.space, b, u)) {
    const far = (w.def.own!.y - b.y) / u.y;
    const at = { x: b.x + u.x * far, y: w.def.own!.y, z: ez + u.z * far };
    emit(w, "toss", a.slot, 0, at);
    sound(w, at, TOSS.noise, 5, a.team);
    douse(w, a);
    return;
  }
  const d = Math.max(0.5, w.space.ray(b.x, b.y, ez, b.x + u.x * TOSS.reach, b.y + u.y * TOSS.reach, ez + u.z * TOSS.reach, "jet") - 0.3);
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
  if (w.ownAt && w.def.own!.kind === "enseigne" && w.tick === w.ownAt - WARM_UP) emit(w, "own", -1, OwnAct.Warn, w.def.own!);
  if (w.ownAt && w.def.own!.kind === "lustre" && w.tick === w.ownAt) crash(w);
  if (w.tick >= w.ownAt) w.ownAt = 0;
  if (!w.cut && w.tick === w.cutAt) retask(w);
  for (const a of w.actors) {
    if (a.bot) {
      if (w.phase === Phase.Play) playInput(w, a.slot, a.bot.think(w, a), w.tick - 1);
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
    watchLocks(w);
    scout(w);
    if (w.fled && w.tick === w.openAt) retask(w), emit(w, "ready", -1);
    closeEntries(w);
    charges(w);
    noises(w);
    calm(w);
  }
  mapEvent(w);
  shine(w);
  if (w.tick % 3 === 0) for (const a of w.actors) a.lit = a.body.st === St.Down || a.gone ? 0 : litOf(w, a.body.x, a.body.y, a.body.z, heightOf(a.body));
  record(w);

  if (w.phase === Phase.Brief && w.tick >= w.phaseEnd) {
    w.phase = Phase.Play;
    w.phaseEnd = w.tick + w.settings.roundSec * TICK_RATE;
    for (const a of w.actors) a.safe = SAFE_TICKS;
    w.dirty = true;
  } else if (w.phase === Phase.Play) {
    if (w.tick >= w.phaseEnd) endRound(w, 1, How.Time);
    else if (w.livesMax && w.lives <= 0 && w.actors.every((a) => a.team === Team.Guard || a.body.st === St.Down || a.gone)) endRound(w, 1, How.Wiped);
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

/** Reste-t-il quelqu'un dans ce camp ? */
const manned = (w: World, team: number): boolean => w.actors.some((a) => a.team === team && !a.gone);

/** Il quitte pour de bon. Personne ne prend sa place : seul, on ne joue pas ; un camp vide perd la manche, et la suivante refait les équipes. */
export function leave(w: World, a: Actor): void {
  a.away = a.left = true;
  release(w, a, false);
  a.gone = true;
  a.body.st = St.Down;
  a.back = 0;
  w.dirty = true;
  if (w.phase === Phase.Over) return;
  if (w.actors.filter((o) => !o.gone).length < 2) w.phase = Phase.Over;
  else if (!manned(w, a.team)) {
    if (w.phase === Phase.Brief) startRound(w, w.round);
    else endRound(w, 1 - a.team, How.Left);
  }
}

// --- Trop calme ---------------------------------------------------------------------------------------------------

/** Personne ne s'est croisé pendant `after` : les lampes autour de la cible clignotent, puis lâchent. */
export const FADE = { after: 35 * TICK_RATE, warn: 150, dark: 12 * TICK_RATE, r: 9 } as const;
function calm(w: World): void {
  if (w.tick % 15 === 0 && w.actors.some((g) => g.team === Team.Guard && g.body.st !== St.Down && !g.gone && w.actors.some((o) => o.team === Team.Thief && o.body.k < 0 && canSee(w, g, o)))) w.met = w.tick;
  if (w.prizes.some((p) => p.st === Prize.Carried || p.st === Prize.Ground)) w.met = w.tick;
  const since = w.tick - w.fade;
  if (!w.fade) {
    if (w.tick - w.met < FADE.after || w.cut) return;
    w.fade = w.tick;
    const left = w.prizes.filter((p) => p.st === Prize.Home);
    w.fadeAt = left.length ? w.rng.pick(left).at : 0;
    emit(w, "fade", -1, 0, w.def.pool[w.fadeAt]!);
  } else if (since === 40 || since === 85 || since === FADE.warn) {
    if (since === FADE.warn) emit(w, "fade", -1, 1, w.def.pool[w.fadeAt]!);
  } else {
    if (since > FADE.warn + FADE.dark) (w.fade = 0), (w.met = w.tick);
    return;
  }
  const until = w.tick + (since === FADE.warn ? FADE.dark : 7);
  const spot = w.def.pool[w.fadeAt]!;
  w.def.lamps.forEach((l, i) => {
    if (Math.hypot(l.x - spot.x, l.y - spot.y) < FADE.r) w.dead[i] = Math.max(w.dead[i]!, until);
  });
  relight(w);
}

// --- Événements de la map ----------------------------------------------------------------------------------------

export const Train = { None: 0, Warn: 1, In: 2, Docked: 3, Closing: 4, Out: 5 } as const;
const EVENT_SEC = { averse: 15, jackpot: 9 } as const;
/** Durée de chaque étape de la rame (s), dans l'ordre de `Train`, et ce qu'elle parcourt pour entrer ou sortir (m). */
const TRAIN_SEC = [0, 3, 1.4, 11, 1.6, 1.6] as const;
const TRAIN_RUN = 74;
/** De combien la rame est en avance ou en retard sur sa place à quai (m) ; null : hors de la station. `left` : ticks avant la fin de l'étape. */
export function trainAt(on: number, left: number): number | null {
  const k = Math.max(0, left) / TICK_RATE / TRAIN_SEC[on]!;
  return on === Train.In ? -TRAIN_RUN * k ** 2 : on === Train.Out ? TRAIN_RUN * (1 - k) ** 2 : on === Train.Docked || on === Train.Closing ? 0 : null;
}
/** Là où est la rame, il fait clair. Ses phares sortent du tunnel dès l'annonce, trois secondes avant elle. */
export function trainLit(on: number, left: number, x: number): boolean {
  const at = trainAt(on, left);
  return at === null ? on === Train.Warn && x < TRACK.x0 + 6 : x <= TRACK.x1 + at && x >= TRACK.x0 + at;
}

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
    if (w.eventOn === Train.In || w.eventOn === Train.Out) sweep(w), headlights(w);
    return;
  }
  const next = (w.eventOn + 1) % 6;
  w.eventOn = next;
  w.eventEnd = w.tick + TRAIN_SEC[next]! * TICK_RATE;
  if (next === Train.Docked) regate(w);
  if (next === Train.Out) {
    regate(w);
    // Portes fermées : qui est resté dedans redescend sur le quai le plus proche.
    for (const a of w.actors) if (onTrack(a.body) && a.body.z > 0.8) putOnPlatform(a);
  }
  headlights(w);
  if (next === Train.None) wait(24 + w.rng.int(10));
  emit(w, "train", -1, next);
}

/** Les lampes de la rame suivent sa place : on ne refait la somme que quand l'une change. */
function headlights(w: World): void {
  if (w.def.own?.lamps.some((i) => !!w.light.lamps[i] !== (trainLit(w.eventOn, w.eventEnd - w.tick, w.def.lamps[i]!.x) && w.dead[i]! <= w.tick))) relight(w);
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
  award((t) => t.out, (n) => `${n} objet${s(n)} sorti${s(n)}`);
  award((t) => t.downs, (n) => `${n} adversaire${s(n)} assommé${s(n)}`, 2);
  award((t) => t.home, (n) => `${n} objet${s(n)} repris`);
  award((t) => t.dark, (n) => `${n} coupure${s(n)} de lumière`, 2);
  award((t) => t.stolen, (n) => `${n} vol${s(n)}`);
  award((t) => t.fell, (n) => `Assommé ${n} fois`, 4);
  award((t) => t.metres, (n) => `${Math.round(n)} m parcourus`, 150);
  return out;
}

export { KEYS_MAX, Key, aimedThing };
