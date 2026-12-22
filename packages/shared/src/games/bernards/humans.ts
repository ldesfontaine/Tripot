import { ZONES, findPath, lightAt, lineOfSight, resolve, zoneAt, type Point, type Poi } from "./city.js";
import { CrabSt, DT, PropSt } from "./crab.js";
import { hasMue } from "./mues.js";
import { PROPS } from "./props.js";
import { HIST, type CrabFull, type World } from "./sim.js";

/*
 * Les gens de la Basse-Ville. Ils vivent leur nuit, sans penser aux crabes, avec quelques règles qui
 * valent pour tout le monde : on s'assied sur ce qui a un siège, on contourne les cônes, on tire dans
 * les ballons, et quand on court on ne regarde pas ses pieds. Les situations viennent de là.
 */

export const Hk = { Passant: 0, Chic: 1, Agent: 2, Fetard: 3, Livreur: 4, Vigile: 5, Chien: 6, Scotche: 7 } as const;
export type HumanKind = (typeof Hk)[keyof typeof Hk];
export const HUMAN_NAMES = ["Passant", "Citadin chic", "Agent d'entretien", "Fêtard", "Livreur", "Vigile", "Chien", "Le scotché"] as const;

export const Hs = {
  Idle: 0,
  Walk: 1,
  Sit: 2,
  Doubt: 3,
  Inspect: 4,
  Chase: 5,
  Grab: 6,
  Carry: 7,
  Dance: 8,
  Down: 9,
  Hop: 10,
  Flee: 11,
  Sleep: 12,
  Search: 13,
  Charm: 14,
  Kick: 15,
  Cabin: 16,
  Follow: 17,
  Guest: 18,
  Blind: 19,
  Gone: 20,
  Watch: 21,
} as const;
export type HumanState = (typeof Hs)[keyof typeof Hs];

interface Stats {
  walk: number;
  run: number;
  /** Portée et demi-angle du regard. */
  range: number;
  half: number;
}
export const KINDS: readonly Stats[] = [
  { walk: 1.5, run: 5, range: 9.5, half: 0.75 },
  { walk: 1.4, run: 5.2, range: 9.5, half: 0.78 },
  { walk: 1.3, run: 4.6, range: 9, half: 0.75 },
  { walk: 1.2, run: 3.4, range: 6.5, half: 0.85 },
  { walk: 4.2, run: 4.6, range: 4.5, half: 0.5 },
  { walk: 1.7, run: 5.4, range: 11, half: 0.5 },
  { walk: 1.9, run: 5.4, range: 6, half: 3.2 },
  { walk: 0.95, run: 4.2, range: 0, half: 0 },
];

export interface Human {
  k: HumanKind;
  x: number;
  y: number;
  dir: number;
  st: HumanState;
  /** Temps dans l'état (ticks), et durée prévue. */
  t: number;
  until: number;
  /** Doute, par crabe (0 à 1). */
  gauge: number[];
  /** Crabe qu'il regarde, poursuit ou attrape ; -1 : personne. */
  target: number;
  /** Objet assis, porté, suivi ; -1 : aucun. */
  prop: number;
  goal: Point;
  path: Point[];
  repath: number;
  stuck: number;
  /** Ne trébuche plus, ne se rassied plus tout de suite (ticks). */
  steady: number;
  bored: number;
  /** Depuis quand il a perdu sa cible de vue (ticks). */
  lost: number;
  last: Point;
  home: Point;
  look: number;
}

export const newHuman = (k: HumanKind, x: number, y: number, dir: number, crabs: number): Human => ({
  k, x, y, dir, st: Hs.Idle, t: 0, until: 60, gauge: new Array<number>(crabs).fill(0), target: -1, prop: -1, goal: { x, y }, path: [], repath: 0, stuck: 0, steady: 0, bored: 0, lost: 0, last: { x, y }, home: { x, y }, look: dir,
});

/** États où l'on regarde autour de soi. */
export const sees = (st: HumanState): boolean => st <= Hs.Chase || st === Hs.Search || st === Hs.Watch;
const RUNS = new Set<HumanState>([Hs.Chase, Hs.Flee]);
/** À moitié absorbé : portée réduite. */
export const viewRange = (w: World, h: { k: number; st: number }): number => {
  if (!sees(h.st as HumanState)) return 0;
  const absorbed = h.st === Hs.Sit ? 0.6 : h.st === Hs.Chase || h.st === Hs.Search ? 1.25 : 1;
  return KINDS[h.k]!.range * absorbed * w.sight;
};

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

export function setState(h: Human, st: HumanState, until = 0): void {
  h.st = st;
  h.t = 0;
  h.until = until;
  h.path = [];
  h.stuck = 0;
  if (h.look === -99) h.look = h.dir;
}

/** Fumée et décor entre deux points. */
export function clearView(w: World, ax: number, ay: number, bx: number, by: number): boolean {
  for (const p of w.patches) {
    if (p.k !== 1) continue;
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / (dx * dx + dy * dy || 1e-9)));
    if (Math.hypot(ax + dx * t - p.x, ay + dy * t - p.y) < 3) return false;
  }
  return lineOfSight(w.city, ax, ay, bx, by, w.broken);
}

