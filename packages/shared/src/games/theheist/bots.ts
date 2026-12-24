import { Job, Key, RADIUS, St, TICK_RATE, Team, disguiseFrom, eyeOf, heightOf, nearJob, toTurn, type Input } from "./body.js";
import { CLASSES, Cls } from "./classes.js";
import { Gate, blocks, boxOf, shutOf } from "./gates.js";
import { LIT } from "./light.js";
import { PLATFORM, TRACK, before, fieldOf, type Spot } from "./maps.js";
import { STEP, ladderAt } from "./space.js";
import type { Rng } from "./rng.js";
import { exitsOf, yields } from "./exits.js";
import { Phase, Prize, canSee, ownAhead, type Actor, type World } from "./sim.js";

/*
 * Des robots pour mesurer le jeu et l'essayer sans personne : aucune vraie partie n'en a. Ils appuient sur les mêmes touches que les joueurs et
 * voient par la même règle (`canSee`) : lumière, vue directe, vision de nuit.
 */

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
interface P3 {
  x: number;
  y: number;
  z: number;
}

/** Vitrines et volets fermés ne sont pas des portes : on n'y passe que faute de mieux. */
const panes = new WeakMap<object, Int16Array>();
function paned(w: World, k: number): number {
  let at = panes.get(w.nav);
  if (!at) {
    at = new Int16Array(w.nav.nodes.length).fill(-1);
    w.def.gates.forEach((g, i) => {
      if (g.kind !== "volet" && g.kind !== "fenetre") return;
      const { hw, hd } = boxOf(g);
      w.nav.nodes.forEach((n, j) => Math.abs(n.x - g.x) < hw + 0.3 && Math.abs(n.y - g.y) < hd + 0.3 && n.z < g.z1 && n.z > g.z0 - 0.6 && (at![j] = i));
    });
    panes.set(w.nav, at);
  }
  return at[k]! >= 0 && w.gates[at[k]!] === Gate.Shut ? 25 : 0;
}

/** Suit un chemin jusqu'à un lieu, saute quand il faut, se dégage s'il coince. */
/** Moins de place que cela autour d'un point (m) : un passage, pas une pièce. */
const TIGHT = 0.5;

class Walker {
  private path: number[] = [];
  private at = 0;
  private to = -1;
  private again = 0;
  private stuck = 0;
  private from = { x: 0, y: 0 };
  private side = 0;
  private sideTicks = 0;
  /** Hauteur du prochain point du chemin. */
  height = 0;

  constructor(private readonly rng: Rng) {}

  go(w: World, a: Actor, goal: P3, danger?: (n: number) => number): { dir: number; hop: boolean; low: boolean; left: number } | null {
    const b = a.body;
    const nav = w.nav;
    const n = nav.at(goal.x, goal.y, goal.z);
    if (n < 0) return null;
    // Sur une échelle, une seule question : monter ou descendre. On n'y saute pas, on n'y change pas d'avis.
    const rung = b.ground ? undefined : ladderAt(w.def.ladders, b);
    if (rung) {
      const then = nav.nodes[this.path[this.at] ?? n]!;
      this.height = then.z;
      this.stuck = 0;
      this.from = { x: b.x, y: b.y };
      // Revenu à son pied : il la quitte de côté, sinon il la reprendrait aussitôt.
      if (then.z < rung.z0 + 0.6 && b.z < rung.z0 + 0.4) {
        const aside = Math.sin(Math.atan2(then.y - b.y, then.x - b.x) - rung.dir) >= 0 ? 1 : -1;
        return { dir: rung.dir + aside * 1.7, hop: false, low: false, left: 9 };
      }
      return { dir: then.z > (rung.z0 + rung.z1) / 2 ? rung.dir : rung.dir + Math.PI, hop: false, low: false, left: 9 };
    }
    if (n !== this.to || --this.again <= 0 || this.at >= this.path.length) {
      const here = nav.at(b.x, b.y, b.z);
      const p = here < 0 ? null : nav.path(here, n, (k) => w.heavy[k]! + paned(w, k) + (nav.nodes[k]!.low && a.team === Team.Guard ? 1e4 : 0) + (danger ? danger(k) : 0) + (w.eventOn && w.def.event === "rame" && onRail(nav.nodes[k]!) ? 40 : 0));
      if (!p) return null;
      this.path = p;
      this.at = 0;
      this.to = n;
      this.again = 110 + this.rng.int(80);
    }
    // Passer dessous n'est pas y être : sous une dalle, le point du dessus attend qu'on y soit monté. Avant un rebord ou un passage étroit, on se
    // place juste devant : couper l'angle, c'est buter contre le montant.
    // Monté sur un meuble, on est encore au-dessus de sa case ; sur un vrai plancher, non.
    const deep = Math.abs(w.space.groundAt(b.x, b.y, b.z, RADIUS) - b.z) < 0.1 ? 0.8 : 1.5;
    for (; this.at < this.path.length - 1; this.at++) {
      const q = nav.nodes[this.path[this.at]!]!;
      const then = nav.nodes[this.path[this.at + 1]!]!;
      if (q.z - b.z > 0.8 || b.z - q.z > deep || Math.hypot(q.x - b.x, q.y - b.y) > (then.z - q.z > STEP || q.room < TIGHT || then.room < TIGHT ? 0.28 : 0.55)) break;
    }
    const next = nav.nodes[this.path[this.at]!]!;
    const last = nav.nodes[this.path[this.path.length - 1]!]!;
    this.height = next.z;
    // On vise un peu plus loin quand c'est tout droit : la marche est plus naturelle. Dans un conduit, point par point : viser au-delà d'un coude, c'est
    // pousser contre sa paroi.
    let aim = next;
    if (next.room >= TIGHT && !next.low) for (let k = this.at + 1; k < Math.min(this.path.length, this.at + 5); k++) {
      const q = nav.nodes[this.path[k]!]!;
      if (Math.abs(q.z - b.z) > 0.3 || w.heavy[this.path[k]!]! > 0 || q.room < TIGHT || q.low) break;
      aim = q;
    }
    let dir = Math.atan2(aim.y - b.y, aim.x - b.x);
    if (++this.stuck >= 45) {
      if (Math.hypot(b.x - this.from.x, b.y - this.from.y) < 0.35 && this.path.length - this.at > 1) {
        this.side = this.rng.chance(0.5) ? 1.3 : -1.3;
        this.sideTicks = 26;
        this.again = 0;
      }
      this.stuck = 0;
      this.from = { x: b.x, y: b.y };
    }
    const under = nav.at(b.x, b.y, b.z);
    let hop = next.z - b.z > 0.35 && next.z - b.z < 2.2 && Math.hypot(next.x - b.x, next.y - b.y) < 1.3;
    if (this.sideTicks > 0) {
      this.sideTicks--;
      dir += this.side;
      hop ||= this.sideTicks === 20;
    }
    const low = next.low || (under >= 0 && nav.nodes[under]!.low);
    return { dir, hop: hop && !low, low, left: this.path.length - this.at <= 1 ? Math.hypot(last.x - b.x, last.y - b.y) : (this.path.length - this.at) * 0.5 };
  }

