import { HALF_W, LIMITS, NEST, ZONES, makeCity, resolve, roomy, spawnProps, walkable, zoneAt, type City, type Point } from "./city.js";
import { CrabSt, DT, PropSt, TICK_RATE, crabRadius, newCrab, stepCrab, type Crab, type CrabEnv, type CrabEvent, type Input, type Prop } from "./crab.js";
import { Hk, Hs, newHuman, noise, perceive, release, setState, stepHuman, tumble, type Human, type HumanKind } from "./humans.js";
import { MUES, hasMue, mueIndex } from "./mues.js";
import { FAMILIES, GUEST_FAMILIES, POWERS, PROPS } from "./props.js";
import { Rng } from "./rng.js";

/*
 * Le monde autoritaire des Bernards : horloge des nuits, crabes, humains, objets. Coopératif : tout ce
 * qui est rapporté à l'égout devient du butin et fait monter toute l'équipe de niveau.
 */

export const Phase = { Night: 0, Moult: 1, Over: 2 } as const;
export type PhaseId = (typeof Phase)[keyof typeof Phase];
export const EVENTS = ["calme", "orage", "panne", "braderie", "fete"] as const;
export type NightEvent = (typeof EVENTS)[number];

export interface BernardsSettings {
  maxPlayers: number;
  nights: number;
  nightSec: number;
  crowd: "distraits" | "normaux" | "mefiants";
}

export interface GameEvent {
  e:
    | CrabEvent["e"]
    | "scream" | "bark" | "love" | "spotted" | "reach" | "trip" | "slip" | "dumped" | "shrug" | "putback" | "taken" | "sat" | "locked" | "saved"
    | "caught" | "splash" | "miss" | "slippery" | "pinched" | "kick" | "grow" | "thunder" | "music" | "dawn" | "patrol" | "knock" | "missing" | "startled";
  /** Humain, ou crabe pour les événements de crabe. */
  h: number;
  n: number;
}

/** Ce qu'un crabe a fait de sa partie : sert aux titres de fin. */
export interface Tally {
  families: number;
  objects: number;
  biggest: number;
  flung: number;
  tripped: number;
  guests: number;
  carried: number;
  pinched: number;
  metres: number;
}

export interface CrabFull extends Crab {
  id: string;
  name: string;
  color: number;
  seq: number;
  /** Tick que le joueur avait à l'écran pour son dernier geste. */
  view: number;
  /** Ne répond plus : sa coquille devient un simple objet, personne ne l'attend. */
  away: boolean;
  silent: number;
  /** Vitesse maximale depuis le dernier regard. */
  peak: number;
  /** Vol plané restant (ticks). */
  fly: number;
  flyFrom: Point;
  flyTo: Point;
  soaped: boolean;
  /** Indulgence restante après une prise (ticks), et sommeil en cours. */
  mercy: number;
  nap: number;
  wish: Point;
  tally: Tally;
}

export interface Patch {
  /** 0 : flaque, 1 : fumée. */
  k: number;
  x: number;
  y: number;
  t: number;
  uses: number;
  by: number;
}

export interface Loot {
  k: number;
  by: number;
  night: number;
  guest: boolean;
  /** Butin rapporté, tout compris. */
  gain: number;
}

interface Grab {
  h: number;
  slot: number;
  /** La main se ferme à ce tick ; jugé quand le joueur l'a vue se fermer. */
  tick: number;
  /** Trajet de la main pendant la fente. */
  x: number;
  y: number;
  tx: number;
  ty: number;
}

/** Profondeur de l'historique des humains (ticks). */
export const HIST = 64;
/** On n'attend pas plus longtemps qu'un joueur ait vu la main se fermer. */
const GRAB_WAIT = 48;
/** Longueur de la fente (m) : rattrape une coquille chargée qui fuit tout droit, pas un pas de côté. */
const LUNGE = 1.95;
/** Le temps de choisir une mue : large quand on est seul, personne n'attend. */
export const MOULT_TICKS = 30 * TICK_RATE;
const MOULT_ALONE = 90 * TICK_RATE;
/** Dormir jusqu'à l'aube : tout le monde à l'égout, tassé, objectif atteint, pendant ce temps. */
const NAP_TICKS = 100;
/** Après une prise, les regards se calment un moment. */
export const MERCY_TICKS = 20 * TICK_RATE;
export const SURFACE_TICKS = 8 * TICK_RATE;
export const DAWN_TICKS = 25 * TICK_RATE;
export const MAX_LEVEL = 5;
/** Familles à loger pour passer au niveau suivant (seul ; plus à plusieurs). */
const LEVEL_AT = [0, 0, 8, 26, 68, 150];
export const crowdFactor = (players: number): number => 1 + (players - 1) * 0.62;
export const levelAt = (level: number, players: number): number => (level > MAX_LEVEL ? Infinity : Math.round(LEVEL_AT[level]! * crowdFactor(players)));
/** Objectif de chaque nuit, en butin (seul, nuit de cinq minutes). */
const GOALS = [28, 58, 105, 135];