/**
 * Regards : dix fois par seconde, chaque crabe est jugé avec l'humain **tel que ce joueur le voyait**
 * (position et direction d'alors), pas tel qu'il est maintenant sur le serveur.
 */
export function perceive(w: World, every: number): void {
  const dt = every * DT;
  for (const c of w.crabs) {
    const speed = c.peak;
    c.peak = 0;
    const def = c.shell >= 0 ? PROPS[w.props[c.shell]!.k]! : null;
    const hidden = c.st === CrabSt.Flung || c.away || (c.y < 5 && !def);
    // À quel point ce que je fais est voyant.
    let shown = 0;
    let lit = 0;
    if (!hidden) {
      if (!def) shown = c.duck && speed < 0.35 ? 0 : speed < 0.4 ? 0.55 : speed < 2.8 ? 0.6 : 0.95;
      else if (c.st === CrabSt.Carried) shown = 0;
      else shown = speed < 0.35 ? 0 : speed < 2.3 ? 0.42 : 1;
      if (def?.trust) shown *= 0.45;
      if (hasMue(c.mues, "velours")) shown *= 0.5;
      // Une grosse prise se remarque davantage ; un crabe tout juste repêché, moins.
      if (def && speed >= 0.35) shown *= 0.85 + def.size * 0.08;
      if (c.mercy > 0) shown *= 0.45;
      // L'ombre cache, la lumière dénonce. Un éclair ne laisse aucune ombre ; une coupure en met partout.
      lit = w.event === "orage" && w.sight > 1 ? 1 : lightAt(w.city, c.x, c.y, w.broken) * (w.event === "panne" ? 0.2 : 1);
      // Première nuit : la ville se réveille doucement.
      if (w.night === 0) shown *= Math.min(1, 0.5 + (w.tick / (150 * 60)) * 0.5);
      if (shown > 0 && w.crabs.some((o) => o.shell >= 0 && PROPS[w.props[o.shell]!.k]!.shade && Math.hypot(o.x - c.x, o.y - c.y) < 2.4)) shown *= 0.3;
    }
    const tick = Math.max(0, w.tick - 45, Math.min(w.tick, c.view));
    for (let i = 0; i < w.humans.length; i++) {
      const h = w.humans[i]!;
      let g = h.gauge[c.slot]!;
      const at = ((tick % HIST) * w.humans.length + i) * 4;
      const hx = w.hist[at]!;
      const hy = w.hist[at + 1]!;
      const hd = w.hist[at + 2]!;
      const range = Math.min(viewRange(w, h), viewRange(w, { k: h.k, st: w.hist[at + 3]! }));
      const d = Math.hypot(c.x - hx, c.y - hy);
      let seen = false;
      if (range > 0 && shown > 0) {
        const off = Math.abs(wrap(Math.atan2(c.y - hy, c.x - hx) - hd));
        seen = (d < range && off < KINDS[h.k]!.half) || (d < 1.6 && off < 2);
        if (seen) seen = clearView(w, hx, hy, c.x, c.y);
        // Dans le dos, un gros objet qui galope s'entend.
        else if (def && def.size >= 3 && speed > 2.6 && d < 3.4 && g < 0.4) g = Math.min(0.4, g + dt * 0.7);
      }
      if (seen) {
        const near = 1 - Math.min(1, d / Math.max(1, range));
        const full = 1.9 - near * 1.2;
        // Dans le faisceau d'une lampe torche, il n'y a plus d'ombre.
        const light = h.k === Hk.Vigile ? 1 : lit;
        g = Math.min(1, g + (dt * shown * (0.45 + light * 0.75) * (1 + w.alarm / 250) * w.vigilance * (h.st === Hs.Doubt || h.st === Hs.Inspect ? 1.25 : 1)) / full);
        if (h.st === Hs.Chase && h.target === c.slot) h.last = { x: c.x, y: c.y };
      } else g = Math.max(0, g - dt * 0.4);
      h.gauge[c.slot] = g;
      if (h.st === Hs.Chase && h.target === c.slot) {
        // Tassé dans un coin, un crabe tout nu se fait oublier, sauf sous le nez du poursuivant.
        const visible = !hidden && !(!def && c.duck && d > 2.5) && d < 14 && clearView(w, h.x, h.y, c.x, c.y);
        h.lost = visible ? 0 : h.lost + every;
        if (visible) h.last = { x: c.x, y: c.y };
      }
    }
  }
}

/** Un bruit : les plus proches viennent voir. */
export function noise(w: World, x: number, y: number, range: number, count: number, except = -1): void {
  const near = w.humans
    .map((h, i) => ({ h, i, d: Math.hypot(h.x - x, h.y - y) }))
    .filter(({ h, i, d }) => i !== except && d < range && (h.st <= Hs.Doubt || h.st === Hs.Search || h.st === Hs.Watch) && h.k !== Hk.Scotche && h.k !== Hk.Livreur && !(h.st === Hs.Sit && h.prop >= 0))
    .sort((a, b) => a.d - b.d)
    .slice(0, count);
  for (const { h } of near) {
    setState(h, Hs.Inspect, 1500);
    h.target = -1;
    h.prop = -1;
    const a = w.rng.range(0, 6.28);
    h.goal = { x: x + Math.cos(a) * 1.4, y: y + Math.sin(a) * 1.4 };
    h.last = { x, y };
  }
}

