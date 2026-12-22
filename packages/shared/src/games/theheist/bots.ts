import { Job, Key, St, Team, disguiseFrom, eyeOf, heightOf, nearJob, toTurn, type Input } from "./body.js";
import { CLASSES, Cls } from "./classes.js";
import { LIT } from "./light.js";
import { PLATFORM, TRACK, before, fieldOf, type Spot } from "./maps.js";
import type { Rng } from "./rng.js";
import { BRIEF_TICKS, Phase, Prize, canSee, type Actor, type World } from "./sim.js";

/*
 * Les robots. Ils appuient sur les mêmes touches que les joueurs et voient par la même règle (`canSee`) : lumière,
 * vue directe, vision de nuit. Trois rôles : adversaire quand on joue seul, joueur vif pour les mesures, et ronde,
 * lente et prévisible, qui gêne les voleurs sans les poursuivre à travers la map.
 */

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
interface P3 {
  x: number;
  y: number;
  z: number;
}

/** Suit un chemin jusqu'à un lieu, saute quand il faut, se dégage s'il coince. */
class Walker {
  private path: number[] = [];
  private at = 0;
  private to = -1;
  private again = 0;
  private stuck = 0;
  private from = { x: 0, y: 0 };
  private side = 0;
  private sideTicks = 0;

  constructor(private readonly rng: Rng) {}

