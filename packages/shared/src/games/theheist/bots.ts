import { GRAB_RANGE, Key, SHOT_TICKS, St, Team, eyeOf, heightOf, toTurn, type Input } from "./body.js";
import { PLATFORM, TRACK, before } from "./maps.js";
import { PROPS } from "./props.js";
import type { Rng } from "./rng.js";
import type { Thing } from "./space.js";
import { BRIEF_TICKS, Phase, SHOT_RANGE, seesBody, type Actor, type World } from "./sim.js";

/*
 * Les robots, des deux côtés. Ils appuient sur les mêmes touches que les joueurs et ne trichent pas : un
 * vigile robot ne sait d'un objet que ce qu'il voit (il bouge, il n'était pas là au briefing) ou entend ;
 * un voleur robot ne connaît des vigiles que ceux qu'il voit.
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

/** Ce qui change avec le réglage « Vigilance » : 0 faible, 1 normale, 2 forte. */
const SKILL = [
  { react: 38, memory: 0.18, gauge: 0.6, wobble: 0.055, sight: 13, tempo: 0.82, lull: 1300, reflex: 0.2 },
  { react: 26, memory: 0.34, gauge: 0.95, wobble: 0.035, sight: 16, tempo: 0.92, lull: 960, reflex: 0.5 },
  // Un joueur vif : 180 ms de réaction, visée sûre, gestes enchaînés. Rien de plus que ce qu'il voit et entend.
  { react: 11, memory: 0.62, gauge: 1.7, wobble: 0.008, sight: 22, tempo: 1, lull: 300, reflex: 1 },
] as const;

const dirTo = (a: P3, b: P3): number => Math.atan2(b.y - a.y, b.x - a.x);
const press = (b: number, dir: number, yaw = dir, pitch = 0): Input => ({ b, dir: Math.round((dir / (2 * Math.PI)) * 256) & 255, yaw: toTurn(yaw), pitch: toTurn(pitch) });

export class Brain {
  private readonly walker: Walker;
  private readonly skill: (typeof SKILL)[number];
  private goal: P3 | null = null;
  private until = 0;
  private was = 0;

  // Vigile
  private readonly gauge = new Map<number, number>();
  private target = -1;
  private seen: P3 & { tick: number } = { x: 0, y: 0, z: 0, tick: -1e9 };
  private suspect: { slot: number; thing: number; x: number; y: number; z: number; since: number } | null = null;
  private readonly judged = new Set<string>();
  private hint: (P3 & { tick: number }) | null = null;
  private yaw = 0;
  private lastAlarm = -1;
  private hot = 0;

  // Voleur
  private loot = -1;
  private exit: P3 | null = null;
  /** Entre deux coups, un voleur robot reste caché : il laisse de la place aux joueurs, et une cible aux vigiles. */
  private lull = -1;
  private haul: Thing | null = null;
  private haulUntil = 0;
  private freeze = 0;
  private calm = 0;
  private flee: P3 | null = null;
  private nextTool = 0;
  /** Où j'ai vu chaque vigile pour la dernière fois. */
  private readonly spotted = new Map<number, P3 & { tick: number }>();

  constructor(
    private readonly rng: Rng,
    level: number,
  ) {
    this.walker = new Walker(rng);
    this.skill = SKILL[level]!;
  }

  heard(near: number): void {
    if (near) this.hot = 240;
  }
  listen(x: number, y: number, z: number, tick: number): void {
    // Un bruit donne un endroit, à un pas près.
    if (this.target < 0) this.hint = { x: x + this.rng.range(-0.9, 0.9), y: y + this.rng.range(-0.9, 0.9), z, tick };
  }

  think(w: World, a: Actor): Input {
    const i = a.team === Team.Guard ? this.guard(w, a) : this.thief(w, a);
    // Une touche n'agit qu'à l'appui : les robots relâchent un tick sur deux.
    const pulses = Key.Use | Key.Main | Key.Alt | Key.Jump | Key.Drop;
    const hold = a.body.st === St.Search ? Key.Use : 0;
    const b = i.b & ~(this.was & pulses & ~hold);
    this.was = b;
    return { ...i, b };
  }

  // --- Vigile -----------------------------------------------------------------------------------------

