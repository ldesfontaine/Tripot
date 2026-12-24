import { FINE, St, Team, aimOf, jobTicks, norm, type Body } from "./body.js";
import { CLASSES } from "./classes.js";
import { EXITS, exitCode } from "./exits.js";
import { facesOf, ledsOf, openness, type Lock, type Spot3 } from "./locks.js";
import { LIT, type Torch } from "./light.js";
import { MAP_IDS } from "./maps.js";
import { PROPS } from "./props.js";
import { Rng } from "./rng.js";
import { ANG, LOW, type Thing } from "./space.js";
import { FEEL, MAX_ACTORS, MAX_PRIZES, MAX_THINGS, Phase, Prize, To, canSee, eyed, heldBy, litOf, pointsOfView, techie, type Actor, type GameEvent, type World } from "./sim.js";
import type { Row } from "../../net/rows.js";

/*
 * Ce que chaque joueur a le droit de savoir, en entiers.
 *  - Secret : la table d'un joueur ne contient que les adversaires qu'il voit (lumière, vue directe). Un voleur
 *    dans le noir n'y est pas ; déguisé et éclairé, il y est une ligne d'objet
 *    comme les autres, à une place tirée au sort ; s'il bouge sans être vu, rien ne part. Un tricheur qui lirait
 *    ces messages n'en saurait pas plus que quelqu'un qui regarde l'écran.
 */

export const EVENT_NAMES: readonly GameEvent["e"][] = [
  "jump", "land", "slide", "swap", "reveal", "nope", "fire", "empty", "reload", "work", "flare", "charge", "pulse", "torch", "drop",
  "vault", "climb", "push", "toss", "gate", "alert", "ready", "opened", "found", "shot", "swing", "hit", "down", "back", "stolen", "taken", "dropped", "home", "out", "noise", "switch", "cut", "smash", "event", "train", "slip", "pick", "fade", "own",
];


// --- Table d'entiers ---------------------------------------------------------------------------------

/** Plus de places que d'objets : la place d'un nouveau venu ne dit rien. */
export const SLOTS = MAX_THINGS + MAX_ACTORS + 22;
export const MAX_GLOWS = 8;
export const MAX_TORCHES = 6;
export const AT_SELF = 1;
/** Ce que je suis seul à savoir de moi : protection, retour, tâche, classes choisies, lumière reçue. */
export const AT_MORE = 2;
export const AT_LAMPS = 3;
/** Portes, grilles et volets, tels que je les ai vus la dernière fois : deux bits chacun. */
export const AT_GATES = 4;
/** Les objets de la manche : place, état, où ils sont tombés, ce que je sais de la vitrine (`Look`). */
export const AT_PRIZES = 5;
/** Voyants de chaque serrure, tels que je les ai vus la dernière fois : les vitrines, puis les sorties. */
export const AT_LOCKS = 6;
export const AT_ACTORS = 7;
export const AT_THINGS = AT_ACTORS + MAX_ACTORS;
export const AT_GLOWS = AT_THINGS + SLOTS;
export const AT_TORCHES = AT_GLOWS + MAX_GLOWS;
export const ROWS = AT_TORCHES + MAX_TORCHES;
export const PRIZE_W = 7;
export const PRIZES_W = MAX_PRIZES * PRIZE_W;
export const LOCKS = MAX_PRIZES + EXITS;
/** Ce qu'un joueur sait d'une vitrine : rien encore, pleine, vide. Dernier nombre de sa ligne, au-dessus du bit « un vigile l'a touché, il repart ». */
export const Look = { Unknown: 0, Full: 1, Bare: 2 } as const;
export const lookOf = (v: number): number => v >> 1;
const SELF_W = 31;
const MORE_W = 9;
/** Douze passages par nombre ; le casino en a 37. */
export const PER = 12;
export const GATES_W = 4;
const LAMPS_W = 4;
const ACTOR_W = 15;
const THING_W = 5;
const TORCH_W = 7;
export { ANG, LOW, norm };
const q = (v: number, k: number): number => Math.round(v * k);
const zeros = (n: number): number[] => new Array<number>(n).fill(0);

