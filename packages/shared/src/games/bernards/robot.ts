import { NEST, ZONES, blockDisc, findPath, walkable, type City, type Point } from "./city.js";
import { CrabSt, Key, PropSt, REACH, capacity, carrySpeed, crabRadius, nakedSpeed, toTurn, type Crab, type Input, type Prop } from "./crab.js";
import { Hs } from "./humans.js";
import { FAMILIES, PROPS } from "./props.js";
import type { Rng } from "./rng.js";

/*
 * Un joueur automatique moyen : il lit exactement ce qu'un joueur voit à l'écran (jamais l'état du
 * serveur) et réagit avec retard. Il sert à l'équilibrage, aux tests d'endurance et aux parcours.
 * Un robot qui réussit ne dit pas que le jeu est drôle : il dit qu'il est jouable.
 */

export interface RobotView {
  city: City;
  broken: Uint8Array;
  limit: number;
  level: number;
  me: Crab;
  props: readonly Prop[];
  humans: readonly { x: number; y: number; dir: number; st: number; gauge: number; who: number }[];
  /** Ticks avant l'aube. */
  left: number;
  whim: number;
  mates: readonly { slot: number; x: number; y: number; shell: number }[];
  offers: number;
}

export interface RobotStyle {
  /** Délai de réaction (ticks). */
  lag: number;
  /** Prend des risques : ne se fige qu'au dernier moment. Au-delà de 1, ne se cache ni ne lâche jamais. */
  bold: number;
}

export class Robot {
  private grids: Uint8Array[] = [];
  private gridFor = "";
  private path: Point[] = [];
  private pathTo = -1;
  private repath = 0;
  private target = -1;
  private tick = 0;
  private spook = 0;
  private stuck = 0;
  private lastX = 0;
  private lastY = 0;
  private detour = 0;
  private avoid = new Map<number, number>();
  private readonly memory: number[] = [];

  constructor(
    private readonly rng: Rng,
    private readonly style: RobotStyle = { lag: 15, bold: 0.5 },
  ) {}

  think(v: RobotView): Input {
    this.tick++;
    const c = v.me;
    const out: Input = { b: 0, dir: 0, aim: 0, choice: v.offers ? 1 + this.rng.int(v.offers) : 0 };
    if (c.st === CrabSt.Flung) {
      this.target = -1;
      return out;
    }
    const key = `${v.limit}:${v.broken.reduce((n, b) => n + b, 0)}`;
    if (key !== this.gridFor) {
      this.gridFor = key;
      this.grids = [walkable(v.city, v.broken), walkable(v.city, v.broken, 0.75), walkable(v.city, v.broken, 1.25, true)];
    }
    // Le danger, tel qu'il était à l'écran il y a `lag` ticks.
    let worst = 0;
    let chaser = 99;
    let close = 99;
    for (const h of v.humans) {
      const d = Math.hypot(h.x - c.x, h.y - c.y);
      if (h.who === c.slot && (h.st === Hs.Chase || h.st === Hs.Grab)) chaser = Math.min(chaser, d);
      if (h.who === c.slot && h.st < Hs.Chase) worst = Math.max(worst, h.gauge);
      if (h.st <= Hs.Inspect && Math.abs(Math.atan2(Math.sin(Math.atan2(c.y - h.y, c.x - h.x) - h.dir), Math.cos(Math.atan2(c.y - h.y, c.x - h.x) - h.dir))) < 1) close = Math.min(close, d);
    }
    this.memory.push(worst);
    const felt = this.memory.length > this.style.lag ? this.memory.shift()! : 0;

    const edge = (k: number) => (c.prev & k ? 0 : k);
    if (c.st === CrabSt.Carried) {
      if (this.tick % 50 === 0) out.b |= edge(Key.Use);
      return out;
    }

    if (c.shell >= 0) {
      const p = v.props[c.shell];
      if (!p) return out;
      const def = PROPS[p.k]!;
      this.target = -1;
      if (chaser < 3 && c.cd === 0 && this.style.bold <= 1 && ["jet", "flash", "danse", "charme", "fumee", "essorage"].includes(def.power)) {
        out.aim = this.steer(v, NEST.x, NEST.y, -1);
        out.b |= edge(Key.Power);
        return out;
      }
      if (chaser < 2.2 && this.tick % 20 === 0 && this.style.bold <= 1) {
        // Trop tard : on abandonne la coquille et on file.
        out.b |= edge(Key.Use);
        this.spook = 150;
        this.avoid.set(c.shell, this.tick + 900);
        return out;
      }
      const freeze = this.style.bold <= 1 && (felt > 0.25 + this.style.bold * 0.4 || (this.hiding && worst > 0.05));
      this.hiding = freeze && chaser > 8;
      if (this.hiding) {
        out.b |= Key.Duck;
        return out;
      }
      out.dir = this.steer(v, NEST.x, NEST.y, -1);
      out.b |= Key.Move;
      if (close < 5 && chaser > 12 && this.style.bold < 0.7) out.b |= Key.Soft;
      return this.unstick(c, out);
    }

    if (this.spook > 0 || chaser < 5) {
      this.spook--;
      out.dir = this.steer(v, NEST.x, NEST.y + 3, -1);
      out.b |= Key.Move;
      return this.unstick(c, out);
    }
    if (v.left < 600 && Math.hypot(c.x, c.y) > 40) return out;
    if (this.target < 0 || v.props[this.target]?.st !== PropSt.Rest || this.tick % 240 === 0) this.target = this.choose(v);
    if (this.target < 0) {
      out.dir = this.steer(v, 0, ZONES[0][0] + 6, -2);
      out.b |= Key.Move;
      return this.unstick(c, out);
    }
    const p = v.props[this.target]!;
    // Raccourci : par les égouts jusqu'au dernier quartier.
    if (v.limit > 40 && p.y > 40 && Math.hypot(c.x - NEST.x, c.y - NEST.y) < NEST.r && this.tick % 30 === 0) {
      out.b |= edge(Key.Use);
      return out;
    }
    const d = Math.hypot(p.x - c.x, p.y - c.y) - PROPS[p.k]!.r - crabRadius(v.level);
    out.dir = this.steer(v, p.x, p.y, this.target);
    if (d < REACH * 0.7) {
      if (this.tick % 8 === 0) out.b |= edge(Key.Use);
      out.b |= d > 0.1 ? Key.Move : 0;
    } else out.b |= Key.Move;
    return this.unstick(c, out);
  }