  private guard(w: World, a: Actor): Input {
    const b = a.body;
    const k = this.skill;
    const ez = eyeOf(b);
    const dim = w.def.event === "averse" && w.eventOn ? 0.55 : 1;
    const range = k.sight * dim;
    let prey = -1;
    let near = 99;
    for (const o of w.actors) {
      if (o.team !== Team.Thief || o.body.st === St.Caught || o.safe > 0) {
        this.gauge.delete(o.slot);
        continue;
      }
      const q = o.body;
      const d = Math.hypot(q.x - b.x, q.y - b.y);
      const off = Math.abs(wrap(dirTo(b, q) - this.yaw));
      let g = this.gauge.get(o.slot) ?? 0;
      const visible = d < range && off < (d < 2.5 ? 2 : 0.95) && (w.tick + o.slot) % 3 === 0 ? seesBody(w, b.x, b.y, ez, q.x, q.y, q.z, heightOf(q)) : d < range && off < 0.95 && g > 0 && this.gauge.has(o.slot);
      if (visible) {
        const v = Math.hypot(q.vx, q.vy);
        if (q.k < 0) g += 1 / Math.max(6, k.react * (0.5 + d / 14));
        else if (v > 0.5 && !(w.def.event === "jackpot" && w.eventOn)) g += (k.gauge * Math.min(1.4, v / 2.6) * (1.25 - d / (range * 1.1))) / 62;
        else g -= 0.004;
        if (q.k < 0 && g >= 1 && d < near) (prey = o.slot), (near = d);
        if (q.k >= 0 && g >= 1) this.suspect = { slot: o.slot, thing: -1, x: q.x, y: q.y, z: q.z, since: this.suspect?.slot === o.slot ? this.suspect.since : w.tick };
      } else g -= 0.006;
      this.gauge.set(o.slot, Math.max(0, Math.min(1.2, g)));
    }
    if (prey >= 0) {
      this.target = prey;
      const q = w.actors[prey]!.body;
      this.seen = { x: q.x, y: q.y, z: q.z, tick: w.tick };
      this.suspect = null;
    }
    this.memorize(w, a, ez);
    if (this.hot > 0) this.hot--;

    // 1. Poursuite.
    if (this.target >= 0) {
      const o = w.actors[this.target]!;
      if (w.tick - this.seen.tick > 170 || o.body.st === St.Caught) (this.target = -1), (this.until = 0), this.walker.reset();
      else {
        const fresh = w.tick - this.seen.tick < 8;
        const d = Math.hypot(this.seen.x - b.x, this.seen.y - b.y);
        const yaw = dirTo(b, this.seen);
        this.look(yaw, 0.2);
        if (fresh && o.body.k < 0 && d < GRAB_RANGE - 0.25 && Math.abs(o.body.z - b.z) < 1.2 && b.st === St.Free) return press(Key.Move | Key.Use, yaw);
        // Tirer pour ralentir : seulement de loin, et avec de la réserve.
        if (fresh && o.body.k < 0 && d > 3.4 && d < SHOT_RANGE - 1 && b.charge >= SHOT_TICKS * (k.reflex > 0.9 ? 1 : 2) && b.cdMain === 0 && this.rng.chance(0.03 + 0.25 * k.reflex ** 3)) return press(Key.Move | Key.Main, yaw, yaw + this.rng.range(-1, 1) * k.wobble, Math.atan2(o.body.z + 1 - ez, d));
        // Redevenu objet sous nos yeux : on sait lequel.
        if (w.tick - this.seen.tick < 20 && o.body.k >= 0 && d < 9 && seesBody(w, b.x, b.y, ez, o.body.x, o.body.y, o.body.z, heightOf(o.body))) this.suspect = { slot: o.slot, thing: -1, x: o.body.x, y: o.body.y, z: o.body.z, since: w.tick }, (this.target = -1);
        const s = this.walker.go(w, a, this.seen);
        if (s) return press(Key.Move | (s.hop ? Key.Jump : 0), d < 3 && fresh && Math.abs(this.seen.z - b.z) < 0.4 ? yaw : s.dir, this.yaw);
        this.target = -1;
      }
    }

    // 2. Un objet louche : s'approcher, viser, tirer.
    if (this.suspect) {
      const s = this.suspect;
      const o = s.slot >= 0 ? w.actors[s.slot]! : null;
      const gone = o ? o.body.k < 0 || o.body.st === St.Caught || Math.hypot(o.body.x - s.x, o.body.y - s.y) > 4 : w.things[s.thing]!.k < 0;
      if (gone || w.tick - s.since > 420) this.suspect = null;
      else {
        const d = Math.hypot(s.x - b.x, s.y - b.y);
        const yaw = dirTo(b, s);
        this.look(yaw, 0.16);
        const h = o ? heightOf(o.body) : PROPS[w.things[s.thing]!.k]!.h;
        const clear = d < 6.5 && seesBody(w, b.x, b.y, ez, s.x, s.y, s.z, h);
        if (clear && b.charge >= SHOT_TICKS && b.cdMain === 0 && Math.abs(wrap(yaw - this.yaw)) < 0.12 && w.tick - s.since > k.react) {
          this.suspect = null;
          if (o) this.gauge.set(o.slot, 0.5);
          return press(Key.Main, yaw, yaw + this.rng.range(-1, 1) * k.wobble, Math.atan2(s.z + h * 0.5 - ez, d) + this.rng.range(-1, 1) * k.wobble);
        }
        if (clear) return press(b.charge >= SHOT_TICKS ? 0 : 0, yaw, this.yaw);
        const g = this.walker.go(w, a, s);
        if (g) return press(Key.Move | (g.hop ? Key.Jump : 0), g.dir, this.yaw);
        this.suspect = null;
      }
    }

    // 3. Un vol signalé, un bruit, ou la ronde.
    const alarm = w.alarms.at(-1);
    if (alarm && alarm.tick !== this.lastAlarm && w.tick - alarm.tick < 240) {
      this.lastAlarm = alarm.tick;
      if (Math.hypot(alarm.x - b.x, alarm.y - b.y) < 26 || this.rng.chance(0.5)) this.setGoal(alarm, w.tick + 420);
    }
    if (this.hint && w.tick - this.hint.tick < 150) {
      this.setGoal(this.hint, w.tick + 200);
      this.hint = null;
    }
    if (b.cdAlt === 0 && w.phase === Phase.Play && this.rng.chance(0.004)) return press(Key.Alt, b.face, this.yaw);
    if (!this.goal || w.tick > this.until) this.patrol(w, a);
    const g = this.goal && this.walker.go(w, a, this.goal);
    if (!g || g.left < 1.6) {
      // Sur place : un tour d'horizon, puis on repart.
      if (g) this.until = Math.min(this.until, w.tick + 70);
      else this.goal = null;
      this.look(this.yaw + 0.035 * (a.slot % 2 ? 1 : -1), 0.08);
      return press(0, b.face, this.yaw);
    }
    const sweep = Math.sin(w.tick * 0.03 + a.slot * 2) * 0.55;
    this.look(g.dir + sweep, 0.07);
    const slow = this.hot > 0 || (w.tick + a.slot * 97) % 600 > 600 * k.tempo;
    return press(Key.Move | (slow ? Key.Walk : 0) | (g.hop ? Key.Jump : 0), g.dir, this.yaw);
  }