const selfRow = (a: Actor): number[] => {
  const b = a.body;
  return [
    q(b.x, FINE), q(b.y, FINE), q(b.z, FINE), q(b.vx, FINE), q(b.vy, FINE), q(b.vz, FINE), q(norm(b.face), FINE), b.st, b.t, b.k + 1, q(norm(b.pdir), FINE), b.duck, b.ground, b.late, b.early,
    b.slow, b.cdSlide, b.cdMain, b.cdAlt, b.ammo, b.reload, Math.min(255, b.rest), b.dis, b.lamp, b.cls, b.tapUse, b.tapMain, b.prev, b.loot + 1, a.bag ? 1 : 0, Math.ceil(a.hp),
  ];
};
export function readSelf(r: Row, m: Row): Body {
  return {
    x: r[0]! / FINE, y: r[1]! / FINE, z: r[2]! / FINE, vx: r[3]! / FINE, vy: r[4]! / FINE, vz: r[5]! / FINE, face: r[6]! / FINE, st: r[7]!, t: r[8]!, k: r[9]! - 1, pdir: r[10]! / FINE, duck: r[11]!, ground: r[12]!, late: r[13]!, early: r[14]!,
    slow: r[15]!, cdSlide: r[16]!, cdMain: r[17]!, cdAlt: r[18]!, ammo: r[19]!, reload: r[20]!, rest: r[21]!, dis: r[22]!, lamp: r[23]!, cls: r[24]!, tapUse: r[25]!, tapMain: r[26]!, prev: r[27]!, loot: r[28]! - 1, lift: m[6]! / FINE, from: m[7]! / FINE, cdToss: m[8]!,
  };
}
const moreRow = (a: Actor, w: World): number[] => {
  const b = a.body;
  const busy = b.st === St.Search && b.loot >= 0;
  const task = w.jobs[a.team as 0 | 1][b.loot];
  const lock = task?.exit !== undefined ? w.bolts[task.exit] : w.prizes[task?.loot ?? -1];
  const done = !busy ? 0 : lock ? openness(lock) : a.hold / jobTicks(b.loot, b.cls, techie(task?.ticks, b.cls));
  return [a.safe, a.back, Math.round(Math.min(1, done) * 100), a.pick[0], a.pick[1], Math.min(100, Math.floor(a.lit * 100 + 1e-6)), q(b.lift, FINE), q(b.from, FINE), b.cdToss];
};

export const Flag = { Guard: 1, Away: 2, Seen: 4, Duck: 16, Air: 32, Safe: 64, Gone: 128, Lamp: 256 } as const;
const actorRow = (a: Actor, seen: boolean, held: number): number[] => {
  const b = a.body;
  const flags = (a.team === Team.Guard ? Flag.Guard : 0) | (a.away ? Flag.Away : 0) | (a.gone ? Flag.Gone : 0);
  if (!seen || a.gone) return [flags, ...zeros(ACTOR_W - 1)];
  const u = aimOf(a.aim);
  return [
    flags | Flag.Seen | (b.duck ? Flag.Duck : 0) | (b.ground ? 0 : Flag.Air) | (a.safe ? Flag.Safe : 0) | (b.lamp ? Flag.Lamp : 0), q(b.x, LOW), q(b.y, LOW), q(b.z, LOW), q(norm(b.face), ANG), b.st, b.k + 1, q(norm(b.pdir), ANG),
    held + 1, q(Math.hypot(b.vx, b.vy), 16), b.st === St.Search && b.loot >= 0 ? b.loot + 1 : 0, b.cls, q(Math.asin(Math.max(-1, Math.min(1, u.z))), ANG),
    q(b.vx, 16), q(b.vy, 16),
  ];
};
const thingRow = (t: Thing): number[] => [t.k + 1, q(t.x, LOW), q(t.y, LOW), q(t.z, LOW), q(norm(t.dir), ANG)];


const same = (a: Row, b: Row): boolean => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

// --- Ce qu'un joueur voit --------------------------------------------------------------------------------

export interface ViewerSaved {
  rng: number;
  round: number;
  slots: number[];
  ghosts: number[];
  gates: number[];
  leds: number[];
  rows: Row[];
}