export function tumble(w: World, i: number, ticks = 130): void {
  const h = w.humans[i]!;
  if (h.st === Hs.Down || h.st === Hs.Gone || h.st === Hs.Guest || h.st === Hs.Cabin || h.st === Hs.Sleep) return;
  release(w, i);
  setState(h, Hs.Down, ticks);
  h.steady = ticks + (h.k === Hk.Livreur ? 900 : 100);
  h.gauge.fill(0);
}

/** Lâche ce qu'il porte, se lève de ce sur quoi il est assis. */
export function release(w: World, i: number): void {
  const h = w.humans[i]!;
  if (h.prop < 0) return;
  const p = w.props[h.prop]!;
  if (h.st === Hs.Carry && p.st === PropSt.Taken) {
    p.st = PropSt.Rest;
    p.x = h.x + Math.cos(h.dir) * 0.9;
    p.y = h.y + Math.sin(h.dir) * 0.9;
    resolve(w.city, p, PROPS[p.k]!.r * 0.8, w.limit, w.broken);
    for (const c of w.crabs)
      if (c.shell === h.prop) {
        c.st = CrabSt.Free;
        c.x = p.x;
        c.y = p.y;
        p.st = PropSt.Worn;
      }
  }
  if (p.guest === i) p.guest = -1;
  h.prop = -1;
}

function walkTo(w: World, h: Human, speed: number): boolean {
  if (h.repath > 0) h.repath--;
  if (!h.path.length) {
    if (dist(h, h.goal) < 0.45) return true;
    if (h.repath > 0 || w.paths >= 3) return false;
    w.paths++;
    h.path = findPath(w.grid, h.x, h.y, h.goal.x, h.goal.y, w.limit);
    h.repath = 30;
    if (!h.path.length) return true;
  }
  // On coupe les virages : le point le plus loin qu'on atteint tout droit.
  while (h.path.length > 1 && (w.tick + h.path.length) % 5 === 0 && lineOfWalk(w, h, h.path[1]!)) h.path.shift();
  const p = h.path[0]!;
  const d = dist(h, p);
  if (d < 0.25) {
    h.path.shift();
    return h.path.length === 0 && dist(h, h.goal) < 0.7;
  }
  move(w, h, Math.atan2(p.y - h.y, p.x - h.x), speed);
  return false;
}

function lineOfWalk(w: World, a: Point, b: Point): boolean {
  const d = dist(a, b);
  for (let s = 0.4; s < d; s += 0.4) {
    const x = a.x + ((b.x - a.x) * s) / d;
    const y = a.y + ((b.y - a.y) * s) / d;
    const q = { x, y };
    if (resolve(w.city, q, 0.36, w.limit, w.broken)) return false;
  }
  return true;
}

function move(w: World, h: Human, dir: number, speed: number): void {
  h.dir += wrap(dir - h.dir) * Math.min(1, DT * (speed > 3 ? 9 : 6));
  const x0 = h.x;
  const y0 = h.y;
  h.x += Math.cos(dir) * speed * DT;
  h.y += Math.sin(dir) * speed * DT;
  resolve(w.city, h, 0.34, w.limit, w.broken);
  // Les cônes font autorité. Les objets se contournent, quand on marche.
  for (let i = 0; i < w.props.length; i++) {
    const p = w.props[i]!;
    if (i === h.prop || (p.st !== PropSt.Rest && p.st !== PropSt.Worn)) continue;
    const dx = h.x - p.x;
    const dy = h.y - p.y;
    if (Math.abs(dx) > 2.4 || Math.abs(dy) > 2.4) continue;
    const def = PROPS[p.k]!;
    const min = def.barrier ? 1.7 : speed > 3 && def.size <= 3 ? 0 : def.r + 0.28;
    const d = Math.hypot(dx, dy);
    if (d >= min || d < 1e-6) continue;
    h.x += (dx / d) * (min - d);
    h.y += (dy / d) * (min - d);
  }
  const moved = Math.hypot(h.x - x0, h.y - y0);
  h.stuck = moved < speed * DT * 0.35 ? h.stuck + 1 : Math.max(0, h.stuck - 2);
}