  private look(yaw: number, by: number): void {
    const d = wrap(yaw - this.yaw);
    this.yaw = wrap(this.yaw + Math.max(-by, Math.min(by, d)));
  }

  private setGoal(p: P3, until: number): void {
    this.goal = { x: p.x, y: p.y, z: p.z };
    this.until = until;
  }

  private patrol(w: World, a: Actor): void {
    // Surtout autour des vitrines encore pleines ; au Casse, partout où il y a des objets.
    const full: P3[] = [...w.loots.filter((l) => l.full).map(before), ...(w.loots.some((l) => !l.full) ? w.def.exits : [])];
    const other = w.actors.find((o) => o !== a && o.team === Team.Guard);
    const list: P3[] = full.length && this.rng.chance(w.settings.mode === "casse" ? 0.45 : 0.72) ? full : w.things.filter((t) => t.k >= 0);
    let best: P3 | null = null;
    let score = -Infinity;
    for (let i = 0; i < 6; i++) {
      const p = this.rng.pick(list);
      const s = -Math.abs(Math.hypot(p.x - a.body.x, p.y - a.body.y) - 14) + (other ? Math.min(20, Math.hypot(p.x - other.body.x, p.y - other.body.y)) * 0.6 : 0) + this.rng.range(0, 8);
      if (s > score) (score = s), (best = p);
    }
    if (best) this.setGoal(best, w.tick + 900);
  }

