import { HALF_W, NEST, contact, resolve, type City, type Obstacle } from "./city.js";
import { hasMue } from "./mues.js";
import { POWERS, PROPS, type Power } from "./props.js";

/*
 * Un crabe, un pas de temps. La même fonction tourne sur le serveur et, en avance, chez le joueur :
 * c'est elle qui rend ses propres gestes immédiats. Elle ne touche qu'à son crabe ; tout ce qui
 * concerne les autres passe par `env`, que chaque côté remplit à sa façon.
 */

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

export const Key = {
  Move: 1,
  /** Marcher doucement. */
  Soft: 2,
  /** Rentrer dans sa coquille. */
  Duck: 4,
  /** S'installer, sortir. */
  Use: 8,
  /** Pouvoir de l'objet ; tout nu, pincer. */
  Power: 16,
  /** Lever la pince pour appeler les autres. */
  Signal: 32,
} as const;

export interface Input {
  b: number;
  /** Direction de marche et de visée, en 1/256 de tour. */
  dir: number;
  aim: number;
  /** Mue choisie entre deux nuits (1 à 3), 0 sinon. */
  choice: number;
}

export const CrabSt = { Free: 0, Carried: 1, Flung: 2 } as const;
export type CrabState = (typeof CrabSt)[keyof typeof CrabSt];
export const Boost = { None: 0, Jet: 1, Spin: 2 } as const;

export interface Crab {
  slot: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  face: number;
  st: CrabState;
  /** Objet porté (indice), -1 : tout nu. */
  shell: number;
  duck: number;
  cd: number;
  boost: number;
  boostK: number;
  boostDir: number;
  prev: number;
  mues: number;
  signal: number;
}

export const newCrab = (slot: number): Crab => ({ slot, x: 0, y: 0, vx: 0, vy: 0, face: Math.PI / 2, st: CrabSt.Free, shell: -1, duck: 0, cd: 0, boost: 0, boostK: 0, boostDir: 0, prev: 0, mues: 0, signal: 0 });

/** Au repos, porté par un crabe, emporté par un humain, logé à l'égout. */
export const PropSt = { Rest: 0, Worn: 1, Taken: 2, Home: 3 } as const;

export interface Prop {
  k: number;
  x: number;
  y: number;
  dir: number;
  st: number;
  /** Temps restant d'un pouvoir qui dure (télé allumée, musique). */
  on: number;
  /** Humain assis, endormi ou enfermé dessus (indice), -1 sinon. */
  guest: number;
  /** Recharge restante de son pouvoir, quand personne ne le porte (ticks). */
  cool: number;
}

export interface CrabEvent {
  e: "enter" | "leave" | "toobig" | "home" | "power" | "pinch" | "bump" | "signal" | "crush" | "dive";
  /** Objet concerné, ou décor écrasé. */
  n: number;
}

export interface CrabEnv {
  city: City;
  broken: Uint8Array;
  limit: number;
  level: number;
  props: readonly Prop[];
  /** Bouche d'égout où ressortir ; aucune tant qu'un équipier chargé est à côté : la touche sert à l'aider. */
  exit: { x: number; y: number } | null;
  /** Entre deux nuits : on se promène, on ne vole plus rien. */
  resting: boolean;
  /** Combien d'autres crabes sous cet objet. */
  others(slot: number, prop: number): number;
  /** Équipiers tout près, prêts à aider : on peut commencer à soulever en les attendant. */
  helpers(slot: number, x: number, y: number): number;
  /** Où tirent les autres (somme de leurs directions). */
  pull(slot: number, prop: number): { x: number; y: number };
  emit(e: CrabEvent): void;
}

/** Bit de `prev` : la touche « s'installer » n'a pas été relâchée depuis la dernière sortie. */
const LATCH = 64;

/** Portée du geste « s'installer », au-delà du bord de l'objet. */
export const REACH = 1.2;
const MAX_RIDERS = 3;

export const turn = (u8: number): number => (u8 / 256) * Math.PI * 2;
export const toTurn = (rad: number): number => Math.round((rad / (Math.PI * 2)) * 256) & 255;