/** Que faire ensuite ? */
function plan(w: World, i: number): void {
  const h = w.humans[i]!;
  h.target = -1;
  // S'asseoir sur ce qui traîne, coquille habitée comprise.
  if (h.steady === 0 && h.k !== Hk.Chien && h.k !== Hk.Livreur && h.k !== Hk.Vigile && w.rng.chance(h.k === Hk.Scotche ? 0.5 : 0.4)) {
    const seat = nearestSeat(w, h, 9);
    if (seat >= 0) {
      setState(h, Hs.Walk, 900);
      h.prop = seat;
      h.goal = { x: w.props[seat]!.x, y: w.props[seat]!.y };
      return;
    }
  }
  // « Il y avait un frigo, ici. » Il va regarder le vide de près, et l'inquiétude monte.
  if ((h.k === Hk.Passant || h.k === Hk.Chic || h.k === Hk.Agent) && h.bored === 0 && w.rng.chance(0.3)) {
    const n = missingNear(w, h, 11);
    if (n >= 0) {
      const home = w.homes[n]!;
      const a = w.rng.range(0, 6.28);
      setState(h, Hs.Inspect, 1200);
      h.prop = -1;
      h.last = { x: home.x, y: home.y };
      h.goal = { x: home.x + Math.cos(a) * 1.1, y: home.y + Math.sin(a) * 1.1 };
      h.bored = 1500;
      home.known = true;
      w.emit({ e: "missing", h: w.humans.indexOf(h), n });
      w.stir(4);
      return;
    }
  }
  const zone = zoneAt(h.y);
  const far = h.k === Hk.Livreur || h.k === Hk.Vigile;
  const options = w.city.pois.filter((p) => ZONES[p.zone]![0] < w.limit && (far || p.zone === zone) && (h.k !== Hk.Scotche || p.k !== "table"));
  let best: Poi | null = null;
  for (let t = 0; t < 6; t++) {
    const p = w.rng.pick(options);
    const d = dist(h, p);
    if (d < 2.5 || (!far && d > 17) || w.humans.some((o) => o !== h && Math.hypot(o.goal.x - p.x, o.goal.y - p.y) < 0.8)) continue;
    best = p;
    break;
  }
  if (!best) return setState(h, Hs.Idle, 90);
  setState(h, Hs.Walk, 2400);
  h.goal = { x: best.x, y: best.y };
  h.look = best.dir;
  h.prop = -1;
}

/** Emplacement vide d'un gros objet disparu, que personne n'a encore remarqué. */
function missingNear(w: World, h: Human, range: number): number {
  return w.homes.findIndex((o, n) => !o.known && PROPS[w.props[n]!.k]!.size >= 2 && (w.props[n]!.st === PropSt.Home || displaced(w, n)) && Math.hypot(o.x - h.x, o.y - h.y) < range);
}

function nearestSeat(w: World, h: Human, range: number): number {
  let best = -1;
  let bestD = range;
  for (let i = 0; i < w.props.length; i++) {
    const p = w.props[i]!;
    const def = PROPS[p.k]!;
    if ((!def.seat && !def.cabin) || p.guest >= 0 || (p.st !== PropSt.Rest && p.st !== PropSt.Worn)) continue;
    if (p.st === PropSt.Worn && w.crabs.some((c) => c.shell === i && Math.hypot(c.vx, c.vy) > 0.4)) continue;
    if (w.humans.some((o) => o.prop === i)) continue;
    const d = Math.hypot(p.x - h.x, p.y - h.y);
    if (d < bestD && p.y > 5) {
      best = i;
      bestD = d;
    }
  }
  return best;
}

/** Le doute est plein : chacun réagit selon son caractère. */
function react(w: World, i: number, slot: number): void {
  const h = w.humans[i]!;
  const c = w.crabs[slot]!;
  release(w, i);
  h.target = slot;
  h.last = { x: c.x, y: c.y };
  h.lost = 0;
  if (c.shell < 0 && h.k !== Hk.Vigile && h.k !== Hk.Chic && h.k !== Hk.Fetard && h.k !== Hk.Chien) {
    // Un crabe tout nu ? Il sursaute, et c'est tout. Seuls les vigiles courent après.
    setState(h, Hs.Hop, 45);
    h.target = -1;
    h.gauge.fill(0);
    h.bored = 400;
    w.emit({ e: "startled", h: i, n: slot });
  } else if (h.k === Hk.Chic) {
    setState(h, Hs.Flee, 260);
    const away = Math.atan2(h.y - c.y, h.x - c.x);
    h.goal = { x: h.x + Math.cos(away) * 14, y: Math.max(10, h.y + Math.sin(away) * 14) };
    w.emit({ e: "scream", h: i, n: slot });
    noise(w, h.x, h.y, 11, 2, i);
    w.stir(6);
  } else if (h.k === Hk.Fetard || h.k === Hk.Chien) {
    setState(h, Hs.Follow, h.k === Hk.Chien ? 420 : 540);
    w.emit({ e: h.k === Hk.Chien ? "bark" : "love", h: i, n: slot });
  } else {
    setState(h, Hs.Chase, h.k === Hk.Vigile ? 780 : c.shell >= 0 ? 420 : 170);
    w.emit({ e: "spotted", h: i, n: slot });
    w.stir(7);
  }
}