/** Ce qu'un joueur a sous les yeux, ou garde en mémoire. */
export class Viewer {
  /** Lignes d'objets, par place. */
  readonly rows: Row[] = Array.from({ length: SLOTS }, () => NOTHING);
  /** Place de chaque source : objets du monde, puis acteurs déguisés. */
  private slots = new Int16Array(MAX_THINGS + MAX_ACTORS).fill(-1);
  private free: number[] = [];
  private round = -1;
  /** Souvenirs : objets vus là, et partis depuis sans qu'on le sache. */
  private ghosts: number[] = [];
  /** Dernier état vu de chaque passage : une grille ouverte dans mon dos, je ne le sais pas. */
  gates = new Uint8Array(0);
  /** Voyants de chaque serrure, tels que je les ai vus : les vitrines de la manche, puis les sorties. */
  readonly leds = new Uint8Array(LOCKS);
  /** Les mêmes objets, pour les collisions d'un vigile : il bute sur ce qu'il voit. */
  readonly known: Thing[] = Array.from({ length: SLOTS }, () => ({ k: -1, x: 0, y: 0, z: 0, dir: 0 }));

  constructor(private readonly rng: Rng) {}

  /** Ce qu'il a en tête, pour continuer ailleurs : sans cela, un vigile apprendrait ce qui a bougé dans son dos. */
  save(): ViewerSaved {
    return { rng: this.rng.s, round: this.round, slots: [...this.slots], ghosts: [...this.ghosts], gates: [...this.gates], leds: [...this.leds], rows: this.rows.map((r) => [...r]) };
  }
  load(s: ViewerSaved): this {
    this.rng.s = s.rng;
    this.round = s.round;
    this.slots.set(s.slots);
    this.ghosts = [...s.ghosts];
    this.gates = Uint8Array.from(s.gates);
    this.leds.set(s.leds);
    s.rows.forEach((r, i) => this.write(i, r));
    const taken = new Set([...s.slots, ...s.ghosts]);
    this.free = Array.from({ length: SLOTS }, (_, i) => i).filter((i) => !taken.has(i));
    return this;
  }

  private take(): number {
    const i = this.rng.int(this.free.length);
    const slot = this.free[i]!;
    this.free[i] = this.free[this.free.length - 1]!;
    this.free.pop();
    return slot;
  }

  private write(slot: number, row: Row): void {
    this.rows[slot] = row;
    const t = this.known[slot]!;
    t.k = row[0]! - 1;
    t.x = row[1]! / LOW;
    t.y = row[2]! / LOW;
    t.z = row[3]! / LOW;
    t.dir = row[4]! / ANG;
  }

  private open(w: World, guard: boolean): void {
    this.round = w.round;
    this.slots.fill(-1);
    this.ghosts = [];
    this.gates = new Uint8Array(w.def.gates.length);
    this.leds.fill(0);
    this.free = Array.from({ length: SLOTS }, (_, i) => i);
    for (let i = 0; i < SLOTS; i++) this.write(i, NOTHING);
    // Le décor ne bouge pas : tout le monde le connaît d'entrée.
    if (guard) w.things.forEach((t, i) => t.k >= 0 && this.write((this.slots[i] = this.take()), thingRow(t)));
  }