  reset(): void {
    this.to = -1;
  }
}
const onRail = (n: P3): boolean => n.y > TRACK.y0 && n.y < TRACK.y1 && n.z < PLATFORM - 0.1;

/** Lumière des lampes à chaque nœud, sans les torches : ce qu'un voleur lit du décor. Refaite quand une lampe change. */
const glare = new WeakMap<World, { rev: number; def: unknown; at: Float32Array }>();
const none: never[] = [];
function litNode(w: World, n: number): number {
  let g = glare.get(w);
  if (!g || g.rev !== w.lampRev || g.def !== w.def) glare.set(w, (g = { rev: w.lampRev, def: w.def, at: new Float32Array(w.nav.nodes.length).fill(-1) }));
  if (g.at[n]! < 0) {
    const q = w.nav.nodes[n]!;
    g.at[n] = fieldOf(w.def).at(q.x, q.y, q.z + 1.2, { lamps: w.light.lamps, torches: none, flashes: none });
  }
  return g.at[n]!;
}

interface Skill {
  /** Ticks entre voir et agir. */
  react: number;
  /** Erreur de visée, en radians. */
  wobble: number;
  /** Vitesse de rotation du regard, par tick. */
  turn: number;
  /** Chance d'utiliser un pouvoir quand il sert. */
  wit: number;
}
const SKILLS: Record<"normal" | "vif" | "prudent" | "discret" | "debutant", Skill> = {
  normal: { react: 24, wobble: 0.05, turn: 0.11, wit: 0.5 },
  vif: { react: 11, wobble: 0.012, turn: 0.24, wit: 1 },
  // Un voleur qui ne cherche qu'à ne pas être vu : pour mesurer ce que les lieux permettent.
  prudent: { react: 11, wobble: 0.012, turn: 0.24, wit: 1 },
  // Un joueur qui s'approche sans être vu ni entendu, puis court avec l'objet : pour comparer se cacher et foncer.
  discret: { react: 11, wobble: 0.012, turn: 0.24, wit: 1 },
  // Une première partie : deux tiers de seconde pour réagir, une visée qui tremble, des pouvoirs presque oubliés.
  debutant: { react: 40, wobble: 0.085, turn: 0.07, wit: 0.15 },
};
/** Un voleur prudent décide toutes les quatre images ; ses attentes se comptent en images. */
const PACE = 4;
export type Role = keyof typeof SKILLS;

interface Sight extends P3 {
  tick: number;
  since: number;
  vx: number;
  vy: number;
}
const dirTo = (a: P3, b: P3): number => Math.atan2(b.y - a.y, b.x - a.x);
const flat = (a: P3, b: P3): number => Math.hypot(a.x - b.x, a.y - b.y);

export class Brain {
  private readonly walker: Walker;
  private readonly skill: Skill;
  private yaw = 0;
  private pitch = 0;
  private was = 0;
  private started = -1;
  /** Dernières positions vues, par adversaire. */
  private readonly seen = new Map<number, Sight>();
  private hint: (P3 & { tick: number }) | null = null;
  private post: P3 | null = null;
  private until = 0;
  private flee: P3 | null = null;
  private drift = 0;
  /** Ce voleur-là commence par éteindre. */
  private readonly dark: boolean;
  private patience = 0;
  private readonly wall: number;

  constructor(
    private readonly rng: Rng,
    private readonly role: Role,
    private readonly index = 0,
  ) {
    this.walker = new Walker(rng);
    this.skill = SKILLS[role];
    this.wall = rng.int(1000);
    this.dark = rng.chance(0.6);
  }

  /** Prudent, il se cache jusqu'au bout. Discret, tant que rien n'est volé et que personne n'est tout près. */
  private sneaks(w: World, a: Actor): boolean {
    if (a.team !== Team.Thief || (this.role !== "prudent" && this.role !== "discret")) return false;
    if (this.role === "prudent") return true;
    if (w.fled || a.bag) return false;
    if (a.hp < 100) this.spotted = w.tick;
    // Un vigile à quelques pas : il le frappe dans le dos s'il le peut, ou il file. Ramper ne sert plus à rien.
    const f = this.foe(w, a, 30);
    if (f && f.d < 7) return false;
    return w.tick - this.spotted > 5 * TICK_RATE;
  }
  private spotted = -1e9;

  listen(x: number, y: number, z: number, tick: number): void {
    // Un bruit donne un endroit, à un pas près.
    this.hint = { x: x + this.rng.range(-0.9, 0.9), y: y + this.rng.range(-0.9, 0.9), z, tick };
  }

  think(w: World, a: Actor): Input {
    if (this.started !== w.round) (this.started = w.round), this.seen.clear(), this.marks.clear(), (this.post = this.flee = this.hint = null), (this.yaw = a.body.face), (this.patience = this.waited = 0), (this.tastes = []), (this.until = 0), this.walker.reset();
    const b = a.body;
    if (b.st === St.Down || b.st === St.Stun) return this.press(0, b.face);
    this.watch(w, a);
    const i = this.sneaks(w, a) ? ((w.tick + a.slot) % PACE && this.kept ? this.kept : (this.kept = this.sneak(w, a))) : a.team === Team.Guard ? this.guard(w, a) : this.thief(w, a);
    // Une touche brève n'agit qu'à l'appui : le robot relâche un tick sur deux.
    const pulses = Key.Alt | Key.Jump | Key.Drop | (b.st === St.Search ? 0 : Key.Use);
    const out = { ...i, b: i.b & ~(this.was & pulses) };
    this.was = out.b;
    return out;
  }