export interface World {
  seed: number;
  rng: Rng;
  city: City;
  settings: BernardsSettings;
  tick: number;
  phase: PhaseId;
  phaseEnd: number;
  night: number;
  event: NightEvent;
  level: number;
  /** Familles logées en tout, cette nuit, et objectif de la nuit. */
  total: number;
  gained: number;
  goal: number;
  results: { gained: number; goal: number }[];
  /** La cible prioritaire de la nuit : cet objet compte double. */
  whim: number;
  whimDone: boolean;
  alarm: number;
  patrolAt: number;
  limit: number;
  broken: Uint8Array;
  grid: Uint8Array;
  crabs: CrabFull[];
  humans: Human[];
  props: Prop[];
  /** Place d'origine de chaque objet ; `known` : quelqu'un a déjà constaté sa disparition. */
  homes: { x: number; y: number; known?: boolean }[];
  patches: Patch[];
  loot: Loot[];
  offers: number[][];
  picks: number[];
  grabs: Grab[];
  hist: Float32Array;
  events: GameEvent[];
  /** Recherches de chemin faites ce tick. */
  paths: number;
  sight: number;
  vigilance: number;
  nextShow: number;
  /** La vue JSON a changé (phase, butin, choix). */
  dirty: boolean;
  emit(e: GameEvent): void;
  stir(n: number): void;
  kick(h: number, prop: number): void;
}

/** Autant d'humains à chaque nuit : la table garde sa taille pour toute la partie. */
export const MAX_HUMANS = 36;

export function createWorld(players: { id: string; name: string; color: number }[], settings: BernardsSettings, seed: number): World {
  const city = makeCity(seed);
  const w: World = {
    seed,
    rng: new Rng(seed ^ 0x2f6e),
    city,
    settings,
    tick: 0,
    phase: Phase.Night,
    phaseEnd: 0,
    night: 0,
    event: "calme",
    level: 1,
    total: 0,
    gained: 0,
    goal: 0,
    results: [],
    whim: 0,
    whimDone: false,
    alarm: 0,
    patrolAt: 0,
    limit: LIMITS[0],
    broken: new Uint8Array(city.obstacles.length),
    grid: new Uint8Array(0),
    crabs: players.map((p, slot) => ({
      ...newCrab(slot),
      id: p.id,
      name: p.name,
      color: p.color,
      seq: 0,
      view: 0,
      away: false,
      silent: 0,
      peak: 0,
      fly: 0,
      flyFrom: { x: 0, y: 0 },
      flyTo: { x: 0, y: 0 },
      soaped: false,
      mercy: 0,
      nap: 0,
      wish: { x: 0, y: 0 },
      tally: { families: 0, objects: 0, biggest: -1, flung: 0, tripped: 0, guests: 0, carried: 0, pinched: 0, metres: 0 },
    })),
    humans: [],
    props: [],
    homes: [],
    patches: [],
    loot: [],
    offers: players.map(() => []),
    picks: players.map(() => 0),
    grabs: [],
    hist: new Float32Array(HIST * MAX_HUMANS * 4),
    events: [],
    paths: 0,
    sight: 1,
    vigilance: 1,
    nextShow: 0,
    dirty: true,
    emit: (e) => void w.events.push(e),
    stir: (n) => void (w.alarm = Math.min(100, w.alarm + n)),
    kick: (h, prop) => kickProp(w, h, prop),
  };
  startNight(w, 0);
  return w;
}

/** Combien, et qui : la foule de la nuit. */
function crowdOf(w: World): HumanKind[] {
  const n = w.crabs.length;
  const extra = (k: number) => Math.round((n - 1) * k);
  const list: HumanKind[] = [Hk.Passant, Hk.Passant, Hk.Scotche, Hk.Agent];
  if (w.night >= 1) list.push(Hk.Livreur, Hk.Passant, Hk.Vigile, Hk.Chic);
  if (w.night >= 2) list.push(Hk.Vigile, Hk.Agent, Hk.Passant, Hk.Fetard);
  // Le reste est tiré au sort, avec un métier en vogue : une nuit de fêtards n'est pas une nuit de vigiles.
  const pool = [Hk.Passant, Hk.Chic, Hk.Agent, Hk.Fetard, Hk.Livreur, Hk.Scotche, Hk.Chien] as const;
  const vogue = w.rng.pick(pool.slice(1));
  const weights = pool.map((k) => (k === vogue ? 4 : k === Hk.Chien ? 0.6 : 1.4));
  for (let i = 0, dogs = 0; i < [4, 9, 12][Math.min(2, w.night)]!; i++) {
    let k: HumanKind = pool[w.rng.weighted(weights)]!;
    if (k === Hk.Chien && dogs++ >= 2) k = Hk.Passant;
    list.push(k);
  }
  for (let i = 0; i < extra(1.1 + w.night * 0.4); i++) list.push(([Hk.Passant, Hk.Agent, Hk.Chic, Hk.Livreur, Hk.Fetard, Hk.Scotche] as const)[w.rng.int(6)]!);
  return list.slice(0, MAX_HUMANS - 6);
}