  update(w: World, a: Actor): void {
    const guard = a.team === Team.Guard;
    if (this.round !== w.round) this.open(w, guard);
    if (w.def.gates.length) this.passages(w, a);
    this.locks(w, a);
    if (!guard) {
      w.things.forEach((t, i) => {
        const slot = this.slots[i]!;
        if (t.k < 0) {
          if (slot >= 0) this.drop(i);
          return;
        }
        const row = thingRow(t);
        // Il les connaît tous, donc dans l'ordre du monde : coincé entre deux, l'ordre décide de quel côté il glisse. Un vigile, lui, ne doit rien en tirer.
        if (slot < 0) this.write((this.slots[i] = i), row);
        else if (!same(row, this.rows[slot]!)) this.write(slot, row);
      });
      return;
    }
    const eyes = pointsOfView(w, a);
    const fresh: { i: number; row: Row }[] = [];
    const visit = (i: number, t: Thing | null): void => {
      const slot = this.slots[i]!;
      const row = t && t.k >= 0 ? thingRow(t) : null;
      if (slot >= 0) {
        if (row && same(row, this.rows[slot]!)) return;
        const was = this.known[slot]!;
        if (row && Math.hypot(t!.x - was.x, t!.y - was.y, t!.z - was.z) < 1.4) {
          // Vu en train de changer : on suit.
          if (inView(w, a, eyes, t!)) this.write(slot, row);
          return;
        }
        // Parti ailleurs : le vigile garde en tête l'ancien, sans savoir que c'est le même.
        this.ghosts.push(slot);
        this.slots[i] = -1;
      }
      if (row && inView(w, a, eyes, t!)) fresh.push({ i, row });
    };
    w.things.forEach((t, i) => visit(i, t));
    for (let s = 0; s < MAX_ACTORS; s++) {
      const o = w.actors[s];
      visit(MAX_THINGS + s, o && o.team === Team.Thief && o.body.k >= 0 && o.body.st !== St.Down && !o.gone ? { k: o.body.k, x: o.body.x, y: o.body.y, z: o.body.z, dir: o.body.pdir } : null);
    }
    // Un souvenir s'efface quand on revoit la place vide.
    const gone = this.ghosts.filter((s) => inView(w, a, eyes, this.known[s]!));
    if (gone.length) {
      this.ghosts = this.ghosts.filter((s) => !gone.includes(s));
      gone.sort((p, r) => this.known[p]!.x - this.known[r]!.x || this.known[p]!.y - this.known[r]!.y);
      for (const s of gone) this.write(s, NOTHING), this.free.push(s);
    }
    // L'ordre d'arrivée ne doit rien dire non plus : on range par position avant de tirer les places.
    fresh.sort((p, r) => p.row[1]! - r.row[1]! || p.row[2]! - r.row[2]! || p.row[0]! - r.row[0]!);
    for (const f of fresh) this.write((this.slots[f.i] = this.take()), f.row);
  }

  /** Les voyants qu'il a sous les yeux. Ceux d'une vitrine vide s'allument comme les autres : ils disent qu'on l'a gardée, pas ce qu'elle contient. */
  private locks(w: World, a: Actor): void {
    let eyes: ReturnType<typeof pointsOfView> | null = null;
    const look = (i: number, l: Lock, at: Spot3): void => {
      const now = ledsOf(l);
      const d = Math.hypot(at.x - a.body.x, at.y - a.body.y, at.z - a.body.z);
      if (this.leds[i] === now || d > 20 || a.body.st === St.Down) return;
      eyes ??= pointsOfView(w, a);
      if (d < 3 || facesOf(at).some((p) => eyes!.some((e) => eyed(w, e, p.x, p.y, p.z)))) this.leds[i] = now;
    };
    w.prizes.forEach((p, i) => (p.st === Prize.Home ? look(i, p, w.def.pool[p.at]!) : (this.leds[i] = 0)));
    if (w.fled) w.bolts.forEach((l, i) => look(MAX_PRIZES + i, l, w.def.exits[i]!));
  }

  private passages(w: World, a: Actor): void {
    const eyes = pointsOfView(w, a);
    w.def.gates.forEach((g, i) => {
      if (this.gates[i] === w.gates[i]) return;
      const d = Math.hypot(g.x - a.body.x, g.y - a.body.y);
      if (d > 18 || a.body.st === St.Down) return;
      // Dessus ou dessous, on la sent sous le pied ou au bout des doigts : sans cela, l'écran ferait tomber à travers.
      if (g.kind === "trappe" && d < 2.6 && a.body.z > g.z0 - 3.8) return void (this.gates[i] = w.gates[i]!);
      // Juste devant le passage, de chaque côté : le battant lui-même arrête le regard.
      const z = g.kind === "trappe" ? (a.body.z > g.z0 - 1 ? g.z1 + 0.3 : g.z0 - 0.3) : Math.min(g.z1 - 0.15, g.z0 + 1);
      const seen = [-0.4, 0.4].some((k) => {
        const [x, y] = g.along === "x" ? [g.x, g.y + k] : [g.x + k, g.y];
        return (d < 4 || CLASSES[a.body.cls]!.night > d || litOf(w, x, y, g.z0, 1) >= LIT * 0.6) && eyes.some((p) => eyed(w, p, x, y, z));
      });
      if (seen) this.gates[i] = w.gates[i]!;
    });
  }

