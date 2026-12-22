import { CHARGE, CLASSES, Cls, DISGUISE_TICKS, type ClassDef } from "./classes.js";
import { blocks, boxOf, shutOf, type GateDef } from "./gates.js";
import { PROPS, propRadius } from "./props.js";
import { STEP, pushFromThing, rayThing, thingGap, topAt, type Space, type Thing } from "./space.js";

/*
 * Un corps, à pas fixe : course, saut, glissade, déguisement. La même fonction sert au serveur et à la
 * prédiction chez le joueur ; rien ici ne dépend de ce que les autres ont décidé.
 */

export const TICK_RATE = 60;
const DT = 1 / TICK_RATE;

export const Key = { Move: 1, Walk: 2, Duck: 4, Jump: 8, Use: 16, Main: 32, Alt: 64, Drop: 128, TurnL: 256, TurnR: 512, One: 1024, Two: 2048 } as const;
export const KEYS_MAX = 4095;

export interface Input {
  b: number;
  /** Direction de marche, 0 à 255 (0 : est, sens direct). */
  dir: number;
  /** Visée depuis les yeux du personnage : lacet et site, en 4096e de tour. */
  yaw: number;
  pitch: number;
}

export const Team = { Thief: 0, Guard: 1 } as const;
export const St = {
  Free: 0,
  Slide: 1,
  /** Mains occupées : vitrine, interrupteur, disjoncteur. */
  Search: 2,
  /** Sonné : choc, rame. */
  Stun: 3,
  /** Assommé, en attente de retour. */
  Down: 4,
  /** Charge du Costaud. */
  Charge: 5,
} as const;

export interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  face: number;
  st: number;
  /** Ticks restants de l'état. */
  t: number;
  /** Déguisement (indice d'objet), -1 : humain. */
  k: number;
  /** Orientation de l'objet porté. */
  pdir: number;
  /** Accroupi. */
  duck: number;
  ground: number;
  /** Ticks de grâce après le bord, et saut demandé juste avant le sol. */
  late: number;
  early: number;
  /** Ralenti par un coup (ticks). */
  slow: number;
  /** Recharges : glissade, arme, pouvoir. */
  cdSlide: number;
  cdMain: number;
  cdAlt: number;
  /** Munitions, rechargement en cours, et temps depuis le dernier tir. */
  ammo: number;
  reload: number;
  rest: number;
  /** Métamorphose : ticks restants. */
  dis: number;
  /** Lampe torche allumée. */
  lamp: number;
  cls: number;
  /** Appuis en attente (ticks). */
  tapUse: number;
  tapMain: number;
  prev: number;
  /** Tâche en cours (indice dans `jobs`), -1 sinon. */
  loot: number;
  /** Hauteur de l'appui qu'on est en train de franchir, 0 sinon. */
  lift: number;
  /** Hauteur d'où l'on est parti. */
  from: number;
  /** Recharge du jeton lancé. */
  cdToss: number;
}

export const newBody = (cls = 0): Body => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, face: 0, st: St.Free, t: 0, k: -1, pdir: 0, duck: 0, ground: 1, late: 0, early: 0, slow: 0, cdSlide: 0, cdMain: 0, cdAlt: 0, ammo: CLASSES[cls]!.weapon.mag, reload: 0, rest: 0, dis: 0, lamp: 1, cls, tapUse: 0, tapMain: 0, prev: 0, loot: -1, lift: 0, from: 0, cdToss: 0 });