  private hiding = false;

  private choose(v: RobotView): number {
    let best = -1;
    let score = 0;
    const c = v.me;
    const cap = capacity(c, v.level, 0);
    for (let i = 0; i < v.props.length; i++) {
      const p = v.props[i]!;
      const def = PROPS[p.k]!;
      if (p.st !== PropSt.Rest || def.size > cap + 1 || (this.avoid.get(i) ?? 0) > this.tick) continue;
      const back = Math.hypot(p.x - NEST.x, p.y - NEST.y);
      const time = Math.hypot(p.x - c.x, p.y - c.y) / nakedSpeed(c) + back / carrySpeed(def.size, cap, !!def.wheels);
      if (time * 60 > v.left - 240) continue;
      const crowd = v.humans.filter((h) => h.st < Hs.Guest && Math.hypot(h.x - p.x, h.y - p.y) < 5).length;
      const s = ((FAMILIES[def.size]! * (p.k === v.whim ? 3 : 1)) / (time + 3)) * (1 - crowd * 0.18) * this.rng.range(0.75, 1.25);
      if (s > score) {
        score = s;
        best = i;
      }
    }
    return best;
  }

  private steer(v: RobotView, x: number, y: number, id: number): number {
    const c = v.me;
    if (this.pathTo !== id || !this.path.length || --this.repath <= 0) {
      const size = c.shell >= 0 ? PROPS[v.props[c.shell]!.k]!.size : 1;
      this.path = findPath(this.around(v, size, id), c.x, c.y, x, y, v.limit);
      this.pathTo = id;
      this.repath = 45;
    }
    while (this.path.length > 1 && Math.hypot(this.path[0]!.x - c.x, this.path[0]!.y - c.y) < 0.8) this.path.shift();
    const p = this.path[0] ?? { x, y };
    return toTurn(Math.atan2(p.y - c.y, p.x - c.x) + (this.detour > 0 ? 1.4 : 0));
  }

  /** La grille du décor, moins les gros objets posés, qu'on ne traverse pas. */
  private around(v: RobotView, size: number, goal: number): Uint8Array {
    const g = this.grids[size >= 5 ? 2 : size >= 3 ? 1 : 0]!;
    if (size >= 5) return g;
    const out = g.slice();
    const mine = size >= 3 ? 0.65 : 0.4;
    for (let i = 0; i < v.props.length; i++) {
      const p = v.props[i]!;
      if (i === goal || p.st !== PropSt.Rest || PROPS[p.k]!.size < 3) continue;
      blockDisc(out, p.x, p.y, PROPS[p.k]!.r * 0.85 + mine);
    }
    return out;
  }

  private unstick(c: Crab, out: Input): Input {
    if (this.detour > 0) this.detour--;
    if (this.tick % 30 === 0) {
      this.stuck = Math.hypot(c.x - this.lastX, c.y - this.lastY) < 0.25 ? this.stuck + 1 : 0;
      this.lastX = c.x;
      this.lastY = c.y;
      if (this.stuck > 1) {
        this.detour = 25;
        this.path = [];
        if (this.target >= 0 && this.stuck > 4) this.avoid.set(this.target, this.tick + 900), (this.target = -1);
      }
    }
    return out;
  }
}