  private drop(i: number): void {
    const slot = this.slots[i]!;
    this.write(slot, NOTHING);
    this.slots[i] = -1;
  }

  private eyes: ReturnType<typeof pointsOfView> = [];
  private eyesAt = -1;
  /**
   * Ce joueur voit-il cet adversaire, là, à visage découvert ? Rien n'est gardé d'un instant à l'autre : tourner sur soi
   * n'additionne pas les points de vue. Le fondu contre les clignotements se fait à l'écran.
   */
  sees(w: World, a: Actor, o: Actor): boolean {
    if (a.team === o.team) return true;
    if (a.team === Team.Guard && (o.body.k >= 0 || w.phase === Phase.Brief)) return false;
    if (this.eyesAt !== w.tick) (this.eyes = pointsOfView(w, a)), (this.eyesAt = w.tick);
    return canSee(w, a, o, this.eyes);
  }
}
const NOTHING: Row = zeros(THING_W);

type Eyes = ReturnType<typeof pointsOfView>;
/** Voit-on cet objet, vrai ou faux ? La même règle de lumière et de distance que pour un corps, un étage plus haut compris. */
function inView(w: World, a: Actor, eyes: Eyes, t: Thing): boolean {
  const def = PROPS[t.k];
  if (!def) return false;
  if (!eyes.some((p) => eyed(w, p, t.x, t.y, t.z + def.h * 0.9) || eyed(w, p, t.x, t.y, t.z + def.h * 0.35))) return false;
  return Math.hypot(t.x - a.body.x, t.y - a.body.y, t.z - a.body.z) < FEEL || litOf(w, t.x, t.y, t.z, def.h) >= LIT;
}
/**
 * Le faisceau d'une torche se voit de loin, même quand son porteur est caché : distance de son premier point visible,
 * -1 si rien n'en dépasse. C'est de là que part ce qu'on envoie.
 */
function beamFrom(w: World, eyes: Eyes, t: Torch): number {
  const cp = Math.cos(t.pitch);
  const [ux, uy, uz] = [Math.cos(t.yaw) * cp, Math.sin(t.yaw) * cp, Math.sin(t.pitch)];
  const far = Math.min(t.range * 0.8, w.space.ray(t.x, t.y, t.z, t.x + ux * t.range, t.y + uy * t.range, t.z + uz * t.range, true) - 0.1);
  const seen = (d: number): boolean => eyes.some((p) => eyed(w, p, t.x + ux * d, t.y + uy * d, t.z + uz * d));
  for (let d = BEAM_STEP; d <= far; d += BEAM_STEP) {
    if (!seen(d)) continue;
    // Son bord, à vingt centimètres près : le départ du faisceau glisse le long du mur au lieu d'avancer par bonds.
    let [hid, clear] = [d - BEAM_STEP, d];
    for (let k = 0; k < 3; k++) {
      const m = (hid + clear) / 2;
      if (seen(m)) clear = m;
      else hid = m;
    }
    return clear;
  }
  return -1;
}
const BEAM_STEP = 1.5;

/** Un bruit dont on ne voit pas l'auteur : une direction au huitième de tour, une distance par palier, un étage. */
const FAR = [3, 7, 13, 21] as const;
export function heardAt(a: { x: number; y: number; z: number }, at: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  const d = Math.hypot(at.x - a.x, at.y - a.y);
  const r = d < 5 ? FAR[0] : d < 10 ? FAR[1] : d < 17 ? FAR[2] : FAR[3];
  const step = Math.PI / 4;
  const dir = Math.round(Math.atan2(at.y - a.y, at.x - a.x) / step) * step;
  // Le résultat ne garde rien de la place exacte, pas même par différence avec la mienne.
  return { x: a.x + Math.cos(dir) * r, y: a.y + Math.sin(dir) * r, z: a.z + Math.round((at.z - a.z) / 3.4) * 3.4 };
}
const HEARING = 26;