  private press(keys: number, dir: number): Input {
    return { b: keys, dir: Math.round((dir / (2 * Math.PI)) * 256) & 255, yaw: toTurn(this.yaw), pitch: toTurn(this.pitch) };
  }
  private look(yaw: number, pitch = 0): void {
    const k = this.skill.turn;
    const d = wrap(yaw - this.yaw);
    this.yaw = wrap(this.yaw + Math.max(-k, Math.min(k, d)));
    this.pitch += Math.max(-k, Math.min(k, pitch - this.pitch));
  }
  private walk(w: World, a: Actor, to: P3, keys = 0, danger?: (n: number) => number): Input | null {
    const s = this.walker.go(w, a, to, danger);
    if (!s) return null;
    // Une grille, un volet, une porte verrouillée devant soi : on s'en occupe.
    const gate = this.blocked(w, a, s.dir);
    if (gate >= 0) return this.press(Key.Use, s.dir);
    return this.press(Key.Move | (s.low ? (keys & ~Key.Walk) | Key.Duck : keys) | (s.hop ? Key.Jump : 0), s.dir);
  }
  /** Le passage fermé juste devant, si l'on peut l'ouvrir : sa tâche, -1 sinon. */
  private blocked(w: World, a: Actor, dir: number): number {
    const b = a.body;
    const from = Job.Switch + w.def.switches.length;
    for (let i = 0; i < w.def.gates.length; i++) {
      const g = w.def.gates[i]!;
      const d = Math.hypot(g.x - b.x, g.y - b.y);
      if (g.kind === "trappe") {
        // Dessous, sur l'échelle, il monte ; dessus, il descend : dans les deux cas elle doit s'ouvrir d'abord.
        const through = b.z < g.z0 - 0.3 ? this.walker.height > b.z + 0.5 : this.walker.height < b.z - 0.5;
        if (d < 1.1 && through && shutOf(w.gates[i]!) && nearJob(b, { jobs: w.jobs[a.team as 0 | 1] }) === from + i) return from + i;
        continue;
      }
      if (d > 1.4 || Math.abs(g.z0 - b.z) > 1.2 || !blocks(g, w.gates[i]!, a.team === Team.Thief, false) || (d > 0.6 && Math.cos(wrap(Math.atan2(g.y - b.y, g.x - b.x) - dir)) < 0.4)) continue;
      if (nearJob(b, { jobs: w.jobs[a.team as 0 | 1] }) === from + i) return from + i;
    }
    return -1;
  }
  /** Va quelque part en regardant devant soi. */
  private head(w: World, a: Actor, to: P3, keys = 0, danger?: (n: number) => number): Input | null {
    const i = this.walk(w, a, to, keys, danger);
    if (i) this.look((i.dir / 256) * 2 * Math.PI + Math.sin((w.tick + this.wall) * 0.03) * (a.team === Team.Guard ? 0.5 : 0.15), -0.04);
    return i && { ...i, yaw: toTurn(this.yaw), pitch: toTurn(this.pitch) };
  }

  /** Regarde autour de lui : un adversaire vu est noté, avec ce qu'on en a vu. */
  private watch(w: World, a: Actor): void {
    if ((w.tick + a.slot) % 3) return;
    for (const o of w.actors) {
      if (o.team === a.team || o.gone) continue;
      const q = o.body;
      const front = Math.cos(wrap(dirTo(a.body, q) - this.yaw)) > (flat(a.body, q) < 2.5 ? -0.2 : 0.35);
      // Un objet immobile n'est qu'un objet ; en marche, il se remarque.
      const shape = q.k >= 0 && a.team === Team.Guard && Math.hypot(q.vx, q.vy) < 0.6;
      if (q.st === St.Down || shape || !front || !canSee(w, a, o)) {
        const s = this.seen.get(o.slot);
        if (s && (q.st === St.Down || w.tick - s.tick > 420)) this.seen.delete(o.slot);
        else if (s && w.tick - s.tick > 20) s.since = w.tick;
        continue;
      }
      const s = this.seen.get(o.slot);
      if (s) Object.assign(s, { x: q.x, y: q.y, z: q.z, vx: q.vx, vy: q.vy, tick: w.tick });
      else this.seen.set(o.slot, { x: q.x, y: q.y, z: q.z, vx: q.vx, vy: q.vy, tick: w.tick, since: w.tick });
    }
  }
  /** L'adversaire vu le plus proche, pas plus vieux que `age` ticks. */
  private foe(w: World, a: Actor, age: number): { o: Actor; s: Sight; d: number } | null {
    let best: { o: Actor; s: Sight; d: number } | null = null;
    for (const [slot, s] of this.seen) {
      if (w.tick - s.tick > age) continue;
      const d = flat(a.body, s);
      // Le porteur de la cible d'abord.
      const rank = d - (w.actors[slot]!.bag ? 12 : 0);
      if (!best || rank < best.d - (best.o.bag ? 12 : 0)) best = { o: w.actors[slot]!, s, d };
    }
    return best;
  }

  /** Vise et tire ; rend vrai quand le coup part. */
  private fire(w: World, a: Actor, o: Actor, s: Sight, d: number): boolean {
    const b = a.body;
    const def = CLASSES[b.cls]!;
    // De près, l'Ombre : elle vient toujours au contact.
    const g = def.club ?? def.weapon;
    const ez = eyeOf(b);
    if (w.tick % 20 === 0) this.drift = this.rng.range(-1, 1) * this.skill.wobble;
    const z = s.z + heightOf(o.body) * 0.55;
    this.look(dirTo(b, s) + this.drift, Math.atan2(z - ez, d) + this.drift * 0.4);
    if (w.tick - s.tick > 4 || w.tick - s.since < this.skill.react || b.cdMain > 0) return false;
    const reach = g.melee ? g.range - 0.2 : Math.min(g.range, b.cls === Cls.Costaud ? 5.5 : 22);
    return d < reach && Math.abs(wrap(dirTo(b, s) - this.yaw)) < Math.max(0.05, Math.atan2(0.3 + g.fat, d));
  }

  // --- Ronde --------------------------------------------------------------------------------------------------

