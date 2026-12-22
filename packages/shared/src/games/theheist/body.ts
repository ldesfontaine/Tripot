import { PROPS, propRadius } from "./props.js";
import { STEP, pushFromThing, rayThing, topAt, type Space, type Thing } from "./space.js";

/*
 * Un corps, à pas fixe : course, saut, glissade, déguisement. La même fonction sert au serveur et à la
 * prédiction chez le joueur ; rien ici ne dépend de ce que les autres ont décidé.
 */

export const TICK_RATE = 60;
const DT = 1 / TICK_RATE;

export const Key = { Move: 1, Walk: 2, Duck: 4, Jump: 8, Use: 16, Main: 32, Alt: 64, Drop: 128, TurnL: 256, TurnR: 512 } as const;
export const KEYS_MAX = 1023;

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
  /** Fouille une vitrine. */
  Search: 2,
  /** Assommé : accusation à tort, chute, rame. */
  Stun: 3,
  Caught: 4,
  /** Élan vers une prise. */
  Grab: 5,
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
  /** Élan de fuite, ralentissement (ticks). */
  boost: number;
  slow: number;
  /** Recharges : déguisement, glissade, premier et second outils. */
  cd: number;
  cdSlide: number;
  cdMain: number;
  cdAlt: number;
  /** Vigile : charge du scanner, en ticks (trois tirs au plus). */
  charge: number;
  /** Échauffement des changements d'objet, et appuis en attente (ticks). */
  heat: number;
  tapUse: number;
  tapMain: number;
  prev: number;
  /** Vitrine fouillée (-1), et temps déjà passé dessus. */
  loot: number;
}

export const newBody = (): Body => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, face: 0, st: St.Free, t: 0, k: -1, pdir: 0, duck: 0, ground: 1, late: 0, early: 0, boost: 0, slow: 0, cd: 0, cdSlide: 0, cdMain: 0, cdAlt: 0, charge: SHOTS * SHOT_TICKS, heat: 0, tapUse: 0, tapMain: 0, prev: 0, loot: -1 });

export const RADIUS = 0.32;
export const TALL = 1.75;
export const LOW = 0.95;
const GRAVITY = 15;
const JUMP = 5.5;
const HOP = 4.4;
/** Vitesses (m/s). Le vigile court un peu plus vite : le voleur gagne par les détours. */
const RUN = [5.4, 5.65] as const;
const WALK = 2.3;
const CROUCH = 1.8;
const PROP_RUN = [0, 4.5, 3.9, 3.2] as const;
const SLIDE_TICKS = 42;
/** Assez long pour que glisser sans arrêt ne batte jamais un vigile à la course. */
const SLIDE_CD = 132;
export const SWAP_CD = 40;
/** Chaque changement d'objet échauffe : le premier est immédiat, les suivants se paient. Au mieux, un toutes les 2,5 s. */
const SWAP_HEAT = 150;
/** Démasqué : le temps avant de pouvoir redevenir un objet. */
export const UNMASK_CD = 210;
export const BOOST_TICKS = 150;
export const REACH = 3.6;
export const LOOT_REACH = 1.75;
export const SEARCH_TICKS = 210;
export const SHOTS = 3;
export const SHOT_TICKS = 420;
export const SHOT_CD = 26;
export const GRAB_RANGE = 2.3;
export const SMOKE_CD = 900;
export const DECOY_CD = 1080;
export const SCAN_CD = 840;
export const GRAB_TICKS = 16;
const GRAB_CD = 38;
/** Bras tendu pour rien : on perd son élan. Sinon, enchaîner les prises ferait courir plus vite. */
const GRAB_TIRED = 26;
/** Une touche pressée un peu tôt compte encore : rien ne se perd entre deux gestes. */
const GRACE = 8;

export type BodyEvent = "jump" | "land" | "slide" | "swap" | "reveal" | "nope" | "shot" | "grab" | "scan" | "smoke" | "decoy" | "empty" | "search";