export const RADIUS = 0.32;
export const TALL = 1.75;
export const LOW = 0.95;
const GRAVITY = 15;
const JUMP = 5.5;
const HOP = 4.4;
const WALK = 2.3;
const CROUCH = 1.8;
const PROP_RUN = [0, 4.5, 3.9, 3.2] as const;
/** La cible pèse : son porteur se fait rattraper, il doit la passer ou ruser. */
export const CARRY = 0.8;
const SLIDE_TICKS = 42;
/** Un jeton lancé : portée, bruit à l'arrivée, recharge. */
export const TOSS = { reach: 13, noise: 12, cd: 480 } as const;
/** Ce qu'on enjambe dans l'élan, ce qu'on grimpe à la force des bras (m), et à quelle vitesse (m/s). */
const VAULT = 1.16;
const LEDGE = 2.16;
const VAULT_UP = 6.5;
const CLIMB_UP = 4.6;
/** Assez long pour que glisser sans arrêt ne batte jamais un vigile à la course. */
const SLIDE_CD = 132;
/** Sans rien viser, on devient l'objet le plus proche. */
export const DISGUISE_REACH = 7;
export const REACH = 3.6;
export const LOOT_REACH = 1.6;
/** Ce qui se fait en gardant E : ouvrir la vitrine, toucher au disjoncteur, puis aux interrupteurs (indices suivants). */
export const Job = { Target: 0, Breaker: 1, Switch: 2 } as const;
export const jobTicks = (job: number, cls: number, own?: number): number => own ?? (job === Job.Target ? (cls === Cls.Technicien ? 120 : 180) : job === Job.Breaker ? 80 : 10);
/** Une touche pressée un peu tôt compte encore : rien ne se perd entre deux gestes. */
const GRACE = 8;
/** Sans tirer pendant ce temps, l'arme se recharge toute seule. */
const TIDY = 130;

export type BodyEvent = "jump" | "land" | "slide" | "swap" | "reveal" | "nope" | "fire" | "empty" | "reload" | "work" | "flare" | "charge" | "pulse" | "torch" | "drop" | "vault" | "climb" | "push" | "toss";

export interface Task {
  x: number;
  y: number;
  z: number;
  dir: number;
  full: boolean;
  two?: boolean;
  /** Durée propre à cette tâche. */
  ticks?: number;
}
export interface Env {
  space: Space;
  /** Objets posés (k < 0 : plus là). */
  things: readonly Thing[];
  team: number;
  /** Porte la cible : plus lent, pas de métamorphose. */
  bag: boolean;
  /** Vitrine, disjoncteur, interrupteurs. `full` : j'ai quelque chose à y faire. */
  jobs: readonly Task[];
  /** Portes, grilles et volets du lieu, et leur état. */
  gates: readonly GateDef[];
  gateSt: ArrayLike<number>;
  /** Personne ne bouge (préparation d'un vigile, fin de manche). */
  frozen: boolean;
  /** Pas d'arme (préparation). */
  peace: boolean;
  /** Allure d'une ronde. */
  pace?: number;
  /** `n` : objet ou tâche concernés. */
  emit(e: BodyEvent, n: number): void;
}

export const heightOf = (b: Pick<Body, "k" | "duck" | "st">): number => (b.k >= 0 ? PROPS[b.k]!.h : b.duck || b.st === St.Slide ? LOW : TALL);
export const radiusOf = (b: Body): number => (b.k >= 0 ? propRadius(b.k) : RADIUS);
/** D'où partent visée et regards. */
export const eyeOf = (b: Body): number => b.z + (b.k >= 0 ? Math.min(1.5, PROPS[b.k]!.h + 0.15) : b.duck || b.st === St.Slide ? 0.75 : 1.55);

export const TURN = 4096;
export const toTurn = (a: number): number => Math.round((a / (2 * Math.PI)) * TURN) & (TURN - 1);
export const fromTurn = (t: number): number => (t / TURN) * 2 * Math.PI;
export const aimOf = (i: Input): { x: number; y: number; z: number } => {
  const yaw = fromTurn(i.yaw);
  let p = fromTurn(i.pitch);
  if (p > Math.PI) p -= 2 * Math.PI;
  return { x: Math.cos(yaw) * Math.cos(p), y: Math.sin(yaw) * Math.cos(p), z: Math.sin(p) };
};

/** Objet visé, à portée de main : celui que la touche copierait maintenant. */
export function aimedThing(b: Body, i: Input, env: Pick<Env, "space" | "things">, reach = REACH): number {
  const a = aimOf(i);
  const ez = eyeOf(b);
  const wall = env.space.ray(b.x, b.y, ez, b.x + a.x * (reach + 1), b.y + a.y * (reach + 1), ez + a.z * (reach + 1), true);
  let best = -1;
  let near = Math.min(wall + 0.25, reach + 0.6);
  for (let n = 0; n < env.things.length; n++) {
    const t = env.things[n]!;
    if (t.k < 0 || Math.abs(t.x - b.x) > reach + 1 || Math.abs(t.y - b.y) > reach + 1) continue;
    const d = rayThing(t, b.x, b.y, ez, a.x, a.y, a.z, 0.12);
    if (d < near) (near = d), (best = n);
  }
  return best;
}