export function startNight(w: World, night: number): void {
  const zone = Math.min(2, night);
  w.night = night;
  w.phase = Phase.Night;
  w.phaseEnd = w.tick + w.settings.nightSec * TICK_RATE;
  w.event = night === 0 ? "calme" : EVENTS[1 + ((w.seed >>> 3) + night * 3 + (night > 1 ? w.rng.int(2) : 0)) % 4]!;
  w.limit = LIMITS[zone]!;
  w.gained = 0;
  // L'objectif suit l'équipe, dans les deux sens : raté, il s'allège ; largement dépassé, il monte.
  const last = w.results.at(-1);
  const form = last ? Math.max(0.5, Math.min(1.35, 0.4 + (0.6 * last.gained) / Math.max(1, last.goal))) : 1;
  w.goal = Math.max(3, Math.round((GOALS[Math.min(3, night)]! * crowdFactor(w.crabs.length) * w.settings.nightSec * form) / 300));
  // Après un échec, jamais plus que ce qu'on vient de manquer : c'est promis à l'écran.
  if (last && last.gained < last.goal) w.goal = Math.max(3, Math.min(w.goal, Math.round(last.goal * 0.9)));
  w.alarm = 0;
  w.patrolAt = 0;
  w.patches = [];
  w.grabs = [];
  w.sight = w.event === "panne" ? 0.8 : w.event === "orage" ? 0.85 : 1;
  w.vigilance = { distraits: 0.7, normaux: 1, mefiants: 1.35 }[w.settings.crowd] * [0.85, 1.2, 1.35][zone]!;
  w.nextShow = w.tick + 20 * TICK_RATE;
  w.broken.fill(0);
  w.grid = walkable(w.city, w.broken);

  const spawned = spawnProps(w.city, night, w.crabs.length, w.event === "braderie");
  w.props = spawned.map((s) => ({ k: s.k, x: s.x, y: s.y, dir: s.dir, st: PropSt.Rest, on: 0, guest: -1, cool: 0 }));
  w.homes = spawned.map((s) => ({ x: s.x, y: s.y }));

  // Les humains, répartis dans les quartiers ouverts, plus nombreux dans le dernier.
  w.humans = [];
  const crowd = crowdOf(w);
  crowd.forEach((k, i) => {
    // Un humain sur deux reste sur le chemin du retour : rentrer chargé doit rester une aventure.
    const z = zone > 0 && i % 2 === 0 ? w.rng.int(zone) : zone;
    const spots = w.city.pois.filter((p) => p.zone === z && p.y > ZONES[z]![0] + 4);
    const apart = spots.filter((p) => w.humans.every((h) => Math.hypot(h.x - p.x, h.y - p.y) > 2.2));
    const p = w.rng.pick(apart.length ? apart : spots);
    const h = newHuman(k, p.x, p.y, p.dir, w.crabs.length);
    h.until = 60 + w.rng.int(300);
    w.humans.push(h);
  });
  // Dormeurs : un par canapé, un par taxi.
  w.props.forEach((p, n) => {
    if (!PROPS[p.k]!.sleeper || w.humans.length >= MAX_HUMANS - 3) return;
    const h = newHuman(Hk.Passant, p.x, p.y, p.dir, w.crabs.length);
    h.st = Hs.Sleep;
    h.prop = n;
    p.guest = w.humans.length;
    w.humans.push(h);
  });
  while (w.humans.length < MAX_HUMANS) {
    const h = newHuman(Hk.Vigile, 0, w.limit, 0, w.crabs.length);
    h.st = Hs.Gone;
    w.humans.push(h);
  }
  w.hist.fill(0);
  for (let t = 0; t < HIST; t++) record(w, t);

  // Un objet que l'équipe pourra porter cette nuit, en gagnant au plus un niveau. La dernière, un gros : sinon,
  // le doubler n'intéresse personne.
  const reach = Math.min([2, 4, 5][zone]!, w.level + 1 + (w.crabs.length > 1 ? 1 : 0));
  const fit = w.props.map((p) => p.k).filter((k) => PROPS[k]!.size <= reach);
  const top = Math.max(...fit.map((k) => PROPS[k]!.size)) - (zone < 2 ? 1 : 0);
  const wanted = fit.filter((k) => PROPS[k]!.size >= top);
  w.whim = wanted.length ? w.rng.pick(wanted) : w.props[0]!.k;
  w.whimDone = false;

  for (const c of w.crabs) {
    const a = (c.slot / w.crabs.length) * Math.PI * 2 + 0.6;
    Object.assign(c, { x: NEST.x + Math.cos(a) * 1.4, y: NEST.y + Math.sin(a) * 1.2, vx: 0, vy: 0, st: CrabSt.Free, shell: -1, duck: 0, cd: 0, boost: 0, fly: 0, soaped: hasMue(c.mues, "savon"), peak: 0 });
  }
  w.offers = w.crabs.map(() => []);
  w.picks = w.crabs.map(() => 0);
  w.dirty = true;
}

const record = (w: World, t: number): void => {
  const at = (t % HIST) * MAX_HUMANS * 4;
  w.humans.forEach((h, i) => {
    w.hist[at + i * 4] = h.x;
    w.hist[at + i * 4 + 1] = h.y;
    w.hist[at + i * 4 + 2] = h.dir;
    w.hist[at + i * 4 + 3] = h.st;
  });
};