/** Un pas de temps pour un humain. */
export function stepHuman(w: World, i: number): void {
  const h = w.humans[i]!;
  if (h.st === Hs.Gone) return;
  h.t++;
  if (h.steady > 0) h.steady--;
  if (h.bored > 0) h.bored--;
  const s = KINDS[h.k]!;

  if (RUNS.has(h.st) || h.st === Hs.Follow || (h.st === Hs.Walk && h.k === Hk.Livreur)) trip(w, i);
  if (h.st !== Hs.Down && h.st !== Hs.Guest && h.st !== Hs.Sleep && h.st !== Hs.Cabin && !(h.st === Hs.Sit && h.prop >= 0)) slip(w, i);

  // Le regard qui se remplit prend le pas sur la routine.
  if (h.st <= Hs.Inspect || h.st === Hs.Search || h.st === Hs.Watch) {
    const slot = h.gauge.indexOf(Math.max(...h.gauge));
    const g = h.gauge[slot]!;
    const riding = h.st === Hs.Sit && h.prop >= 0;
    if (g >= 1 && !(riding && w.crabs[slot]!.shell === h.prop)) return react(w, i, slot);
    // Un joueur loin verra ce geste plus tard : l'humain commence donc à se tourner un peu plus tôt.
    if (g > 0.3 - Math.min(0.2, leadOf(w, w.crabs[slot]!) * 0.45) && (h.st <= Hs.Walk || h.st === Hs.Search) && h.k !== Hk.Livreur) {
      setState(h, Hs.Doubt, 80);
      h.target = slot;
      h.prop = -1;
    }
  }

  switch (h.st) {
    case Hs.Idle:
      h.dir += wrap(h.look + Math.sin(h.t * 0.021 + i) * 0.75 - h.dir) * 0.05;
      if (h.t > h.until) plan(w, i);
      break;

    case Hs.Walk: {
      if (h.prop >= 0) {
        // En route vers un siège : s'il a bougé, on se ravise.
        const p = w.props[h.prop]!;
        const taken = p.guest >= 0 || (p.st !== PropSt.Rest && p.st !== PropSt.Worn);
        if (taken || Math.hypot(p.x - h.goal.x, p.y - h.goal.y) > 1.2) {
          h.prop = -1;
          setState(h, Hs.Idle, 50);
          break;
        }
        if (Math.hypot(p.x - h.x, p.y - h.y) < PROPS[p.k]!.r + 0.55) {
          sit(w, i, h.prop);
          break;
        }
      }
      if (walkTo(w, h, s.walk) || h.t > h.until || h.stuck > 80) {
        const seated = h.prop < 0 && w.city.pois.some((p) => p.k === "banc" && Math.hypot(p.x - h.x, p.y - h.y) < 0.8);
        h.prop = -1;
        if (h.k === Hk.Livreur) plan(w, i);
        else if (seated && h.stuck < 80) setState(h, Hs.Sit, 300 + w.rng.int(400));
        else setState(h, Hs.Idle, 140 + w.rng.int(320));
      } else if (h.t % 20 === 0) tidyOrKick(w, i);
      break;
    }

    case Hs.Sit: {
      if (h.prop < 0) {
        h.dir += wrap(h.look + Math.sin(h.t * 0.012 + i) * 0.4 - h.dir) * 0.05;
        if (h.t > h.until) plan(w, i);
        break;
      }
      const p = w.props[h.prop]!;
      h.x = p.x;
      h.y = p.y;
      const rider = w.crabs.find((c) => c.shell === h.prop);
      const speed = rider ? Math.hypot(rider.vx, rider.vy) : 0;
      if (speed > 0.4) h.dir = rider!.face;
      // Bien installé, il ne remarque rien… sauf si ça galope.
      h.lost = speed > 3.3 ? h.lost + 1 : Math.max(0, h.lost - 1);
      if (h.lost > 70 || (rider && rider.boost > 0)) {
        w.emit({ e: "dumped", h: i, n: h.prop });
        if (rider) w.crabs[rider.slot]!.tally.tripped++;
        tumble(w, i, 110);
      } else if (h.t > h.until && speed < 0.4) {
        release(w, i);
        h.steady = 700;
        const a = w.rng.range(0, 6.28);
        h.x += Math.cos(a) * 1.1;
        h.y += Math.sin(a) * 1.1;
        resolve(w.city, h, 0.34, w.limit, w.broken);
        setState(h, Hs.Idle, 60);
      }
      break;
    }

    case Hs.Doubt: {
      const c = w.crabs[h.target]!;
      const at = aheadOf(w, c);
      h.dir += wrap(Math.atan2(at.y - h.y, at.x - h.x) - h.dir) * 0.09;
      if (h.t < h.until || h.gauge[h.target]! > 0.45) break;
      // « Hmm. » Un objet posé là ? Il va voir de plus près.
      const near = c.shell >= 0 && c.st === CrabSt.Free && dist(h, c) < 9 && clearView(w, h.x, h.y, c.x, c.y);
      if (near && h.bored === 0) {
        setState(h, Hs.Inspect, 600);
        h.prop = c.shell;
        h.last = { x: c.x, y: c.y };
        const d = Math.max(0.1, dist(h, c));
        const stop = PROPS[w.props[c.shell]!.k]!.r + 0.75;
        h.goal = { x: c.x + ((h.x - c.x) / d) * stop, y: c.y + ((h.y - c.y) / d) * stop };
      } else setState(h, Hs.Idle, 60);
      break;
    }

    case Hs.Inspect: {
      if (h.look !== -99 && !walkTo(w, h, s.walk * 1.35) && h.t < h.until && h.stuck < 60) break;
      if (h.look !== -99) {
        h.look = -99;
        h.t = 0;
        h.until = 110;
      }
      h.dir += wrap(Math.atan2(h.last.y - h.y, h.last.x - h.x) - h.dir) * 0.15;
      if (h.t < h.until) break;
      h.look = h.dir;
      h.bored = 600;
      conclude(w, i);
      break;
    }

    case Hs.Search:
      if (walkTo(w, h, s.walk * 1.6) || h.t > h.until || h.stuck > 60) {
        const near = suspicious(w, h, 3);
        if (near >= 0) {
          setState(h, Hs.Inspect, 300);
          h.prop = near;
          h.last = { x: w.props[near]!.x, y: w.props[near]!.y };
          h.goal = { x: h.x, y: h.y };
        } else setState(h, Hs.Watch, 150);
      }
      break;

    case Hs.Watch:
      // Il cherche encore un peu, en tournant sur lui-même.
      h.dir += 0.035;
      if (h.t > h.until) plan(w, i);
      break;

    case Hs.Chase:
      chase(w, i);
      break;

    case Hs.Follow: {
      const c = w.crabs[h.target]!;
      if (c.st === CrabSt.Flung || h.t > h.until || h.lost > 240) {
        h.gauge.fill(0);
        setState(h, Hs.Idle, 80);
        break;
      }
      const d = dist(h, c);
      if (d > 1.7) move(w, h, Math.atan2(c.y - h.y, c.x - h.x), Math.min(s.run, 1.5 + d));
      else h.dir += wrap(Math.atan2(c.y - h.y, c.x - h.x) - h.dir) * 0.1;
      if (h.t % 110 === 60) {
        w.emit({ e: h.k === Hk.Chien ? "bark" : "love", h: i, n: h.target });
        noise(w, h.x, h.y, h.k === Hk.Chien ? 11 : 8, 1, i);
      }
      if (h.k === Hk.Chien && d < 2 && h.t > 90) {
        // Le chien emporte ce qui tient dans sa gueule, habitant compris.
        if (c.shell >= 0 && PROPS[w.props[c.shell]!.k]!.size <= 2 && Math.hypot(c.vx, c.vy) < 1) take(w, i, c.shell);
      } else if (h.k === Hk.Fetard && d < 2 && c.shell >= 0 && PROPS[w.props[c.shell]!.k]!.seat && w.props[c.shell]!.guest < 0 && Math.hypot(c.vx, c.vy) < 0.4) sit(w, i, c.shell);
      break;
    }

    case Hs.Flee:
      if (walkTo(w, h, s.run) || h.t > h.until || h.stuck > 50) {
        h.gauge.fill(0);
        setState(h, Hs.Idle, 160);
      }
      break;

    case Hs.Carry: {
      const p = w.props[h.prop]!;
      if (p.st !== PropSt.Taken) {
        h.prop = -1;
        setState(h, Hs.Idle, 60);
        break;
      }
      const done = walkTo(w, h, h.k === Hk.Chien ? 3.6 : 2.1) || h.t > h.until || h.stuck > 90;
      p.x = h.x + Math.cos(h.dir) * 0.55;
      p.y = h.y + Math.sin(h.dir) * 0.55;
      p.dir = h.dir;
      if (done) {
        const back = h.prop;
        release(w, i);
        w.emit({ e: "putback", h: i, n: back });
        h.bored = 500;
        h.steady = 200;
        setState(h, Hs.Idle, 120);
      }
      break;
    }

    case Hs.Charm: {
      const p = w.props[h.prop]!;
      if (p.on <= 0 || p.st === PropSt.Home) {
        h.prop = -1;
        h.gauge.fill(0);
        setState(h, Hs.Idle, 100);
        break;
      }
      const d = Math.hypot(p.x - h.x, p.y - h.y);
      const a = Math.atan2(p.y - h.y, p.x - h.x);
      if (d > PROPS[p.k]!.r + 0.9) move(w, h, a, Math.min(2.6, 0.9 + d * 0.5));
      else h.dir += wrap(a - h.dir) * 0.1;
      break;
    }

    case Hs.Kick: {
      const p = w.props[h.prop]!;
      const d = Math.hypot(p.x - h.x, p.y - h.y);
      if (h.t < 400 && d > 0.95 && (p.st === PropSt.Rest || p.st === PropSt.Worn)) {
        move(w, h, Math.atan2(p.y - h.y, p.x - h.x), 3);
        break;
      }
      if (d <= 1.3) w.kick(i, h.prop);
      h.prop = -1;
      h.bored = 500;
      setState(h, Hs.Idle, 90);
      break;
    }

    case Hs.Down:
    case Hs.Hop:
    case Hs.Blind:
    case Hs.Dance:
      if (h.t <= h.until) break;
      h.gauge.fill(0);
      if (h.st === Hs.Hop && h.target >= 0 && h.k !== Hk.Chien && h.k !== Hk.Chic) {
        setState(h, Hs.Chase, 260);
        h.last = { x: w.crabs[h.target]!.x, y: w.crabs[h.target]!.y };
        h.lost = 0;
        w.emit({ e: "spotted", h: i, n: h.target });
      } else setState(h, Hs.Idle, 70);
      break;

    case Hs.Sleep:
    case Hs.Cabin: {
      const p = h.prop >= 0 ? w.props[h.prop]! : null;
      if (!p) break;
      h.x = p.x;
      h.y = p.y;
      h.dir = p.dir;
      // Une cabine que personne ne déplace finit par se libérer.
      if (h.st === Hs.Cabin && h.t > h.until && p.st === PropSt.Rest) {
        release(w, i);
        h.steady = 700;
        h.y -= PROPS[p.k]!.r + 0.5;
        resolve(w.city, h, 0.34, w.limit, w.broken);
        setState(h, Hs.Idle, 60);
      }
      break;
    }
  }
}