  /** « Ça n'était pas là » : la mémoire du briefing, faillible, une fois par objet. */
  private memorize(w: World, a: Actor, ez: number): void {
    if (this.suspect || this.target >= 0 || w.settings.mode === "casse" || (w.tick + a.slot * 7) % 24) return;
    const b = a.body;
    const known = (k: number, x: number, y: number): boolean => w.memo.some((m) => m.k === k && Math.hypot(m.x - x, m.y - y) < 1.1);
    const look = (slot: number, thing: number, t: Thing): void => {
      if (this.suspect || Math.hypot(t.x - b.x, t.y - b.y) > 7.5 || Math.abs(wrap(dirTo(b, t) - this.yaw)) > 0.9 || known(t.k, t.x, t.y)) return;
      const key = `${t.k}:${Math.round(t.x)}:${Math.round(t.y)}`;
      if (this.judged.has(key) || !seesBody(w, b.x, b.y, ez, t.x, t.y, t.z, PROPS[t.k]!.h)) return;
      this.judged.add(key);
      if (this.rng.chance(this.skill.memory * (this.hot > 0 ? 1.8 : 1))) this.suspect = { slot, thing, x: t.x, y: t.y, z: t.z, since: w.tick };
    };
    w.things.forEach((t, i) => t.k >= 0 && look(-1, i, t));
    for (const o of w.actors) if (o.team === Team.Thief && o.body.k >= 0) look(o.slot, -1, { k: o.body.k, x: o.body.x, y: o.body.y, z: o.body.z, dir: 0 });
  }

  // --- Voleur --------------------------------------------------------------------------------------------