/** Ce que voit un crabe du reste du monde, côté serveur. */
function envFor(w: World, c: CrabFull): CrabEnv {
  return {
    city: w.city,
    broken: w.broken,
    limit: w.limit,
    level: w.level,
    props: w.props,
    exit: w.night > 0 && !w.crabs.some((o) => o !== c && o.shell >= 0 && !o.away && Math.hypot(o.x - c.x, o.y - c.y) < HELP_RANGE) ? w.city.exits[Math.min(2, w.night) - 1]! : null,
    resting: w.phase !== Phase.Night,
    others: (slot, prop) => w.crabs.reduce((n, o) => n + (o.slot !== slot && o.shell === prop && !o.away ? 1 : 0), 0),
    helpers: (slot, x, y) => w.crabs.reduce((n, o) => n + (o.slot !== slot && !o.away && o.st === CrabSt.Free && o.shell < 0 && Math.hypot(o.x - x, o.y - y) < HELP_RANGE ? 1 : 0), 0),
    pull: (slot, prop) => {
      const sum = { x: 0, y: 0 };
      for (const o of w.crabs) if (o.slot !== slot && o.shell === prop && !o.away) (sum.x += o.wish.x), (sum.y += o.wish.y);
      return sum;
    },
    emit: (e) => onCrab(w, c, e),
  };
}

/** Un geste d'un joueur, avec ses conséquences sur le monde. */
export function playInput(w: World, slot: number, inp: Input, view: number): void {
  const c = w.crabs[slot]!;
  c.view = view;
  c.silent = 0;
  if (c.away) c.away = false;
  if (w.phase === Phase.Moult && inp.choice && !w.picks[slot]) choose(w, slot, inp.choice - 1);
  const moving = inp.b & 1 && !(inp.b & 4);
  const a = (inp.dir / 256) * Math.PI * 2;
  c.wish = moving ? { x: Math.cos(a), y: Math.sin(a) } : { x: 0, y: 0 };
  const shell = c.shell;
  const p = shell >= 0 ? w.props[shell]! : null;
  const n = p ? 1 + w.crabs.reduce((k, o) => k + (o !== c && o.shell === shell && !o.away ? 1 : 0), 0) : 1;
  const x0 = c.x;
  const y0 = c.y;
  stepCrab(c, inp, envFor(w, c));
  const step = Math.hypot(c.x - x0, c.y - y0);
  c.tally.metres += Math.min(0.5, step);
  if (c.shell === shell && p && p.st === PropSt.Worn) {
    // À plusieurs dessous, chacun ne déplace l'objet que de sa part.
    p.x += (c.x - x0) / n;
    p.y += (c.y - y0) / n;
    if (step > 0.004) p.dir = c.face;
    if (n > 1) for (const o of w.crabs) if (o.shell === shell) (o.x = p.x), (o.y = p.y);
    if (c.boost > 0 && c.boostK === 2) knockAround(w, c, 1.5);
  }
  c.peak = Math.max(c.peak, Math.hypot(c.vx, c.vy));
  c.nap = w.phase === Phase.Night && (w.gained >= w.goal || w.phaseEnd - w.tick < 45 * TICK_RATE) && c.duck && c.shell < 0 && Math.hypot(c.x - NEST.x, c.y - NEST.y) < NEST.r + 1.5 ? c.nap + 1 : 0;
}

function knockAround(w: World, c: CrabFull, range: number): void {
  w.humans.forEach((h, i) => {
    if (h.st === Hs.Down || h.st === Hs.Guest || h.st === Hs.Gone || (h.prop === c.shell && h.prop >= 0) || Math.hypot(h.x - c.x, h.y - c.y) > range) return;
    w.emit({ e: "knock", h: i, n: c.slot });
    c.tally.tripped++;
    tumble(w, i, 150);
  });
}

function onCrab(w: World, c: CrabFull, e: CrabEvent): void {
  const p = e.e === "dive" || e.e === "crush" || e.e === "pinch" || e.e === "bump" || e.e === "signal" ? null : w.props[e.n];
  switch (e.e) {
    case "enter":
      if (!p) return;
      p.st = PropSt.Worn;
      // Le serveur a pu voir l'objet ailleurs : il fait foi.
      c.x = p.x;
      c.y = p.y;
      break;
    case "dive":
      // On sort d'un égout sans avoir pu regarder autour de soi : quelques secondes pour se repérer.
      c.mercy = Math.max(c.mercy, SURFACE_TICKS);
      break;
    case "leave":
      if (!p) return;
      if (p.st === PropSt.Taken) {
        // Un objet qui pond un crabe : l'humain qui le portait en tombe à la renverse.
        const i = w.humans.findIndex((h) => h.st === Hs.Carry && h.prop === e.n);
        if (i >= 0) {
          release(w, i);
          p.st = PropSt.Rest;
          tumble(w, i, 80);
        }
      } else if (!w.crabs.some((o) => o !== c && o.shell === e.n)) p.st = PropSt.Rest;
      break;
    case "home":
      if (p) deliver(w, c, e.n);
      break;
    case "power":
      if (p) power(w, c, e.n);
      break;
    case "pinch":
      pinch(w, c);
      break;
    case "crush":
      if (w.broken[e.n]) return;
      w.broken[e.n] = 1;
      w.grid = walkable(w.city, w.broken);
      noise(w, c.x, c.y, 12, 1);
      w.stir(3);
      break;
  }
  w.emit({ e: e.e, h: c.slot, n: e.n });
}

/** À cette distance d'un objet, un équipier compte déjà comme porteur. */
export const HELP_RANGE = 4;