  /** Fin de la recherche en cours, et direction autour de laquelle la tête balaie. */
  /** Une porte ouverte, une grille déplacée, un volet cassé : il l'a sous les yeux, il va voir. */
  private readonly marks = new Map<number, number>();
  private traces(w: World, a: Actor): void {
    if ((w.tick + a.slot * 7) % 20 || !w.def.gates.length) return;
    const b = a.body;
    w.def.gates.forEach((g, i) => {
      if (g.kind === "treuil" || (this.marks.get(i) ?? 0) === w.gates[i]) return;
      const d = Math.hypot(g.x - b.x, g.y - b.y);
      const side = g.along === "x" ? { x: g.x, y: g.y + Math.sign(b.y - g.y) * 0.4 } : { x: g.x + Math.sign(b.x - g.x) * 0.4, y: g.y };
      if (d > 12 || Math.abs(g.z0 - b.z) > 2 || Math.cos(wrap(Math.atan2(g.y - b.y, g.x - b.x) - this.yaw)) < 0.3 || !w.space.sees(b.x, b.y, eyeOf(b), side.x, side.y, g.z0 + 0.6)) return;
      this.marks.set(i, w.gates[i]!);
      // Une porte que je pousse moi-même ne m'apprend rien.
      if (w.gates[i] !== Gate.Shut && w.gates[i] !== Gate.Locked && d > 1.5) this.hint = { ...side, z: g.z0, tick: w.tick };
    });
  }

  // --- Vigile --------------------------------------------------------------------------------------------------

  private guard(w: World, a: Actor): Input {
    const b = a.body;
    const def = CLASSES[b.cls]!;
    this.traces(w, a);
    const f = this.foe(w, a, 150);
    if (f) {
      const shot = this.fire(w, a, f.o, f.s, f.d);
      const fresh = w.tick - f.s.tick < 5;
      let keys = shot ? Key.Main : 0;
      if (def.id === Cls.Costaud && b.cdAlt === 0 && fresh && f.d > 3 && f.d < 8 && this.rng.chance(0.05 * this.skill.wit)) keys |= Key.Alt;
      // Le Tireur garde ses distances et reste mobile ; le Costaud avance.
      const stay = def.id === Cls.Tireur && fresh && f.d < 13;
      if (stay) {
        const away = f.d < 5 ? Math.PI : (Math.floor(w.tick / 50 + this.wall) % 2 ? 1 : -1) * (Math.PI / 2);
        return this.press(Key.Move | keys, dirTo(b, f.s) + away);
      }
      const i = this.walk(w, a, f.s);
      if (i) return { ...i, b: i.b | keys, yaw: toTurn(this.yaw), pitch: toTurn(this.pitch) };
      return this.press(keys, b.face);
    }
    const fallen = this.nearest(b, w.prizes.filter((p) => p.st === Prize.Ground));
    if (fallen) return this.head(w, a, fallen) ?? this.press(0, b.face);
    // Cible volée : on tient la sortie ouverte, ou l'endroit d'où vient un bruit.
    if (w.exit >= 0 && w.prizes.some((p) => p.st === Prize.Carried)) return this.hold(w, a, w.def.exits[w.exit]!, 4);
    if (w.cut && this.index === 0) return this.job(w, a, Job.Breaker, w.def.breaker);
    const home = this.beat(w, a);
    const zone = w.def.zones.findIndex((z) => inBox(home, z.box));
    const lever = zone >= 0 && !w.zoneOn[zone] && !w.cut ? w.def.switches.findIndex((s) => s.zone === zone) : -1;
    if (lever >= 0) return this.job(w, a, Job.Switch + lever, w.def.switches[lever]!);
    if (this.hint && w.tick - this.hint.tick < 260 && w.prizes.some((p) => p.st === Prize.Home && !p.bare && flat(this.hint!, p) < 18)) {
      if (flat(b, this.hint) < 1.5) this.hint = null;
      else return this.head(w, a, this.hint) ?? this.press(0, b.face);
    }
    return this.hold(w, a, home, 7);
  }

  private nearest<T extends P3>(b: P3, list: readonly T[]): T | null {
    return list.length ? list.reduce((p, q) => (flat(b, q) < flat(b, p) ? q : p)) : null;
  }
  /** La vitrine que ce vigile surveille en ce moment : chacun la sienne, et on change de temps en temps. */
  private stake = -1;
  private watchUntil = 0;
  private beat(w: World, a: Actor): P3 {
    const list = w.prizes.filter((p) => p.st === Prize.Home && !p.bare);
    if (!list.length) return w.def.target;
    if (list.length === 1) return list[0]!;
    const mates = w.actors.filter((g) => g.team === Team.Guard && !g.gone);
    if (this.stake < 0) this.stake = mates.indexOf(a);
    else if (w.tick > this.watchUntil) this.stake += mates.length > 1 && list.length > mates.length ? mates.length : 1;
    if (w.tick > this.watchUntil) this.watchUntil = w.tick + 700 + this.rng.int(500);
    return list[this.stake % list.length]!;
  }

  /** Tourne autour d'un point à garder, sans jamais s'y planter. */
  private hold(w: World, a: Actor, at: P3, r: number): Input {
    const b = a.body;
    if (!this.post || w.tick > this.until || flat(b, this.post) < 0.8 || flat(this.post, at) > r + 2) {
      if (this.post && flat(b, this.post) < 0.8 && w.tick < this.until && flat(this.post, at) <= r + 2) {
        this.look(this.yaw + (this.index % 2 ? 0.035 : -0.035), -0.05);
        if (this.rng.chance(0.012)) this.until = 0;
        return this.press(0, b.face);
      }
      this.post = this.around(w, at, r);
      this.until = w.tick + 420;
    }
    return this.head(w, a, this.post, flat(b, at) < r + 2 ? Key.Walk : 0) ?? ((this.until = 0), this.press(0, b.face));
  }
  private around(w: World, at: P3, r: number): P3 {
    let best: P3 = at;
    for (let i = 0; i < 16; i++) {
      const n = w.nav.nodes[this.rng.pick(w.nav.open)]!;
      const d = flat(n, at);
      if (d > 1.6 && d < r && Math.abs(n.z - at.z) < 1 && (best === at || this.rng.chance(0.4))) best = n;
    }
    return best;
  }
  private job(w: World, a: Actor, n: number, at: Spot): Input {
    const b = a.body;
    const to = before(at);
    if (b.st === St.Search) return this.press(Key.Use, b.face);
    // À portée de main suffit : un bac ou un banc peut occuper la place juste devant.
    if (nearJob(b, { jobs: w.jobs[a.team as 0 | 1] }) === n && flat(b, to) < 1.4) return this.press(Key.Use, b.face);
    return this.head(w, a, to) ?? this.press(0, b.face);
  }

  // --- Voleur ---------------------------------------------------------------------------------------------------