/** Tâche à portée de main, par devant : jamais à travers le mur où elle s'adosse. */
export function nearJob(b: Body, env: Pick<Env, "jobs">): number {
  let best = -1;
  let near = LOOT_REACH;
  env.jobs.forEach((l, i) => {
    const d = Math.hypot(l.x - b.x, l.y - b.y);
    const front = (b.x - l.x) * Math.cos(l.dir) + (b.y - l.y) * Math.sin(l.dir);
    if (l.full && (front > 0 || l.two) && Math.abs(l.z - b.z) < 1 && d < near) (near = d), (best = i);
  });
  return best;
}

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

/** Peut-on se redresser ici ? */
const standRoom = (b: Body, env: Env): boolean => env.space.ceilingAt(b.x, b.y, b.z, RADIUS) >= b.z + TALL - 0.02;

const COUNTS = ["slow", "cdSlide", "cdMain", "cdAlt", "tapUse", "tapMain", "cdToss"] as const;

export function stepBody(b: Body, i: Input, env: Env): void {
  const pressed = i.b & ~b.prev;
  b.prev = i.b;
  const def = CLASSES[b.cls]!;
  for (const k of COUNTS) if (b[k] > 0) b[k]--;
  if (pressed & Key.Use) b.tapUse = GRACE;
  if (pressed & Key.Main) b.tapMain = GRACE;
  if (b.reload > 0 && --b.reload === 0) b.ammo = def.weapon.mag;
  if (b.t > 0 && --b.t === 0 && (b.st === St.Slide || b.st === St.Stun || b.st === St.Charge)) b.st = St.Free;
  const busy = env.frozen || b.st === St.Stun || b.st === St.Down;
  const thief = env.team === Team.Thief;

  if (!busy) act(b, i, pressed, env, def);

  // --- Vitesse voulue ---
  let wx = 0;
  let wy = 0;
  const move = !busy && b.st !== St.Search && ((i.b & Key.Move) !== 0 || b.st === St.Charge);
  const a = b.st === St.Charge ? fromTurn(i.yaw) : (i.dir / 256) * 2 * Math.PI;
  const wantDuck = !busy && b.k < 0 && (i.b & Key.Duck) !== 0;
  if (b.st !== St.Slide) b.duck = b.k < 0 && (wantDuck || (b.duck && (b.lift > 0 || !standRoom(b, env)))) ? 1 : 0;
  if (b.st === St.Slide) {
    // La glissade garde son élan : on ne la dirige qu'un peu.
    const s = Math.hypot(b.vx, b.vy);
    const keep = Math.max(3.4, s - 5.2 * DT);
    const turn = move ? Math.atan2(Math.sin(a - Math.atan2(b.vy, b.vx)), Math.cos(a - Math.atan2(b.vy, b.vx))) : 0;
    const dir = Math.atan2(b.vy, b.vx) + clamp(turn, -1.5 * DT, 1.5 * DT);
    b.vx = Math.cos(dir) * keep;
    b.vy = Math.sin(dir) * keep;
    if (b.t === 0 || !b.ground) (b.st = St.Free), (b.t = 0);
    if (b.st === St.Free && !standRoom(b, env)) b.duck = 1;
  } else {
    if (move) {
      let v = b.k >= 0 ? PROP_RUN[PROPS[b.k]!.size]! : b.duck ? CROUCH : i.b & Key.Walk && b.st !== St.Charge ? WALK : def.run;
      if (b.k >= 0 && i.b & Key.Walk) v *= 0.42;
      if (env.bag) v *= CARRY;
      if (env.pace) v *= env.pace;
      if (b.slow > 0) v *= 0.72;
      if (b.st === St.Charge) v = def.run * CHARGE.speed;
      wx = Math.cos(a) * v;
      wy = Math.sin(a) * v;
    }
    const by = (b.ground ? (move ? 46 : 52) : 15) * DT;
    const dx = wx - b.vx;
    const dy = wy - b.vy;
    const d = Math.hypot(dx, dy);
    if (d <= by || b.st === St.Search) (b.vx = wx), (b.vy = wy);
    else (b.vx += (dx / d) * by), (b.vy += (dy / d) * by);
  }

  // --- Saut et glissade ---
  if (b.early > 0) b.early--;
  if (pressed & Key.Jump) b.early = 7;
  if (!busy && b.early > 0 && b.late > 0 && b.st !== St.Search && (!b.duck || standRoom(b, env))) {
    b.vz = b.k >= 0 ? HOP : JUMP;
    b.ground = b.late = b.early = 0;
    if (b.st === St.Slide) (b.st = St.Free), (b.t = 0);
    env.emit("jump", 0);
  }
  if (!busy && thief && pressed & Key.Duck && b.k < 0 && b.ground && b.st === St.Free && b.cdSlide === 0 && Math.hypot(b.vx, b.vy) > 4.2) {
    const s = Math.hypot(b.vx, b.vy);
    b.st = St.Slide;
    b.t = SLIDE_TICKS;
    b.cdSlide = SLIDE_CD;
    const push = env.bag ? 6.1 : 7.6;
    b.vx *= push / s;
    b.vy *= push / s;
    env.emit("slide", 0);
  }

  // --- Déplacement ---
  if (move || b.st === St.Slide) {
    const s = Math.hypot(b.vx, b.vy);
    if (b.k >= 0) {
      if (s > 0.4) b.pdir += clamp(Math.atan2(Math.sin(Math.atan2(b.vy, b.vx) - b.pdir), Math.cos(Math.atan2(b.vy, b.vx) - b.pdir)), -9 * DT, 9 * DT);
    }
  }
  // Un vigile regarde où il vise ; un voleur, où il va, ou ce qu'il fouille.
  const look = !thief && !busy ? fromTurn(i.yaw) : b.st === St.Search && b.loot >= 0 && env.jobs[b.loot] ? Math.atan2(env.jobs[b.loot]!.y - b.y, env.jobs[b.loot]!.x - b.x) : Math.hypot(b.vx, b.vy) > 0.5 ? Math.atan2(b.vy, b.vx) : b.k < 0 && !busy ? fromTurn(i.yaw) : b.face;
  b.face += clamp(Math.atan2(Math.sin(look - b.face), Math.cos(look - b.face)), -16 * DT, 16 * DT);

  if (!busy && b.k < 0 && b.lift === 0 && b.st !== St.Search && b.st !== St.Slide && (move || pressed & Key.Jump)) reachUp(b, i, a, env);
  if (b.lift > 0 && (busy || b.st === St.Search || b.t === 0)) b.lift = 0;
  const r = radiusOf(b);
  // En train de se hisser : on n'avance pas dans l'obstacle tant qu'on n'est pas à sa hauteur.
  const hung = b.lift > 0 && b.z < b.lift - 0.25;
  if (hung) (b.vx *= 0.9), (b.vy *= 0.9);
  if (b.lift > 0 && !standRoom({ ...b, z: b.lift }, env)) b.duck = 1;
  const h = heightOf(b);
  const p = { x: b.x + b.vx * DT, y: b.y + b.vy * DT };
  collide(b, p, r, h, env);
  // On garde la vitesse qui longe l'obstacle ; être repoussé n'en donne jamais.
  const had = Math.hypot(b.vx, b.vy);
  if (Math.abs(p.x - b.x - b.vx * DT) > 1e-4) b.vx = (p.x - b.x) / DT;
  if (Math.abs(p.y - b.y - b.vy * DT) > 1e-4) b.vy = (p.y - b.y) / DT;
  const has = Math.hypot(b.vx, b.vy);
  if (has > had) (b.vx *= had / has), (b.vy *= had / has);
  b.x = p.x;
  b.y = p.y;

  // --- Hauteur ---
  const was = b.ground;
  const g = env.space.groundAt(b.x, b.y, b.z, r, env.things);
  if (b.lift > 0) {
    b.z = Math.min(b.lift + 0.02, b.z + (b.lift - b.from > VAULT ? CLIMB_UP : VAULT_UP) * DT);
    b.vz = 0;
    b.ground = 0;
    // Arrivé à hauteur : un peu d'élan vers l'avant, puis le sol reprend la main.
    if (b.z >= b.lift) {
      const s = Math.hypot(b.vx, b.vy);
      if (s < 2.6) (b.vx = Math.cos(b.face) * 2.6), (b.vy = Math.sin(b.face) * 2.6);
      if (g >= b.lift - 0.03) (b.lift = 0), (b.t = 0);
    }
  } else if (b.vz > 0 || b.z > g + (was ? STEP : 0.001)) {
    b.ground = 0;
    b.vz -= GRAVITY * DT;
    let z = b.z + b.vz * DT;
    if (b.vz > 0) {
      const c = env.space.ceilingAt(b.x, b.y, b.z, r);
      if (z + h > c) (z = Math.max(b.z, c - h)), (b.vz = 0);
    }
    if (z <= g && b.vz <= 0) {
      if (b.vz < -4) env.emit("land", Math.round(-b.vz));
      z = g;
      b.vz = 0;
      b.ground = 1;
    }
    b.z = z;
  } else {
    // Collé au sol : on suit marches et rampes, dans les deux sens.
    b.z = Math.abs(g - b.z) < 0.02 ? g : b.z + (g - b.z) * 0.35;
    b.vz = 0;
    b.ground = 1;
  }
  b.late = b.ground ? 7 : Math.max(0, b.late - 1);
}