  private thief(w: World, a: Actor): Input {
    const b = a.body;
    if (b.st === St.Caught || b.st === St.Stun) return press(0, b.face);
    const ez = eyeOf(b);
    // Le vigile visible le plus proche, et regarde-t-il par ici ?
    let guard: Actor | null = null;
    let near = 99;
    let watched = false;
    for (const g of w.actors) {
      if (g.team !== Team.Guard) continue;
      const d = Math.hypot(g.body.x - b.x, g.body.y - b.y);
      if (d > 24 || Math.abs(g.body.z - b.z) > 5 || !seesBody(w, b.x, b.y, ez, g.body.x, g.body.y, g.body.z, 1.75)) continue;
      this.spotted.set(g.slot, { x: g.body.x, y: g.body.y, z: g.body.z, tick: w.tick });
      if (d < near) (near = d), (guard = g);
      if (d < 19 && Math.abs(wrap(dirTo(g.body, b) - g.body.face)) < 1.05) watched = true;
    }
    this.calm = guard && (watched || near < 7) ? 0 : this.calm + 1;

    // 1. Découvert : courir, glisser, fumer, puis se refondre dans le décor.
    if (b.k < 0 && guard && near < 14 && (a.hunted > 0 || watched || near < 6) && w.phase === Phase.Play) {
      if (b.st === St.Search && near > 9 && w.loots[b.loot]!.work > 80) return press(Key.Use, b.face);
      const quick = this.skill.reflex ** 2;
      // Au dernier moment aussi : devenir un objet oblige le vigile à tirer d'abord.
      if (b.cd === 0 && (near > 7.5 || !watched || (near < 3.4 && this.rng.chance(quick * 0.25)))) {
        const s = this.disguise(w, a, 3.2);
        if (s) return s;
      }
      if (b.cdMain === 0 && near < 6 && this.rng.chance(0.06 + 0.2 * quick)) return press(Key.Main | Key.Move, dirTo(guard.body, b));
      if (!this.flee || w.tick > this.until || Math.hypot(this.flee.x - b.x, this.flee.y - b.y) < 2) {
        this.flee = this.refuge(w, b, guard.body);
        this.until = w.tick + 150;
        this.walker.reset();
      }
      const gx = guard.body;
      const s = this.walker.go(w, a, this.flee, (n) => (Math.hypot(w.nav.nodes[n]!.x - gx.x, w.nav.nodes[n]!.y - gx.y) < 5 ? 8 : 0));
      const slide = near < 5 && b.cdSlide === 0 && this.rng.chance(0.05 + 0.4 * quick) ? Key.Duck : 0;
      return s ? press(Key.Move | slide | (s.hop ? Key.Jump : 0), s.dir) : press(Key.Move, dirTo(guard.body, b));
    }
    this.flee = null;

    // 2. Déguisé et regardé : on ne bouge plus. Trop près trop longtemps : un leurre, ou on tente la fuite.
    if (b.k >= 0 && guard && (watched || near < 5) && near < 17) {
      if (this.freeze <= 0) this.freeze = 60 + this.rng.int(150);
      if (b.cdAlt === 0 && w.tick > this.nextTool && near > 6 && this.rng.chance(0.004)) return (this.nextTool = w.tick + 900), press(Key.Alt, b.face);
      return press(0, b.face);
    }
    if (this.freeze > 0) {
      this.freeze--;
      return press(0, b.face);
    }

    // 3. Sac plein : vers l'issue la moins gardée.
    const casse = w.settings.mode === "casse";
    if (a.bag >= 0 || (casse && b.k >= 0)) {
      this.lull = -1;
      // Au Casse, le fourgon est la seule issue, et l'objet qu'on porte se vend aussi.
      if (casse) this.exit = w.def.exits[0]!;
      else if (!this.exit || w.tick > this.until) {
        const risk = (e: P3): number => Math.hypot(e.x - b.x, e.y - b.y) - Math.min(18, ...this.recent(w.tick).map((g) => Math.hypot(g.x - e.x, g.y - e.y))) * 1.2;
        this.exit = [...w.def.exits].sort((p, q) => risk(p) - risk(q))[0]!;
        this.until = w.tick + 500;
      }
      if (casse && b.k < 0 && b.cd === 0) {
        const s = this.disguise(w, a, 4);
        if (s) return s;
      }
      if (!casse && b.k >= 0 && this.calm > 150 && this.rng.chance(0.02)) return press(Key.Drop, b.face);
      const s = this.walker.go(w, a, this.exit!);
      return s ? press(Key.Move | (s.hop ? Key.Jump : 0), s.dir) : press(0, b.face);
    }
    this.exit = null;

    if (!casse && w.phase === Phase.Play && b.st === St.Free) {
      if (this.lull < 0) this.lull = w.tick + this.rng.int(this.skill.lull);
      if (w.tick < this.lull) {
        if (b.k >= 0) return press(0, b.face);
        const s = b.cd === 0 ? this.disguise(w, a, 7) : null;
        if (s) return s;
      }
    }
    // Au Casse, un gros objet vaut presque une vitrine : on alterne.
    if (casse && w.phase === Phase.Play && b.st === St.Free) {
      if (w.tick > this.haulUntil) (this.haul = this.rng.chance(0.55) ? this.prize(w, b) : null), (this.haulUntil = w.tick + 900);
      const h = this.haul;
      if (h && b.cd === 0) {
        if (h.k < 0) this.haulUntil = 0;
        else if (Math.hypot(h.x - b.x, h.y - b.y) < 2.2 && Math.abs(h.z - b.z) < 0.8) {
          const yaw = dirTo(b, h);
          return press(Key.Use, yaw, yaw, Math.atan2(h.z + PROPS[h.k]!.h * 0.55 - eyeOf(b), Math.max(0.3, Math.hypot(h.x - b.x, h.y - b.y))));
        } else {
          const s = this.walker.go(w, a, h);
          if (s) return press(Key.Move | (s.hop ? Key.Jump : 0), s.dir);
          this.haul = null;
        }
      }
    }
    // 4. Aller vers une vitrine, et la vider quand personne ne regarde.
    if (this.loot < 0 || !w.loots[this.loot]!.full || w.tick > this.until) {
      this.loot = this.choose(w, a);
      this.until = w.tick + 1500;
    }
    if (this.loot < 0) return press(0, b.face);
    const l = before(w.loots[this.loot]!);
    const d = Math.hypot(l.x - b.x, l.y - b.y);
    if (b.st === St.Search) return press(Key.Use, b.face);
    if (w.phase === Phase.Brief && w.phaseEnd - w.tick < BRIEF_TICKS * 0.4 && b.k < 0) {
      const s = this.disguise(w, a, 6);
      if (s) return s;
    }
    if (d < 0.7 && Math.abs(l.z - b.z) < 1) {
      if (w.phase !== Phase.Play) return press(0, b.face);
      if (b.k >= 0) return this.calm > 25 ? press(Key.Drop, dirTo(b, l)) : press(0, b.face);
      return press(Key.Use, dirTo(b, l));
    }
    // À couvert, on marche en objet ; loin de tout regard depuis un moment, on court.
    if (b.k >= 0 && this.calm > 200 && d > 9 && this.rng.chance(0.02)) return press(Key.Drop, b.face);
    if (b.k < 0 && b.cd === 0 && d < 9 && d > 3 && this.calm < 400) {
      const s = this.disguise(w, a, 2.6);
      if (s) return s;
    }
    const others = this.recent(w.tick).filter((g) => Math.hypot(g.x - b.x, g.y - b.y) < 16);
    const s = this.walker.go(w, a, l, (n) => {
      const q = w.nav.nodes[n]!;
      return others.some((g) => Math.hypot(q.x - g.x, q.y - g.y) < 5) ? 3 : 0;
    });
    if (!s) return (this.until = 0), press(0, b.face);
    return press(Key.Move | (s.hop ? Key.Jump : 0), s.dir);
  }