export function familiesFor(w: Pick<World, "whim" | "whimDone">, k: number, guest: boolean, mues: number): number {
  let n = FAMILIES[PROPS[k]!.size]! * (k === w.whim && !w.whimDone ? 2 : 1);
  if (hasMue(mues, "deco")) n = Math.round(n * 1.34);
  if (guest) n += GUEST_FAMILIES * (hasMue(mues, "guide") ? 3 : 1);
  return n;
}

function deliver(w: World, c: CrabFull, n: number): void {
  const p = w.props[n]!;
  const crew = w.crabs.filter((o) => o === c || o.shell === n);
  const guest = p.guest;
  // Les améliorations de tous ceux qui portent comptent, peu importe qui arrive le premier.
  const gain = familiesFor(w, p.k, guest >= 0, crew.reduce((m, o) => m | o.mues, 0));
  if (p.k === w.whim) w.whimDone = true;
  p.st = PropSt.Home;
  p.on = 0;
  if (guest >= 0) {
    const h = w.humans[guest]!;
    h.prop = -1;
    setState(h, Hs.Guest);
    h.x = NEST.x + w.rng.range(-4.5, 4.5);
    h.y = NEST.y - 1.6 + w.rng.range(-0.5, 0.5);
    h.dir = -Math.PI / 2;
    p.guest = -1;
    for (const o of crew) o.tally.guests++;
  }
  for (const o of crew) {
    o.shell = -1;
    o.st = CrabSt.Free;
    o.tally.objects++;
    // Rapporté à plusieurs, partagé : la somme des joueurs fait le total.
    o.tally.families += Math.floor(gain / crew.length) + (o === c ? gain % crew.length : 0);
    if (o.tally.biggest < 0 || PROPS[p.k]!.size > PROPS[o.tally.biggest]!.size) o.tally.biggest = p.k;
  }
  w.loot.push({ k: p.k, by: c.slot, night: w.night, guest: guest >= 0, gain });
  w.total += gain;
  w.gained += gain;
  while (w.level < MAX_LEVEL && w.total >= levelAt(w.level + 1, w.crabs.length)) {
    w.level++;
    w.emit({ e: "grow", h: c.slot, n: w.level });
  }
  w.dirty = true;
}

/** Humains touchés par un pouvoir : à portée, et capables de réagir. */
function within(w: World, x: number, y: number, r: number, run: (h: Human, i: number) => void): void {
  w.humans.forEach((h, i) => {
    if (h.st === Hs.Gone || h.st === Hs.Guest || h.st === Hs.Sleep || h.st === Hs.Cabin || h.st === Hs.Down || (h.st === Hs.Sit && h.prop >= 0)) return;
    if (Math.hypot(h.x - x, h.y - y) <= r) run(h, i);
  });
}

function power(w: World, c: CrabFull, n: number): void {
  const p = w.props[n]!;
  const def = PROPS[p.k]!;
  const { range, lasts } = POWERS[def.power];
  switch (def.power) {
    case "clang":
      noise(w, p.x, p.y, range, 3);
      break;
    case "danse":
      p.on = lasts;
      within(w, p.x, p.y, range, (h, i) => {
        release(w, i);
        setState(h, Hs.Dance, lasts);
        h.gauge.fill(0);
      });
      break;
    case "charme":
      p.on = lasts;
      within(w, p.x, p.y, range, (h, i) => {
        if (h.k === Hk.Chien) return;
        release(w, i);
        setState(h, Hs.Charm);
        h.prop = n;
        h.gauge.fill(0);
      });
      break;
    case "flash":
      within(w, p.x, p.y, range, (h, i) => {
        release(w, i);
        setState(h, Hs.Blind, lasts);
        h.gauge.fill(0);
      });
      break;
    case "fumee":
      addPatch(w, { k: 1, x: p.x, y: p.y, t: lasts, uses: 99, by: c.slot });
      break;
    case "flaque":
      // Qui est déjà dessus glisse aussitôt.
      within(w, p.x, p.y, 1.9, (_h, i) => {
        w.emit({ e: "slip", h: i, n: 0 });
        c.tally.tripped++;
        tumble(w, i, 140);
      });
      addPatch(w, { k: 0, x: p.x, y: p.y, t: lasts, uses: 2, by: c.slot });
      break;
    case "jet":
      addPatch(w, { k: 1, x: p.x, y: p.y, t: 90, uses: 99, by: c.slot });
      break;
    case "essorage":
      noise(w, p.x, p.y, 9, 1);
      break;
  }
}

function addPatch(w: World, p: Patch): void {
  if (w.patches.length >= 10) w.patches.shift();
  w.patches.push(p);
}