/** Un obstacle devant soi : on l'enjambe en courant dessus, ou avec Espace ; un rebord plus haut, avec Espace seulement. */
function reachUp(b: Body, i: Input, dir: number, env: Env): void {
  const run = Math.hypot(b.vx, b.vy);
  const wish = b.early > 0 || (i.b & Key.Jump) !== 0;
  if (!wish && (run < 3.6 || !b.ground || i.b & Key.Walk)) return;
  const a = i.b & Key.Move ? dir : b.face;
  const [ux, uy] = [Math.cos(a), Math.sin(a)];
  // La vitesse porte plus loin : on commence à lever la jambe avant de toucher.
  const ahead = RADIUS + 0.12 + Math.min(0.55, run * 0.09);
  const [x, y] = [b.x + ux * ahead, b.y + uy * ahead];
  let top = 0;
  const foot = env.space.groundAt(b.x, b.y, b.z, RADIUS, env.things);
  env.space.near(x, y, 0.06, (s) => {
    // Un linteau n'est pas un appui : on passera dessous.
    if (s.soft || s.ramp || s.z0 > foot + 1.4) return;
    // La vitrine de la cible ne s'escalade pas : on vient s'y servir.
    top = Math.max(top, s.look === "vitrine" ? 99 : s.z1);
  });
  for (const t of env.things) if (t.k >= 0 && Math.abs(t.x - x) < 1.4 && Math.abs(t.y - y) < 1.4 && thingGap(t, x, y) < 0.04 && t.z < b.z + TALL) top = Math.max(top, t.z + PROPS[t.k]!.h);
  // Compté depuis le sol : sauter d'abord ne fait pas grimper plus haut.
  const up = top - foot;
  const roof = env.space.ceilingAt(x, y, top - 0.2, 0.2);
  // Une ouverture basse se passe plié en deux, même quand on arrive déjà à sa hauteur.
  const tight = roof < top + TALL;
  if (up <= STEP + 0.02 || (top - b.z <= STEP + 0.02 && !(tight && !b.ground)) || up > (wish ? LEDGE : VAULT)) return;
  // Il faut tenir là-haut, au moins accroupi, et pouvoir s'élever ici.
  if (roof < top + LOW || env.space.ceilingAt(b.x, b.y, b.z, RADIUS) < top + LOW) return;
  // Sans Espace, seulement ce qu'on prend de face : longer une table n'y fait pas monter.
  if (!wish) {
    const side = (k: number): number => env.space.ray(b.x - uy * k, b.y + ux * k, b.z + STEP + 0.05, b.x - uy * k + ux * 1.3, b.y + ux * k + uy * 1.3, b.z + STEP + 0.05, false);
    const [l, m] = [side(0.2), side(-0.2)];
    if (Math.abs(l - m) > 0.3 && l < 1.3 && m < 1.3) return;
  }
  b.lift = top;
  b.t = 45;
  if (tight) b.duck = 1;
  b.from = b.z;
  b.early = 0;
  b.vz = 0;
  b.ground = b.late = 0;
  b.face = a;
  env.emit(up > VAULT ? "climb" : "vault", 0);
}