  private recent(tick: number): (P3 & { tick: number })[] {
    return [...this.spotted.values()].filter((g) => tick - g.tick < 420);
  }

  /** L'objet le plus proche, visé et copié ; null s'il n'y en a pas à portée. */
  private disguise(w: World, a: Actor, reach: number): Input | null {
    const b = a.body;
    let best: Thing | null = null;
    let near = reach;
    for (const t of w.things) {
      if (t.k < 0 || Math.abs(t.z - b.z) > 0.8) continue;
      const d = Math.hypot(t.x - b.x, t.y - b.y);
      if (d < near) (near = d), (best = t);
    }
    if (!best) return null;
    const yaw = dirTo(b, best);
    const pitch = Math.atan2(best.z + PROPS[best.k]!.h * 0.55 - eyeOf(b), Math.max(0.3, near));
    if (near < 3) return press(Key.Use, yaw, yaw, pitch);
    const s = this.walker.go(w, a, best);
    return s ? press(Key.Move | (s.hop ? Key.Jump : 0), s.dir) : null;
  }

  /** L'objet qui rapporte le plus pour le chemin à faire. */
  private prize(w: World, b: P3): Thing | null {
    let best: Thing | null = null;
    let score = -Infinity;
    for (const t of w.things) {
      if (t.k < 0) continue;
      const s = [0, 2, 4, 8][PROPS[t.k]!.size]! * 2 - Math.hypot(t.x - b.x, t.y - b.y) * 0.5 + this.rng.range(0, 6);
      if (s > score) (score = s), (best = t);
    }
    return best;
  }

  private choose(w: World, a: Actor): number {
    let best = -1;
    let score = -Infinity;
    w.loots.forEach((l, i) => {
      if (!l.full) return;
      const mates = w.actors.filter((o) => o !== a && o.team === Team.Thief && Math.hypot(o.body.x - l.x, o.body.y - l.y) < 6).length;
      const s = -Math.hypot(l.x - a.body.x, l.y - a.body.y) * 0.5 - mates * 9 + l.work * 0.06 + this.rng.range(0, 14);
      if (s > score) (score = s), (best = i);
    });
    return best;
  }

  private refuge(w: World, b: P3, from: P3): P3 {
    let best: P3 = b;
    let score = -Infinity;
    for (let i = 0; i < 14; i++) {
      const at = this.rng.pick(w.nav.open);
      const n = w.nav.nodes[at]!;
      const d = Math.hypot(n.x - b.x, n.y - b.y);
      if (d < 7 || d > 24 || w.nav.degree(at) < 4) continue;
      const away = Math.hypot(n.x - from.x, n.y - from.y);
      const hidden = w.space.sees(from.x, from.y, from.z + 1.5, n.x, n.y, n.z + 1) ? 0 : 9;
      const s = away + hidden - Math.abs(wrap(dirTo(b, n) - dirTo(from, b))) * 3;
      if (s > score) (score = s), (best = n);
    }
    return best;
  }
}