/** Retard (s) entre le monde et ce que ce joueur en voit. */
const leadOf = (w: World, c: CrabFull): number => (c.st === CrabSt.Free && !c.away ? Math.max(0, Math.min(45, w.tick - c.view)) * DT : 0);

/**
 * Où viser un crabe : là où il sera sur l'écran de son joueur quand ce geste s'y affichera. Sans cette
 * avance, un joueur à 300 ms aurait toujours une seconde d'avance sur ses poursuivants.
 */
function aheadOf(w: World, c: CrabFull): Point {
  const lead = leadOf(w, c);
  return { x: c.x + c.vx * lead, y: c.y + c.vy * lead };
}

function chase(w: World, i: number): void {
  const h = w.humans[i]!;
  const c = w.crabs[h.target]!;
  const s = KINDS[h.k]!;
  const cold = hasMue(c.mues, "ninja") && c.duck && c.shell >= 0 ? 30 : 100;
  if (c.st === CrabSt.Flung || c.away) {
    setState(h, Hs.Idle, 60);
    h.gauge.fill(0);
    return;
  }
  if (h.lost > cold || h.t > h.until) {
    // Perdu. Il fouille là où il l'a vu pour la dernière fois.
    h.gauge[h.target] = 0.2;
    setState(h, h.lost > cold ? Hs.Search : Hs.Watch, h.lost > cold ? 360 : 90);
    h.goal = { ...h.last };
    if (cold === 30) h.gauge.fill(0);
    return;
  }
  const at = aheadOf(w, c);
  const aim = h.lost > 0 ? h.last : at;
  const d = dist(h, aim);
  // Le crabe a filé tout nu en laissant l'objet : on ramasse l'objet.
  if (h.prop >= 0 && c.shell < 0) {
    const p = w.props[h.prop]!;
    if (p.st === PropSt.Rest && Math.hypot(p.x - h.x, p.y - h.y) < PROPS[p.k]!.r + 0.7 && PROPS[p.k]!.size <= 4) return take(w, i, h.prop);
    if (p.st === PropSt.Rest && Math.hypot(p.x - h.x, p.y - h.y) < 7) {
      move(w, h, Math.atan2(p.y - h.y, p.x - h.x), s.run * 0.8);
      return;
    }
  }
  h.prop = c.shell;
  const reach = 1.35 + (c.shell >= 0 ? PROPS[w.props[c.shell]!.k]!.r * 0.6 : 0);
  if (h.lost === 0 && d < reach && h.t > 25) {
    setState(h, Hs.Grab, 25);
    h.dir = Math.atan2(at.y - h.y, at.x - h.x);
    w.emit({ e: "reach", h: i, n: h.target });
    return;
  }
  // Montée en vitesse : le premier mètre laisse le temps de réagir.
  const speed = s.run * Math.min(1, 0.35 + h.t / 70);
  if (d < 7 && clearLine(w, h, aim)) {
    h.path = [];
    move(w, h, Math.atan2(aim.y - h.y, aim.x - h.x), speed);
  } else {
    if (h.t % 24 === 0) h.path = [];
    h.goal = { x: aim.x, y: aim.y };
    walkTo(w, h, speed);
  }
  if (h.stuck > 50) {
    h.stuck = 0;
    setState(h, Hs.Watch, 100);
  }
}