  private thief(w: World, a: Actor): Input {
    const b = a.body;
    const def = CLASSES[b.cls]!;
    const f = this.foe(w, a, 200);
    const fresh = f && w.tick - f.s.tick < 6 ? f : null;
    // Regardé : un vigile tourné vers moi, assez près pour que ça compte.
    // Et je sais si je suis dans la lumière.
    const watched = !!fresh && fresh.d < 15 && (a.lit >= LIT || fresh.d < 3.4) && Math.abs(wrap(dirTo(fresh.s, b) - fresh.o.body.face)) < 0.5;
    const danger = (n: number): number => {
      const q = w.nav.nodes[n]!;
      if (litNode(w, n) > LIT) return a.bag ? 0.6 : 2.2;
      for (const s of this.seen.values()) if (w.tick - s.tick < 200 && flat(s, q) < 6) return 5;
      return 0;
    };

    // Déguisé : immobile tant qu'on nous regarde, sinon on avance.
    if (b.k >= 0) {
      if (fresh && !watched && fresh.d < 2) return this.stab(w, a, fresh);
      if (watched && fresh!.d < 12 && b.dis > 40) return this.press(0, b.face);
    } else if (fresh && w.phase === Phase.Play) {
      if (def.id === Cls.Ombre) {
        if (fresh.d < (watched ? 1.9 : 6) && !a.bag) return this.stab(w, a, fresh);
        if (watched && b.cdAlt === 0 && !a.bag && this.rng.chance(0.12 * this.skill.wit) && disguiseFrom(b, this.press(0, 0), { space: w.space, things: w.things }) >= 0) return this.press(Key.Alt, b.face);
      } else {
        if (b.cdAlt === 0 && fresh.d < 9 && this.rng.chance(0.05 * this.skill.wit)) return this.press(Key.Alt, b.face);
        if (!a.bag && fresh.d < 14 && a.hp > 45) {
          const shot = this.fire(w, a, fresh.o, fresh.s, fresh.d);
          const side = Math.floor(w.tick / 40 + this.wall) % 2 ? 1 : -1;
          return this.press(Key.Move | (shot ? Key.Main : 0), dirTo(b, fresh.s) + side * (fresh.d < 7 ? 2.2 : 1.4));
        }
      }
      if (watched && !a.bag && (a.hp < 100 || fresh.d < 8)) {
        if (!this.flee || w.tick > this.until || flat(b, this.flee) < 1.5) (this.flee = this.refuge(w, b, fresh.s)), (this.until = w.tick + 150), this.walker.reset();
        const i = this.head(w, a, this.flee, b.cdSlide === 0 && this.rng.chance(0.1) ? Key.Duck : 0, danger);
        if (i) return i;
      }
    }

    if (!fresh) {
      const i = this.darken(w, a);
      if (i) return i;
    }
    // La cible : la prendre, la ramasser, la sortir, ou couvrir celui qui la porte.
    if (a.bag && w.exit < 0 && yields(w)) return this.unlock(w, a);
    if (a.bag) return this.head(w, a, this.wayOut(w, b), b.cdSlide === 0 && watched ? Key.Duck : 0, danger) ?? this.press(0, b.face);
    const fallen = this.nearest(b, w.prizes.filter((p) => p.st === Prize.Ground));
    if (fallen) return this.head(w, a, fallen) ?? this.press(0, b.face);
    const held = w.prizes.find((p) => p.st === Prize.Carried);
    if (held) return this.head(w, a, w.actors[held.by]!.body, 0, danger) ?? this.press(0, b.face);
    const spot = this.goal(w, b);
    // Faire le noir d'abord : l'interrupteur de la pièce, ou ses lampes, une par une.
    const zone = w.def.zones.findIndex((z) => inBox(spot, z.box));
    if (this.dark && zone >= 0 && w.zoneOn[zone] && !w.cut && b.st !== St.Search && !fresh) {
      const lever = w.def.switches.findIndex((s) => s.zone === zone);
      if (lever >= 0 && w.nav.at(w.def.switches[lever]!.x, w.def.switches[lever]!.y, w.def.switches[lever]!.z) >= 0 && this.patience++ < 1500) return this.job(w, a, Job.Switch + lever, w.def.switches[lever]!);
    }
    if (b.st === St.Search && w.jobs[a.team as 0 | 1][b.loot]?.loot === undefined) return this.press(Key.Use, b.face);
    if (def.id === Cls.Technicien && b.cdMain === 0 && b.ammo > 2 && b.st !== St.Search && !fresh && this.skill.wit > 0.4) {
      const lamp = w.def.lamps.findIndex((l, i) => !l.solid && w.light.lamps[i] && flat(l, spot) < 8 && flat(l, b) < 12 && w.space.sees(b.x, b.y, eyeOf(b), l.x, l.y, l.z));
      if (lamp >= 0) {
        const l = w.def.lamps[lamp]!;
        const [yaw, pitch] = [dirTo(b, l), Math.atan2(l.z - eyeOf(b), flat(b, l))];
        this.look(yaw, pitch);
        return this.press(Math.abs(wrap(yaw - this.yaw)) < 0.03 && Math.abs(pitch - this.pitch) < 0.03 ? Key.Main : 0, b.face);
      }
    }
    if (def.id === Cls.Technicien && b.cdAlt === 0 && flat(b, spot) < 7 && b.st !== St.Search && this.rng.chance(0.04 * this.skill.wit)) return this.press(Key.Alt, b.face);
    if (b.st === St.Search) return this.press(Key.Use, b.face);
    const to = sidesOf(spot).reduce((p, q) => (flat(b, q) < flat(b, p) ? q : p));
    if (flat(b, to) < 0.9 && Math.abs(b.z - to.z) < 1) return this.press(Key.Use, b.face);
    // Au treuil, il lâche le lustre : fracas et noir au milieu de la salle.
    const winch = w.def.gates.findIndex((g, k) => g.kind === "treuil" && w.gates[k] === Gate.Shut && Math.hypot(g.x - b.x, g.y - b.y) < 1.3 && Math.abs(g.z0 - b.z) < 0.5);
    if (winch >= 0 && nearJob(b, { jobs: w.jobs[a.team as 0 | 1] }) === Job.Switch + w.def.switches.length + winch) return this.press(Key.Use, b.face);
    const by = this.byway(w, a, to);
    if (by) {
      const i = this.head(w, a, by, 0, danger);
      if (i) return i;
      this.by = null;
    }
    // Doucement quand on approche : les pas s'entendent.
    return this.head(w, a, to, flat(b, to) < 9 && !this.rng.chance(0.3) ? Key.Walk : 0, danger) ?? this.press(0, b.face);
  }