/** Pincer une cheville : jugé là où le joueur voyait l'humain. */
function pinch(w: World, c: CrabFull): void {
  const big = hasMue(c.mues, "pince");
  const reach = (big ? 2.1 : 1.35) + crabRadius(w.level);
  const tick = Math.max(0, w.tick - 45, Math.min(w.tick, c.view)) % HIST;
  let best = -1;
  let bestD = reach;
  w.humans.forEach((h, i) => {
    if (h.st === Hs.Gone || h.st === Hs.Guest || h.st === Hs.Hop || h.st === Hs.Cabin) return;
    const at = (tick * MAX_HUMANS + i) * 4;
    const d = Math.min(Math.hypot(w.hist[at]! - c.x, w.hist[at + 1]! - c.y), Math.hypot(h.x - c.x, h.y - c.y) + 0.3);
    if (d < bestD) {
      best = i;
      bestD = d;
    }
  });
  if (best < 0) return;
  const h = w.humans[best]!;
  if (h.st === Hs.Down) return;
  const sleeper = h.st === Hs.Sleep;
  release(w, best);
  setState(h, h.k === Hk.Chien ? Hs.Flee : Hs.Hop, h.k === Hk.Chien ? 240 : big ? 330 : 165);
  if (h.k === Hk.Chien) h.goal = { ...h.home };
  if (sleeper) {
    h.y -= 1.2;
    resolve(w.city, h, 0.34, w.limit, w.broken);
  }
  h.target = c.slot;
  c.tally.pinched++;
  w.grabs = w.grabs.filter((g) => g.h !== best);
  w.emit({ e: "pinched", h: best, n: c.slot });
}

function kickProp(w: World, i: number, n: number): void {
  const h = w.humans[i]!;
  const p = w.props[n]!;
  const a = Math.atan2(p.y - h.y, p.x - h.x) + w.rng.range(-0.35, 0.35);
  const c = w.crabs.find((o) => o.shell === n);
  if (c) {
    c.boost = 48;
    c.boostK = 1;
    c.boostDir = a;
  } else {
    // Un ballon vide roule et s'arrête un peu plus loin.
    for (let k = 0; k < 14; k++) {
      p.x += Math.cos(a) * 0.42;
      p.y += Math.sin(a) * 0.42;
      if (resolve(w.city, p, 0.36, w.limit, w.broken)) break;
    }
  }
  w.emit({ e: "kick", h: i, n });
}

/** La main s'est refermée : a-t-elle pris quelque chose, vu de l'écran du joueur ? */
function judgeGrabs(w: World): void {
  for (let k = w.grabs.length - 1; k >= 0; k--) {
    const g = w.grabs[k]!;
    const c = w.crabs[g.slot]!;
    if (c.view < g.tick && w.tick < g.tick + GRAB_WAIT && !c.away) continue;
    w.grabs.splice(k, 1);
    const h = w.humans[g.h]!;
    const r = c.shell >= 0 ? PROPS[w.props[c.shell]!.k]!.r * 0.7 : crabRadius(w.level);
    const dx = g.tx - g.x;
    const dy = g.ty - g.y;
    const t = Math.max(0, Math.min(1, ((c.x - g.x) * dx + (c.y - g.y) * dy) / (dx * dx + dy * dy || 1)));
    if (c.st === CrabSt.Flung || Math.hypot(g.x + dx * t - c.x, g.y + dy * t - c.y) > 0.55 + r) {
      w.emit({ e: "miss", h: g.h, n: g.slot });
      tumble(w, g.h, 105);
      continue;
    }
    if (c.soaped) {
      c.soaped = false;
      w.emit({ e: "slippery", h: g.h, n: g.slot });
      tumble(w, g.h, 120);
      continue;
    }
    h.gauge.fill(0);
    fling(w, c, g.h);
  }
}

function fling(w: World, c: CrabFull, i: number): void {
  const h = w.humans[i]!;
  const n = c.shell;
  if (n >= 0) w.props[n]!.cool = c.cd;
  c.cd = 0;
  w.emit({ e: "caught", h: i, n: c.slot });
  c.tally.flung++;
  c.mercy = MERCY_TICKS;
  const quick = hasMue(c.mues, "ricochet");
  c.shell = -1;
  c.st = CrabSt.Flung;
  c.duck = c.boost = 0;
  c.vx = c.vy = 0;
  c.fly = quick ? 75 : 170;
  c.flyFrom = { x: h.x, y: h.y };
  c.flyTo = quick ? { x: h.x * 0.6, y: Math.max(1.5, h.y * 0.45) } : { x: w.rng.range(-5, 5), y: -2.4 };
  if (quick) resolve(w.city, c.flyTo, 0.5, w.limit, w.broken);
  w.stir(4);
  setState(h, Hs.Idle, 110);
  if (n < 0) return;
  const p = w.props[n]!;
  if (w.crabs.some((o) => o.shell === n)) return;
  p.st = PropSt.Rest;
  p.x = h.x + Math.cos(h.dir) * 0.8;
  p.y = h.y + Math.sin(h.dir) * 0.8;
  resolve(w.city, p, PROPS[p.k]!.r * 0.8, w.limit, w.broken);
  // Fier de lui, il rapporte l'objet à sa place, s'il peut le porter.
  if (PROPS[p.k]!.size <= 4 && p.guest < 0) {
    setState(h, Hs.Carry, 1500);
    h.prop = n;
    p.st = PropSt.Taken;
    h.goal = { x: w.homes[n]!.x, y: w.homes[n]!.y };
  }
}

function choose(w: World, slot: number, k: number): void {
  const mue = w.offers[slot]![k];
  if (mue === undefined) return;
  w.picks[slot] = k + 1;
  w.crabs[slot]!.mues |= 1 << mue;
  w.dirty = true;
  if (w.crabs.every((c) => c.away || w.picks[c.slot])) w.phaseEnd = Math.min(w.phaseEnd, w.tick + 150);
}