const clearLine = (w: World, a: Point, b: Point): boolean => lineOfWalk(w, a, { x: b.x + (a.x - b.x) * 0.15, y: b.y + (a.y - b.y) * 0.15 });

/** Un objet posé là où il ne devrait pas être. */
export const displaced = (w: World, n: number): boolean => Math.hypot(w.props[n]!.x - w.homes[n]!.x, w.props[n]!.y - w.homes[n]!.y) > 3;

function suspicious(w: World, h: Human, range: number): number {
  let best = -1;
  let bestD = range;
  for (let n = 0; n < w.props.length; n++) {
    const p = w.props[n]!;
    if ((p.st !== PropSt.Rest && p.st !== PropSt.Worn) || !displaced(w, n) || p.guest >= 0 || PROPS[p.k]!.size > 4) continue;
    const d = Math.hypot(p.x - h.x, p.y - h.y);
    if (d < bestD) {
      best = n;
      bestD = d;
    }
  }
  return best;
}

/** Fin d'inspection : que faire de cet objet ? */
function conclude(w: World, i: number): void {
  const h = w.humans[i]!;
  const n = h.prop >= 0 ? h.prop : suspicious(w, h, 2.2);
  h.prop = -1;
  h.gauge.fill(0);
  if (n >= 0) {
    const p = w.props[n]!;
    const def = PROPS[p.k]!;
    const near = Math.hypot(p.x - h.x, p.y - h.y) < def.r + 1.6 && (p.st === PropSt.Rest || p.st === PropSt.Worn);
    const strong = h.k === Hk.Agent || h.k === Hk.Vigile;
    if (near && def.ball) {
      setState(h, Hs.Kick, 0);
      h.prop = n;
      return;
    }
    if (near && displaced(w, n) && def.size <= (strong ? 4 : 2) && p.guest < 0 && (strong || w.rng.chance(0.3))) return take(w, i, n);
    if (near && (def.seat || def.cabin) && p.guest < 0 && h.k !== Hk.Vigile && h.k !== Hk.Chien) return sit(w, i, n);
  }
  w.emit({ e: "shrug", h: i, n: Math.max(0, n) });
  setState(h, Hs.Idle, 70);
}