/** Rayon d'un crabe tout nu : il grandit avec l'équipe. */
export const crabRadius = (level: number): number => 0.27 + level * 0.065;

/** Taille d'objet qu'un crabe porte sans peiner. */
export const capacity = (c: Crab, level: number, others: number): number => level + (hasMue(c.mues, "haltere") ? 1 : 0) + others;

/** Vitesse de marche (m/s) avec un objet de taille `size`. */
export function carrySpeed(size: number, cap: number, wheels: boolean): number {
  const over = size - cap;
  if (over > 1) return 0.8;
  if (over === 1) return wheels ? 3.4 : 2.7;
  return [4.1, 4.6, 5][Math.min(2, -over)]! + (wheels ? 1.1 : 0);
}

export const nakedSpeed = (c: Crab): number => (hasMue(c.mues, "sprint") ? 7.4 : 5.6);
export const cooldownOf = (c: Crab, power: Power): number => Math.round(POWERS[power].cooldown * (hasMue(c.mues, "melomane") ? 0.5 : 1));

/** Objet dans lequel ce crabe s'installerait maintenant ; `big` : à portée, mais trop gros pour lui. */
export function shellInReach(c: Crab, env: CrabEnv): { i: number; big: boolean } {
  let best = -1;
  let bestD = 99;
  let big = false;
  const me = crabRadius(env.level);
  for (let i = 0; i < env.props.length; i++) {
    const p = env.props[i]!;
    if (p.st !== PropSt.Rest && p.st !== PropSt.Worn) continue;
    const def = PROPS[p.k]!;
    const d = Math.hypot(p.x - c.x, p.y - c.y) - def.r - me;
    // Un équipier qui porte avance : on l'attrape d'un peu plus loin.
    if (d > (p.st === PropSt.Worn ? REACH + 1.4 : REACH) || d >= bestD) continue;
    const inside = p.st === PropSt.Worn ? env.others(c.slot, i) : 0;
    // On ne se serre qu'à partir d'une télé : une casserole n'a qu'une place.
    if (p.st === PropSt.Worn && (def.size < 3 || inside >= MAX_RIDERS || inside === 0)) continue;
    best = i;
    bestD = d;
    big = def.size > capacity(c, env.level, inside + (def.size >= 3 ? env.helpers(c.slot, p.x, p.y) : 0)) + 1;
  }
  return { i: best, big };
}

/** De quel côté contourner : +1, -1, ou 0 quand rien ne dit où aller. */
function slideSide(city: City, o: Obstacle, x: number, y: number, along: boolean): number {
  if (o.k === "casino") return 0;
  if (o.k === "boutique") {
    const gate = city.gates[o.y < 50 ? 0 : 1]!.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));
    return Math.sign(gate - x);
  }
  return along ? Math.sign(x - o.x) || 1 : Math.sign(y - o.y) || 1;
}