export interface Env {
  space: Space;
  /** Objets posés (k < 0 : plus là). */
  things: readonly Thing[];
  team: number;
  /** Casse : prendre un objet l'emporte vraiment. */
  carry: boolean;
  /** Sac plein : on court moins vite. */
  bag: boolean;
  /** Vitrines encore pleines. */
  loots: readonly { x: number; y: number; z: number; dir: number; full: boolean }[];
  /** Personne ne bouge (briefing d'un vigile, fin de manche). */
  frozen: boolean;
  /** Vigile : un voleur démasqué est-il à portée de bras ? Le clic attrape au lieu de tirer. */
  prey?: () => boolean;
  /** `n` : objet ou vitrine concernés. */
  emit(e: BodyEvent, n: number): void;
}

export const heightOf = (b: Body): number => (b.k >= 0 ? PROPS[b.k]!.h : b.duck || b.st === St.Slide ? LOW : TALL);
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

/** Vitrine à portée de main, prise par devant ou de côté : jamais à travers le mur où elle s'adosse. */
export function nearLoot(b: Body, env: Pick<Env, "loots">): number {
  let best = -1;
  let near = LOOT_REACH;
  env.loots.forEach((l, i) => {
    const d = Math.hypot(l.x - b.x, l.y - b.y);
    const front = (b.x - l.x) * Math.cos(l.dir) + (b.y - l.y) * Math.sin(l.dir);
    if (l.full && front > 0 && Math.abs(l.z - b.z) < 1 && d < near) (near = d), (best = i);
  });
  return best;
}

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

/** Peut-on se redresser ici ? */
const standRoom = (b: Body, env: Env): boolean => env.space.ceilingAt(b.x, b.y, b.z, RADIUS) >= b.z + TALL - 0.02;

const COUNTS = ["boost", "slow", "cd", "cdSlide", "cdMain", "cdAlt", "heat", "tapUse", "tapMain"] as const;