  // --- Voleur prudent --------------------------------------------------------------------------------------------

  /** Détours propres à ce robot : tous ne prennent pas le même chemin. */
  private tastes: P3[] = [];
  private waited = 0;
  /** Décision gardée quelques ticks : personne ne change d'avis soixante fois par seconde. */
  private kept: Input | null = null;
  /** Danger de chaque case à cet instant : une recherche de chemin y revient souvent. */
  private memo = new Float32Array(0);
  private memoAt = new Int32Array(0);
  /** Ce vigile verrait-il quelqu'un à cet endroit : tourné vers lui, en vue directe, assez près pour l'éclairer. */
  private faced(w: World, s: Sight, face: number, q: P3, reach = 12.5): boolean {
    const d = flat(s, q);
    if (d > reach || (d > 2.4 && Math.cos(wrap(dirTo(s, q) - face)) < 0.35)) return false;
    return w.space.sees(s.x, s.y, s.z + 1.55, q.x, q.y, q.z + 0.8);
  }

  /** Un faisceau qui dépasse d'un coin, des pas tout près : on sait qu'un vigile est là avant de le voir. */
  private beams(w: World, b: Actor["body"]): void {
    if (w.tick % 4) return;
    const ez = eyeOf(b);
    for (const t of w.light.torches) {
      const o = w.actors[t.slot]!;
      const cp = Math.cos(t.pitch);
      const far = Math.min(t.range * 0.9, w.space.ray(t.x, t.y, t.z, t.x + Math.cos(t.yaw) * cp * t.range, t.y + Math.sin(t.yaw) * cp * t.range, t.z + Math.sin(t.pitch) * t.range, true) - 0.1);
      let known = Math.hypot(o.body.vx, o.body.vy) > 3 && flat(o.body, b) < 9;
      for (let d = 0.5; !known && d <= far; d += 1.5) known = flat(b, { x: t.x + Math.cos(t.yaw) * cp * d, y: t.y + Math.sin(t.yaw) * cp * d, z: 0 }) < 16 && w.space.sees(b.x, b.y, ez, t.x + Math.cos(t.yaw) * cp * d, t.y + Math.sin(t.yaw) * cp * d, t.z + Math.sin(t.pitch) * d);
      if (!known) continue;
      const q = o.body;
      const s = this.seen.get(t.slot);
      if (s) Object.assign(s, { x: q.x, y: q.y, z: q.z, vx: q.vx, vy: q.vy, tick: w.tick });
      else this.seen.set(t.slot, { x: q.x, y: q.y, z: q.z, vx: q.vx, vy: q.vy, tick: w.tick, since: w.tick });
    }
  }