export function rowsFor(w: World, slot: number, viewer: Viewer): Row[] {
  const me = slot >= 0 ? w.actors[slot]! : w.actors.find((a) => a.team === Team.Thief)!;
  viewer.update(w, me);
  const out: Row[] = new Array<Row>(ROWS);
  out[0] = [
    w.phase, w.phaseEnd, w.round, MAP_IDS.indexOf(w.def.id) * 2 + (w.small ? 1 : 0), exitCode(w), w.lives, w.eventOn, w.eventEnd, w.actors.length, w.cut ? 1 : 0, w.settings.rounds, w.humans, w.livesMax, w.tick >= w.cutAt ? 1 : 0,
  ];
  // Où est un objet porté ne se dit pas : on le voit, ou pas. Une vitrine qu'aucun voleur n'a vue leur est inconnue, pleine ou vide : la même ligne.
  const ours = slot < 0 || me.team === Team.Thief;
  const all = slot < 0 || me.team === Team.Guard;
  const prizes = zeros(PRIZES_W);
  w.prizes.forEach((p, i) => {
    const known = p.st === Prize.Ground;
    [p.at + 1, p.st, known ? q(p.x, LOW) : 0, known ? q(p.y, LOW) : 0, known ? q(p.z, LOW) : 0, ours && p.st === Prize.Carried ? p.by + 1 : 0, (known && p.t ? 1 : 0) + 2 * (all || p.seen ? (p.bare ? Look.Bare : Look.Full) : Look.Unknown)].forEach((v, k) => (prizes[i * PRIZE_W + k] = v));
  });
  out[AT_PRIZES] = prizes;
  out[AT_LOCKS] = [...viewer.leds];
  out[AT_SELF] = slot >= 0 ? selfRow(me) : zeros(SELF_W);
  out[AT_MORE] = slot >= 0 ? moreRow(me, w) : zeros(MORE_W);
  const lamps = zeros(LAMPS_W);
  // Deux nombres pour ce qui est allumé, deux pour ce qui est cassé.
  w.light.lamps.forEach((on, i) => on && (lamps[Math.floor(i / 24)]! |= 1 << i % 24));
  w.broken.forEach((yes, i) => yes && (lamps[2 + Math.floor(i / 24)]! |= 1 << i % 24));
  out[AT_LAMPS] = lamps;
  const gates = zeros(GATES_W);
  (slot < 0 ? w.gates : viewer.gates).forEach((st, i) => (gates[Math.floor(i / PER)]! |= st << ((i % PER) * 2)));
  out[AT_GATES] = gates;
  for (let i = 0; i < MAX_ACTORS; i++) {
    const o = w.actors[i];
    out[AT_ACTORS + i] = o ? actorRow(o, slot < 0 || o === me || viewer.sees(w, me, o), heldBy(w, o)) : zeros(ACTOR_W);
  }
  for (let i = 0; i < SLOTS; i++) out[AT_THINGS + i] = viewer.rows[i]!;
  const look = slot >= 0 ? pointsOfView(w, me) : null;
  for (let i = 0; i < MAX_GLOWS; i++) {
    // Un éclair de tir ne se voit qu'en vue directe ; sinon il dirait où est le tireur.
    const g = w.glows[i] && (w.glows[i]!.kind || !look || look.some((e) => w.space.sees(e.x, e.y, e.z, w.glows[i]!.x, w.glows[i]!.y, w.glows[i]!.z))) ? w.glows[i]! : null;
    out[AT_GLOWS + i] = g ? [q(g.x, LOW), q(g.y, LOW), q(g.z, LOW), g.kind + 1, Math.ceil((g.until - w.tick) / 6)] : zeros(5);
  }
  const eyes = me.team === Team.Thief ? look : null;
  for (let i = 0; i < MAX_TORCHES; i++) {
    const s = w.light.torches[i];
    const from = !s ? -1 : !eyes || viewer.sees(w, me, w.actors[s.slot]!) ? 0 : beamFrom(w, eyes, s);
    if (!s || from < 0) {
      out[AT_TORCHES + i] = zeros(TORCH_W);
      continue;
    }
    // Porteur caché : le faisceau commence à son premier point visible, et rien ne dit combien il en manque.
    const cp = Math.cos(s.pitch) * from;
    out[AT_TORCHES + i] = [s.slot + 1, q(s.x + Math.cos(s.yaw) * cp, LOW), q(s.y + Math.sin(s.yaw) * cp, LOW), q(s.z + Math.sin(s.pitch) * from, LOW), q(norm(s.yaw), ANG), q(s.pitch, ANG), w.actors[s.slot]!.body.cls];
  }
  return out;
}