  go(w: World, a: Actor, goal: P3, danger?: (n: number) => number): { dir: number; hop: boolean; left: number } | null {
    const b = a.body;
    const nav = w.nav;
    const n = nav.at(goal.x, goal.y, goal.z);
    if (n < 0) return null;
    if (n !== this.to || --this.again <= 0 || this.at >= this.path.length) {
      const here = nav.at(b.x, b.y, b.z);
      const p = here < 0 ? null : nav.path(here, n, (k) => w.heavy[k]! + (danger ? danger(k) : 0) + (w.eventOn && w.def.event === "rame" && onRail(nav.nodes[k]!) ? 40 : 0));
      if (!p) return null;
      this.path = p;
      this.at = 0;
      this.to = n;
      this.again = 110 + this.rng.int(80);
    }
    while (this.at < this.path.length - 1 && Math.hypot(nav.nodes[this.path[this.at]!]!.x - b.x, nav.nodes[this.path[this.at]!]!.y - b.y) < 0.55) this.at++;
    const next = nav.nodes[this.path[this.at]!]!;
    const last = nav.nodes[this.path[this.path.length - 1]!]!;
    // On vise un peu plus loin quand c'est tout droit : la marche est plus naturelle.
    let aim = next;
    for (let k = this.at + 1; k < Math.min(this.path.length, this.at + 5); k++) {
      const q = nav.nodes[this.path[k]!]!;
      if (Math.abs(q.z - b.z) > 0.3 || w.heavy[this.path[k]!]! > 0 || q.room < 0.5) break;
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
    let hop = next.z - b.z > 0.35 && next.z - b.z < 1.1 && Math.hypot(next.x - b.x, next.y - b.y) < 1;
    if (this.sideTicks > 0) {
      this.sideTicks--;
      dir += this.side;
      hop ||= this.sideTicks === 20;
    }
    return { dir, hop, left: this.path.length - this.at <= 1 ? Math.hypot(last.x - b.x, last.y - b.y) : (this.path.length - this.at) * 0.5 };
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
const SKILLS: Record<"ronde" | "normal" | "vif" | "prudent", Skill> = {
  ronde: { react: 48, wobble: 0.09, turn: 0.05, wit: 0 },
  normal: { react: 24, wobble: 0.05, turn: 0.11, wit: 0.5 },
  vif: { react: 11, wobble: 0.012, turn: 0.24, wit: 1 },
  // Un voleur qui ne cherche qu'à ne pas être vu : pour mesurer ce que les lieux permettent.
  prudent: { react: 11, wobble: 0.012, turn: 0.24, wit: 1 },
};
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
  private leg = 0;
  private chase = 0;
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

  listen(x: number, y: number, z: number, tick: number): void {
    // Un bruit donne un endroit, à un pas près.
    this.hint = { x: x + this.rng.range(-0.9, 0.9), y: y + this.rng.range(-0.9, 0.9), z, tick };
  }

  think(w: World, a: Actor): Input {
    if (this.started !== w.round) (this.started = w.round), this.seen.clear(), (this.post = this.flee = this.hint = null), (this.yaw = a.body.face), (this.chase = this.patience = this.waited = 0), (this.tastes = []), (this.until = 0), this.walker.reset();
    const b = a.body;
    if (b.st === St.Down || b.st === St.Stun) return this.press(0, b.face);
    this.watch(w, a);
    const i = this.role === "ronde" ? this.round(w, a) : this.role === "prudent" && a.team === Team.Thief ? this.sneak(w, a) : a.team === Team.Guard ? this.guard(w, a) : this.thief(w, a);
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
    return this.press(Key.Move | keys | (s.hop ? Key.Jump : 0), s.dir);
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
    const g = CLASSES[b.cls]!.weapon;
    const ez = eyeOf(b);
    if (w.tick % 20 === 0) this.drift = this.rng.range(-1, 1) * this.skill.wobble;
    const z = s.z + heightOf(o.body) * 0.55;
    this.look(dirTo(b, s) + this.drift, Math.atan2(z - ez, d) + this.drift * 0.4);
    if (w.tick - s.tick > 4 || w.tick - s.since < this.skill.react || b.cdMain > 0) return false;
    const reach = g.melee ? g.range - 0.2 : Math.min(g.range, b.cls === Cls.Costaud ? 5.5 : 22);
    return d < reach && Math.abs(wrap(dirTo(b, s) - this.yaw)) < Math.max(0.05, Math.atan2(0.3 + g.fat, d));
  }

  // --- Ronde --------------------------------------------------------------------------------------------------

  private round(w: World, a: Actor): Input {
    const route = w.def.patrols[this.index % w.def.patrols.length]!;
    const f = this.foe(w, a, 90);
    // Trois secondes de poursuite, puis il reprend sa ronde et souffle.
    if (f && !f.o.body.st && this.chase < 180) {
      this.chase++;
      const shot = this.fire(w, a, f.o, f.s, f.d) && f.d < 3.4;
      const i = f.d > 1.6 ? this.walk(w, a, f.s) : null;
      return { ...(i ?? this.press(0, this.yaw)), yaw: toTurn(this.yaw), pitch: toTurn(this.pitch), b: (i?.b ?? 0) | (shot ? Key.Main : 0) };
    }
    if (this.chase > 0 && !f) this.chase = Math.max(0, this.chase - 0.25);
    const [x, y] = route[this.leg % route.length]!;
    const to = { x, y, z: w.def.target.z };
    if (flat(a.body, to) < 1.1) {
      this.leg++;
      this.until = w.tick + 70;
    }
    if (w.tick < this.until) {
      this.look(this.yaw + 0.03);
      return this.press(0, a.body.face);
    }
    return this.head(w, a, to, Key.Walk) ?? (this.leg++, this.press(0, a.body.face));
  }

  // --- Vigile --------------------------------------------------------------------------------------------------

  private guard(w: World, a: Actor): Input {
    const b = a.body;
    const def = CLASSES[b.cls]!;
    const p = w.prize;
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
    if (p.st === Prize.Ground) return this.head(w, a, p) ?? this.press(0, b.face);
    // Cible volée : on tient la sortie ouverte, ou l'endroit d'où vient un bruit.
    if (p.st === Prize.Carried && w.exit >= 0) return this.hold(w, a, w.def.exits[w.exit]!, 4);
    if (w.cut && this.index === 0) return this.job(w, a, Job.Breaker, w.def.breaker);
    const zone = w.def.zones.findIndex((z) => inBox(w.def.target, z.box));
    const lever = zone >= 0 && !w.zoneOn[zone] && !w.cut ? w.def.switches.findIndex((s) => s.zone === zone) : -1;
    if (lever >= 0) return this.job(w, a, Job.Switch + lever, w.def.switches[lever]!);
    if (this.hint && w.tick - this.hint.tick < 260 && flat(this.hint, w.def.target) < 18) {
      if (flat(b, this.hint) < 1.5) this.hint = null;
      else return this.head(w, a, this.hint) ?? this.press(0, b.face);
    }
    return this.hold(w, a, w.def.target, 7);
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
    if (nearJob(b, { jobs: w.jobs[a.team as 0 | 1] }) === n && flat(b, to) < 0.9) return this.press(Key.Use, b.face);
    return this.head(w, a, to) ?? this.press(0, b.face);
  }

  // --- Voleur ---------------------------------------------------------------------------------------------------

  private thief(w: World, a: Actor): Input {
    const b = a.body;
    const def = CLASSES[b.cls]!;
    const p = w.prize;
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

    // La cible : la prendre, la ramasser, la sortir, ou couvrir celui qui la porte.
    if (a.bag) return this.head(w, a, w.def.exits[w.exit]!, b.cdSlide === 0 && watched ? Key.Duck : 0, danger) ?? this.press(0, b.face);
    if (p.st === Prize.Ground) return this.head(w, a, p) ?? this.press(0, b.face);
    if (p.st === Prize.Carried) return this.head(w, a, w.actors[p.by]!.body, 0, danger) ?? this.press(0, b.face);
    if (w.phase === Phase.Brief) {
      const wait = this.post ?? (this.post = this.around(w, before(w.def.target), 16));
      return w.phaseEnd - w.tick > BRIEF_TICKS * 0.7 ? this.press(0, b.face) : (this.head(w, a, wait, Key.Walk) ?? this.press(0, b.face));
    }
    // Faire le noir d'abord : l'interrupteur de la pièce, ou ses lampes, une par une.
    const zone = w.def.zones.findIndex((z) => inBox(w.def.target, z.box));
    if (this.dark && zone >= 0 && w.zoneOn[zone] && !w.cut && b.st !== St.Search && !fresh) {
      const lever = w.def.switches.findIndex((s) => s.zone === zone);
      if (lever >= 0 && w.nav.at(w.def.switches[lever]!.x, w.def.switches[lever]!.y, w.def.switches[lever]!.z) >= 0 && this.patience++ < 1500) return this.job(w, a, Job.Switch + lever, w.def.switches[lever]!);
    }
    if (b.st === St.Search && b.loot >= Job.Breaker) return this.press(Key.Use, b.face);
    if (def.id === Cls.Technicien && b.cdMain === 0 && b.ammo > 2 && b.st !== St.Search && !fresh && this.skill.wit > 0.4) {
      const lamp = w.def.lamps.findIndex((l, i) => !l.solid && w.light.lamps[i] && flat(l, w.def.target) < 8 && flat(l, b) < 12 && w.space.sees(b.x, b.y, eyeOf(b), l.x, l.y, l.z));
      if (lamp >= 0) {
        const l = w.def.lamps[lamp]!;
        const [yaw, pitch] = [dirTo(b, l), Math.atan2(l.z - eyeOf(b), flat(b, l))];
        this.look(yaw, pitch);
        return this.press(Math.abs(wrap(yaw - this.yaw)) < 0.03 && Math.abs(pitch - this.pitch) < 0.03 ? Key.Main : 0, b.face);
      }
    }
    if (def.id === Cls.Technicien && b.cdAlt === 0 && flat(b, w.def.target) < 7 && b.st !== St.Search && this.rng.chance(0.04 * this.skill.wit)) return this.press(Key.Alt, b.face);
    if (b.st === St.Search) return this.press(Key.Use, b.face);
    const to = before(w.def.target);
    if (flat(b, to) < 0.9 && Math.abs(b.z - to.z) < 1) return this.press(Key.Use, b.face);
    // Doucement quand on approche : les pas s'entendent.
    return this.head(w, a, to, flat(b, to) < 9 && !this.rng.chance(0.3) ? Key.Walk : 0, danger) ?? this.press(0, b.face);
  }

  // --- Voleur prudent --------------------------------------------------------------------------------------------

  /** Détours propres à ce robot : tous ne prennent pas le même chemin. */
  private tastes: P3[] = [];
  private waited = 0;
  /** Ce vigile verrait-il quelqu'un à cet endroit : tourné vers lui, en vue directe, assez près pour l'éclairer. */
  private faced(w: World, s: Sight, face: number, q: P3, reach = 12.5): boolean {
    const d = flat(s, q);
    if (d > reach || (d > 2.4 && Math.cos(wrap(dirTo(s, q) - face)) < 0.35)) return false;
    return w.space.sees(s.x, s.y, s.z + 1.55, q.x, q.y, q.z + 1);
  }

  private sneak(w: World, a: Actor): Input {
    const b = a.body;
    if (!this.tastes.length) this.tastes = Array.from({ length: 5 }, () => w.nav.nodes[this.rng.pick(w.nav.open)]!);
    if (b.st === St.Search) return this.press(Key.Use, b.face);
    const goal = a.bag ? w.def.exits[w.exit]! : before(w.def.target);
    if (!a.bag && flat(b, goal) < 0.9 && Math.abs(b.z - goal.z) < 1) return this.press(Key.Use, b.face);
    const guards = [...this.seen].filter(([, s]) => w.tick - s.tick < 260).map(([slot, s]) => ({ s, face: w.actors[slot]!.body.face, now: w.tick - s.tick < 8 }));
    const danger = (n: number): number => {
      const q = w.nav.nodes[n]!;
      let c = litNode(w, n) > LIT ? 2.4 : 0;
      for (const t of this.tastes) if (flat(t, q) < 7 && Math.abs(t.z - q.z) < 2) c += 1.1;
      for (const g of guards) c += this.faced(w, g.s, g.face, q) ? 7 : flat(g.s, q) < 4 ? 2.5 : 0;
      return c;
    };
    // Un vigile regarde par ici : on attend à couvert, on s'écarte si l'on est à découvert.
    const near = guards.filter((g) => g.now && flat(g.s, b) < 14);
    if (near.some((g) => this.faced(w, g.s, g.face, b))) {
      if (!this.flee || w.tick > this.until || flat(b, this.flee) < 0.6) {
        this.flee = this.cover(w, b, near);
        this.until = w.tick + 70;
        this.walker.reset();
      }
      const i = this.head(w, a, this.flee, 0, danger);
      if (i) return i;
    }
    const i = this.head(w, a, goal, 0, danger);
    if (!i) return this.press(0, b.face);
    const dir = (i.dir / 256) * 2 * Math.PI;
    const ahead = { x: b.x + Math.cos(dir) * 1.6, y: b.y + Math.sin(dir) * 1.6, z: b.z };
    if (this.waited < 420 && near.some((g) => this.faced(w, g.s, g.face, ahead))) return this.waited++, this.press(0, b.face);
    this.waited = Math.max(0, this.waited - 1);
    return { ...i, b: i.b | (guards.some((g) => flat(g.s, b) < 11) ? Key.Walk : 0) };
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
      if (!q || guards.some((g) => this.faced(w, g.s, g.face, q)) || flat(q, b) >= score) continue;
      best = q;
      score = flat(q, b);
    }
    return best;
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
const inBox = (p: P3, [x0, y0, x1, y1, z0, z1]: readonly number[]): boolean => p.x >= x0! && p.x <= x1! && p.y >= y0! && p.y <= y1! && p.z >= z0! - 0.1 && p.z <= z1!;