function collide(b: Body, p: { x: number; y: number }, r: number, h: number, env: Env): void {
  // En franchissant, ce qui ne dépasse pas l'appui visé n'arrête plus, une fois à sa hauteur.
  const step = b.lift > 0 ? Math.max(0.12, b.lift - b.z <= 0.3 ? b.lift - b.z + 0.01 : 0.12) : b.ground ? STEP : 0.12;
  for (let pass = 0; pass < 2; pass++) {
    let hit = false;
    env.space.near(p.x, p.y, r, (s) => {
      if (s.soft || s.z0 >= b.z + h - 0.02) return;
      const qx = clamp(p.x, s.x - s.hw, s.x + s.hw);
      const qy = clamp(p.y, s.y - s.hd, s.y + s.hd);
      if (topAt(s, qx, qy) <= b.z + step) return;
      const dx = p.x - qx;
      const dy = p.y - qy;
      const d = Math.hypot(dx, dy);
      if (d >= r) return;
      hit = true;
      if (d > 1e-6) {
        p.x += (dx / d) * (r - d);
        p.y += (dy / d) * (r - d);
        return;
      }
      // Centre dans la boîte : sortie par le côté le plus proche.
      const ox = s.hw - Math.abs(p.x - s.x);
      const oy = s.hd - Math.abs(p.y - s.y);
      if (ox < oy) p.x += (Math.sign(p.x - s.x) || 1) * (ox + r);
      else p.y += (Math.sign(p.y - s.y) || 1) * (oy + r);
    });
    for (const t of env.things) {
      if (t.k < 0 || Math.abs(t.x - p.x) > 1.6 || Math.abs(t.y - p.y) > 1.6) continue;
      if (t.z >= b.z + h - 0.02 || t.z + PROPS[t.k]!.h <= b.z + Math.max(0.12, b.lift > 0 ? step : 0)) continue;
      hit = pushFromThing(t, p, r) || hit;
    }
    hit = passGates(b, p, r, env) || hit;
    if (!hit) break;
  }
  p.x = clamp(p.x, r, env.space.w - r);
  p.y = clamp(p.y, r, env.space.d - r);
}