function endNight(w: World): void {
  w.results.push({ gained: w.gained, goal: w.goal });
  w.emit({ e: "dawn", h: 0, n: w.night });
  for (const c of w.crabs) Object.assign(c, { st: CrabSt.Free, shell: -1, boost: 0, fly: 0, duck: 0 });
  for (const h of w.humans) if (h.st !== Hs.Guest) setState(h, Hs.Gone);
  for (const p of w.props) {
    p.guest = -1;
    if (p.st !== PropSt.Home) p.st = PropSt.Rest;
  }
  w.grabs = [];
  w.patches = [];
  if (w.night + 1 >= w.settings.nights) {
    w.phase = Phase.Over;
    w.dirty = true;
    return;
  }
  w.phase = Phase.Moult;
  w.phaseEnd = w.tick + (w.crabs.length > 1 ? MOULT_TICKS : MOULT_ALONE);
  for (const c of w.crabs) {
    const a = (c.slot / w.crabs.length) * Math.PI * 2 + 0.6;
    c.x = NEST.x + Math.cos(a) * 1.4;
    c.y = NEST.y + Math.sin(a) * 1.2;
    const free = w.rng.shuffle(MUES.map((_, k) => k).filter((k) => !(c.mues & (1 << k)) && (k !== mueIndex("haltere") || w.night < 2)));
    w.offers[c.slot] = free.slice(0, 3);
    w.picks[c.slot] = 0;
  }
  w.dirty = true;
}

/** Un tick du monde, une fois les gestes des joueurs joués. */
export function stepWorld(w: World): void {
  w.tick++;
  if (w.phase === Phase.Over) return;
  for (const c of w.crabs) {
    c.silent++;
    if (c.mercy > 0) c.mercy--;
    // Plus de nouvelles : il se tasse dans sa coquille, et ne freine personne.
    if (c.silent > 90) {
      c.duck = 1;
      c.vx = c.vy = 0;
      c.wish = { x: 0, y: 0 };
    }
    if (c.silent > 600 && !c.away) {
      c.away = true;
      w.dirty = true;
    }
    if (c.fly > 0 && --c.fly === 0) {
      c.st = CrabSt.Free;
      c.x = c.flyTo.x;
      c.y = c.flyTo.y;
      w.emit({ e: "splash", h: c.slot, n: 0 });
    }
    if (c.st === CrabSt.Carried && c.shell >= 0) {
      c.x = w.props[c.shell]!.x;
      c.y = w.props[c.shell]!.y;
    }
  }
  if (w.phase === Phase.Moult) {
    if (w.tick < w.phaseEnd) return;
    for (const c of w.crabs) if (!w.picks[c.slot] && w.offers[c.slot]!.length) choose(w, c.slot, w.rng.int(w.offers[c.slot]!.length));
    startNight(w, w.night + 1);
    return;
  }

  w.paths = 0;
  for (const p of w.props) {
    if (p.on > 0) p.on--;
    if (p.cool > 0) p.cool--;
  }
  for (let k = w.patches.length - 1; k >= 0; k--) if (--w.patches[k]!.t <= 0) w.patches.splice(k, 1);
  for (let i = 0; i < w.humans.length; i++) {
    stepHuman(w, i);
    const h = w.humans[i]!;
    if (h.st === Hs.Grab && h.t >= h.until && !w.grabs.some((g) => g.h === i)) {
      if (h.t === h.until) {
        // La fente part tout droit : un pas de côté suffit à l'éviter.
        const x = h.x;
        const y = h.y;
        h.x += Math.cos(h.dir) * LUNGE;
        h.y += Math.sin(h.dir) * LUNGE;
        resolve(w.city, h, 0.3, w.limit, w.broken);
        w.grabs.push({ h: i, slot: h.target, tick: w.tick, x, y, tx: h.x + Math.cos(h.dir) * 0.35, ty: h.y + Math.sin(h.dir) * 0.35 });
      } else setState(h, Hs.Idle, 60);
    }
  }
  record(w, w.tick);
  judgeGrabs(w);
  if (w.tick % 6 === 0) perceive(w, 6);
  if (w.tick % 90 === 0) restock(w);
  if (w.tick % 60 === 0) {
    w.alarm = Math.max(0, w.alarm - 0.45);
    shows(w);
    patrol(w);
  }
  // Objectif atteint et tout le monde couché : on ne fait pas attendre l'aube.
  if (w.phaseEnd - w.tick > 60 && w.crabs.some((c) => !c.away) && w.crabs.every((c) => c.away || c.nap > NAP_TICKS)) w.phaseEnd = w.tick + 60;
  if (w.tick >= w.phaseEnd) endNight(w);
}

/**
 * La rue se regarnit : à six, un quartier est vide en trois minutes. Quand il reste moins d'objets portables
 * que de crabes, à peu près, un nouveau apparaît, loin de tout le monde.
 */