  private sneak(w: World, a: Actor): Input {
    const b = a.body;
    if (!this.tastes.length) this.tastes = Array.from({ length: 5 }, () => w.nav.nodes[this.rng.pick(w.nav.open)]!);
    this.beams(w, b);
    const guards = [...this.seen].filter(([, s]) => w.tick - s.tick < 260).map(([slot, s]) => ({ s, face: w.actors[slot]!.body.face, now: w.tick - s.tick < 8 }));
    const near = guards.filter((g) => g.now && flat(g.s, b) < 15);
    /** Un vigile proche voit cet endroit, ou n'a qu'à tourner la tête pour le voir. */
    const bare = (q: P3): boolean => guards.some((g) => this.faced(w, g.s, g.face, q, 14) || (flat(g.s, q) < 9 && w.space.sees(g.s.x, g.s.y, g.s.z + 1.55, q.x, q.y, q.z + 1)));
    if (this.memo.length !== w.nav.nodes.length) (this.memo = new Float32Array(w.nav.nodes.length)), (this.memoAt = new Int32Array(w.nav.nodes.length).fill(-1));
    const danger = (n: number): number => {
      if (this.memoAt[n] === w.tick) return this.memo[n]!;
      this.memoAt[n] = w.tick;
      const q = w.nav.nodes[n]!;
      // Debout sur un meuble, on se voit de partout.
      const floor = w.def.id === "metro" ? PLATFORM : 0;
      let c = (litNode(w, n) > LIT ? 2.4 : 0) + (q.z > floor + 0.6 && q.z < floor + 2.6 && Math.abs(topDrop(w, q)) > 0.5 ? 6 : 0);
      for (const t of this.tastes) if (flat(t, q) < 7 && Math.abs(t.z - q.z) < 2) c += 1.1;
      for (const g of guards) {
        const d = flat(g.s, q);
        if (d < 13) c += this.faced(w, g.s, g.face, q) ? 9 : w.space.sees(g.s.x, g.s.y, g.s.z + 1.55, q.x, q.y, q.z + 0.8) ? (d < 6 ? 5 : 3) : d < 3 ? 1.5 : 0;
      }
      return (this.memo[n] = c);
    };
    // Changé en objet, on ne bouge pas tant qu'un vigile proche peut voir ; la voie libre, on repart.
    if (b.k >= 0) {
      const eyes = near.some((g) => flat(g.s, b) < 13 && w.space.sees(g.s.x, g.s.y, g.s.z + 1.55, b.x, b.y, b.z + 0.6));
      return this.press(eyes ? 0 : Key.Alt, b.face);
    }
    if (CLASSES[b.cls]!.id === Cls.Ombre && b.cdAlt === 0 && !a.bag && b.st === St.Free && near.some((g) => flat(g.s, b) > 2 && this.faced(w, g.s, g.face, b, 14)) && disguiseFrom(b, this.press(0, b.face), { space: w.space, things: w.things }) >= 0) return this.press(Key.Alt, b.face);
    if (b.st === St.Search) {
      // Le travail fait reste fait : on lâche dès qu'un regard approche, on revient après.
      if (w.jobs[a.team as 0 | 1][b.loot]?.loot === undefined) return this.press(Key.Use, b.face);
      const coming = near.some((g) => flat(g.s, b) < 13 && Math.abs(wrap(dirTo(g.s, b) - g.face)) < 1.5 && w.space.sees(g.s.x, g.s.y, g.s.z + 1.55, b.x, b.y, b.z + 1));
      return this.press(coming ? 0 : Key.Use | (this.role === "discret" ? Key.Walk : 0), b.face);
    }
    // Un joueur n'attend pas trente secondes derrière une caisse.
    const calm = this.role === "discret" ? 700 : 1800;
    const sides = a.bag ? [this.wayOut(w, b)] : sidesOf(this.goal(w, b));
    // À plusieurs, l'un va couper le courant : le vigile qui le rétablit laisse la cible.
    const mates = w.actors.filter((o) => o.team === Team.Thief && !o.gone).length;
    const ready = mates > 1 && !w.cut && w.tick >= w.cutAt;
    const errand = ready && a.slot === w.actors.find((o) => o.team === Team.Thief && !o.gone && o.body.st !== St.Down)?.slot && !a.bag && this.patience < (this.role === "discret" ? 900 : 2400);
    if (errand) this.patience += PACE;
    const goal = errand ? before(w.def.breaker) : sides.reduce((p, q) => (flat(b, q) + (bare(q) ? 12 : 0) < flat(b, p) + (bare(p) ? 12 : 0) ? q : p));
    const hide = (): Input | null => {
      if (!this.flee || w.tick > this.until || flat(b, this.flee) < 0.6) {
        if (this.flee && w.tick < this.until && !near.some((g) => this.faced(w, g.s, g.face, b))) return this.press(0, b.face);
        this.flee = this.cover(w, b, guards);
        this.until = w.tick + 70;
        this.walker.reset();
      }
      return this.head(w, a, this.flee, near.some((g) => this.faced(w, g.s, g.face, b)) ? 0 : Key.Walk, danger);
    };
    // La coupure faite, un vigile va venir la rétablir : on file loin du tableau.
    if (w.cut && !a.bag && flat(b, w.def.breaker) < 9) {
      if (!this.flee || flat(this.flee, w.def.breaker) < 9) (this.flee = this.refuge(w, b, w.def.breaker)), this.walker.reset();
      const i = this.head(w, a, this.flee, 0, danger);
      if (i) return i;
    }
    // Le complice est au tableau : on attend le noir, à couvert, pas trop loin.
    if (ready && !errand && !a.bag && this.waited < Math.min(1500, calm) && flat(b, goal) < 11) {
      (this.waited += PACE);
      const i = hide();
      if (i) return i;
    }
    // Un vigile regarde par ici : on s'écarte, ou on attend à couvert.
    if (near.some((g) => this.faced(w, g.s, g.face, b))) {
      const i = hide();
      if (i) return i;
    }
    // Tout près du but, on guette le bon moment ; au bout d'une demi-minute, on tente.
    if (!a.bag && flat(b, goal) < 8 && bare(goal) && this.waited < calm) {
      (this.waited += PACE);
      // Un vigile garde l'endroit : un jeton de l'autre côté, et on attend qu'il aille voir.
      const g = near.find((q) => flat(q.s, goal) < 9 && !this.faced(w, q.s, q.face, b));
      if (g && b.cdToss === 0 && this.waited > 24) {
        const away = dirTo(goal, g.s) + 0.5;
        this.yaw = wrap(Math.abs(wrap(away - dirTo(b, g.s))) < 1.6 ? away : dirTo(b, g.s));
        this.pitch = 0.28;
        return this.press(Key.Drop, b.face);
      }
      const i = hide();
      if (i) return i;
    }
    if (!a.bag && flat(b, goal) < 0.9 && Math.abs(b.z - goal.z) < 1) return this.press(Key.Use | (this.role === "discret" ? Key.Walk : 0), b.face);
    const i = this.head(w, a, goal, 0, danger);
    if (!i) return this.press(0, b.face);
    const dir = (i.dir / 256) * 2 * Math.PI;
    const ahead = { x: b.x + Math.cos(dir) * 1.6, y: b.y + Math.sin(dir) * 1.6, z: b.z };
    // Rester hors de vue, même d'un vigile de dos : il se retourne en une demi-seconde. À découvert, on file au couvert.
    const naked = (q: P3): boolean => guards.some((g) => flat(g.s, q) < 11 && Math.abs(g.s.z - q.z) < 2.6 && (flat(g.s, q) < 4.5 || w.space.sees(g.s.x, g.s.y, g.s.z + 1.55, q.x, q.y, q.z + 0.8)));
    if (this.waited < calm && flat(b, goal) > 1.5) {
      if (naked(b)) {
        const h = hide();
        if (h) return (this.waited += PACE), h;
      } else if (naked(ahead)) return (this.waited += PACE), this.press(Key.Duck, b.face);
    }
    // Accroupi là où cela suffit à disparaître : derrière un couvert bas, ou sous la scène.
    const tall = near.some((g) => w.space.sees(g.s.x, g.s.y, g.s.z + 1.55, b.x, b.y, b.z + 1.46));
    const squat = near.some((g) => w.space.sees(g.s.x, g.s.y, g.s.z + 1.55, b.x, b.y, b.z + 0.8));
    return { ...i, b: i.b | (guards.some((g) => flat(g.s, b) < 11) || (!a.bag && flat(b, goal) < 17) ? Key.Walk : 0) | (tall && !squat ? Key.Duck : 0) };
  }
  /** L'endroit le plus proche que ces vigiles ne voient pas. */
  private cover(w: World, b: P3, guards: { s: Sight; face: number }[]): P3 {
    let best: P3 = b;
    let score = Infinity;
    for (let k = 0; k < 40; k++) {
      const t = this.rng.range(0, 2 * Math.PI);
      const d = this.rng.range(1, 6);
      const n = w.nav.at(b.x + Math.cos(t) * d, b.y + Math.sin(t) * d, b.z);
      const q = n >= 0 ? w.nav.nodes[n]! : null;
      if (!q || guards.some((g) => this.faced(w, g.s, g.face, q))) continue;
      // Le plus près, dans l'ombre, et hors de vue même s'il tourne la tête.
      const cost = flat(q, b) - (w.nav.nodes[n]!.low ? 2 : 0) + (litNode(w, n) > LIT ? 6 : 0) + (guards.some((g) => w.space.sees(g.s.x, g.s.y, g.s.z + 1.55, q.x, q.y, q.z + 1)) ? 5 : 0);
      if (cost < score) (best = q), (score = cost);
    }
    return best;
  }