/** Portes, grilles, volets : pousse hors de ce qui arrête, et signale ce qu'on ouvre en passant. */
function passGates(b: Body, p: { x: number; y: number }, r: number, env: Env): boolean {
  let hit = false;
  for (let n = 0; n < env.gates.length; n++) {
    const g = env.gates[n]!;
    if (Math.abs(g.x - p.x) > 2 || Math.abs(g.y - p.y) > 2 || g.z0 > b.z + 1.6 || g.z1 < b.z + 0.1) continue;
    const st = env.gateSt[n]!;
    const { hw, hd } = boxOf(g);
    const dx = p.x - clamp(p.x, g.x - hw, g.x + hw);
    const dy = p.y - clamp(p.y, g.y - hd, g.y + hd);
    const d = Math.hypot(dx, dy);
    if (d >= r) continue;
    const run = Math.hypot(b.vx, b.vy);
    const dash = run > 1.2 && (!b.ground || b.lift > 0);
    if (!blocks(g, st, env.team === Team.Thief, dash)) {
      if (shutOf(st)) env.emit("push", n * 2 + (run > 3.2 ? 1 : 0));
      continue;
    }
    hit = true;
    // On ressort du côté d'où l'on vient, perpendiculairement au mur.
    if (g.along === "x") p.y = g.y + (b.y >= g.y ? 1 : -1) * (hd + r);
    else p.x = g.x + (b.x >= g.x ? 1 : -1) * (hw + r);
  }
  return hit;
}