/** L'agent d'entretien remet tout en place ; les ballons, personne n'y résiste. */
function tidyOrKick(w: World, i: number): void {
  const h = w.humans[i]!;
  if (h.bored > 0 || h.prop >= 0 || h.k === Hk.Chien || h.k === Hk.Livreur) return;
  for (let n = 0; n < w.props.length; n++) {
    const p = w.props[n]!;
    const def = PROPS[p.k]!;
    if ((p.st !== PropSt.Rest && p.st !== PropSt.Worn) || p.y < 6) continue;
    if (p.st === PropSt.Worn && w.crabs.some((c) => c.shell === n && Math.hypot(c.vx, c.vy) > 0.4)) continue;
    const d = Math.hypot(p.x - h.x, p.y - h.y);
    if (def.ball && d < 5) {
      setState(h, Hs.Kick, 0);
      h.prop = n;
      return;
    }
    if (h.k === Hk.Agent && d < 6.5 && def.size <= 4 && p.guest < 0 && displaced(w, n) && clearView(w, h.x, h.y, p.x, p.y)) {
      setState(h, Hs.Inspect, 600);
      h.prop = n;
      h.last = { x: p.x, y: p.y };
      const stop = def.r + 0.75;
      h.goal = { x: p.x + ((h.x - p.x) / Math.max(0.1, d)) * stop, y: p.y + ((h.y - p.y) / Math.max(0.1, d)) * stop };
      return;
    }
  }
}

function sit(w: World, i: number, n: number): void {
  const h = w.humans[i]!;
  const p = w.props[n]!;
  const cabin = !!PROPS[p.k]!.cabin;
  setState(h, cabin ? Hs.Cabin : Hs.Sit, 700 + w.rng.int(600));
  h.prop = n;
  h.lost = 0;
  h.gauge.fill(0);
  p.guest = i;
  w.emit({ e: cabin ? "locked" : "sat", h: i, n });
}

/** Emporte un objet là d'où il vient (le chien : dans sa cachette), habitant compris. */
function take(w: World, i: number, n: number): void {
  const h = w.humans[i]!;
  const p = w.props[n]!;
  if (p.guest >= 0) return setState(h, Hs.Idle, 60);
  setState(h, Hs.Carry, 1500);
  h.prop = n;
  p.st = PropSt.Taken;
  p.on = 0;
  const home = w.homes[n]!;
  h.goal = h.k === Hk.Chien ? { ...h.home } : { x: home.x, y: home.y };
  for (const c of w.crabs)
    if (c.shell === n) {
      c.st = CrabSt.Carried;
      c.tally.carried++;
    }
  w.emit({ e: "taken", h: i, n });
}

/** Quand on court, on ne regarde pas ses pieds. */
function trip(w: World, i: number): void {
  const h = w.humans[i]!;
  if (h.steady > 0 || h.k === Hk.Chien) return;
  for (let n = 0; n < w.props.length; n++) {
    const p = w.props[n]!;
    if (p.st !== PropSt.Rest && p.st !== PropSt.Worn) continue;
    const def = PROPS[p.k]!;
    if (def.size > 3 || def.barrier || Math.hypot(p.x - h.x, p.y - h.y) > def.r + 0.3) continue;
    const wearer = w.crabs.find((c) => c.shell === n);
    // Sa proie, il la regarde ; tout le reste, non.
    if (wearer && (h.st === Hs.Chase || h.st === Hs.Follow) && h.target === wearer.slot) continue;
    if (h.st === Hs.Chase && h.prop === n) continue;
    if (wearer) wearer.tally.tripped++;
    const chased = h.st === Hs.Chase ? h.target : -1;
    w.emit({ e: "trip", h: i, n });
    tumble(w, i, 150);
    if (p.st === PropSt.Rest) {
      p.x += Math.cos(h.dir) * 0.7;
      p.y += Math.sin(h.dir) * 0.7;
      resolve(w.city, p, def.r * 0.8, w.limit, w.broken);
    }
    if (wearer && chased >= 0) w.emit({ e: "saved", h: wearer.slot, n: chased });
    return;
  }
}

function slip(w: World, i: number): void {
  const h = w.humans[i]!;
  if (h.steady > 0 || h.st === Hs.Sit) return;
  for (const p of w.patches) {
    if (p.k !== 0 || p.uses <= 0 || Math.hypot(p.x - h.x, p.y - h.y) > 0.95) continue;
    p.uses--;
    if (p.uses <= 0) p.t = Math.min(p.t, 40);
    if (p.by >= 0) w.crabs[p.by]!.tally.tripped++;
    w.emit({ e: "slip", h: i, n: 0 });
    tumble(w, i, 140);
    return;
  }
}