export function stepBody(b: Body, i: Input, env: Env): void {
  const pressed = i.b & ~b.prev;
  b.prev = i.b;
  for (const k of COUNTS) if (b[k] > 0) b[k]--;
  if (pressed & Key.Use) b.tapUse = GRACE;
  if (pressed & Key.Main) b.tapMain = GRACE;
  if (env.team === Team.Guard && b.charge < SHOTS * SHOT_TICKS) b.charge++;
  if (b.t > 0 && --b.t === 0) {
    if (b.st === St.Grab) b.slow = Math.max(b.slow, GRAB_TIRED);
    if (b.st === St.Slide || b.st === St.Stun || b.st === St.Grab) b.st = St.Free;
  }
  const busy = env.frozen || b.st === St.Stun || b.st === St.Caught;
  const thief = env.team === Team.Thief;

  if (!busy) act(b, i, pressed, env, thief);

  // --- Vitesse voulue ---
  let wx = 0;
  let wy = 0;
  const move = !busy && b.st !== St.Search && (i.b & Key.Move) !== 0;
  const a = (i.dir / 256) * 2 * Math.PI;
  const wantDuck = !busy && b.k < 0 && (i.b & Key.Duck) !== 0;
  if (b.st !== St.Slide) b.duck = b.k < 0 && (wantDuck || (b.duck && !standRoom(b, env))) ? 1 : 0;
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
      let v = b.k >= 0 ? PROP_RUN[PROPS[b.k]!.size]! : b.duck ? CROUCH : i.b & Key.Walk ? WALK : RUN[env.team]!;
      if (b.k >= 0 && i.b & Key.Walk) v *= 0.42;
      if (env.bag) v *= 0.88;
      if (b.boost > 0) v *= 1.22;
      if (b.slow > 0) v *= 0.6;
      if (b.st === St.Grab) v = 7.2;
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
    const push = env.bag ? 6.7 : 7.6;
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
  const look = !thief && !busy ? fromTurn(i.yaw) : b.st === St.Search && b.loot >= 0 && env.loots[b.loot] ? Math.atan2(env.loots[b.loot]!.y - b.y, env.loots[b.loot]!.x - b.x) : Math.hypot(b.vx, b.vy) > 0.5 ? Math.atan2(b.vy, b.vx) : b.k < 0 && !busy ? fromTurn(i.yaw) : b.face;
  b.face += clamp(Math.atan2(Math.sin(look - b.face), Math.cos(look - b.face)), -16 * DT, 16 * DT);

  const r = radiusOf(b);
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
  if (b.vz > 0 || b.z > g + (was ? STEP : 0.001)) {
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

function collide(b: Body, p: { x: number; y: number }, r: number, h: number, env: Env): void {
  const step = b.ground ? STEP : 0.12;
  for (let pass = 0; pass < 2; pass++) {
    let hit = false;
    env.space.near(p.x, p.y, r, (s) => {
      if (s.z0 >= b.z + h - 0.02) return;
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
      if (t.z >= b.z + h - 0.02 || t.z + PROPS[t.k]!.h <= b.z + 0.12) continue;
      hit = pushFromThing(t, p, r) || hit;
    }
    if (!hit) break;
  }
  p.x = clamp(p.x, r, env.space.w - r);
  p.y = clamp(p.y, r, env.space.d - r);
}

function act(b: Body, i: Input, pressed: number, env: Env, thief: boolean): void {
  if (thief) {
    if (b.st === St.Search) {
      const l = env.loots[b.loot];
      if (!(i.b & Key.Use) || !l?.full || pressed & Key.Jump) (b.st = St.Free), (b.t = 0), (b.loot = -1);
      return;
    }
    // Encore en recharge pour quelques ticks : l'appui reste en attente et partira dès que possible.
    const loot = b.k < 0 && b.ground ? nearLoot(b, env) : -1;
    const soon = loot < 0 && b.cd > 0 && b.cd < GRACE;
    if (b.tapUse > 0 && !soon && (b.st === St.Free || b.st === St.Slide)) {
      b.tapUse = 0;
      const n = aimedThing(b, i, env);
      if (loot >= 0 && b.st === St.Free) {
        b.st = St.Search;
        b.loot = loot;
        b.t = 0;
        b.vx = b.vy = 0;
        env.emit("search", loot);
      } else if (n >= 0 && b.cd === 0 && !(env.carry && b.k >= 0)) {
        const t = env.things[n]!;
        b.k = t.k;
        b.pdir = t.dir;
        // En pleine glissade aussi : on devient l'objet dans l'élan.
        if (b.st === St.Slide) (b.st = St.Free), (b.t = 0);
        b.cd = SWAP_CD + Math.round(b.heat * 0.7);
        b.heat += SWAP_HEAT;
        b.duck = 0;
        if (env.carry) (b.x = t.x), (b.y = t.y), (b.z = t.z), (b.vx = b.vy = 0);
        env.emit("swap", n);
      } else if (env.carry && b.k >= 0) {
        env.emit("reveal", b.k);
        b.k = -1;
        b.cd = SWAP_CD;
      } else env.emit("nope", n);
    }
    if (pressed & Key.Drop && b.k >= 0) {
      env.emit("reveal", b.k);
      b.k = -1;
      b.cd = Math.max(b.cd, 20);
    }
    if (b.k >= 0) {
      if (i.b & Key.TurnL) b.pdir += 0.13;
      if (i.b & Key.TurnR) b.pdir -= 0.13;
    }
    if (pressed & Key.Main && b.cdMain === 0) (b.cdMain = SMOKE_CD), env.emit("smoke", 0);
    if (pressed & Key.Alt && b.cdAlt === 0) (b.cdAlt = DECOY_CD), env.emit("decoy", 0);
    return;
  }
  if (b.st === St.Free && b.cdMain === 0 && (b.tapUse > 0 || b.tapMain > 0)) {
    const arm = b.tapUse > 0;
    b.tapUse = b.tapMain = 0;
    if (arm || env.prey?.()) {
      b.st = St.Grab;
      b.t = GRAB_TICKS;
      b.cdMain = GRAB_CD;
      env.emit("grab", 0);
    } else {
      b.cdMain = SHOT_CD;
      env.emit(b.charge >= SHOT_TICKS ? "shot" : "empty", 0);
    }
  }
  if (pressed & Key.Alt && b.cdAlt === 0) (b.cdAlt = SCAN_CD), env.emit("scan", 0);
}