/** L'objet dont on prend l'apparence : celui qu'on vise, sinon le plus proche. */
export function disguiseFrom(b: Body, i: Input, env: Pick<Env, "space" | "things">): number {
  const aimed = aimedThing(b, i, env);
  if (aimed >= 0) return aimed;
  let best = -1;
  let near = DISGUISE_REACH;
  env.things.forEach((t, n) => {
    if (t.k < 0 || Math.abs(t.z - b.z) > 1.5) return;
    const d = Math.hypot(t.x - b.x, t.y - b.y);
    if (d < near) (near = d), (best = n);
  });
  return best;
}
/** Reprend forme humaine ; la recharge commence. */
export function reveal(b: Body, emit: Env["emit"]): void {
  if (b.k < 0) return;
  emit("reveal", b.k);
  b.k = -1;
  b.dis = 0;
  b.cdAlt = CLASSES[b.cls]!.cd;
}

function act(b: Body, i: Input, pressed: number, env: Env, def: ClassDef): void {
  if (b.k >= 0 && b.dis > 0 && --b.dis === 0) reveal(b, env.emit);
  if (b.st === St.Search) {
    if (!(i.b & Key.Use) || !env.jobs[b.loot]?.full || pressed & (Key.Jump | Key.Main)) (b.st = St.Free), (b.t = 0), (b.loot = -1);
    else return;
  }
  // Mains : vitrine, disjoncteur, interrupteur.
  if (b.tapUse > 0 && b.st === St.Free && b.ground) {
    const n = nearJob(b, env);
    if (n >= 0) {
      b.tapUse = 0;
      if (b.k >= 0) reveal(b, env.emit);
      b.st = St.Search;
      b.loot = n;
      b.t = 0;
      b.vx = b.vy = 0;
      env.emit("work", n);
      return;
    }
  }
  if (pressed & Key.Drop) {
    if (def.torch) (b.lamp = b.lamp ? 0 : 1), env.emit("torch", b.lamp);
    else if (env.bag) env.emit("drop", 0);
    else if (b.cdToss === 0 && !env.peace && b.k < 0) (b.cdToss = TOSS.cd), env.emit("toss", 0);
  }
  if (b.k >= 0) {
    if (i.b & Key.TurnL) b.pdir += 0.13;
    if (i.b & Key.TurnR) b.pdir -= 0.13;
  }
  shootOrStrike(b, i, env, def);
  if (pressed & Key.Alt) power(b, i, env, def);
}

/** L'arme : garder le clic suffit, la cadence est la même pour tout le monde. */
function shootOrStrike(b: Body, i: Input, env: Env, def: ClassDef): void {
  const g = def.weapon;
  b.rest++;
  if (!g.melee && b.reload === 0 && (b.ammo === 0 || (b.ammo < g.mag && b.rest > TIDY))) (b.reload = g.reload), env.emit("reload", 0);
  if (env.peace || !(i.b & Key.Main || b.tapMain > 0) || b.cdMain > 0 || b.st === St.Charge) return;
  if (b.reload > 0) {
    // On peut interrompre un rechargement de confort, pas celui d'un chargeur vide.
    if (b.ammo === 0) return;
    b.reload = 0;
  }
  if (b.k >= 0) {
    // Déguisé, il faut un vrai appui : on ne se trahit pas en gardant le doigt sur le bouton.
    if (b.tapMain === 0) return;
    reveal(b, env.emit);
  }
  b.tapMain = 0;
  b.rest = 0;
  b.cdMain = g.every;
  if (!g.melee) b.ammo--;
  env.emit("fire", 0);
}

function power(b: Body, i: Input, env: Env, def: ClassDef): void {
  if (def.id === Cls.Ombre) {
    if (b.k >= 0) return reveal(b, env.emit);
    const n = b.cdAlt === 0 && !env.bag && (b.st === St.Free || b.st === St.Slide) ? disguiseFrom(b, i, env) : -1;
    if (n < 0) return env.emit("nope", b.cdAlt > 0 ? 1 : env.bag ? 2 : 0);
    const t = env.things[n]!;
    b.k = t.k;
    b.pdir = t.dir;
    b.dis = DISGUISE_TICKS;
    b.duck = 0;
    if (b.st === St.Slide) (b.st = St.Free), (b.t = 0);
    return env.emit("swap", n);
  }
  if (b.cdAlt > 0 || env.peace) return env.emit("nope", 1);
  b.cdAlt = def.cd;
  if (def.id === Cls.Costaud) (b.st = St.Charge), (b.t = CHARGE.ticks), env.emit("charge", 0);
  else env.emit(def.id === Cls.Tireur ? "flare" : "pulse", 0);
}