  /** L'objet visé : près, et loin des vigiles aperçus. On n'en change pas à chaque pas. Entamée, une vitrine se finit. */
  private want = -1;
  private wantUntil = 0;
  private goal(w: World, b: P3): Spot {
    const { pool } = w.def;
    const now = w.prizes[this.want];
    if (now?.st !== Prize.Home || (now.seen && now.bare) || w.tick > this.wantUntil) {
      let best = -1;
      let low = Infinity;
      w.prizes.forEach((p, i) => {
        // Vide, il ne le sait qu'après l'avoir vue.
        if (p.st !== Prize.Home || (p.seen && p.bare)) return;
        const eyes = [...this.seen.values()].some((s) => w.tick - s.tick < 400 && flat(s, p) < 9);
        const cost = flat(b, p) * (0.8 + this.whim[i]!) + (eyes ? 16 : 0) - p.work * 14 - (i === this.want ? 5 : 0);
        if (cost < low) (low = cost), (best = i);
      });
      this.want = best;
      this.wantUntil = w.tick + 260;
    }
    return pool[w.prizes[this.want]?.at ?? 0]!;
  }
  private get whim(): readonly number[] {
    return (this.whims ??= [0, 1, 2, 3].map(() => this.rng.range(0, 0.6)));
  }
  private whims: number[] | null = null;

  /** La sortie ouverte la plus proche, en évitant celle où l'on vient de voir quelqu'un. */
  private wayOut(w: World, b: P3): P3 {
    const cost = (e: P3): number => flat(b, e) + ([...this.seen.values()].some((s) => w.tick - s.tick < 400 && flat(s, e) < 9) ? 25 : 0);
    // Aucune n'est ouverte : il reste où il est.
    const open = exitsOf(w).map((i) => w.def.exits[i]!);
    return open.length ? open.reduce((p, q) => (cost(q) < cost(p) - 3 ? q : p)) : b;
  }

  /** Aucune sortie n'est ouverte : il force la plus proche, sans vigile en vue. */
  private unlock(w: World, a: Actor): Input {
    const b = a.body;
    const cost = (e: P3): number => flat(b, e) + ([...this.seen.values()].some((s) => w.tick - s.tick < 400 && flat(s, e) < 9) ? 25 : 0);
    const n = w.def.exits.reduce((p, e, i, l) => (cost(e) < cost(l[p]!) ? i : p), 0);
    const e = w.def.exits[n]!;
    return this.job(w, a, w.jobs[Team.Thief].findIndex((t) => t.exit === n), { ...e, two: true });
  }

  /** Un voleur sur deux ne va pas au plus court : il passe par un toit ou une galerie, s'ils ne l'éloignent pas trop. Tiré à chaque retour. */
  private by: P3 | null = null;
  private byFor = "";
  private byUntil = 0;
  private byway(w: World, a: Actor, to: P3): P3 | null {
    const b = a.body;
    const now = `${w.round}:${a.tally.fell}`;
    if (this.byFor !== now) {
      this.byFor = now;
      const list = w.def.byways.filter((v) => flat(b, v) > 3 && flat(v, to) > 3 && flat(b, v) + flat(v, to) < flat(b, to) * 1.5 + 6);
      this.by = list.length && this.rng.chance(0.55) ? this.rng.pick(list) : null;
      this.byUntil = w.tick + 25 * TICK_RATE;
    }
    if (this.by && (w.tick > this.byUntil || (flat(b, this.by) < 1.2 && Math.abs(this.by.z - b.z) < 0.6))) this.by = null;
    return this.by;
  }

  /** L'enseigne m'éclaire, et elle est à portée de jeton : on l'éteint. */
  private darken(w: World, a: Actor): Input | null {
    const o = w.def.own;
    const b = a.body;
    if (o?.kind !== "enseigne" || !this.dark || b.cdToss > 0 || a.bag || b.k >= 0 || b.st !== St.Free || !w.light.lamps[o.lamps[0]!] || flat(b, o) > 12) return null;
    if (fieldOf(w.def).lampAt(o.lamps[0]!, b.x, b.y, b.z + 1.2) < 0.1) return null;
    const [yaw, pitch] = [dirTo(b, o), Math.atan2(o.z - eyeOf(b), flat(b, o))];
    if (!ownAhead(w.def, w.space, b, { x: Math.cos(yaw) * Math.cos(pitch), y: Math.sin(yaw) * Math.cos(pitch), z: Math.sin(pitch) })) return null;
    this.look(yaw, pitch);
    return this.press(Math.abs(wrap(yaw - this.yaw)) < 0.03 && Math.abs(pitch - this.pitch) < 0.03 ? Key.Drop : 0, b.face);
  }

  /** Contourne pour frapper dans le dos, puis frappe. */
  private stab(w: World, a: Actor, f: { o: Actor; s: Sight; d: number }): Input {
    const b = a.body;
    const back = f.o.body.face + Math.PI;
    this.look(dirTo(b, f.s));
    if (f.d < 1.75 && b.cdMain === 0) return this.press(Key.Main | Key.Move, dirTo(b, f.s));
    const to = { x: f.s.x + Math.cos(back) * 1.1, y: f.s.y + Math.sin(back) * 1.1, z: f.s.z };
    return this.walk(w, a, f.d < 2.2 ? f.s : to) ?? this.press(Key.Move, dirTo(b, f.s));
  }

  private refuge(w: World, b: P3, from: P3): P3 {
    let best: P3 = b;
    let score = -Infinity;
    for (let i = 0; i < 14; i++) {
      const n = w.nav.nodes[this.rng.pick(w.nav.open)]!;
      const d = flat(n, b);
      if (d < 5 || d > 20) continue;
      const hidden = w.space.sees(from.x, from.y, from.z + 1.5, n.x, n.y, n.z + 1) ? 0 : 9;
      const s = flat(n, from) + hidden - Math.abs(wrap(dirTo(b, n) - dirTo(from, b))) * 3;
      if (s > score) (score = s), (best = n);
    }
    return best;
  }
}
/** De combien ce sol dépasse ce qui l'entoure, à un mètre : un meuble, pas une marche ni une rampe. */
const perch = new WeakMap<object, number>();
function topDrop(w: World, q: P3): number {
  let d = perch.get(q);
  if (d === undefined) perch.set(q, (d = q.z - Math.min(...[0, 1, 2, 3].map((k) => w.space.groundAt(q.x + Math.cos((k * Math.PI) / 2), q.y + Math.sin((k * Math.PI) / 2), q.z, 0.1)))));
  return d;
}
const sidesOf = (t: Spot): P3[] => (t.two ? [before(t), before({ ...t, dir: t.dir + Math.PI })] : [before(t)]);
const inBox = (p: P3, [x0, y0, x1, y1, z0, z1]: readonly number[]): boolean => p.x >= x0! && p.x <= x1! && p.y >= y0! && p.y <= y1! && p.z >= z0! - 0.1 && p.z <= z1!;