// --- Ce qu'il entend ------------------------------------------------------------------------------------

/** Événements dont la place ne trahit personne ; ceux qui s'entendent ; ceux qu'il faut voir. */
const PUBLIC = new Set<GameEvent["e"]>(["stolen", "taken", "dropped", "home", "out", "cut", "switch", "smash", "flare", "own"]);
const LOUD = new Set<GameEvent["e"]>(["fire", "shot", "swing", "charge", "pulse", "hit", "down", "slip"]);
const SIGHT = new Set<GameEvent["e"]>(["jump", "land", "slide", "reload", "vault", "climb", "toss"]);

/** Chacun n'apprend que ce qu'il a pu voir ou entendre : cet événement tel que ce joueur doit le connaître, ou rien. */
export function told(w: World, slot: number, viewer: Viewer, e: GameEvent): GameEvent | null {
  const a = slot >= 0 ? w.actors[slot]! : null;
  if (e.to >= To.One && e.to !== To.One + slot) return null;
  if (!a) return e;
  if (e.to === To.Thieves && a.team !== Team.Thief) return null;
  if (e.to === To.Guards && a.team !== Team.Guard) return null;
  // Un passage qui change : je le sais si je l'ai sous les yeux, ou si c'est un des miens.
  if (e.e === "gate") {
    const own = e.h >= 0 && w.actors[e.h]!.team === a.team;
    viewer.update(w, a);
    if (!own && viewer.gates[e.n >> 3] !== w.gates[e.n >> 3]) return null;
    return own || viewer.sees(w, a, w.actors[e.h]!) ? e : { ...e, h: -1 };
  }
  if (e.e === "alert") return a.team === Team.Thief ? { ...e, ...heardAt(a.body, e) } : e;
  if (e.e === "noise") return { ...e, ...heardAt(a.body, e) };
  const o = e.h >= 0 ? w.actors[e.h] : undefined;
  // Touché : je sais d'où vient le coup, à peu près, même d'un tireur que je ne vois pas.
  if (e.e === "hit" && o === a && e.n >= 0) return { ...e, ...heardAt(a.body, w.actors[e.n]!.body) };
  if (o && o.team !== a.team) {
    // Un coup donné se sait toujours.
    if ((e.e === "hit" || e.e === "down") && e.n === a.slot) return e;
    // Cible, sorties, lampes, interrupteurs : leur place est connue de tous, leur auteur non.
    const seen = viewer.sees(w, a, o);
    if (PUBLIC.has(e.e)) return seen && e.e === "flare" ? e : { ...e, h: -1 };
    if (seen) return LOUD.has(e.e) || SIGHT.has(e.e) ? e : null;
    if (Math.hypot(e.x - a.body.x, e.y - a.body.y) > HEARING) return null;
    // L'impact, s'il est sous mes yeux. Le coup de feu, lui, s'entend par "fire".
    if (e.e === "shot") return spots(w, a, e) ? { ...e, h: -1 } : null;
    if (LOUD.has(e.e) && !(e.e === "swing" && !e.n) && e.e !== "charge") return { ...e, h: -1, n: e.e === "fire" ? e.n : 0, ...heardAt(a.body, e) };
    return null;
  }
  // Le tir d'un équipier ne dit pas où était celui qu'il a touché, si je ne vois pas l'impact.
  if (e.e === "shot" && e.n && o !== a && !spots(w, a, e)) return null;
  return e;
}
function spots(w: World, a: Actor, at: GameEvent): boolean {
  return pointsOfView(w, a).some((p) => eyed(w, p, at.x, at.y, at.z) || Math.hypot(at.x - p.x, at.y - p.y) < 0.6);
}