export function stepCrab(c: Crab, input: Input, env: CrabEnv): void {
  const inp = env.resting ? { ...input, b: input.b & (Key.Move | Key.Soft | Key.Signal) } : input;
  const pressed = inp.b & ~c.prev;
  // « S'installer » se maintient : on attrape au passage. Après être sorti, il faut relâcher d'abord.
  const latched = inp.b & Key.Use ? c.prev & LATCH : 0;
  c.prev = inp.b | latched;
  if (c.cd > 0) c.cd--;
  if (c.signal > 0) c.signal--;
  if (pressed & Key.Signal && c.signal === 0) {
    c.signal = 60;
    env.emit({ e: "signal", n: 0 });
  }
  if (c.st === CrabSt.Flung) return;
  const worn = c.shell >= 0 ? env.props[c.shell] : undefined;
  if (c.st === CrabSt.Carried) {
    if (worn) {
      c.x = worn.x;
      c.y = worn.y;
    }
    c.vx = c.vy = 0;
    if (pressed & Key.Use) leave(c, inp, env);
    return;
  }

  if (inp.b & Key.Use) {
    if (c.shell >= 0) {
      if (pressed & Key.Use) leave(c, inp, env);
    } else if (!latched) {
      const { i, big } = shellInReach(c, env);
      if (i >= 0 && !big) {
        const p = env.props[i]!;
        c.shell = i;
        c.x = p.x;
        c.y = p.y;
        c.vx = c.vy = 0;
        c.boost = 0;
        // La recharge appartient à l'objet : en sortir et y rentrer ne la raccourcit pas.
        c.cd = Math.max(p.cool, 12);
        env.emit({ e: "enter", n: i });
      } else if (i >= 0 && pressed & Key.Use) env.emit({ e: "toobig", n: i });
      else if (i < 0 && pressed & Key.Use && env.exit && Math.hypot(c.x - NEST.x, c.y - NEST.y) < NEST.r + 0.5) {
        // Par les égouts, jusqu'au dernier quartier ouvert.
        c.x = env.exit.x;
        c.y = env.exit.y;
        c.vx = c.vy = 0;
        c.prev |= LATCH;
        env.emit({ e: "dive", n: 0 });
      }
    }
  }

  const def = c.shell >= 0 && env.props[c.shell] ? PROPS[env.props[c.shell]!.k]! : null;
  const others = def ? env.others(c.slot, c.shell) : 0;
  c.duck = inp.b & Key.Duck ? 1 : 0;

  if (pressed & Key.Power && c.cd === 0) {
    if (def) {
      c.cd = cooldownOf(c, def.power);
      if (def.power === "jet") {
        c.boost = POWERS.jet.lasts;
        c.boostK = Boost.Jet;
        c.boostDir = turn(inp.aim);
      } else if (def.power === "essorage") {
        c.boost = POWERS.essorage.lasts;
        c.boostK = Boost.Spin;
      }
      env.emit({ e: "power", n: c.shell });
    } else {
      c.cd = 34;
      c.face = turn(inp.aim);
      c.vx = Math.cos(c.face) * 8;
      c.vy = Math.sin(c.face) * 8;
      env.emit({ e: "pinch", n: 0 });
    }
  }

  // Vitesse voulue. À plusieurs sous le même objet, chacun tire de son côté.
  let wx = 0;
  let wy = 0;
  if (inp.b & Key.Move && !c.duck) {
    const a = turn(inp.dir);
    wx = Math.cos(a);
    wy = Math.sin(a);
  }
  if (others) {
    const o = env.pull(c.slot, c.shell);
    wx = (wx + o.x) / (others + 1);
    wy = (wy + o.y) / (others + 1);
  }
  let top = def ? carrySpeed(def.size, capacity(c, env.level, others), !!def.wheels) : nakedSpeed(c);
  if (inp.b & Key.Soft) top *= 0.45;
  let accel = def ? 34 / (1 + def.size * 0.35) : 46;

  if (c.boost > 0) {
    c.boost--;
    if (c.boostK === Boost.Jet) {
      wx = Math.cos(c.boostDir);
      wy = Math.sin(c.boostDir);
      top = 12.5;
      accel = 120;
    } else {
      const wobble = Math.sin(c.boost * 0.14) * 1.1;
      const a = (wx || wy ? Math.atan2(wy, wx) : c.face) + wobble;
      wx = Math.cos(a);
      wy = Math.sin(a);
      top = top * 1.5 + 3.4;
    }
  }
  const ax = wx * top - c.vx;
  const ay = wy * top - c.vy;
  const need = Math.hypot(ax, ay);
  const k = need > accel * DT ? (accel * DT) / need : 1;
  c.vx += ax * k;
  c.vy += ay * k;
  if (Math.hypot(wx, wy) > 0.2) c.face = Math.atan2(wy, wx);

  const x0 = c.x;
  const y0 = c.y;
  c.x += c.vx * DT;
  c.y += c.vy * DT;
  // Tout nu, il se faufile : sa taille à l'écran grandit, pas la place qu'il lui faut.
  const r = def ? def.r * 0.82 : 0.32;
  // Une voiture écrase tout le décor fragile ; un frigo, seulement ce qui se renverse.
  const crush = def && def.size >= 3
    ? (o: Obstacle): boolean => {
        if (def.size < 5 && o.k !== "table" && o.k !== "banc" && o.k !== "lampadaire") return false;
        env.emit({ e: "crush", n: o.id });
        return true;
      }
    : undefined;
  const under = !def || def.size <= 2;
  let hit = resolve(env.city, c, r, env.limit, env.broken, crush, under);
  const wall = contact.o;
  if (wall && c.boost === 0 && Math.hypot(wx, wy) > 0.5 && wx * contact.nx + wy * contact.ny < -0.8) {
    // Nez contre un étal : on glisse vers le bord le plus proche, ou vers le passage dans une rangée de boutiques.
    const side = slideSide(env.city, wall, c.x, c.y, contact.ny !== 0);
    if (side) {
      const step = top * 0.6 * DT * side;
      if (Math.abs(contact.ny) > Math.abs(contact.nx)) c.x += step;
      else c.y += step;
      resolve(env.city, c, r, env.limit, env.broken, crush, under);
      hit = true;
    }
  }
  for (let i = 0; i < env.props.length; i++) {
    const p = env.props[i]!;
    if (i === c.shell || p.st !== PropSt.Rest) continue;
    const size = PROPS[p.k]!.size;
    // Tout petit, on passe sous un parasol ou un chariot ; chargé, on contourne.
    if (size < (under ? 4 : 3) || (def && def.size >= 5)) continue;
    const dx = c.x - p.x;
    const dy = c.y - p.y;
    const min = PROPS[p.k]!.r * 0.85 + r;
    const d2 = dx * dx + dy * dy;
    if (d2 >= min * min || d2 < 1e-6) continue;
    const d = Math.sqrt(d2);
    if (def && size <= def.size) {
      // Plus gros ou égal : on pousse ce qui traîne, au lieu de s'y accrocher.
      const to = { x: p.x - (dx / d) * (min - d), y: p.y - (dy / d) * (min - d) };
      if (!resolve(env.city, to, PROPS[p.k]!.r * 0.8, env.limit, env.broken)) {
        p.x = to.x;
        p.y = to.y;
        continue;
      }
    }
    c.x += (dx / d) * (min - d);
    c.y += (dy / d) * (min - d);
    hit = true;
  }
  if (hit) {
    // Propulsé, on ricoche ; sinon la vitesse suit ce qui a vraiment été parcouru.
    if (c.boost > 0 && c.boostK === Boost.Jet) {
      const mx = (c.x - x0) / DT;
      const my = (c.y - y0) / DT;
      const bx = Math.abs(mx - c.vx) > 3;
      const by = Math.abs(my - c.vy) > 3;
      if (bx) c.vx = -c.vx * 0.85;
      if (by) c.vy = -c.vy * 0.85;
      if (bx || by) {
        c.boostDir = Math.atan2(c.vy, c.vx);
        env.emit({ e: "bump", n: 0 });
      }
    } else {
      c.vx = (c.x - x0) / DT;
      c.vy = (c.y - y0) / DT;
    }
  }

  if (def && Math.hypot(c.x - NEST.x, c.y - NEST.y) < NEST.r + 0.9) {
    const n = c.shell;
    c.shell = -1;
    c.boost = 0;
    c.duck = 0;
    c.cd = 0;
    env.emit({ e: "home", n });
  }
}

function leave(c: Crab, inp: Input, env: CrabEnv): void {
  const n = c.shell;
  if (env.props[n]) env.props[n]!.cool = c.cd;
  c.cd = 0;
  c.shell = -1;
  c.st = CrabSt.Free;
  c.prev |= LATCH;
  c.boost = 0;
  const a = inp.b & Key.Move ? turn(inp.dir) : turn(inp.aim);
  c.face = a;
  c.vx = Math.cos(a) * 6;
  c.vy = Math.sin(a) * 6;
  const r = env.props[n] ? PROPS[env.props[n]!.k]!.r * 0.7 : 0;
  c.x = Math.max(-HALF_W, Math.min(HALF_W, c.x + Math.cos(a) * r));
  c.y += Math.sin(a) * r;
  env.emit({ e: "leave", n });
}