function restock(w: World): void {
  const top = w.level + 1;
  const left = w.props.reduce((n, p) => n + (p.st === PropSt.Rest && PROPS[p.k]!.size <= top ? 1 : 0), 0);
  if (left >= 3 + w.crabs.length) return;
  const n = w.props.findIndex((p) => p.st === PropSt.Home);
  if (n < 0) return;
  // Des petites choses surtout : les grosses prises restent celles qu'on a repérées au début de la nuit.
  const zone = w.rng.int(Math.min(2, w.night) + 1);
  const size = Math.max(1, Math.min(zone + 2, w.level) - w.rng.weighted([2, 3, 2]));
  const kinds = PROPS.map((_, k) => k).filter((k) => PROPS[k]!.size === size && !PROPS[k]!.sleeper);
  const k = w.rng.pick(kinds);
  const r = PROPS[k]!.r;
  for (let t = 0; t < 12; t++) {
    const s = w.rng.pick(w.city.spots[zone]!);
    if (w.crabs.some((c) => Math.hypot(c.x - s.x, c.y - s.y) < 14) || w.humans.some((h) => Math.hypot(h.x - s.x, h.y - s.y) < r + 0.8)) continue;
    if (!roomy(w.city, s.x, s.y, r) || w.props.some((p) => p.st !== PropSt.Home && Math.hypot(p.x - s.x, p.y - s.y) < r + PROPS[p.k]!.r + 0.35)) continue;
    w.props[n] = { k, x: s.x, y: s.y, dir: s.dir, st: PropSt.Rest, on: 0, guest: -1, cool: 0 };
    w.homes[n] = { x: s.x, y: s.y };
    return;
  }
}

/** Rendez-vous de la nuit : le tonnerre qui éclaire tout, la fanfare qui fait danser. */
function shows(w: World): void {
  if (w.event !== "orage" && w.event !== "fete") return;
  if (w.event === "orage") {
    const since = w.tick - w.nextShow;
    // L'éclair double la portée des regards une seconde ; le ciel gronde deux secondes avant.
    w.sight = since >= 120 && since < 180 ? 1.6 : 0.85;
    if (since === 0 || (since > 0 && since < 60)) w.emit({ e: "thunder", h: 0, n: 0 });
    if (since >= 180) w.nextShow = w.tick + (12 + w.rng.int(8)) * TICK_RATE;
    return;
  }
  if (w.tick < w.nextShow) return;
  w.nextShow = w.tick + (26 + w.rng.int(10)) * TICK_RATE;
  w.emit({ e: "music", h: 0, n: 0 });
  w.humans.forEach((h, i) => {
    if (h.st > Hs.Inspect && h.st !== Hs.Search && h.st !== Hs.Watch) return;
    if (h.st === Hs.Sit && h.prop >= 0) return;
    release(w, i);
    setState(h, Hs.Dance, 420);
    h.gauge.fill(0);
  });
}

/** Trop de vacarme : une patrouille arrive par le nord. */
function patrol(w: World): void {
  if (w.alarm < 55 || w.tick < w.patrolAt) return;
  const h = w.humans.find((x) => x.st === Hs.Gone);
  if (!h) return;
  w.patrolAt = w.tick + 50 * TICK_RATE;
  w.alarm -= 25;
  const spawn = w.city.pois.filter((p) => p.y < w.limit && p.y > w.limit - 9);
  const p = spawn.length ? w.rng.pick(spawn) : { x: 0, y: w.limit - 2 };
  h.k = Hk.Vigile;
  h.x = p.x;
  h.y = p.y;
  h.gauge.fill(0);
  setState(h, Hs.Search, 1200);
  const c = w.rng.pick(w.crabs);
  h.goal = { x: c.x + w.rng.range(-6, 6), y: Math.max(11, c.y + w.rng.range(-4, 4)) };
  w.emit({ e: "patrol", h: w.humans.indexOf(h), n: 0 });
}

/** Titres de fin : des faits, pas des blagues. Chacun en reçoit un. */
export function titlesOf(crabs: readonly { slot: number; tally: Tally }[]): string[] {
  const out = crabs.map(() => "");
  const award = (score: (t: Tally) => number, text: (t: Tally) => string, min = 1) => {
    const best = crabs.filter((c) => !out[c.slot] && score(c.tally) >= min).sort((a, b) => score(b.tally) - score(a.tally))[0];
    if (best && crabs.every((c) => score(c.tally) <= score(best.tally))) out[best.slot] = text(best.tally);
  };
  award((t) => t.guests, (t) => `${t.guests} passagers ramenés`, 2);
  award((t) => t.flung, (t) => `Attrapé ${t.flung} fois`, 4);
  award((t) => t.tripped, (t) => `${t.tripped} personnes mises à terre`, 3);
  award((t) => t.pinched, (t) => `${t.pinched} personnes pincées`, 3);
  award((t) => t.carried, (t) => `Déplacé ${t.carried} fois avec son objet`, 2);
  if (crabs.length > 1) award((t) => t.families, (t) => `Meilleur voleur : ${t.families} de butin`);
  award((t) => t.metres, (t) => `${Math.round(t.metres)} mètres parcourus`, 300);
  crabs.forEach((c) => (out[c.slot] ||= `${c.tally.objects} objet${c.tally.objects > 1 ? "s" : ""} volé${c.tally.objects > 1 ? "s" : ""}`));
  return out;
}

export const zoneOf = (y: number): number => zoneAt(y);
export const insideCity = (x: number): boolean => Math.abs(x) <= HALF_W;
export { DT };
